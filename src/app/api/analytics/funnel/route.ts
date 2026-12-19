export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { apiHandler } from '@/lib/apiHandler'
import { db } from '@/lib/db'
import { WORKFLOW_FUNNEL_STEPS, WORKFLOW_FUNNEL_PERIODS, type WorkflowFunnelPeriod, type WorkflowFunnelResponse } from '@/lib/analytics/workflowFunnel'

interface CountRow { action: string; count: number }
const events = WORKFLOW_FUNNEL_STEPS.map(step => step.event)
export const GET = apiHandler({ auth: true, rateLimit: { max: 60, windowMs: 60000 } }, async (req, ctx) => {
  const raw = req.nextUrl.searchParams.get('days') ?? '30'
  const numeric = Number(raw)
  if (!WORKFLOW_FUNNEL_PERIODS.includes(numeric as WorkflowFunnelPeriod)) {
    return NextResponse.json({ error: 'days must be one of 7, 30, 90, or 365' }, { status: 400 })
  }
  const days = numeric as WorkflowFunnelPeriod
  const { rows } = await db.query<CountRow>(
    `SELECT action, COUNT(*)::int AS count FROM audit_logs
     WHERE user_id = $1 AND action = ANY($2::text[])
       AND created_at >= NOW() - make_interval(days => $3)
     GROUP BY action`,
    [ctx.userId, [...events], days],
  )
  const counts = new Map(rows.map(row => [row.action, Number(row.count)]))
  const body: WorkflowFunnelResponse = {
    days,
    steps: WORKFLOW_FUNNEL_STEPS.map(step => ({ ...step, count: counts.get(step.event) ?? 0 })),
  }
  return NextResponse.json(body, { headers: { 'cache-control': 'private, no-store' } })
})
