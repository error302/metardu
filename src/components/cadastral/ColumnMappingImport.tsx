'use client'

/**
 * Column-Mapping Import UI — Phase 3 Field-to-Finish
 *
 * Allows surveyors to import coded field observations from CSV/TXT/PNEZD/PENZD/XYZ
 * files with a flexible column-mapping interface. The user maps each source column
 * to a target field (point name, easting, northing, elevation, feature code).
 * KML and GPX files are parsed by the existing geometry adapters and their
 * features are converted into coded field points for linework generation.
 *
 * Original imported records are preserved unchanged. The mapped points are then
 * processed through the field-to-finish engine to generate linework.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/components/ui/table'
import { Toaster } from '@/components/ui/sonner'
import { AlertTriangle, Plus, Upload, Play, Download } from 'lucide-react'
import {
  fieldToFinish,
  fieldToFinishDXF,
  KENYA_FIELD_CODE_TABLE,
  type CodedFieldPoint,
  type FieldCodeDefinition,
  type FieldToFinishResult,
} from '@/lib/engine/fieldToFinish'
import { useTr } from '@/lib/i18n/client'
import { importKml } from '@/lib/import/kmlImport'
import { importGpx } from '@/lib/import/gpxImport'
import { importGeoPackage } from '@/lib/import/geopackageImport'
import { geometryReportToFieldPoints, type FieldImportCrsChoice } from '@/lib/import/kmlGpxFieldImport'
import { emptyGeometryImportReport, GEOMETRY_IMPORT_LIMITS, type GeometryImportReport } from '@/lib/import/geometryImport'

type ColumnMappingValue = 'pointName' | 'easting' | 'northing' | 'elevation' | 'code' | 'ignore'
type ColumnMapping = Record<string, ColumnMappingValue>
type ImportMode = 'delimited' | 'kml' | 'gpx' | 'geopackage'

interface ImportResult {
  points: CodedFieldPoint[]
  f2fResult: FieldToFinishResult
  rawRowCount: number
  mappedRowCount: number
  sourceLabelKey: 'rawRows' | 'sourceFeatures'
}

/** Parse one CSV/whitespace-delimited row without losing quoted commas. */
function parseRow(line: string): string[] {
  const delimiter = line.includes(',') ? ',' : /\s+/
  const values: string[] = []
  let current = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (delimiter === ',' && ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"'
        i += 1
      } else {
        inQuotes = !inQuotes
      }
    } else if (delimiter === ',' && ch === delimiter && !inQuotes) {
      values.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  values.push(current.trim())
  if (delimiter !== ',') return values.filter(Boolean)
  return values
}

function inferMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {}
  for (const header of headers) {
    const h = header.toLowerCase().trim()
    if (/^(east|easting|x|coord ?x)$/.test(h)) mapping[header] = 'easting'
    else if (/^(north|northing|y|coord ?y)$/.test(h)) mapping[header] = 'northing'
    else if (/^(elev|elevation|z|rl|height)$/.test(h)) mapping[header] = 'elevation'
    else if (/^(code|desc|description|feature|feature ?code)$/.test(h)) mapping[header] = 'code'
    else if (/^(name|pt|pt ?name|point|point ?id|id)$/.test(h)) mapping[header] = 'pointName'
    else if (h.includes('east') || h.includes('north') || h.includes('elev')) {
      if (h.includes('east')) mapping[header] = 'easting'
      else if (h.includes('north')) mapping[header] = 'northing'
      else mapping[header] = 'elevation'
    } else if (h.includes('code') || h.includes('desc') || h.includes('feature')) mapping[header] = 'code'
    else if (h.includes('name') || h.includes('id')) mapping[header] = 'pointName'
    else mapping[header] = 'ignore'
  }
  return mapping
}

