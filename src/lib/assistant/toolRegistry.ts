import { z } from 'zod'
import { computeBearingAndDistance } from '@/lib/engine/computationalAccuracy'
import { coordinateArea } from '@/lib/engine/area'
import { interpretDeed } from './deedInterpretation'
import type { ProjectContext, ToolCategory, ToolRisk } from './types'

export interface ReportDraftSaveInput {
  projectId: string
  title: string
  content: string
  planId: string
  userId: string
}

export interface ReportDraftSaveResult {
  id: string
  reportNumber: string
}

export interface ToolExecutionContext {
  userId: string
  planId: string
  project: ProjectContext | null
  saveReportDraft?: (input: ReportDraftSaveInput) => Promise<ReportDraftSaveResult>
  now?: () => Date
}

export interface SurveyTool {
  id: string
  title: string
  description: string
  category: ToolCategory
  risk: ToolRisk
  requiresApproval: boolean
  requiresProject: boolean
  inputHint: string
  inputSchema: z.ZodType<Record<string, unknown>>
  outputSchema: z.ZodType<unknown>
  summarise: (output: unknown) => string
  execute: (rawInput: unknown, ctx: ToolExecutionContext) => Promise<unknown>
}

export interface ToolDescriptor {
  id: string
  title: string
  description: string
  category: ToolCategory
  risk: ToolRisk
  requiresApproval: boolean
  requiresProject: boolean
  inputHint: string
}

function defineTool<S extends z.ZodType, O extends z.ZodType>(config: {
  id: string
  title: string
  description: string
  category: ToolCategory
  risk: ToolRisk
  requiresApproval: boolean
  requiresProject: boolean
  inputHint: string
  inputSchema: S
  outputSchema: O
  summarise: (output: z.infer<O>) => string
  run: (input: z.infer<S>, ctx: ToolExecutionContext) => Promise<z.infer<O>> | z.infer<O>
}): SurveyTool {
  return {
    id: config.id,
    title: config.title,
    description: config.description,
    category: config.category,
    risk: config.risk,
    requiresApproval: config.requiresApproval,
    requiresProject: config.requiresProject,
    inputHint: config.inputHint,
    inputSchema: config.inputSchema as unknown as z.ZodType<Record<string, unknown>>,
    outputSchema: config.outputSchema as unknown as z.ZodType<unknown>,
    summarise: (output) => config.summarise(config.outputSchema.parse(output) as z.infer<O>),
    execute: async (rawInput, ctx) => {
      const input = config.inputSchema.parse(rawInput) as z.infer<S>
      const output = await config.run(input, ctx)
      const parsed = config.outputSchema.parse(output) as z.infer<O>
      return parsed
    },
  }
}

const eastingSchema = z.number().finite().min(-1_000_000).max(2_000_000)
const northingSchema = z.number().finite().min(-10_000_000).max(20_000_000)

const coordinateSchema = z.object({
  easting: eastingSchema,
  northing: northingSchema,
})

function formatDms(decimalDegrees: number): string {
  const normalized = ((decimalDegrees % 360) + 360) % 360
  const degrees = Math.floor(normalized)
  const minutesFull = (normalized - degrees) * 60
  const minutes = Math.floor(minutesFull)
  const seconds = (minutesFull - minutes) * 60
  return `${degrees}° ${String(minutes).padStart(2, '0')}' ${seconds.toFixed(2).padStart(5, '0')}"`
}

function projectFromContext(ctx: ToolExecutionContext): ProjectContext {
  if (!ctx.project) {
    throw new Error('Select a project first. This step needs an owned project for context.')
  }
  return ctx.project
}

const projectSummaryTool = defineTool({
  id: 'project.summary',
  title: 'Project summary',
  description: 'Read the selected owned project record and its stored reference context.',
  category: 'project',
  risk: 'read',
  requiresApproval: false,
  requiresProject: true,
  inputHint: 'No arguments. The server uses the selected owned project.',
  inputSchema: z.object({}).strict(),
  outputSchema: z.object({
    id: z.string(),
    name: z.string(),
    surveyType: z.string().nullable(),
    location: z.string().nullable(),
    crs: z.string().nullable(),
    clientName: z.string().nullable(),
    surveyorName: z.string().nullable(),
    reviewNotice: z.string(),
  }),
  summarise: (output) => `${output.name}${output.crs ? ` · ${output.crs}` : ' · CRS not set'}`,
  run: (_input, ctx) => {
    const project = projectFromContext(ctx)
    return {
      ...project,
      reviewNotice: 'Read from the owned project record. Check the project settings for the current declared reference system.',
    }
  },
})

