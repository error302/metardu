import type { PlanStepDraft, ProjectContext, ProviderProposal } from './types'

export interface DeterministicPlannerInput {
  request: string
  project: ProjectContext | null
}

interface CoordinatePoint {
  easting: number
  northing: number
}

function extractDeedText(request: string): string {
  const colon = request.indexOf(':')
  if (colon > 0 && colon < 80) {
    const prefix = request.slice(0, colon)
    if (/\b(deed|title|indenture|conveyance|mutation|interpret|read|extract)\b/i.test(prefix)) {
      return request.slice(colon + 1).trim()
    }
  }
  return request.trim()
}

function extractCoordinates(text: string): CoordinatePoint[] {
  const points: CoordinatePoint[] = []
  const pairRe = /(-?\d{1,9}(?:\.\d+)?)\s*,\s*(-?\d{1,9}(?:\.\d+)?)/g
  for (const match of text.matchAll(pairRe)) {
    const easting = Number(match[1])
    const northing = Number(match[2])
    if (Number.isFinite(easting) && Number.isFinite(northing)) {
      points.push({ easting, northing })
    }
  }
  return points
}

function extractReportDraft(request: string): PlanStepDraft | null {
  const titleMatch = request.match(/\btitle\s*[:=]\s*([^\n;]+)/i)
  const contentMatch = request.match(/\bcontent\s*[:=]\s*([\s\S]+)$/i)
  const title = (titleMatch?.[1] ?? '').trim()
  let content = (contentMatch?.[1] ?? '').trim()

  if (!content) {
    const cleaned = request
      .replace(/\b(create|save|make|prepare|draft)\b/gi, ' ')
      .replace(/\breport(\s+draft)?\b/gi, ' ')
      .replace(/\btitle\s*[:=]\s*[^\n;]+/i, ' ')
      .replace(/^[\s:,-]+/, '')
      .trim()
    content = cleaned
  }

  if (!title || title.length < 3) {
    const fallback = content.length >= 12 ? `Draft note: ${content.slice(0, 70)}` : ''
    if (!fallback) return null
    return { toolId: 'project.reportDraft', arguments: { title: fallback, content } }
  }
  if (content.length < 10) return null
  return { toolId: 'project.reportDraft', arguments: { title, content } }
}

/**
 * Deterministic intent-to-operation planner.
 * It only creates plans from explicit request wording and explicit values.
 * It never invents coordinates, deed text, project data or report content.
 */
export function buildDeterministicProposal(input: DeterministicPlannerInput): ProviderProposal {
  const request = input.request.trim()
  const steps: PlanStepDraft[] = []
  const notes: string[] = []

  if (input.project) {
    steps.push({ toolId: 'project.summary', arguments: {} })
  }

  const deedTriggers =
    /\b(deed|title deed|indenture|conveyance|mutation form|metes and bounds|parcel description|interpret (this |the )?deed|extract.*deed)\b/i.test(
      request,
    ) ||
    (/[NS]\s*\d{1,3}\s*[°º]?[^A-Za-z0-9]{0,8}\d{0,2}[^A-Za-z0-9]{0,4}\d{0,2}[^A-Za-z0-9]{0,4}[EW]\b/i.test(
      request,
    ) &&
      /\d+(?:\.\d+)?\s*(?:m\b|metres?\b|meters?\b)/i.test(request))

  if (deedTriggers) {
    const deedText = extractDeedText(request)
    if (deedText.length >= 20) {
      steps.push({ toolId: 'deed.interpret', arguments: { text: deedText } })
    } else {
      notes.push('A deed interpretation was requested, but the supplied deed text is shorter than 20 characters.')
    }
  }

  const reportDraftRequested =
    /\b(report draft|draft report|save (a )?report|create (a )?report|save.*draft|create.*draft)\b/i.test(request)
  if (reportDraftRequested) {
    if (!input.project) {
      notes.push('Select a project before requesting a report draft. The write step was not planned.')
    } else {
      const draft = extractReportDraft(request)
      if (draft) {
        steps.push(draft)
      } else {
        notes.push('A report draft was requested, but no title and content of at least 10 characters could be extracted.')
      }
    }
  }

  const points = extractCoordinates(request)
  const settingOutRequested = /\b(setting[\s-]?out|stake[\s-]?out|stakeout|peg out|set out|mark out)\b/i.test(request)
  const areaRequested = /\b(area|hectares?|acreage|polygon)\b/i.test(request)
  const inverseRequested = /\b(distance|bearing|inverse|azimuth|direction)\b/i.test(request)

  if (settingOutRequested) {
    if (points.length >= 2) {
      steps.push({
        toolId: 'survey.settingOut',
        arguments: {
          setup: points[0],
          targets: points.slice(1).map((point, index) => ({ pointId: `P${index + 1}`, ...point })),
        },
      })
    } else {
      notes.push('Setting out needs coordinate pairs: first the setup station, then at least one target point.')
    }
  } else if (areaRequested) {
    if (points.length >= 3) {
      steps.push({ toolId: 'survey.area', arguments: { points } })
    } else {
      notes.push('Area calculation needs at least three coordinate pairs written as easting, northing.')
    }
  } else if (inverseRequested && points.length >= 2) {
    steps.push({
      toolId: 'survey.distanceBearing',
      arguments: { from: points[0], to: points[1] },
    })
  }

  if (steps.length === 0) {
    notes.push(
      'No deterministic operation matched this request. Include explicit operation wording and data, or try a suggested example.',
    )
  }

  return {
    providerId: 'deterministic',
    steps,
    notes,
  }
}

export function describeDeterministicIntent(request: string): string {
  return request.trim().slice(0, 200)
}
