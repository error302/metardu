'use client'

import { useState } from 'react'
import { PageHeader } from '@/components/shared/PageHeader'
import { FieldCodeLibraryManager } from '@/components/cadastral/FieldCodeLibraryManager'
import { ColumnMappingImport } from '@/components/cadastral/ColumnMappingImport'
import { KENYA_FIELD_CODE_TABLE, type FieldCodeDefinition } from '@/lib/engine/fieldToFinish'
import { useTr } from '@/lib/i18n/client'

export default function FieldToFinishPage() {
  const tr = useTr()
  const [codeTable, setCodeTable] = useState<FieldCodeDefinition[]>(KENYA_FIELD_CODE_TABLE)
  const [libraryName, setLibraryName] = useState(tr('fieldFinish.defaultLibraryName'))

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-6 md:py-10">
      <PageHeader
        title={tr('fieldFinish.title')}
        subtitle={tr('fieldFinish.subtitle')}
        reference={tr('fieldFinish.reference')}
        badge="BETA"
      />
      <div className="mt-8 space-y-8">
        <details className="rounded-lg border border-[var(--border-color)] p-4">
          <summary className="cursor-pointer font-semibold text-[var(--text-primary)]">{tr('fieldFinish.manage')} · {libraryName}</summary>
          <div className="mt-4">
            <FieldCodeLibraryManager
              onLibraryChange={(library) => {
                setCodeTable(library.codes)
                setLibraryName(
                  library.name === 'Kenya Cadastral (Default)'
                    ? tr('fieldFinish.defaultLibraryName')
                    : library.name
                )
              }}
              onCodesChange={setCodeTable}
            />
          </div>
        </details>
        <ColumnMappingImport codeTable={codeTable} libraryName={libraryName} />
      </div>
    </div>
  )
}
