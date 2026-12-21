'use client'

import { useState } from 'react'
import { PageHeader } from '@/components/shared/PageHeader'
import { FieldCodeLibraryManager } from '@/components/cadastral/FieldCodeLibraryManager'
import { ColumnMappingImport } from '@/components/cadastral/ColumnMappingImport'
import { KENYA_FIELD_CODE_TABLE, type FieldCodeDefinition } from '@/lib/engine/fieldToFinish'

export default function FieldToFinishPage() {
  const [codeTable, setCodeTable] = useState<FieldCodeDefinition[]>(KENYA_FIELD_CODE_TABLE)
  const [libraryName, setLibraryName] = useState('Kenya Cadastral (Default)')

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-6 md:py-10">
      <PageHeader
        title="Field-to-Finish Import"
        subtitle="Manage company field-code libraries, import coded CSV/TXT field observations with flexible column mapping, preview generated linework, review uncertain connections, and export DXF."
        reference="§6 field-to-finish · source records preserved · uncertain connections flagged for review"
        badge="BETA"
      />
      <div className="mt-8 space-y-8">
        <FieldCodeLibraryManager
          onLibraryChange={(library) => {
            setCodeTable(library.codes)
            setLibraryName(library.name)
          }}
          onCodesChange={setCodeTable}
        />
        <ColumnMappingImport codeTable={codeTable} libraryName={libraryName} />
      </div>
    </div>
  )
}