const distanceBearingTool = defineTool({
  id: 'survey.distanceBearing',
  title: 'Grid distance and bearing',
  description: 'Compute the grid inverse between two projected coordinates in metres.',
  category: 'survey',
  risk: 'compute',
  requiresApproval: false,
  requiresProject: false,
  inputHint: '{"from":{"easting":500000,"northing":9600000},"to":{"easting":500060,"northing":9600020}}',
  inputSchema: z.object({ from: coordinateSchema, to: coordinateSchema }).strict(),
  outputSchema: z.object({
    computation: z.literal('grid_inverse'),
    from: coordinateSchema,
    to: coordinateSchema,
    distanceM: z.number().finite(),
    azimuthDeg: z.number().finite(),
    azimuthDms: z.string(),
    backAzimuthDeg: z.number().finite(),
    reviewNotice: z.string(),
  }),
  summarise: (output) => `${output.distanceM.toFixed(3)} m at ${output.azimuthDeg.toFixed(4)}° (${output.azimuthDms})`,
  run: (input) => {
    const result = computeBearingAndDistance(input.from, input.to)
    if (result.indeterminate || !Number.isFinite(result.bearing) || !Number.isFinite(result.distance)) {
      throw new Error('Coincident points do not define a bearing or distance. Use two different points.')
    }
    const azimuthDeg = ((result.bearing % 360) + 360) % 360
    return {
      computation: 'grid_inverse' as const,
      from: input.from,
      to: input.to,
      distanceM: result.distance,
      azimuthDeg,
      azimuthDms: formatDms(azimuthDeg),
      backAzimuthDeg: (azimuthDeg + 180) % 360,
      reviewNotice:
        'Grid inverse from the supplied coordinates only. Projection, datum, units and coordinate order must be verified against the source data.',
    }
  },
})

const areaTool = defineTool({
  id: 'survey.area',
  title: 'Coordinate area',
  description: 'Compute shoelace area, perimeter and centroid from at least three projected coordinate points.',
  category: 'survey',
  risk: 'compute',
  requiresApproval: false,
  requiresProject: false,
  inputHint: '{"points":[{"easting":500000,"northing":9600000},{"easting":500060,"northing":9600000},{"easting":500060,"northing":9600040}]}',
  inputSchema: z
    .object({
      points: z.array(coordinateSchema).min(3).max(5000),
    })
    .strict(),
  outputSchema: z.object({
    computation: z.literal('coordinate_area'),
    areaSqm: z.number().finite(),
    areaHa: z.number().finite(),
    areaAcres: z.number().finite(),
    perimeterM: z.number().finite(),
    centroid: coordinateSchema,
    pointCount: z.number().int(),
    method: z.string(),
    reviewNotice: z.string(),
  }),
  summarise: (output) =>
    `${output.areaSqm.toFixed(2)} m² (${output.areaHa.toFixed(4)} ha) · perimeter ${output.perimeterM.toFixed(3)} m`,
  run: (input) => {
    const result = coordinateArea(input.points)
    return {
      computation: 'coordinate_area' as const,
      areaSqm: result.areaSqm,
      areaHa: result.areaHa,
      areaAcres: result.areaAcres,
      perimeterM: result.perimeter,
      centroid: result.centroid,
      pointCount: input.points.length,
      method: result.method,
      reviewNotice:
        'Coordinate method result from the supplied vertex order only. Check the polygon order, closure, duplicates and coordinate reference before use.',
    }
  },
})

const settingOutTool = defineTool({
  id: 'survey.settingOut',
  title: 'Setting-out bearings and distances',
  description: 'Compute grid bearings and horizontal distances from one setup station to one or more points.',
  category: 'survey',
  risk: 'compute',
  requiresApproval: false,
  requiresProject: false,
  inputHint:
    '{"setup":{"easting":500000,"northing":9600000},"targets":[{"pointId":"P1","easting":500060,"northing":9600020}]}',
  inputSchema: z
    .object({
      setup: coordinateSchema,
      targets: z
        .array(
          z
            .object({
              pointId: z.string().trim().min(1).max(64).optional(),
              easting: eastingSchema,
              northing: northingSchema,
            })
            .strict(),
        )
        .min(1)
        .max(200),
    })
    .strict(),
  outputSchema: z.object({
    computation: z.literal('grid_setting_out'),
    setup: coordinateSchema,
    targets: z.array(
      z.object({
        pointId: z.string(),
        easting: z.number().finite(),
        northing: z.number().finite(),
        deltaEastingM: z.number().finite(),
        deltaNorthingM: z.number().finite(),
        bearingDeg: z.number().finite(),
        bearingDms: z.string(),
        distanceM: z.number().finite(),
      }),
    ),
    reviewNotice: z.string(),
  }),
  summarise: (output) =>
    `${output.targets.length} target${output.targets.length === 1 ? '' : 's'} from setup station (${output.setup.easting}, ${output.setup.northing})`,
  run: (input) => {
    const targets = input.targets.map((target, index) => {
      const result = computeBearingAndDistance(input.setup, {
        easting: target.easting,
        northing: target.northing,
      })
      if (result.indeterminate || !(result.distance > 0) || !Number.isFinite(result.bearing)) {
        throw new Error(`Target ${target.pointId ?? index + 1} coincides with the setup station and cannot be set out.`)
      }
      const bearingDeg = ((result.bearing % 360) + 360) % 360
      return {
        pointId: target.pointId ?? `P${index + 1}`,
        easting: target.easting,
        northing: target.northing,
        deltaEastingM: target.easting - input.setup.easting,
        deltaNorthingM: target.northing - input.setup.northing,
        bearingDeg,
        bearingDms: formatDms(bearingDeg),
        distanceM: result.distance,
      }
    })
    return {
      computation: 'grid_setting_out' as const,
      setup: input.setup,
      targets,
      reviewNotice:
        'Grid setting-out values only. Establish and check orientation from an independent backsight, and follow the site method statement and accuracy requirements.',
    }
  },
})

