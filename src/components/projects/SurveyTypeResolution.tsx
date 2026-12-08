import Link from 'next/link'
import { Compass } from 'lucide-react'

interface SurveyTypeResolutionGateProps {
  projectId: string
  raw: string | null | undefined
  reason: 'empty' | 'unknown'
}

/**
 * The one shared gate for projects whose stored survey type cannot be
 * interpreted. It never invents a type and always leaves project settings
 * reachable so the metadata can be corrected.
 */
export function SurveyTypeResolutionGate({ projectId, raw, reason }: SurveyTypeResolutionGateProps) {
  return (
    <div
      role="status"
      className="mx-auto w-full max-w-2xl rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-5 text-[var(--text-secondary)]"
    >
      <div className="flex items-start gap-3">
        <Compass className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">Survey type needs attention</h2>
          <p className="mt-1 text-sm">
            {reason === 'empty'
              ? 'No survey type is recorded for this project, so METARDU cannot interpret its workflow.'
              : 'The survey type could not be interpreted.'}
            {reason === 'unknown' && raw && (
              <>
                {' '}
                Stored value: <span className="font-mono text-[var(--text-primary)]">{raw}</span>.
              </>
            )}{' '}
            Choose a supported survey type in project settings to continue.
          </p>
          <Link
            href={`/project/${encodeURIComponent(projectId)}/settings`}
            className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-4 text-sm font-semibold text-[var(--accent)] transition-colors hover:border-[var(--accent)]"
          >
            Open project settings
          </Link>
        </div>
      </div>
    </div>
  )
}
