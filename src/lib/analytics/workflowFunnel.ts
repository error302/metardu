// Task 5 (2026-12-18-tool-registry-measurement): shared workflow-funnel
// definitions. This module owns the six ordered completion events, the
// supported readout periods, and the funnel response shape reused by the
// aggregation endpoint and the analytics card. It stays transport-free: the
// typed client helpers in ./events forward these events through the existing
// production/authenticated trackEvent() transport.
export const WORKFLOW_FUNNEL_STEPS = [
  { event: 'project_created', label: 'Projects created' },
  { event: 'point_import_completed', label: 'Point imports confirmed' },
  { event: 'computation_completed', label: 'Computations completed' },
  { event: 'export_succeeded', label: 'Exports downloaded' },
  { event: 'client_package_prepared', label: 'Client packages prepared' },
  { event: 'client_package_email_sent', label: 'Client package emails sent' },
] as const
export const WORKFLOW_FUNNEL_PERIODS = [7, 30, 90, 365] as const
export type WorkflowEventName = typeof WORKFLOW_FUNNEL_STEPS[number]['event']
export type WorkflowFunnelPeriod = typeof WORKFLOW_FUNNEL_PERIODS[number]
export interface WorkflowFunnelResponse {
  days: WorkflowFunnelPeriod
  steps: Array<{ event: WorkflowEventName; label: string; count: number }>
}
