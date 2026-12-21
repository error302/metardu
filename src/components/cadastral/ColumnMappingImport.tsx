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

import { useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/components/ui/table'
import { Toaster } from '@/components/ui/sonner'
import { Plus, Upload, Play, Download } from 'lucide-react'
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
import { geometryReportToFieldPoints } from '@/lib/import/kmlGpxFieldImport'
import { emptyGeometryImportReport, type GeometryImportReport } from '@/lib/import/geometryImport'

type ColumnMappingValue = 'pointName' | 'easting' | 'northing' | 'elevation' | 'code' | 'ignore'
type ColumnMapping = Record<string, ColumnMappingValue>
type ImportMode = 'delimited' | 'kml' | 'gpx' | 'geopackage'

interface ImportResult {
  points: CodedFieldPoint[]
  f2fResult: FieldToFinishResult
  rawRowCount: number
  mappedRowCount: number
  sourceLabel: string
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
    { value: 'pointName', label: 'Point Name / ID' },
    { value: 'easting', label: 'Easting (m)' },
    { value: 'northing', label: 'Northing (m)' },
    { value: 'elevation', label: tr('ui.elevationM') },
    { value: 'code', label: 'Feature Code' },
    { value: 'ignore', label: 'Ignore (skip column)' },
  ] as const
  const [file, setFile] = useState<File | null>(null)
  const [importMode, setImportMode] = useState<ImportMode>('delimited')
  const [rawContent, setRawContent] = useState<string>('')
  const [geometryReport, setGeometryReport] = useState<GeometryImportReport | null>(null)
  const [columnHeaders, setColumnHeaders] = useState<string[]>([])
  const [columnMapping, setColumnMapping] = useState<ColumnMapping>({})
  const [result, setResult] = useState<ImportResult | null>(null)
  const [readingGeoPackage, setReadingGeoPackage] = useState(false)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const readTokenRef = useRef(0)

  const geometryImport = useMemo(
    () => (geometryReport ? geometryReportToFieldPoints(geometryReport, codeTable) : null),
    [geometryReport, codeTable]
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
      let hasCoordinate = false
      let hasAnyData = false
      columnHeaders.forEach((header, idx) => {
        const mapping = columnMapping[header]
        const value = values[idx]
        if (!mapping || mapping === 'ignore' || value === undefined || value === '') return
        if (mapping === 'pointName') {
          point.name = value
          hasAnyData = true
        } else if (mapping === 'easting') {
          const v = parseFloat(value)
          if (!Number.isNaN(v)) {
            point.easting = v
            hasCoordinate = true
            hasAnyData = true
          }
        } else if (mapping === 'northing') {
          const v = parseFloat(value)
          if (!Number.isNaN(v)) {
            point.northing = v
            hasCoordinate = true
            hasAnyData = true
          }
        } else if (mapping === 'elevation') {
          const v = parseFloat(value)
          if (!Number.isNaN(v)) {
            point.elevation = v
            hasAnyData = true
          }
        } else if (mapping === 'code') {
          point.code = value
          hasAnyData = true
        }
      })
      if (hasCoordinate && hasAnyData) points.push(point)
    }
    return points
  }, [columnHeaders, columnMapping, dataLines, importMode, geometryImport])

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

    if (extension === 'kml' || extension === 'gpx') {
      const mode: ImportMode = extension
      setImportMode(mode)
      const reader = new FileReader()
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
            `Failed to read GeoPackage: ${error instanceof Error ? error.message : 'unknown error'}.`
          )
          setGeometryReport(failed)
          setReadingGeoPackage(false)
        })
      }
      reader.onerror = () => {
        if (readToken !== readTokenRef.current) return
        const failed = emptyGeometryImportReport('geopackage')
        failed.errors.push('Failed to read the GeoPackage file from disk.')
        setGeometryReport(failed)
        setReadingGeoPackage(false)
      }
      reader.readAsArrayBuffer(f)
      return
    }

    setImportMode('delimited')
    const reader = new FileReader()
    reader.onload = (e) => {
      if (readToken !== readTokenRef.current) return
      const text = String(e.target?.result ?? '')
      setRawContent(text)
      const firstLine = text.replace(/\r\n/g, '\n').trim().split('\n')[0] ?? ''
      const headers = parseRow(firstLine).map(h => h.replace(/^"|"$/g, '').trim())
      setColumnHeaders(headers)
      setColumnMapping(inferMapping(headers))
    }
    reader.readAsText(f)
  }

  const handleColumnChange = (header: string, value: ColumnMappingValue) => {
    setColumnMapping(prev => ({ ...prev, [header]: value }))
  }

  const handleImport = () => {
    if (preview.length === 0) return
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
      sourceLabel: importMode === 'delimited' ? 'Raw Rows' : 'Source Features',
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
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleExportDXF = () => {
    if (!result) return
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
    if (importMode !== 'delimited') return preview.length > 0
    const values = Object.values(columnMapping)
    return values.includes('easting') && values.includes('northing') && values.includes('code')
  }, [columnMapping, importMode, preview.length])

  const isGeometryMode = importMode !== 'delimited'

  return (
    <div className="space-y-6">
      <Toaster />

      {/* Step 1: File Upload */}
      <Card>
        <div className="card-body p-6">
          <div className="flex items-center gap-2 mb-4">
            <Upload className="w-5 h-5 text-[var(--accent)]" />
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">1. Select File</h2>
          </div>
          <p className="text-sm text-[var(--text-muted)] mb-4">
            Supported formats: CSV, TXT, PNEZD, PENZD, XYZ, KML, GPX, GeoPackage (GPKG). CSV/TXT need a header row.
            KML/GPX/GeoPackage features are converted to coded points for linework preview.
            Active code library: <span className="font-medium text-[var(--text-primary)]">{libraryName ?? 'Kenya Cadastral (Default)'}</span> ({codeTable.length} codes).
          </p>
          <div className="border border-dashed border-[var(--border-color)] rounded-lg p-8 text-center hover:bg-[var(--bg-tertiary)] transition-colors">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.txt,.kml,.gpx,.gpkg"
              className="hidden"
              aria-label="Choose a CSV, TXT, KML, GPX or GeoPackage file"
              onChange={handleFileSelect}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex flex-col items-center justify-center gap-2 px-6 py-4"
            >
              <Upload className="w-8 h-8 text-[var(--text-muted)]" />
              <span className="text-sm text-[var(--text-primary)]">Choose a CSV, TXT, KML, GPX or GPKG file</span>
              <span className="text-xs text-[var(--text-muted)]">or select a file from your device</span>
            </button>
          </div>
          {file && (
            <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-[var(--text-muted)]">File:</span>
              <span className="font-mono text-[var(--text-primary)] truncate max-w-[300px]">{file.name}</span>
              <span className="text-[var(--text-muted)]">({(file.size / 1024).toFixed(1)} KB)</span>
              <Button size="sm" variant="outline" onClick={handleReset}>Clear</Button>
            </div>
          )}
          {readingGeoPackage && (
            <p className="mt-3 text-xs text-[var(--text-muted)]" role="status">Reading GeoPackage…</p>
          )}
          {isGeometryMode && geometryImport && (
            <div className="mt-4 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4 text-xs space-y-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--text-primary)]">
                <span className="font-semibold uppercase tracking-wider">{importMode}</span>
                <span>{geometryImport.featureCount} source features</span>
                <span>{geometryImport.points.length} points ready</span>
              </div>
              <p className="text-[var(--text-muted)]">{geometryImport.coordinateNote}</p>
              {geometryImport.errors.length > 0 && (
                <div role="alert" className="rounded border border-red-300 bg-red-50 p-2 text-red-700">
                  <div className="font-semibold mb-1">Import errors:</div>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {geometryImport.errors.map((error, index) => (
                      <li key={index}>{error}</li>
                    ))}
                  </ul>
                </div>
              )}
              {geometryImport.warnings.length > 0 && (
                <div className="rounded border border-[var(--border-color)] p-2 text-[var(--text-muted)]">
                  <div className="font-semibold mb-1">Import notes:</div>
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
          <div className="card-body p-6">
            <div className="flex items-center gap-2 mb-4">
              <Plus className="w-5 h-5 text-[var(--accent)]" />
              <h2 className="text-lg font-semibold text-[var(--text-primary)]">2. Map Columns</h2>
            </div>
            <p className="text-sm text-[var(--text-muted)] mb-4">
              Map each source column to a target field. Columns marked &quot;Ignore&quot; are skipped.
            </p>

            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHeaderCell>Source Column</TableHeaderCell>
                    <TableHeaderCell>Map To</TableHeaderCell>
                    <TableHeaderCell className="text-right">Sample Values</TableHeaderCell>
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
                            <SelectTrigger className="w-full" aria-label={`Map column ${header}`}>
                              <SelectValue placeholder="Select column mapping" />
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
                Mapped Columns: {mappedColumns.join(', ') || 'None'}
              </span>
              {hasRequiredMappings ? (
                <span className="ml-2 text-xs text-[var(--success)] font-semibold">✓ Ready to import</span>
              ) : (
                <span className="ml-2 text-xs text-[var(--text-muted)]">⚠ Need Easting, Northing, and Code mappings</span>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* Step 3: Preview */}
      {preview.length > 0 && (
        <Card>
          <div className="card-body p-6">
            <div className="flex items-center gap-2 mb-4">
              <Play className="w-5 h-5 text-[var(--accent)]" />
              <h2 className="text-lg font-semibold text-[var(--text-primary)]">3. Preview & Import</h2>
            </div>
            <p className="text-sm text-[var(--text-muted)] mb-4">
              {isGeometryMode
                ? 'Preview points converted from the KML/GPX/GeoPackage features, then generate linework. Features without a matching library code use the default code and are reported above.'
                : 'Preview mapped points and generate linework. Uncertain connections are flagged for review and are never connected silently.'}
            </p>

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>Name</TableHeaderCell>
                  <TableHeaderCell>Easting</TableHeaderCell>
                  <TableHeaderCell>Northing</TableHeaderCell>
                  <TableHeaderCell>Elevation</TableHeaderCell>
                  <TableHeaderCell>Code</TableHeaderCell>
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
              <p className="mt-2 text-xs text-[var(--text-muted)]">Showing first 50 of {preview.length} rows.</p>
            )}

            <div className="mt-4 flex gap-3">
              <Button onClick={handleImport} disabled={!hasRequiredMappings}>
                Generate Linework Preview
              </Button>
              <Button variant="outline" onClick={handleReset}>Clear</Button>
            </div>
          </div>
        </Card>
      )}

      {/* Step 4: Generated linework */}
      {result && (
        <Card>
          <div className="card-body p-6">
            <h2 className="text-lg font-semibold text-[var(--text-primary)] mb-4">4. Generated Linework</h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
              <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
                <div className="text-[var(--text-muted)] text-[10px] uppercase font-mono mb-1">{result.sourceLabel}</div>
                <div className="text-lg font-mono text-[var(--text-primary)]">{result.rawRowCount}</div>
              </div>
              <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
                <div className="text-[var(--text-muted)] text-[10px] uppercase font-mono mb-1">Mapped Points</div>
                <div className="text-lg font-mono text-[var(--text-primary)]">{result.mappedRowCount}</div>
              </div>
              <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
                <div className="text-[var(--text-muted)] text-[10px] uppercase font-mono mb-1">Features</div>
                <div className="text-lg font-mono text-[var(--text-primary)]">{result.f2fResult.summary.featuresGenerated}</div>
              </div>
              <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
                <div className="text-[var(--text-muted)] text-[10px] uppercase font-mono mb-1">Uncertain</div>
                <div className="text-lg font-mono text-[var(--text-primary)]">{result.f2fResult.summary.uncertainConnections}</div>
              </div>
            </div>

            {result.f2fResult.features.length > 0 && (
              <div className="mb-6 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>Code</TableHeaderCell>
                      <TableHeaderCell>Layer</TableHeaderCell>
                      <TableHeaderCell>Points</TableHeaderCell>
                      <TableHeaderCell>Closed</TableHeaderCell>
                      <TableHeaderCell>Perimeter (m)</TableHeaderCell>
                      <TableHeaderCell>Area (m²)</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {result.f2fResult.features.map((f, i) => (
                      <TableRow key={`${f.code}-${i}`}>
                        <TableCell className="font-mono text-xs">{f.code}</TableCell>
                        <TableCell className="font-mono text-xs">{f.layer}</TableCell>
                        <TableCell className="font-mono text-xs">{f.points.length}</TableCell>
                        <TableCell className="text-xs">{f.isClosed ? 'Yes' : 'No'}</TableCell>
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
                  Unmatched points ({result.f2fResult.unmatchedPoints.length})
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  These points have codes that are not in the active code library. Add the code to the library or correct the field code.
                </p>
              </div>
            )}

            {result.f2fResult.uncertainConnections.length > 0 && (
              <div className="mb-6 p-4 rounded bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] border border-[color-mix(in_srgb,var(--warning)_30%,transparent)]">
                <h3 className="text-xs font-semibold text-[var(--warning)] uppercase tracking-wider mb-3">
                  ⚠ Uncertain Connections Requiring Review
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

            <div className="flex gap-3">
              <Button variant="outline" onClick={handleReset}>
                Import Another File
              </Button>
              <Button onClick={handleExportDXF} disabled={result.f2fResult.features.length === 0}>
                <Download className="w-4 h-4 mr-1" /> Export DXF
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
