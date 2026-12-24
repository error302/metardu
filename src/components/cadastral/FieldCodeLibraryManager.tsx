'use client'

/**
 * Field-code Library Manager — Phase 3 Field-to-Finish
 *
 * Allows surveyors to create, import, export, and reuse field-code libraries.
 * Codes are stored in localStorage per library. The default Kenya cadastral
 * code table (KENYA_FIELD_CODE_TABLE) is seeded on first use and can be edited
 * or replaced like any other saved library.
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

import { useEffect, useMemo, useRef, useState } from 'react'
import { useTr } from '@/lib/i18n/client'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/components/ui/table'
import { Toaster } from '@/components/ui/sonner'
import { Plus, Upload, Download, Edit2, Trash2, Copy, X } from 'lucide-react'
import { FieldCodeDefinition, KENYA_FIELD_CODE_TABLE } from '@/lib/engine/fieldToFinish'

const LIBRARY_STORAGE_KEY = 'metardu_field_code_libraries'
const ACTIVE_LIBRARY_KEY = 'metardu_active_field_code_library'

const DEFAULT_LIBRARY_NAME = 'Kenya Cadastral (Default)'

function displayLibraryName(name: string, translate: (key: string) => string): string {
  return name === DEFAULT_LIBRARY_NAME ? translate('fieldFinish.defaultLibraryName') : name
}
const DEFAULT_NEW_CODE: Partial<FieldCodeDefinition> = {
  lineType: 'Continuous',
  colorIndex: 7,
  symbol: 'none',
  symbolSize: 0,
  closeable: false,
  category: 'infrastructure',
  connectMode: 'sequential',
}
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

/** Read an unknown value as a plain object. */
function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

