'use client'

/**
 * Field-code Library Manager — Phase 3 Field-to-Finish
 *
 * Allows surveyors to create, import, export, and reuse field-code libraries.
 * Codes are stored in localStorage per library. The default Kenya cadastral
 * code table (KENYA_FIELD_CODE_TABLE) is always available as a read-only
 * reference; user-created libraries are editable.
 *
 * Every code defines:
 *   - code:        short field mnemonic (e.g. BLD, FNC, RD)
 *   - label:       human-readable description
 *   - layer:       DXF layer name
 *   - lineType:    DXF linetype
 *   - colorIndex:  DXF colour (ACI 1-255)
 *   - symbol:      point symbol type
 *   - symbolSize:  symbol size in metres
 *   - closeable:   whether sequences form closed polygons
 *   - category:    monument / boundary / infrastructure / natural / topographic / utility
 *   - connectMode: sequential | none
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Toaster } from '@/components/ui/sonner'
import { Plus, Upload, Download, Save, Edit2, Trash2, Copy, X } from 'lucide-react'
import { FieldCodeDefinition, KENYA_FIELD_CODE_TABLE } from '@/lib/engine/fieldToFinish'

const LIBRARY_STORAGE_KEY = 'metardu_field_code_libraries'
const ACTIVE_LIBRARY_KEY = 'metardu_active_field_code_library'

const DEFAULT_LIBRARY_NAME = 'Kenya Cadastral (Default)'
const DEFAULT_CATEGORY_OPTIONS = [
  'monument',
  'boundary',
  'infrastructure',
  'natural',
  'topographic',
  'utility',
] as const

const LINE_TYPE_OPTIONS = [
  'Continuous',
  'Dashed',
  'Center',
  'Hidden',
  'Dot',
] as const

const SYMBOL_OPTIONS = [
  'circle',
  'square',
  'triangle',
  'cross',
  'diamond',
  'dot',
  'none',
] as const

interface FieldCodeLibrary {
  id: string
  name: string
  description?: string
  createdAt: string
  updatedAt: string
  codes: FieldCodeDefinition[]
}

interface FieldCodeLibraryManagerProps {
  /** Optional: pre-select a library ID on mount */
  initialLibraryId?: string
  /** Callback when the active library changes */
  onLibraryChange?: (library: FieldCodeLibrary) => void
  /** Callback when codes change (e.g. to regenerate linework) */
  onCodesChange?: (codes: FieldCodeDefinition[]) => void
}

/** Deep-clone a code definition so edits are never applied until saved. */
function cloneCode(code: FieldCodeDefinition): FieldCodeDefinition {
  return { ...code }
}

/** Generate a stable library ID from a name. */
function libraryIdFromName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

