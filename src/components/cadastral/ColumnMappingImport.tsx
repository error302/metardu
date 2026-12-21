'use client'

/**
 * Column-Mapping Import UI — Phase 3 Field-to-Finish
 *
 * Allows surveyors to import coded field observations from CSV/TXT/PNEZD/PENZD/XYZ
 * files with a flexible column-mapping interface. The user maps each source column
 * to a target field (point name, easting, northing, elevation, feature code).
 *
 * Original imported records are preserved unchanged. The mapped points are then
 * processed through the field-to-finish engine to generate linework.
 */

import { useCallback, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Toaster } from '@/components/ui/sonner'
import { Plus, Upload, Play, Download } from 'lucide-react'
import { fieldToFinish, type CodedFieldPoint, type FieldToFinishResult } from '@/lib/engine/fieldToFinish'
import { KENYA_FIELD_CODE_TABLE } from '@/lib/engine/fieldToFinish'
import { useTr } from '@/lib/i18n/client'

type ColumnMappingValue = 'pointName' | 'easting' | 'northing' | 'elevation' | 'code' | 'ignore'
type ColumnMapping = Record<string, ColumnMappingValue>

interface ImportResult {
  points: CodedFieldPoint[]
  f2fResult: FieldToFinishResult
  rawRowCount: number
  mappedRowCount: number
}