/** Parse an imported library payload, returning null when codes are missing. */
function parseLibraryPayload(raw: unknown): { name?: string; description?: string; codes: FieldCodeDefinition[] } | null {
  const obj = asRecord(raw)
  if (!obj || !Array.isArray(obj.codes)) return null
  const codes: FieldCodeDefinition[] = obj.codes.map(entry => {
    const rec = asRecord(entry) ?? {}
    return {
      code: String(rec.code ?? '').toUpperCase(),
      label: String(rec.label ?? ''),
      layer: String(rec.layer ?? ''),
      lineType: (typeof rec.lineType === 'string' ? rec.lineType : 'Continuous') as FieldCodeDefinition['lineType'],
      colorIndex: Number(rec.colorIndex) || 7,
      symbol: (typeof rec.symbol === 'string' ? rec.symbol : 'none') as FieldCodeDefinition['symbol'],
      symbolSize: Number(rec.symbolSize) || 0,
      closeable: Boolean(rec.closeable),
      category: (typeof rec.category === 'string' ? rec.category : 'infrastructure') as FieldCodeDefinition['category'],
      connectMode: (typeof rec.connectMode === 'string' ? rec.connectMode : 'sequential') as FieldCodeDefinition['connectMode'],
    }
  })
  return {
    name: typeof obj.name === 'string' ? obj.name : undefined,
    description: typeof obj.description === 'string' ? obj.description : undefined,
    codes,
  }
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
  const tr = useTr()
  const [libraries, setLibraries] = useState<FieldCodeLibrary[]>([])
  const [activeLibraryId, setActiveLibraryId] = useState<string | null>(null)
  const [editingCodeId, setEditingCodeId] = useState<string | null>(null)
  const [newCode, setNewCode] = useState<Partial<FieldCodeDefinition>>(DEFAULT_NEW_CODE)
  const [showNewCodeForm, setShowNewCodeForm] = useState(false)
  const [importExportOpen, setImportExportOpen] = useState(false)
  const [importJson, setImportJson] = useState('')
  const [importMessage, setImportMessage] = useState({ text: '', type: 'info' as 'info' | 'success' | 'error' })
  const fileInputRef = useRef<HTMLInputElement>(null)

  // ── Load libraries from localStorage ──────────────────────────────
  useEffect(() => {
    const defaultLibrary: FieldCodeLibrary = {
      id: libraryIdFromName(DEFAULT_LIBRARY_NAME),
      name: DEFAULT_LIBRARY_NAME,
      description: 'Default Kenya cadastral field-code table',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      codes: KENYA_FIELD_CODE_TABLE.map(c => ({ ...c })),
    }
    let loaded: FieldCodeLibrary[] = []
    try {
      const stored = localStorage.getItem(LIBRARY_STORAGE_KEY)
      if (stored) {
        const parsed = JSON.parse(stored) as FieldCodeLibrary[]
        if (Array.isArray(parsed) && parsed.length > 0) loaded = parsed
      }
    } catch {
      // Ignore storage errors and seed the default library.
    }
    const nextLibraries = loaded.length > 0 ? loaded : [defaultLibrary]
    setLibraries(nextLibraries)
    setActiveLibraryId(
      initialLibraryId && nextLibraries.some(l => l.id === initialLibraryId)
        ? initialLibraryId
        : nextLibraries[0].id
    )
  }, [initialLibraryId])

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

  const onLibraryChangeRef = useRef(onLibraryChange)
  const onCodesChangeRef = useRef(onCodesChange)
  useEffect(() => {
    onLibraryChangeRef.current = onLibraryChange
    onCodesChangeRef.current = onCodesChange
  }, [onLibraryChange, onCodesChange])

  useEffect(() => {
    if (activeLibrary) {
      try {
        localStorage.setItem(ACTIVE_LIBRARY_KEY, activeLibrary.id)
      } catch {
        // Ignore
      }
      onLibraryChangeRef.current?.(activeLibrary)
      onCodesChangeRef.current?.(activeLibrary.codes)
    }
  }, [activeLibrary])

  // ── Actions ───────────────────────────────────────────────────────

  const handleCreateLibrary = () => {
    const name = window.prompt(tr('fieldFinish.libraryNamePrompt'), tr('fieldFinish.myLibraryDefault'))
    if (!name) return
    const id = libraryIdFromName(name)
    if (libraries.some(l => l.id === id)) {
      setImportMessage({ text: tr('fieldFinish.libraryExists'), type: 'error' })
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
    if (!window.confirm(tr('fieldFinish.deleteLibraryConfirm'))) return
    setLibraries(prev => {
      const next = prev.filter(l => l.id !== id)
      if (next.length === 0) {
        // Re-seed default
        const defaultLibrary: FieldCodeLibrary = {
          id: libraryIdFromName(DEFAULT_LIBRARY_NAME),
          name: DEFAULT_LIBRARY_NAME,
          description: 'Default Kenya cadastral field-code table',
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
    const codeValue = newCode.code?.trim().toUpperCase() ?? ''
    const label = newCode.label?.trim() ?? ''
    const layer = newCode.layer?.trim() ?? ''
    if (!codeValue || !label || !layer) {
      setImportMessage({ text: tr('fieldFinish.codeFieldsRequired'), type: 'error' })
      setImportExportOpen(true)
      return
    }
    if (activeLibrary.codes.some(c => c.code.toUpperCase() === codeValue)) {
      setImportMessage({ text: tr('fieldFinish.codeExists', { code: codeValue }), type: 'error' })
      setImportExportOpen(true)
      return
    }
    const code: FieldCodeDefinition = {
      code: codeValue,
      label,
      layer,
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
        l.id === activeLibrary.id
          ? { ...l, codes: [...l.codes, code], updatedAt: new Date().toISOString() }
          : l
      )
    )
    setNewCode(DEFAULT_NEW_CODE)
    setShowNewCodeForm(false)
  }

  const handleEditCode = (codeId: string) => {
    if (!activeLibrary) return
    const code = activeLibrary.codes.find(c => c.code === codeId)
    if (!code) return
    setEditingCodeId(codeId)
    setNewCode({ ...code })
    setShowNewCodeForm(false)
    setImportExportOpen(false)
  }

  const handleSaveCode = () => {
    if (!activeLibrary || !editingCodeId) return
    const codeValue = newCode.code?.trim().toUpperCase() ?? ''
    const label = newCode.label?.trim() ?? ''
    const layer = newCode.layer?.trim() ?? ''
    if (!codeValue || !label || !layer) {
      setImportMessage({ text: tr('fieldFinish.codeFieldsRequired'), type: 'error' })
      setImportExportOpen(true)
      return
    }
    const updatedCode: FieldCodeDefinition = {
      code: codeValue,
      label,
      layer,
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
        if (l.id !== activeLibrary.id) return l
        const idx = l.codes.findIndex(c => c.code === editingCodeId)
        if (idx < 0) return l
        const nextCodes = [...l.codes]
        nextCodes[idx] = updatedCode
        return { ...l, codes: nextCodes, updatedAt: new Date().toISOString() }
      })
    )
    setEditingCodeId(null)
    setNewCode(DEFAULT_NEW_CODE)
    setShowNewCodeForm(false)
  }

  const handleDeleteCode = (codeId: string) => {
    if (!activeLibrary) return
    if (!window.confirm(tr('fieldFinish.deleteCodeConfirm', { code: codeId }))) return
    setLibraries(prev =>
      prev.map(l =>
        l.id === activeLibrary?.id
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
    setNewCode(DEFAULT_NEW_CODE)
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
    setImportMessage({ text: tr('fieldFinish.libraryExported'), type: 'success' })
    setImportExportOpen(true)
  }

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = ev => {
      try {
        const text = typeof ev.target?.result === 'string' ? ev.target.result : ''
        const imported = parseLibraryPayload(JSON.parse(text) as unknown)
        if (!imported) {
          setImportMessage({ text: tr('fieldFinish.invalidLibraryFile'), type: 'error' })
          setImportExportOpen(true)
          e.target.value = ''
          return
        }
        const libName = imported.name || file.name.replace(/\.json$/i, '')
        const lib: FieldCodeLibrary = {
          id: libraryIdFromName(libName),
          name: libName,
          description: imported.description || '',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          codes: imported.codes,
        }
        setLibraries(prev => [...prev.filter(l => l.id !== lib.id), lib])
        setActiveLibraryId(lib.id)
        setImportMessage({ text: tr('fieldFinish.libraryImported', { name: lib.name, count: imported.codes.length }), type: 'success' })
        setImportExportOpen(true)
        e.target.value = ''
      } catch {
        setImportMessage({ text: tr('fieldFinish.failedImportInvalidJson'), type: 'error' })
        setImportExportOpen(true)
        e.target.value = ''
      }
    }
    reader.readAsText(file)
  }

  const handlePasteImportJson = () => {
    try {
      const imported = parseLibraryPayload(JSON.parse(importJson) as unknown)
      if (!imported) {
        setImportMessage({ text: tr('fieldFinish.invalidJsonMissingCodes'), type: 'error' })
        return
      }
      const libName = imported.name || tr('fieldFinish.pastedLibrary')
      const lib: FieldCodeLibrary = {
        id: libraryIdFromName(libName),
        name: libName,
        description: imported.description || '',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        codes: imported.codes,
      }
      setLibraries(prev => [...prev.filter(l => l.id !== lib.id), lib])
      setActiveLibraryId(lib.id)
      setImportJson('')
      setImportMessage({ text: tr('fieldFinish.libraryImported', { name: lib.name, count: imported.codes.length }), type: 'success' })
      setImportExportOpen(true)
    } catch {
      setImportMessage({ text: tr('fieldFinish.failedImportShort'), type: 'error' })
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
                    l.id === activeLibrary?.id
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
                    l.id === activeLibrary?.id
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
              {tr('common.save')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={handleCancelEdit}
              className="text-xs"
            >
              {tr('common.cancel')}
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

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-[var(--text-primary)]">{tr('fieldFinish.libraryManager')}</h2>
          <p className="text-sm text-[var(--text-muted)]">
            {tr('fieldFinish.libraryDescription')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={handleCreateLibrary} size="sm">
            <Plus className="w-3 h-3 mr-1" />
            {tr('fieldFinish.newLibrary')}
          </Button>
          <Button
            onClick={() => {
              setEditingCodeId(null)
              setNewCode(DEFAULT_NEW_CODE)
              setShowNewCodeForm(true)
            }}
            size="sm"
            variant="outline"
          >
            <Plus className="w-3 h-3 mr-1" />
            {tr('fieldFinish.newCode')}
          </Button>
          <Button onClick={() => setImportExportOpen(!importExportOpen)} size="sm" variant="outline">
            {importExportOpen ? tr('common.close') : tr('fieldFinish.importExport')}
          </Button>
        </div>
      </div>

      {/* Library selector */}
      <div className="flex flex-wrap items-center gap-3">
        <Label htmlFor="library-select" className="text-xs font-medium text-[var(--text-muted)]">
          {tr('fieldFinish.activeLibrary')}
        </Label>
        <Select value={activeLibraryId ?? ''} onValueChange={id => setActiveLibraryId(id || null)}>
          <SelectTrigger className="w-full sm:w-64">
            <SelectValue>{activeLibrary ? displayLibraryName(activeLibrary.name, tr) : tr('fieldFinish.noLibrarySelected')}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {libraries.map(lib => (
              <SelectItem key={lib.id} value={lib.id}>
                {tr('fieldFinish.libraryWithCodes', { name: displayLibraryName(lib.name, tr), count: lib.codes.length })}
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
            {tr('fieldFinish.deleteLibrary')}
          </Button>
        )}
      </div>

      {/* Active library codes table */}
      <Card>
        <div className="card-body p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableCell className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">{tr('fieldFinish.code')}</TableCell>
                <TableCell className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">{tr('fieldFinish.label')}</TableCell>
                <TableCell className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">{tr('fieldFinish.layer')}</TableCell>
                <TableCell className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] text-center">{tr('fieldFinish.linetype')}</TableCell>
                <TableCell className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] text-center">{tr('fieldFinish.colour')}</TableCell>
                <TableCell className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] text-center">{tr('fieldFinish.symbol')}</TableCell>
                <TableCell className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] text-center">{tr('fieldFinish.closed')}</TableCell>
                <TableCell className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] text-center">{tr('fieldFinish.category')}</TableCell>
                <TableCell className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] text-center">{tr('fieldFinish.connect')}</TableCell>
                <TableCell className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] text-right">{tr('fieldFinish.actions')}</TableCell>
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
            <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-3">{tr('fieldFinish.addNewCode')}</h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>{tr('fieldFinish.code')}</Label>
                <Input
                  value={newCode.code}
                  onChange={e => setNewCode({ ...newCode, code: e.target.value.toUpperCase() })}
                  placeholder={tr('fieldFinish.placeholderCode')}
                />
              </div>
              <div className="space-y-2">
                <Label>{tr('fieldFinish.label')}</Label>
                <Input
                  value={newCode.label}
                  onChange={e => setNewCode({ ...newCode, label: e.target.value })}
                  placeholder={tr('fieldFinish.placeholderLabel')}
                />
              </div>
              <div className="space-y-2">
                <Label>{tr('fieldFinish.layer')}</Label>
                <Input
                  value={newCode.layer}
                  onChange={e => setNewCode({ ...newCode, layer: e.target.value })}
                  placeholder={tr('fieldFinish.placeholderLayer')}
                />
              </div>
              <div className="space-y-2">
                <Label>{tr('fieldFinish.linetype')}</Label>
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
                <Label>{tr('fieldFinish.colourIndex')}</Label>
                <Input
                  type="number"
                  value={newCode.colorIndex ?? ''}
                  onChange={e => setNewCode({ ...newCode, colorIndex: Number(e.target.value) || 7 })}
                  placeholder="7"
                />
              </div>
              <div className="space-y-2">
                <Label>{tr('fieldFinish.symbol')}</Label>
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
                <Label>{tr('fieldFinish.symbolSize')}</Label>
                <Input
                  type="number"
                  value={newCode.symbolSize ?? ''}
                  onChange={e => setNewCode({ ...newCode, symbolSize: Number(e.target.value) || 0 })}
                  placeholder="0"
                />
              </div>
              <div className="space-y-2">
                <Label>{tr('fieldFinish.closeable')}</Label>
                <input
                  type="checkbox"
                  checked={newCode.closeable ?? false}
                  onChange={e => setNewCode({ ...newCode, closeable: e.target.checked })}
                />
              </div>
              <div className="space-y-2">
                <Label>{tr('fieldFinish.category')}</Label>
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
                <Label>{tr('fieldFinish.connectModeLabel')}</Label>
                <Select value={newCode.connectMode} onValueChange={(v) => setNewCode({ ...newCode, connectMode: v as FieldCodeDefinition['connectMode'] })}>
                  <SelectTrigger>
                    <SelectValue>{newCode.connectMode}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="sequential">{tr('fieldFinish.sequential')}</SelectItem>
                    <SelectItem value="none">{tr('fieldFinish.noneIsolated')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-2">
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={handleAddCode} className="bg-[var(--survey)] text-[var(--shadcn-primary-foreground)]">
                    {tr('fieldFinish.addCode')}
                  </Button>
                  <Button size="sm" variant="outline" onClick={handleCancelEdit}>
                    {tr('common.cancel')}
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
              <h3 className="text-lg font-semibold text-[var(--text-primary)]">{tr('fieldFinish.importExportLibrary')}</h3>
              <Button size="sm" onClick={() => setImportExportOpen(false)}>
                <X className="w-4 h-4" />
              </Button>
            </div>

            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={handleExportLibrary} disabled={!activeLibrary}>
                  <Download className="w-3 h-3 mr-1" />
                  {tr('fieldFinish.exportActiveLibrary')}
                </Button>
                <Button size="sm" variant="outline" onClick={() => fileInputRef.current?.click()}>
                  <Upload className="w-3 h-3 mr-1" />
                  {tr('fieldFinish.importFromFile')}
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
                <Label>{tr('fieldFinish.pasteJson')}</Label>
                <textarea
                  value={importJson}
                  onChange={e => setImportJson(e.target.value)}
                  placeholder={tr('fieldFinish.pasteJsonPlaceholder')}
                  className="w-full h-24 font-mono text-xs border border-[var(--border-color)] rounded p-2"
                />
              </div>
              <Button size="sm" onClick={handlePasteImportJson} disabled={!importJson.trim()}>
                {tr('fieldFinish.importPastedJson')}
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