export function FieldCodeLibraryManager({
  initialLibraryId,
  onLibraryChange,
  onCodesChange,
}: FieldCodeLibraryManagerProps) {
  const [libraries, setLibraries] = useState<FieldCodeLibrary[]>([])
  const [activeLibraryId, setActiveLibraryId] = useState<string | null>(null)
  const [editingCodeId, setEditingCodeId] = useState<string | null>(null)
  const [newCode, setNewCode] = useState<Partial<FieldCodeDefinition>>({})
  const [showNewCodeForm, setShowNewCodeForm] = useState(false)
  const [importExportOpen, setImportExportOpen] = useState(false)
  const [importJson, setImportJson] = useState('')
  const [importMessage, setImportMessage] = useState({ text: '', type: 'info' as 'info' | 'success' | 'error' })
  const fileInputRef = useRef<HTMLInputElement>(null)

  // ── Load libraries from localStorage ──────────────────────────────
  useEffect(() => {
    try {
      const stored = localStorage.getItem(LIBRARY_STORAGE_KEY)
      if (stored) {
        const parsed = JSON.parse(stored) as FieldCodeLibrary[]
        if (Array.isArray(parsed) && parsed.length > 0) {
          setLibraries(parsed)
        }
      }
    } catch {
      // Ignore storage errors
    }

    // Seed with the default library if none exist
    if (libraries.length === 0) {
      const defaultLibrary: FieldCodeLibrary = {
        id: libraryIdFromName(DEFAULT_LIBRARY_NAME),
        name: DEFAULT_LIBRARY_NAME,
        description: 'Default Kenya cadastral field-code table (read-only)',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        codes: KENYA_FIELD_CODE_TABLE.map(c => ({ ...c })),
      }
      setLibraries([defaultLibrary])
      try {
        localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify([defaultLibrary]))
      } catch {
        // Ignore
      }
      setActiveLibraryId(defaultLibrary.id)
    } else {
      // Restore active library
      const savedActive = localStorage.getItem(ACTIVE_LIBRARY_KEY)
      const active = libraries.find(l => l.id === savedActive) || libraries[0]
      setActiveLibraryId(active?.id ?? null)
    }
  }, [])

  // ── Persist libraries whenever they change ────────────────────────
  useEffect(() => {
    if (libraries.length > 0) {
      try {
        localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(libraries))
      } catch {
        // Ignore
      }
    }
  }, [libraries])

  // ── Active library ────────────────────────────────────────────────
  const activeLibrary = useMemo(
    () => libraries.find(l => l.id === activeLibraryId) ?? libraries[0] ?? null,
    [libraries, activeLibraryId]
  )

  useEffect(() => {
    if (activeLibrary) {
      setActiveLibraryId(activeLibrary.id)
      try {
        localStorage.setItem(ACTIVE_LIBRARY_KEY, activeLibrary.id)
      } catch {
        // Ignore
      }
      onLibraryChange?.(activeLibrary)
      onCodesChange?.(activeLibrary.codes)
    }
  }, [activeLibrary, onLibraryChange, onCodesChange])

  // ── Helper: create a new empty code ───────────────────────────────
  const emptyCode: FieldCodeDefinition = {
    code: '',
    label: '',
    layer: '',
    lineType: 'Continuous',
    colorIndex: 7,
    symbol: 'none',
    symbolSize: 0,
    closeable: false,
    category: 'infrastructure',
    connectMode: 'sequential',
  }

  // ── Actions ───────────────────────────────────────────────────────

  const handleCreateLibrary = () => {
    const name = window.prompt('Library name:', 'My Field Code Library')
    if (!name) return
    const id = libraryIdFromName(name)
    if (libraries.some(l => l.id === id)) {
      setImportMessage({ text: 'A library with that name already exists.', type: 'error' })
      setImportExportOpen(true)
      return
    }
    const lib: FieldCodeLibrary = {
      id,
      name,
      description: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      codes: [],
    }
    setLibraries(prev => [...prev, lib])
    setActiveLibraryId(id)
  }

  const handleDeleteLibrary = (id: string) => {
    if (!window.confirm('Delete this library? This cannot be undone.')) return
    setLibraries(prev => {
      const next = prev.filter(l => l.id !== id)
      if (next.length === 0) {
        // Re-seed default
        const defaultLibrary: FieldCodeLibrary = {
          id: libraryIdFromName(DEFAULT_LIBRARY_NAME),
          name: DEFAULT_LIBRARY_NAME,
          description: 'Default Kenya cadastral field-code table (read-only)',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          codes: KENYA_FIELD_CODE_TABLE.map(c => ({ ...c })),
        }
        setActiveLibraryId(defaultLibrary.id)
        return [defaultLibrary]
      }
      const active = next.find(l => l.id === activeLibraryId) || next[0]
      setActiveLibraryId(active.id)
      return next
    })
  }

  const handleAddCode = () => {
    if (!activeLibrary) return
    // Validate
    if (!newCode.code || !newCode.label || !newCode.layer) {
      setImportMessage({ text: 'Code, label, and layer are required.', type: 'error' })
      setImportExportOpen(true)
      return
    }
    if (activeLibrary.codes.some(c => c.code.toUpperCase() === newCode.code!.toUpperCase())) {
      setImportMessage({ text: `Code "${newCode.code}" already exists in this library.`, type: 'error' })
      setImportExportOpen(true)
      return
    }
    const code: FieldCodeDefinition = {
      code: newCode.code.toUpperCase(),
      label: newCode.label,
      layer: newCode.layer,
      lineType: newCode.lineType ?? 'Continuous',
      colorIndex: newCode.colorIndex ?? 7,
      symbol: newCode.symbol ?? 'none',
      symbolSize: newCode.symbolSize ?? 0,
      closeable: newCode.closeable ?? false,
      category: newCode.category ?? 'infrastructure',
      connectMode: newCode.connectMode ?? 'sequential',
    }
    setLibraries(prev =>
      prev.map(l =>
        l.id === activeLibrary!.id
          ? { ...l, codes: [...l.codes, code], updatedAt: new Date().toISOString() }
          : l
      )
    )
    setNewCode({})
    setShowNewCodeForm(false)
    setShowNewCodeForm(false)
  }

  const handleEditCode = (codeId: string) => {
    if (!activeLibrary) return
    const code = activeLibrary.codes.find(c => c.code === codeId)
    if (!code) return
    setEditingCodeId(codeId)
    setNewCode({ ...code })
    setShowNewCodeForm(true)
  }

  const handleSaveCode = () => {
    if (!activeLibrary || !editingCodeId) return
    if (!newCode.code || !newCode.label || !newCode.layer) {
      setImportMessage({ text: 'Code, label, and layer are required.', type: 'error' })
      setImportExportOpen(true)
      return
    }
    const updatedCode: FieldCodeDefinition = {
      code: newCode.code.toUpperCase(),
      label: newCode.label,
      layer: newCode.layer,
      lineType: newCode.lineType ?? 'Continuous',
      colorIndex: newCode.colorIndex ?? 7,
      symbol: newCode.symbol ?? 'none',
      symbolSize: newCode.symbolSize ?? 0,
      closeable: newCode.closeable ?? false,
      category: newCode.category ?? 'infrastructure',
      connectMode: newCode.connectMode ?? 'sequential',
    }
    setLibraries(prev =>
      prev.map(l => {
        if (l.id !== activeLibrary!.id) return l
        const idx = l.codes.findIndex(c => c.code === editingCodeId)
        if (idx < 0) return l
        const nextCodes = [...l.codes]
        nextCodes[idx] = updatedCode
        return { ...l, codes: nextCodes, updatedAt: new Date().toISOString() }
      })
    )
    setEditingCodeId(null)
    setNewCode({})
    setShowNewCodeForm(false)
  }

  const handleDeleteCode = (codeId: string) => {
    if (!activeLibrary) return
    if (!window.confirm(`Delete code "${codeId}"?`)) return
    setLibraries(prev =>
      prev.map(l =>
        l.id === activeLibrary!.id
          ? {
              ...l,
              codes: l.codes.filter(c => c.code !== codeId),
              updatedAt: new Date().toISOString(),
            }
          : l
      )
    )
  }

  const handleCancelEdit = () => {
    setEditingCodeId(null)
    setNewCode({})
    setShowNewCodeForm(false)
  }

  // ── Import / Export ───────────────────────────────────────────────

  const handleExportLibrary = () => {
    if (!activeLibrary) return
    const data = JSON.stringify(
      {
        name: activeLibrary.name,
        description: activeLibrary.description,
        codes: activeLibrary.codes,
        exportedAt: new Date().toISOString(),
      },
      null,
      2
    )
    const blob = new Blob([data], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `metardu-field-codes-${activeLibrary.name.replace(/[^a-z0-9]+/gi, '-')}.json`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    setImportMessage({ text: 'Library exported successfully.', type: 'success' })
    setImportExportOpen(true)
  }

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = ev => {
      try {
        const text = ev.target?.result as string
        const parsed = JSON.parse(text)
        if (!parsed.codes || !Array.isArray(parsed.codes)) {
          setImportMessage({ text: 'Invalid library file: missing codes array.', type: 'error' })
          setImportExportOpen(true)
          return
        }
        const codes: FieldCodeDefinition[] = parsed.codes.map((c: unknown) => ({
          ...(c as FieldCodeDefinition),
          code: String(c && typeof c === 'object' && 'code' in c ? (c as { code?: unknown }).code : '').toUpperCase(),
          label: String(c && typeof c === 'object' && 'label' in c ? (c as { label?: unknown }).label : ''),
          layer: String(c && typeof c === 'object' && 'layer' in c ? (c as { layer?: unknown }).layer : ''),
          lineType:
            c && typeof c === 'object' && 'lineType' in c
              ? ((c as { lineType?: unknown }).lineType as FieldCodeDefinition['lineType'])
              : 'Continuous',
          colorIndex:
            c && typeof c === 'object' && 'colorIndex' in c
              ? Number((c as { colorIndex?: unknown }).colorIndex) || 7
              : 7,
          symbol:
            c && typeof c === 'object' && 'symbol' in c
              ? ((c as { symbol?: unknown }).symbol as FieldCodeDefinition['symbol'])
              : 'none',
          symbolSize:
            c && typeof c === 'object' && 'symbolSize' in c
              ? Number((c as { symbolSize?: unknown }).symbolSize) || 0
              : 0,
          closeable:
            c && typeof c === 'object' && 'closeable' in c
              ? Boolean((c as { closeable?: unknown }).closeable)
              : false,
          category:
            c && typeof c === 'object' && 'category' in c
              ? ((c as { category?: unknown }).category as FieldCodeDefinition['category'])
              : 'infrastructure',
          connectMode:
            c && typeof c === 'object' && 'connectMode' in c
              ? ((c as { connectMode?: unknown }).connectMode as FieldCodeDefinition['connectMode'])
              : 'sequential',
        }))
        const libName = parsed.name || file.name.replace(/\.json$/i, '')
        const lib: FieldCodeLibrary = {
          id: libraryIdFromName(libName),
          name: libName,
          description: parsed.description || '',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          codes,
        }
        setLibraries(prev => [...prev.filter(l => l.id !== lib.id), lib])
        setActiveLibraryId(lib.id)
        setImportMessage({ text: `Library "${lib.name}" imported with ${codes.length} codes.`, type: 'success' })
        setImportExportOpen(true)
        e.target.value = ''
      } catch {
        setImportMessage({ text: 'Failed to import library: invalid JSON.', type: 'error' })
        setImportExportOpen(true)
        e.target.value = ''
      }
    }
    reader.readAsText(file)
  }

  const handlePasteImportJson = () => {
    try {
      const parsed = JSON.parse(importJson)
      if (!parsed.codes || !Array.isArray(parsed.codes)) {
        setImportMessage({ text: 'Invalid JSON: missing codes array.', type: 'error' })
        return
      }
      const codes: FieldCodeDefinition[] = parsed.codes.map((c: unknown) => ({
        ...(c as FieldCodeDefinition),
        code: String(c && typeof c === 'object' && 'code' in c ? (c as { code?: unknown }).code : '').toUpperCase(),
        label: String(c && typeof c === 'object' && 'label' in c ? (c as { label?: unknown }).label : ''),
        layer: String(c && typeof c === 'object' && 'layer' in c ? (c as { layer?: unknown }).layer : ''),
        lineType:
          c && typeof c === 'object' && 'lineType' in c
            ? ((c as { lineType?: unknown }).lineType as FieldCodeDefinition['lineType'])
            : 'Continuous',
        colorIndex:
          c && typeof c === 'object' && 'colorIndex' in c
            ? Number((c as { colorIndex?: unknown }).colorIndex) || 7
            : 7,
        symbol:
          c && typeof c === 'object' && 'symbol' in c
            ? ((c as { symbol?: unknown }).symbol as FieldCodeDefinition['symbol'])
            : 'none',
        symbolSize:
          c && typeof c === 'object' && 'symbolSize' in c
            ? Number((c as { symbolSize?: unknown }).symbolSize) || 0
            : 0,
        closeable:
          c && typeof c === 'object' && 'closeable' in c
            ? Boolean((c as { closeable?: unknown }).closeable)
            : false,
          category:
            c && typeof c === 'object' && 'category' in c
              ? ((c as { category?: unknown }).category as FieldCodeDefinition['category'])
              : 'infrastructure',
          connectMode:
            c && typeof c === 'object' && 'connectMode' in c
              ? ((c as { connectMode?: unknown }).connectMode as FieldCodeDefinition['connectMode'])
              : 'sequential',
      }))
      const libName = parsed.name || 'Pasted Library'
      const lib: FieldCodeLibrary = {
        id: libraryIdFromName(libName),
        name: libName,
        description: parsed.description || '',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        codes,
      }
      setLibraries(prev => [...prev.filter(l => l.id !== lib.id), lib])
      setActiveLibraryId(lib.id)
      setImportJson('')
      setImportMessage({ text: `Library "${lib.name}" imported with ${codes.length} codes.`, type: 'success' })
      setImportExportOpen(true)
    } catch {
      setImportMessage({ text: 'Failed to import: invalid JSON.', type: 'error' })
    }
  }

  // ── Render helpers ────────────────────────────────────────────────

  const renderCodeRow = (code: FieldCodeDefinition) => {
    const isEditing = editingCodeId === code.code
    if (isEditing) {
      return (
        <TableRow key={code.code}>
          <TableCell>
            <Input value={newCode.code} onChange={e => setNewCode({ ...newCode, code: e.target.value })} />
          </TableCell>
          <TableCell>
            <Input value={newCode.label} onChange={e => setNewCode({ ...newCode, label: e.target.value })} />
          </TableCell>
          <TableCell>
            <Input value={newCode.layer} onChange={e => setNewCode({ ...newCode, layer: e.target.value })} />
          </TableCell>
          <TableCell>
            <Select
              value={code.lineType}
              onValueChange={(v) => {
                const updated: FieldCodeDefinition = { ...code, lineType: v as FieldCodeDefinition['lineType'] }
                setLibraries(prev =>
                  prev.map(l =>
                    l.id === activeLibrary!.id
                      ? {
                          ...l,
                          codes: l.codes.map(c =>
                            c.code === code.code ? updated : c
                          ),
                          updatedAt: new Date().toISOString(),
                        }
                      : l
                  )
                )
              }}
            >
              <SelectTrigger>
                <SelectValue>{code.lineType}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {LINE_TYPE_OPTIONS.map(t => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </TableCell>
          <TableCell className="font-mono text-xs">{code.colorIndex ?? 7}</TableCell>
          <TableCell>
            <Select
              value={code.symbol}
              onValueChange={(v) => {
                const updated: FieldCodeDefinition = { ...code, symbol: v as FieldCodeDefinition['symbol'] }
                setLibraries(prev =>
                  prev.map(l =>
                    l.id === activeLibrary!.id
                      ? {
                          ...l,
                          codes: l.codes.map(c =>
                            c.code === code.code ? updated : c
                          ),
                          updatedAt: new Date().toISOString(),
                        }
                      : l
                  )
                )
              }}
            >
              <SelectTrigger>
                <SelectValue>{code.symbol}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {SYMBOL_OPTIONS.map(s => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </TableCell>
          <TableCell className="text-center">
            <input
              type="checkbox"
              checked={newCode.closeable ?? false}
              onChange={e => setNewCode({ ...newCode, closeable: e.target.checked })}
            />
          </TableCell>
          <TableCell className="font-mono text-xs">{newCode.category}</TableCell>
          <TableCell className="font-mono text-xs">{newCode.connectMode}</TableCell>
          <TableCell className="flex gap-1">
            <Button
              size="sm"
              onClick={handleSaveCode}
              className="bg-[var(--survey)] text-[var(--shadcn-primary-foreground)] hover:bg-[var(--survey-subtle)]"
            >
              <Copy className="w-3 h-3 mr-1" />
              Save
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={handleCancelEdit}
              className="text-xs"
            >
              Cancel
            </Button>
          </TableCell>
        </TableRow>
      )
    }

    return (
      <TableRow key={code.code}>
        <TableCell className="font-mono text-xs font-semibold">{code.code}</TableCell>
        <TableCell className="text-xs">{code.label}</TableCell>
        <TableCell className="font-mono text-xs">{code.layer}</TableCell>
        <TableCell className="text-xs">{code.lineType}</TableCell>
        <TableCell className="font-mono text-xs">{code.colorIndex}</TableCell>
        <TableCell className="text-xs">{code.symbol}</TableCell>
        <TableCell className="text-center">
          <input type="checkbox" checked={code.closeable} readOnly />
        </TableCell>
        <TableCell className="font-mono text-xs">{code.category}</TableCell>
        <TableCell className="font-mono text-xs">{code.connectMode}</TableCell>
        <TableCell className="flex gap-1">
          <Button size="sm" onClick={() => handleEditCode(code.code)} className="text-xs">
            <Edit2 className="w-3 h-3" />
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => handleDeleteCode(code.code)}
            className="text-xs"
          >
            <Trash2 className="w-3 h-3" />
          </Button>
        </TableCell>
      </TableRow>
    )
  }

  return (
    <div className="space-y-6">
      <Toaster />

      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold text-[var(--text-primary)]">Field-Code Library Manager</h2>
          <p className="text-sm text-[var(--text-muted)]">
            Create, import, export, and reuse field-code libraries. Codes determine how
            field observations are converted into CAD linework.
          </p>
        </div>
        <div className="flex gap-2">
          <Button onClick={handleCreateLibrary} size="sm">
            <Plus className="w-3 h-3 mr-1" />
            New Library
          </Button>
          <Button onClick={() => setImportExportOpen(!importExportOpen)} size="sm" variant="outline">
            {importExportOpen ? 'Close' : 'Import / Export'}
          </Button>
        </div>
      </div>

      {/* Library selector */}
      <div className="flex items-center gap-4">
        <Label htmlFor="library-select" className="text-xs font-medium text-[var(--text-muted)]">
          Active Library
        </Label>
        <Select value={activeLibraryId ?? ''} onValueChange={id => setActiveLibraryId(id || null)}>
          <SelectTrigger className="w-64">
            <SelectValue>{activeLibrary?.name ?? 'None'}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {libraries.map(lib => (
              <SelectItem key={lib.id} value={lib.id}>
                {lib.name} ({lib.codes.length} codes)
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {activeLibrary && (
          <Button
            size="sm"
            variant="destructive"
            onClick={() => handleDeleteLibrary(activeLibrary.id)}
            disabled={activeLibrary.id === libraryIdFromName(DEFAULT_LIBRARY_NAME)}
          >
            <Trash2 className="w-3 h-3 mr-1" />
            Delete Library
          </Button>
        )}
      </div>

      {/* Active library codes table */}
      <Card>
        <div className="card-body p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableCell className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">Code</TableCell>
                <TableCell className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">Label</TableCell>
                <TableCell className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">Layer</TableCell>
                <TableCell className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] text-center">Linetype</TableCell>
                <TableCell className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] text-center">Colour</TableCell>
                <TableCell className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] text-center">Symbol</TableCell>
                <TableCell className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] text-center">Closed</TableCell>
                <TableCell className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] text-center">Category</TableCell>
                <TableCell className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] text-center">Connect</TableCell>
                <TableCell className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] text-right">Actions</TableCell>
              </TableRow>
            </TableHeader>
            <TableBody>
              {activeLibrary?.codes.map(renderCodeRow)}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* Add new code form */}
      {showNewCodeForm && (
        <Card>
          <div className="card-body p-4">
            <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-3">Add New Code</h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Code</Label>
                <Input
                  value={newCode.code}
                  onChange={e => setNewCode({ ...newCode, code: e.target.value.toUpperCase() })}
                  placeholder="e.g. BLD"
                />
              </div>
              <div className="space-y-2">
                <Label>Label</Label>
                <Input
                  value={newCode.label}
                  onChange={e => setNewCode({ ...newCode, label: e.target.value })}
                  placeholder="e.g. Building"
                />
              </div>
              <div className="space-y-2">
                <Label>Layer</Label>
                <Input
                  value={newCode.layer}
                  onChange={e => setNewCode({ ...newCode, layer: e.target.value })}
                  placeholder="e.g. BUILDINGS"
                />
              </div>
              <div className="space-y-2">
                <Label>Linetype</Label>
                <Select
                  value={newCode.lineType}
                  onValueChange={(v) => setNewCode({ ...newCode, lineType: v as FieldCodeDefinition['lineType'] })}
                >
                  <SelectTrigger>
                    <SelectValue>{newCode.lineType}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {LINE_TYPE_OPTIONS.map(t => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Colour Index</Label>
                <Input
                  type="number"
                  value={newCode.colorIndex ?? ''}
                  onChange={e => setNewCode({ ...newCode, colorIndex: Number(e.target.value) || 7 })}
                  placeholder="7"
                />
              </div>
              <div className="space-y-2">
                <Label>Symbol</Label>
                <Select value={newCode.symbol} onValueChange={(v) => setNewCode({ ...newCode, symbol: v as FieldCodeDefinition['symbol'] })}>
                  <SelectTrigger>
                    <SelectValue>{newCode.symbol}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {SYMBOL_OPTIONS.map(s => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Symbol Size (m)</Label>
                <Input
                  type="number"
                  value={newCode.symbolSize ?? ''}
                  onChange={e => setNewCode({ ...newCode, symbolSize: Number(e.target.value) || 0 })}
                  placeholder="0"
                />
              </div>
              <div className="space-y-2">
                <Label>Closeable</Label>
                <input
                  type="checkbox"
                  checked={newCode.closeable ?? false}
                  onChange={e => setNewCode({ ...newCode, closeable: e.target.checked })}
                />
              </div>
              <div className="space-y-2">
                <Label>Category</Label>
                <Select value={newCode.category} onValueChange={(v) => setNewCode({ ...newCode, category: v as FieldCodeDefinition['category'] })}>
                  <SelectTrigger>
                    <SelectValue>{newCode.category}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {DEFAULT_CATEGORY_OPTIONS.map(c => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Connect Mode</Label>
                <Select value={newCode.connectMode} onValueChange={(v) => setNewCode({ ...newCode, connectMode: v as FieldCodeDefinition['connectMode'] })}>
                  <SelectTrigger>
                    <SelectValue>{newCode.connectMode}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="sequential">Sequential</SelectItem>
                    <SelectItem value="none">None (isolated)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-2">
                <div className="flex gap-2">
                  <Button size="sm" onClick={handleSaveCode} className="bg-[var(--survey)] text-[var(--shadcn-primary-foreground)]">
                    Save Code
                  </Button>
                  <Button size="sm" variant="outline" onClick={handleCancelEdit}>
                    Cancel
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* Import / Export dialog */}
      {importExportOpen && (
        <>
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setImportExportOpen(false)}></div>
          <div className="relative z-10 bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg p-6 max-w-lg w-full mx-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-[var(--text-primary)]">Import / Export Library</h3>
              <Button size="sm" onClick={() => setImportExportOpen(false)}>
                <X className="w-4 h-4" />
              </Button>
            </div>

            <div className="space-y-4">
              <div className="flex gap-2">
                <Button size="sm" onClick={handleExportLibrary} disabled={!activeLibrary}>
                  <Download className="w-3 h-3 mr-1" />
                  Export Active Library
                </Button>
                <Button size="sm" variant="outline" onClick={() => fileInputRef.current?.click()}>
                  <Upload className="w-3 h-3 mr-1" />
                  Import from File
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json"
                  className="hidden"
                  onChange={handleImportJson}
                />
              </div>
              <div>
                <Label>Paste JSON</Label>
                <textarea
                  value={importJson}
                  onChange={e => setImportJson(e.target.value)}
                  placeholder="Paste library JSON here..."
                  className="w-full h-24 font-mono text-xs border border-[var(--border-color)] rounded p-2"
                />
              </div>
              <Button size="sm" onClick={handlePasteImportJson} disabled={!importJson.trim()}>
                Import Pasted JSON
              </Button>
            </div>

            {importMessage.text && (
              <div className={`mt-3 p-3 rounded text-sm ${importMessage.type === 'error' ? 'bg-red-900/20 text-red-400 border border-red-900/40' : importMessage.type === 'success' ? 'bg-green-900/20 text-green-400 border border-green-900/40' : 'bg-blue-900/20 text-blue-400 border border-blue-900/40'}`}>
                {importMessage.text}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