export function ColumnMappingImport() {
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
  const [rawContent, setRawContent] = useState<string>('')
  const [columnHeaders, setColumnHeaders] = useState<string[]>([])
  const [columnMapping, setColumnMapping] = useState<ColumnMapping>({})
  const [preview, setPreview] = useState<CodedFieldPoint[]>([])
  const [result, setResult] = useState<ImportResult | null>(null)
  const [isProcessing, setIsProcessing] = useState(false)

  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const f = event.target.files?.[0]
    if (!f) return
    setFile(f)
    setResult(null)
    setPreview([])

    const reader = new FileReader()
    reader.onload = (e) => {
      const text = e.target?.result as string
      setRawContent(text)
      const firstLine = text.split('\n')[0]
      const headers = firstLine.split(',').map(h => h.trim().replace(/"/g, ''))
      setColumnHeaders(headers)
      const mapping: ColumnMapping = {}
      for (const h of headers) {
        const lower = h.toLowerCase()
        if (lower.includes('east') || lower.includes('x')) mapping[h] = 'easting'
        else if (lower.includes('north') || lower.includes('y')) mapping[h] = 'northing'
        else if (lower.includes('elev') || lower.includes('z') || lower.includes('rl')) mapping[h] = 'elevation'
        else if (lower.includes('code') || lower.includes('desc') || lower.includes('feature')) mapping[h] = 'code'
        else if (lower.includes('name') || lower.includes('id') || lower.includes('pt')) mapping[h] = 'pointName'
        else mapping[h] = 'ignore'
      }
      setColumnMapping(mapping)
      updatePreview()
    }
    reader.readAsText(f)
  }

  const updatePreview = () => {
    if (!rawContent || columnHeaders.length === 0) {
      setPreview([])
      return
    }

    const lines = rawContent.trim().split('\n')
    const dataLines = lines.slice(1)

    const points: CodedFieldPoint[] = []
    for (const line of dataLines) {
      if (!line.trim()) continue
      const values = line.split(',').map(v => v.trim().replace(/"/g, ''))

      const point: CodedFieldPoint = {
        name: '',
        easting: 0,
        northing: 0,
        code: '',
      }

      let hasValidData = false

      columnHeaders.forEach((header, idx) => {
        const mapping = columnMapping[header]
        const value = values[idx]

        if (mapping === 'pointName' && value) {
          point.name = value
          hasValidData = true
        } else if (mapping === 'easting') {
          const v = parseFloat(value)
          if (!isNaN(v)) {
            point.easting = v
            hasValidData = true
          }
        } else if (mapping === 'northing') {
          const v = parseFloat(value)
          if (!isNaN(v)) {
            point.northing = v
            hasValidData = true
          }
        } else if (mapping === 'elevation') {
          const v = parseFloat(value)
          if (!isNaN(v)) point.elevation = v
        } else if (mapping === 'code' && value) {
          point.code = value
          hasValidData = true
        }
      })

      if (hasValidData) points.push(point)
    }

    setPreview(points)
  }

  const handleColumnChange = (header: string, value: ColumnMappingValue) => {
    setColumnMapping(prev => ({ ...prev, [header]: value }))
    updatePreview()
  }

  const handleImport = async () => {
    if (preview.length === 0) return

    setIsProcessing(true)
    try {
      const f2fResult = fieldToFinish(preview, {
        codeTable: KENYA_FIELD_CODE_TABLE,
        enableStartEndCommands: true,
        maxGapM: 50,
      })

      setResult({
        points: preview,
        f2fResult,
        rawRowCount: rawContent.trim().split('\n').length - 1,
        mappedRowCount: preview.length,
      })
    } finally {
      setIsProcessing(false)
    }
  }

  const mappedColumns = useMemo(() => {
    return columnHeaders.filter(h => columnMapping[h] !== 'ignore')
  }, [columnHeaders, columnMapping])

  const hasRequiredMappings = useMemo(() => {
    const values = Object.values(columnMapping)
    return values.includes('easting') && values.includes('northing') && values.includes('code')
  }, [columnMapping])

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-6 md:py-10">
      <Toaster />

      <div className="mb-8">
        <h1 className="font-display text-3xl md:text-4xl text-[var(--text-primary)] tracking-[-0.025em] leading-[1.1]">
          Field-to-Finish Import
        </h1>
        <p className="text-sm text-[var(--text-muted)] mt-2 leading-relaxed max-w-[60ch]">
          Import coded field observations from CSV/TXT files. Map each source column to a target field,
          preview the mapped points, and generate linework automatically.
        </p>
      </div>

      {/* Step 1: File Upload */}
      <Card>
        <div className="card-body p-6">
          <div className="flex items-center gap-2 mb-4">
            <Upload className="w-5 h-5 text-[var(--accent)]" />
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">1. Select File</h2>
          </div>
          <p className="text-sm text-[var(--text-muted)] mb-4">
            Supported formats: CSV, TXT, PNEZD, PENZD, XYZ. First row should contain column headers.
          </p>
          <div className="border border-dashed border-[var(--border-color)] rounded-lg p-8 text-center hover:bg-[var(--bg-tertiary)] transition-colors">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.txt"
              className="hidden"
              onChange={handleFileSelect}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex flex-col items-center justify-center gap-2 px-6 py-4"
            >
              <Upload className="w-8 h-8 text-[var(--text-muted)]" />
              <span className="text-sm text-[var(--text-primary)]">Choose a CSV/TXT file</span>
              <span className="text-xs text-[var(--text-muted)]">or drag and drop</span>
            </button>
          </div>
          {file && (
            <div className="mt-4 flex items-center gap-2 text-sm">
              <span className="text-[var(--text-muted)]">File:</span>
              <span className="font-mono text-[var(--text-primary)] truncate max-w-[300px]">{file.name}</span>
              <span className="text-[var(--text-muted)]">({(file.size / 1024).toFixed(1)} KB)</span>
            </div>
          )}
        </div>
      </Card>

      {/* Step 2: Column Mapping */}
      {columnHeaders.length > 0 && (
        <Card className="mt-6">
          <div className="card-body p-6">
            <div className="flex items-center gap-2 mb-4">
              <Plus className="w-5 h-5 text-[var(--accent)]" />
              <h2 className="text-lg font-semibold text-[var(--text-primary)]">2. Map Columns</h2>
            </div>
            <p className="text-sm text-[var(--text-muted)] mb-4">
              Map each source column to a target field. Columns marked "Ignore" will be skipped.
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
                    const lines = rawContent.trim().split('\n')
                    const samples = lines
                      .slice(1, 4)
                      .map(l => l.split(',')[idx]?.trim().replace(/"/g, '') || '')
                      .filter(Boolean)

                    return (
                      <TableRow key={header}>
                        <TableCell className="font-mono text-xs font-semibold">{header}</TableCell>
                        <TableCell>
                          <Select
                            value={columnMapping[header] || 'ignore'}
                            onValueChange={(v) => handleColumnChange(header, v as ColumnMappingValue)}
                          >
                            <SelectTrigger className="w-full">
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
        <Card className="mt-6">
          <div className="card-body p-6">
            <div className="flex items-center gap-2 mb-4">
              <Play className="w-5 h-5 text-[var(--accent)]" />
              <h2 className="text-lg font-semibold text-[var(--text-primary)]">3. Preview & Import</h2>
            </div>
            <p className="text-sm text-[var(--text-muted)] mb-4">
              Preview mapped points and generate linework. Uncertain connections will be flagged for review.
            </p>

            <div className="grid md:grid-cols-12 gap-6">
              <div className="md:col-span-8">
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
                    {preview.slice(0, 50).map((p) => (
                      <TableRow key={p.name}>
                        <TableCell className="font-mono text-xs">{p.name}</TableCell>
                        <TableCell className="font-mono text-xs">{p.easting.toFixed(3)}</TableCell>
                        <TableCell className="font-mono text-xs">{p.northing.toFixed(3)}</TableCell>
                        <TableCell className="font-mono text-xs">
                          {p.elevation?.toFixed(3) ?? '—'}
                        </TableCell>
                        <TableCell className="font-mono text-xs">{p.code}</TableCell>
                      </TableRow>
                    ))}
                    {preview.length > 50 && (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center text-xs text-[var(--text-muted)]">
                          Showing first 50 of {preview.length} points
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
              <div className="md:col-span-4">
                <div className="space-y-3">
                  <Button
                    onClick={handleImport}
                    disabled={!hasRequiredMappings || isProcessing}
                    className="w-full btn-primary"
                  >
                    {isProcessing ? 'Processing...' : 'Generate Linework'}
                  </Button>
                  <div className="text-xs text-[var(--text-muted)]">
                    Points to process: <span className="font-mono">{preview.length}</span>
                  </div>
                  <div className="text-xs text-[var(--text-muted)]">
                    Features to generate:{' '}
                    {result?.f2fResult.summary.featuresGenerated ?? preview.length / 2}
                  </div>
                  <div className="text-xs text-[var(--text-muted)]">
                    Uncertain connections: {' '}
                    {result?.f2fResult.uncertainConnections.length ?? 0}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* Step 4: Results */}
      {result && (
        <Card className="mt-6">
          <div className="card-body p-6">
            <div className="flex items-center gap-2 mb-4">
              <Download className="w-5 h-5 text-[var(--accent)]" />
              <h2 className="text-lg font-semibold text-[var(--text-primary)]">4. Results</h2>
            </div>

            <div className="grid md:grid-cols-4 gap-4 mb-6">
              <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
                <div className="text-[var(--text-muted)] text-[10px] uppercase font-mono mb-1">Raw Rows</div>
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

            {result.f2fResult.uncertainConnections.length > 0 && (
              <div className="mb-6 p-4 rounded bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] border border-[color-mix(in_srgb,var(--warning)_30%,transparent)]">
                <h3 className="text-xs font-semibold text-[var(--warning)] uppercase tracking-wider mb-3">
                  ⚠ Uncertain Connections Requiring Review
                </h3>
                <ul className="text-sm text-[var(--text-primary)] space-y-2">
                  {result.f2fResult.uncertainConnections.map((uc, i) => (
                    <li key={i} className="flex flex-col gap-1">
                      <span className="font-mono text-xs">{uc.description}</span>
                      <span className="text-xs text-[var(--text-muted)]">
                        {uc.suggestedAction}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex gap-3">
              <Button variant="outline" onClick={() => setResult(null)}>
                Import Another File
              </Button>
              <Button onClick={() => console.log('Export DXF', result.f2fResult)}>
                Export DXF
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