export function ColumnMappingImport({
  codeTable = KENYA_FIELD_CODE_TABLE,
  libraryName,
}: {
  /** Active field-code library definitions. Defaults to the Kenya standard table. */
  codeTable?: FieldCodeDefinition[]
  /** Optional name shown in the active library summary. */
  libraryName?: string
}) {
  const tr = useTr()
  const COLUMN_OPTIONS = [
    { value: 'pointName', label: tr('fieldFinish.pointName') },
    { value: 'easting', label: `${tr('fieldFinish.easting')} (m)` },
    { value: 'northing', label: `${tr('fieldFinish.northing')} (m)` },
    { value: 'elevation', label: tr('ui.elevationM') },
    { value: 'code', label: tr('fieldFinish.featureCode') },
    { value: 'ignore', label: tr('fieldFinish.ignore') },
  ] as const
  const [file, setFile] = useState<File | null>(null)
  const [importMode, setImportMode] = useState<ImportMode>('delimited')
  const [rawContent, setRawContent] = useState<string>('')
  const [geometryReport, setGeometryReport] = useState<GeometryImportReport | null>(null)
  const [columnHeaders, setColumnHeaders] = useState<string[]>([])
  const [columnMapping, setColumnMapping] = useState<ColumnMapping>({})
  const [result, setResult] = useState<ImportResult | null>(null)
  const [readingGeoPackage, setReadingGeoPackage] = useState(false)
  const [fileError, setFileError] = useState('')
  const [reviewConfirmed, setReviewConfirmed] = useState(false)
  const [crsChoice, setCrsChoice] = useState<FieldImportCrsChoice>('auto')

  const fileInputRef = useRef<HTMLInputElement>(null)
  const readTokenRef = useRef(0)

  const geometryImport = useMemo(
    () => (geometryReport ? geometryReportToFieldPoints(geometryReport, codeTable, crsChoice) : null),
    [geometryReport, codeTable, crsChoice]
  )

  const dataLines = useMemo(
    () => rawContent.replace(/\r\n/g, '\n').trim().split('\n').slice(1).filter(line => line.trim().length > 0),
    [rawContent]
  )

  const preview = useMemo<CodedFieldPoint[]>(() => {
    if (importMode !== 'delimited') return geometryImport?.points ?? []
    if (columnHeaders.length === 0 || dataLines.length === 0) return []
    const points: CodedFieldPoint[] = []
    for (const line of dataLines) {
      const values = parseRow(line)
      const point: CodedFieldPoint = { name: '', easting: 0, northing: 0, code: '' }
      let validEasting = false
      let validNorthing = false
      let invalidElevation = false
      columnHeaders.forEach((header, idx) => {
        const mapping = columnMapping[header]
        const value = values[idx]
        if (!mapping || mapping === 'ignore' || value === undefined || value === '') return
        if (mapping === 'pointName') {
          point.name = value
        } else if (mapping === 'easting') {
          const v = Number(value)
          if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) && Number.isFinite(v)) {
            point.easting = v
            validEasting = true
          }
        } else if (mapping === 'northing') {
          const v = Number(value)
          if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) && Number.isFinite(v)) {
            point.northing = v
            validNorthing = true
          }
        } else if (mapping === 'elevation') {
          const v = Number(value)
          if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) && Number.isFinite(v)) {
            point.elevation = v
          } else invalidElevation = true
        } else if (mapping === 'code') {
          point.code = value
        }
      })
      if (validEasting && validNorthing && !invalidElevation && point.code) points.push(point)
    }
    return points
  }, [columnHeaders, columnMapping, dataLines, importMode, geometryImport])

  useEffect(() => {
    setResult(null)
    setReviewConfirmed(false)
  }, [preview, codeTable])

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const f = event.target.files?.[0]
    if (!f) return
    const extension = f.name.toLowerCase().split('.').pop() ?? ''
    const readToken = readTokenRef.current + 1
    readTokenRef.current = readToken
    setFile(f)
    setResult(null)
    setRawContent('')
    setGeometryReport(null)
    setColumnHeaders([])
    setColumnMapping({})
    setReadingGeoPackage(false)
    setFileError('')
    if (f.size > GEOMETRY_IMPORT_LIMITS.maxBytes) {
      setFileError(tr('fieldFinish.fileTooLarge'))
      return
    }

    if (extension === 'kml' || extension === 'gpx') {
      const mode: ImportMode = extension
      setImportMode(mode)
      const reader = new FileReader()
      reader.onerror = () => { if (readToken === readTokenRef.current) setFileError(tr('fieldFinish.fileUnreadable')) }
      reader.onload = (e) => {
        if (readToken !== readTokenRef.current) return
        const text = String(e.target?.result ?? '')
        setRawContent(text)
        setGeometryReport(mode === 'kml' ? importKml(text) : importGpx(text))
      }
      reader.readAsText(f)
      return
    }

    if (extension === 'gpkg') {
      setImportMode('geopackage')
      setReadingGeoPackage(true)
      const reader = new FileReader()
      reader.onload = (e) => {
        const buffer = e.target?.result
        const bytes = buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : new Uint8Array(0)
        void importGeoPackage(bytes).then(report => {
          if (readToken !== readTokenRef.current) return
          setGeometryReport(report)
          setReadingGeoPackage(false)
        }).catch((error: unknown) => {
          if (readToken !== readTokenRef.current) return
          const failed = emptyGeometryImportReport('geopackage')
          failed.errors.push(
            tr('fieldFinish.geopackageReadFailed', { error: error instanceof Error ? error.message : 'unknown error' })
          )
          setGeometryReport(failed)
          setReadingGeoPackage(false)
        })
      }
      reader.onerror = () => {
        if (readToken !== readTokenRef.current) return
        const failed = emptyGeometryImportReport('geopackage')
        failed.errors.push(tr('fieldFinish.geopackageReadFailedDisk'))
        setGeometryReport(failed)
        setReadingGeoPackage(false)
      }
      reader.readAsArrayBuffer(f)
      return
    }

    setImportMode('delimited')
    const reader = new FileReader()
    reader.onerror = () => { if (readToken === readTokenRef.current) setFileError(tr('fieldFinish.fileUnreadable')) }
    reader.onload = (e) => {
      if (readToken !== readTokenRef.current) return
      const text = String(e.target?.result ?? '')
      setRawContent(text)
      const firstLine = text.replace(/\r\n/g, '\n').trim().split('\n')[0] ?? ''
      const headers = parseRow(firstLine).map(h => h.replace(/^"|"$/g, '').trim())
      if (headers.some(header => !header) || new Set(headers).size !== headers.length) {
        setFileError(tr('fieldFinish.headerRequired'))
        return
      }
      setColumnHeaders(headers)
      setColumnMapping(inferMapping(headers))
    }
    reader.readAsText(f)
  }

  const handleColumnChange = (header: string, value: ColumnMappingValue) => {
    setColumnMapping(prev => ({ ...prev, [header]: value }))
  }

  const handleImport = () => {
    if (preview.length === 0 || !hasRequiredMappings) return
    const f2fResult = fieldToFinish(preview, {
      codeTable,
      enableStartEndCommands: true,
      maxGapM: 50,
    })
    setResult({
      points: preview,
      f2fResult,
      rawRowCount: importMode === 'delimited' ? dataLines.length : geometryReport?.features.length ?? 0,
      mappedRowCount: preview.length,
      sourceLabelKey: importMode === 'delimited' ? 'rawRows' : 'sourceFeatures',
    })
  }

  const handleReset = () => {
    readTokenRef.current += 1
    setFile(null)
    setImportMode('delimited')
    setRawContent('')
    setGeometryReport(null)
    setColumnHeaders([])
    setColumnMapping({})
    setResult(null)
    setReadingGeoPackage(false)
    setFileError('')
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleExportDXF = () => {
    if (!result || !reviewConfirmed) return
    const dxf = fieldToFinishDXF(result.f2fResult)
    const blob = new Blob([dxf], { type: 'application/dxf' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `field-to-finish-${file?.name.replace(/\.[^.]+$/, '') || 'linework'}.dxf`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  const mappedColumns = useMemo(
    () => columnHeaders.filter(h => columnMapping[h] && columnMapping[h] !== 'ignore'),
    [columnHeaders, columnMapping]
  )

  const hasRequiredMappings = useMemo(() => {
    if (fileError) return false
    if (importMode !== 'delimited') return preview.length > 0 && !geometryImport?.errors.length && !geometryReport?.truncated && !geometryReport?.skipped.length
    const values = Object.values(columnMapping).filter(value => value !== 'ignore')
    return new Set(values).size === values.length && values.includes('easting') && values.includes('northing') && values.includes('code') && preview.length === dataLines.length && preview.length > 0
  }, [columnMapping, importMode, preview.length, dataLines.length, fileError, geometryImport, geometryReport])

  const isGeometryMode = importMode !== 'delimited'

  return (
    <div className="space-y-6">
      <Toaster />

      {/* Step 1: File Upload */}
      <Card>
        <div className="card-body p-3 sm:p-6">
          <div className="flex items-center gap-2 mb-4">
            <Upload className="w-5 h-5 text-[var(--accent)]" />
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">{tr('fieldFinish.selectFile')}</h2>
          </div>
          <p className="text-sm text-[var(--text-muted)] mb-4">
            {tr('fieldFinish.formats')}<br />{tr('fieldFinish.activeLibrary')}: <span className="font-medium text-[var(--text-primary)]">{libraryName ?? tr('fieldFinish.defaultLibraryName')}</span> ({codeTable.length} codes).
          </p>
          <div className="mb-4 max-w-md">
            <label htmlFor="field-finish-crs" className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
              {tr('fieldFinish.workingGrid')}
            </label>
            <Select value={crsChoice} onValueChange={value => setCrsChoice(value as FieldImportCrsChoice)}>
              <SelectTrigger id="field-finish-crs" aria-label={tr('fieldFinish.workingGrid')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">{tr('fieldFinish.crsAuto')}</SelectItem>
                <SelectItem value="EPSG:21036">{tr('fieldFinish.crs21036')}</SelectItem>
                <SelectItem value="EPSG:21037">{tr('fieldFinish.crs21037')}</SelectItem>
              </SelectContent>
            </Select>
            <p className="mt-1 text-xs text-[var(--text-muted)]">{tr('fieldFinish.workingGridHint')}</p>
          </div>
          <div className="border border-dashed border-[var(--border-color)] rounded-lg p-8 text-center hover:bg-[var(--bg-tertiary)] transition-colors">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.txt,.kml,.gpx,.gpkg"
              className="hidden"
              aria-label={tr('fieldFinish.chooseFile')}
              onChange={handleFileSelect}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex flex-col items-center justify-center gap-2 px-6 py-4"
            >
              <Upload className="w-8 h-8 text-[var(--text-muted)]" />
              <span className="text-sm text-[var(--text-primary)]">{tr('fieldFinish.chooseFile')}</span>
              <span className="text-xs text-[var(--text-muted)]">{tr('fieldFinish.fromDevice')}</span>
            </button>
          </div>
          {file && (
            <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-[var(--text-muted)]">{tr('fieldFinish.fileLabel')}</span>
              <span className="font-mono text-[var(--text-primary)] truncate max-w-[300px]">{file.name}</span>
              <span className="text-[var(--text-muted)]">({(file.size / 1024).toFixed(1)} KB)</span>
              <Button size="sm" variant="outline" onClick={handleReset}>{tr('fieldFinish.clear')}</Button>
            </div>
          )}
          {readingGeoPackage && (
            <p className="mt-3 text-xs text-[var(--text-muted)]" role="status">{tr('fieldFinish.readingGeoPackage')}</p>
          )}
          {fileError && <p className="mt-3 text-sm text-red-600" role="alert">{fileError}</p>}
          {isGeometryMode && geometryImport && (
            <div className="mt-4 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4 text-xs space-y-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--text-primary)]">
                <span className="font-semibold uppercase tracking-wider">{importMode}</span>
                <span>{tr('fieldFinish.sourceFeaturesCount', { count: geometryImport.featureCount })}</span>
                <span>{tr('fieldFinish.pointsReady', { count: geometryImport.points.length })}</span>
              </div>
              <p className="text-[var(--text-muted)]">{geometryImport.coordinateNote}</p>
              {geometryImport.errors.length > 0 && (
                <div role="alert" className="rounded border border-red-300 bg-red-50 p-2 text-red-700">
                  <div className="font-semibold mb-1">{tr('fieldFinish.importErrors')}</div>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {geometryImport.errors.map((error, index) => (
                      <li key={index}>{error}</li>
                    ))}
                  </ul>
                </div>
              )}
              {geometryImport.warnings.length > 0 && (
                <div className="rounded border border-[var(--border-color)] p-2 text-[var(--text-muted)]">
                  <div className="font-semibold mb-1">{tr('fieldFinish.importNotes')}</div>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {geometryImport.warnings.map((warning, index) => (
                      <li key={index}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </Card>

      {/* Step 2: Column Mapping */}
      {!isGeometryMode && columnHeaders.length > 0 && (
        <Card>
          <div className="card-body p-3 sm:p-6">
            <div className="flex items-center gap-2 mb-4">
              <Plus className="w-5 h-5 text-[var(--accent)]" />
              <h2 className="text-lg font-semibold text-[var(--text-primary)]">{tr('fieldFinish.columns')}</h2>
            </div>
            <p className="text-sm text-[var(--text-muted)] mb-4">
              {tr('fieldFinish.mapColumnsHint')}
            </p>

            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHeaderCell>{tr('fieldFinish.sourceColumn')}</TableHeaderCell>
                    <TableHeaderCell>{tr('fieldFinish.mapTo')}</TableHeaderCell>
                    <TableHeaderCell className="text-right">{tr('fieldFinish.sampleValues')}</TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {columnHeaders.map((header, idx) => {
                    const samples = dataLines
                      .slice(0, 3)
                      .map(l => parseRow(l)[idx] ?? '')
                      .filter(Boolean)

                    return (
                      <TableRow key={header}>
                        <TableCell className="font-mono text-xs font-semibold">{header}</TableCell>
                        <TableCell>
                          <Select
                            value={columnMapping[header] || 'ignore'}
                            onValueChange={(v) => handleColumnChange(header, v as ColumnMappingValue)}
                          >
                            <SelectTrigger className="w-full" aria-label={tr('fieldFinish.mapColumnAria', { header })}>
                              <SelectValue placeholder={tr('fieldFinish.selectColumnMapping')} />
                            </SelectTrigger>
                            <SelectContent>
                              {COLUMN_OPTIONS.map((opt) => (
                                <SelectItem key={opt.value} value={opt.value}>
                                  {opt.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </TableCell>
                        <TableCell className="font-mono text-xs text-[var(--text-muted)]">
                          {samples.join(', ')}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>

            <div className="mt-4">
              <span className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                {tr('fieldFinish.mappedColumnsLabel', { columns: mappedColumns.join(', ') || tr('fieldFinish.none') })}
              </span>
              {hasRequiredMappings ? (
                <span className="ms-2 text-xs text-[var(--success)] font-semibold">✓ {tr('fieldFinish.ready')}</span>
              ) : (
                <span className="ms-2 text-xs text-[var(--text-muted)]"><AlertTriangle className="inline size-3 me-1" aria-hidden="true" />{tr('fieldFinish.required')}</span>
              )}
            </div>
            {dataLines.length > preview.length && <p role="alert" className="mt-2 text-sm text-[var(--warning)]">{tr('fieldFinish.rowsInvalid', { count: dataLines.length - preview.length })}</p>}
          </div>
        </Card>
      )}

      {/* Step 3: Preview */}
      {preview.length > 0 && (
        <Card>
          <div className="card-body p-3 sm:p-6">
            <div className="flex items-center gap-2 mb-4">
              <Play className="w-5 h-5 text-[var(--accent)]" />
              <h2 className="text-lg font-semibold text-[var(--text-primary)]">{tr('fieldFinish.preview')}</h2>
            </div>
            <p className="text-sm text-[var(--text-muted)] mb-4">
              {isGeometryMode
                ? tr('fieldFinish.geometryPreviewNote')
                : tr('fieldFinish.delimitedPreviewNote')}
            </p>

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>{tr('fieldFinish.name')}</TableHeaderCell>
                  <TableHeaderCell>{tr('fieldFinish.easting')}</TableHeaderCell>
                  <TableHeaderCell>{tr('fieldFinish.northing')}</TableHeaderCell>
                  <TableHeaderCell>{tr('fieldFinish.elevation')}</TableHeaderCell>
                  <TableHeaderCell>{tr('fieldFinish.code')}</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.slice(0, 50).map((p, i) => (
                  <TableRow key={`${p.name}-${i}`}>
                    <TableCell className="font-mono text-xs">{p.name || '—'}</TableCell>
                    <TableCell className="font-mono text-xs">{p.easting.toFixed(3)}</TableCell>
                    <TableCell className="font-mono text-xs">{p.northing.toFixed(3)}</TableCell>
                    <TableCell className="font-mono text-xs">{p.elevation !== undefined ? p.elevation.toFixed(3) : '—'}</TableCell>
                    <TableCell className="font-mono text-xs">{p.code || '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {preview.length > 50 && (
              <p className="mt-2 text-xs text-[var(--text-muted)]">{tr('fieldFinish.showingFirst', { count: 50, total: preview.length })}</p>
            )}

            <div className="mt-4 flex flex-wrap gap-3">
              <Button onClick={handleImport} disabled={!hasRequiredMappings}>
                {tr('fieldFinish.generate')}
              </Button>
              <Button variant="outline" onClick={handleReset}>{tr('fieldFinish.clear')}</Button>
            </div>
          </div>
        </Card>
      )}

      {/* Step 4: Generated linework */}
      {result && (
        <Card>
          <div className="card-body p-3 sm:p-6">
            <h2 className="text-lg font-semibold text-[var(--text-primary)] mb-4">{tr('fieldFinish.generated')}</h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
              <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
                <div className="text-[var(--text-muted)] text-[10px] uppercase font-mono mb-1">{tr(`fieldFinish.${result.sourceLabelKey}`)}</div>
                <div className="text-lg font-mono text-[var(--text-primary)]">{result.rawRowCount}</div>
              </div>
              <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
                <div className="text-[var(--text-muted)] text-[10px] uppercase font-mono mb-1">{tr('fieldFinish.statMappedPoints')}</div>
                <div className="text-lg font-mono text-[var(--text-primary)]">{result.mappedRowCount}</div>
              </div>
              <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
                <div className="text-[var(--text-muted)] text-[10px] uppercase font-mono mb-1">{tr('fieldFinish.statFeatures')}</div>
                <div className="text-lg font-mono text-[var(--text-primary)]">{result.f2fResult.summary.featuresGenerated}</div>
              </div>
              <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
                <div className="text-[var(--text-muted)] text-[10px] uppercase font-mono mb-1">{tr('fieldFinish.statUncertain')}</div>
                <div className="text-lg font-mono text-[var(--text-primary)]">{result.f2fResult.summary.uncertainConnections}</div>
              </div>
            </div>

            {result.f2fResult.features.length > 0 && (
              <div className="mb-6 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>{tr('fieldFinish.code')}</TableHeaderCell>
                      <TableHeaderCell>{tr('fieldFinish.layer')}</TableHeaderCell>
                      <TableHeaderCell>{tr('fieldFinish.colPoints')}</TableHeaderCell>
                      <TableHeaderCell>{tr('fieldFinish.closed')}</TableHeaderCell>
                      <TableHeaderCell>{tr('fieldFinish.colPerimeter')}</TableHeaderCell>
                      <TableHeaderCell>{tr('fieldFinish.colArea')}</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {result.f2fResult.features.map((f, i) => (
                      <TableRow key={`${f.code}-${i}`}>
                        <TableCell className="font-mono text-xs">{f.code}</TableCell>
                        <TableCell className="font-mono text-xs">{f.layer}</TableCell>
                        <TableCell className="font-mono text-xs">{f.points.length}</TableCell>
                        <TableCell className="text-xs">{f.isClosed ? tr('fieldFinish.yes') : tr('fieldFinish.no')}</TableCell>
                        <TableCell className="font-mono text-xs">{f.perimeterM.toFixed(3)}</TableCell>
                        <TableCell className="font-mono text-xs">{f.areaSqm !== undefined ? f.areaSqm.toFixed(3) : '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}

            {result.f2fResult.unmatchedPoints.length > 0 && (
              <div className="mb-6 p-4 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
                <h3 className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-2">
                  {tr('fieldFinish.unmatchedPointsTitle', { count: result.f2fResult.unmatchedPoints.length })}
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  {tr('fieldFinish.unmatchedPointsNote')}
                </p>
              </div>
            )}

            {result.f2fResult.uncertainConnections.length > 0 && (
              <div className="mb-6 p-4 rounded bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] border border-[color-mix(in_srgb,var(--warning)_30%,transparent)]">
                <h3 className="text-xs font-semibold text-[var(--warning)] uppercase tracking-wider mb-3">
                  {tr('fieldFinish.uncertainConnectionsTitle')}
                </h3>
                <ul className="text-sm text-[var(--text-primary)] space-y-2">
                  {result.f2fResult.uncertainConnections.map((uc, i) => (
                    <li key={i} className="flex flex-col gap-1">
                      <span className="font-mono text-xs">{uc.description}</span>
                      <span className="text-xs text-[var(--text-muted)]">{uc.suggestedAction}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <label className="mb-4 flex items-start gap-3 text-sm">
              <input className="mt-1" type="checkbox" checked={reviewConfirmed} onChange={event => setReviewConfirmed(event.target.checked)} />
              <span>{tr('fieldFinish.review')}</span>
            </label>
            <div className="flex flex-wrap gap-3">
              <Button variant="outline" onClick={handleReset}>
                {tr('fieldFinish.another')}
              </Button>
              <Button onClick={handleExportDXF} disabled={!reviewConfirmed || (result.f2fResult.features.length === 0 && result.f2fResult.isolatedSymbols.length === 0)}>
                <Download className="w-4 h-4 me-1" /> {tr('fieldFinish.export')}
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  )
}

function TableHeaderCell({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <TableCell className={`text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] ${className ?? ''}`}>
      {children}
    </TableCell>
  )
}