const deedOutputSchema = z.looseObject({
  extractedAt: z.string(),
  inputLength: z.number().int(),
  calls: z.array(z.unknown()),
  parcelReferences: z.array(z.string()),
  areaMentions: z.array(z.unknown()),
  boundaryWordsFound: z.array(z.string()),
  candidateReconstruction: z.unknown().nullable(),
  warnings: z.array(z.string()),
  uncertainties: z.array(z.string()),
  confidence: z.enum(['low', 'medium', 'high']),
  legalNotice: z.string(),
})

const deedInterpretTool = defineTool({
  id: 'deed.interpret',
  title: 'Deed text interpretation',
  description:
    'Extract bearings, distances, parcel references and area mentions from deed text. Produces warnings and uncertainties; no legal conclusions.',
  category: 'deed',
  risk: 'compute',
  requiresApproval: false,
  requiresProject: false,
  inputHint: '{"text":"<deed or mutation text with bearings and distances>"}',
  inputSchema: z.object({ text: z.string().trim().min(20).max(200_000) }).strict(),
  outputSchema: deedOutputSchema,
  summarise: (output) => {
    const calls = output.calls.length
    const refs = output.parcelReferences.length
    return `${calls} bearing call${calls === 1 ? '' : 's'} · ${refs} parcel reference${refs === 1 ? '' : 's'} · confidence ${output.confidence}`
  },
  run: (input, ctx) =>
    interpretDeed(input.text, ctx.now ? ctx.now() : new Date()) as unknown as z.infer<typeof deedOutputSchema>,
})

const reportDraftTool = defineTool({
  id: 'project.reportDraft',
  title: 'Save report draft',
  description:
    'Save an unreviewed draft into the selected owned project. This is a write step and needs explicit human approval before execution.',
  category: 'report',
  risk: 'write',
  requiresApproval: true,
  requiresProject: true,
  inputHint: '{"title":"Draft title","content":"Draft content text"}',
  inputSchema: z
    .object({
      title: z.string().trim().min(3).max(160),
      content: z.string().trim().min(10).max(30_000),
      projectId: z.string().uuid().optional(),
    })
    .strict(),
  outputSchema: z.object({
    reportId: z.string(),
    reportNumber: z.string(),
    projectId: z.string(),
    title: z.string(),
    status: z.literal('draft'),
    reviewNotice: z.string(),
  }),
  summarise: (output) => `Draft ${output.reportNumber} saved in project ${output.projectId}`,
  run: async (input, ctx) => {
    const project = projectFromContext(ctx)
    if (input.projectId && input.projectId !== project.id) {
      throw new Error('The report draft project does not match the selected project.')
    }
    if (!ctx.saveReportDraft) {
      throw new Error('Report draft storage is not available in this execution context.')
    }
    const saved = await ctx.saveReportDraft({
      projectId: project.id,
      title: input.title,
      content: input.content,
      planId: ctx.planId,
      userId: ctx.userId,
    })
    return {
      reportId: saved.id,
      reportNumber: saved.reportNumber,
      projectId: project.id,
      title: input.title,
      status: 'draft' as const,
      reviewNotice:
        'Saved as an unreviewed draft only. Check every statement against project evidence and have an appropriately qualified surveyor review it before export or use.',
    }
  },
})

export const SURVEY_TOOLS: readonly SurveyTool[] = [
  projectSummaryTool,
  distanceBearingTool,
  areaTool,
  settingOutTool,
  deedInterpretTool,
  reportDraftTool,
]

const TOOL_MAP = new Map(SURVEY_TOOLS.map((tool) => [tool.id, tool]))

export function getSurveyTool(toolId: string): SurveyTool | undefined {
  return TOOL_MAP.get(toolId)
}

export function listToolDescriptors(): ToolDescriptor[] {
  return SURVEY_TOOLS.map((tool) => ({
    id: tool.id,
    title: tool.title,
    description: tool.description,
    category: tool.category,
    risk: tool.risk,
    requiresApproval: tool.requiresApproval,
    requiresProject: tool.requiresProject,
    inputHint: tool.inputHint,
  }))
}
