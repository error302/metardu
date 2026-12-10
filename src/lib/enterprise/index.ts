/**
 * Enterprise Module
 * Phase 10 - Enterprise Features
 * White-label, licensing, cloud rendering, insurance integration
 */

export interface EnterpriseSettings {
  organizationName: string
  logo?: string
  primaryColor: string
  secondaryColor: string
  contactEmail: string
  customDomain?: string
}

// Plan pricing/entitlements live in src/lib/subscription/catalog.ts (single source).

export interface TeamMember {
  id: string
  name: string
  email: string
  role: 'admin' | 'surveyor' | 'viewer'
  projects: string[]
  lastActive: string
}

export interface AuditLog {
  id: string
  userId: string
  action: string
  resource: string
  resourceId: string
  timestamp: string
  ipAddress: string
  details?: Record<string, unknown>
}

export interface CloudProject {
  id: string
  name: string
  owner: string
  status: 'processing' | 'ready' | 'error'
  progress: number
  createdAt: string
  completedAt?: string
  resultUrl?: string
}

export interface WhiteLabelConfig {
  enabled: boolean
  organizationName: string
  logoUrl?: string
  faviconUrl?: string
  primaryColor: string
  customCss?: string
  customDomain?: string
  emailFooter?: string
}

export const DEFAULT_WHITE_LABEL: WhiteLabelConfig = {
  enabled: false,
  organizationName: 'METARDU',
  primaryColor: '#0EA5E9'
}

export interface UniversityAPIConfig {
  institutionName: string
  apiKey: string
  allowedOrigins: string[]
  rateLimit: number
  features: string[]
}

export interface InsurancePolicy {
  id: string
  projectId: string
  policyNumber: string
  provider: string
  coverage: number
  premium: number
  startDate: string
  endDate: string
  status: 'active' | 'expired' | 'pending'
  surveyType: string
}

export interface ClaimRecord {
  id: string
  policyId: string
  incidentDate: string
  description: string
  amount: number
  status: 'pending' | 'approved' | 'rejected'
  documents: string[]
}

export function generateAuditLog(
  userId: string,
  action: string,
  resource: string,
  resourceId: string,
  details?: Record<string, unknown>
): AuditLog {
  return {
    id: `audit_${Date.now()}`,
    userId,
    action,
    resource,
    resourceId,
    timestamp: new Date().toISOString(),
    ipAddress: '0.0.0.0',
    details
  }
}

export function getEnterpriseFeatures(): string[] {
  return [
    'White-label Branding',
    'Custom Domain',
    'Dedicated Support',
    'University API',
    'Insurance Integration',
    'Cloud Rendering',
    'Advanced Analytics',
    'Team Management',
    'Audit Logs',
    'SSO Integration'
  ]
}

export function getUniversityFeatures(): string[] {
  return [
    'Student Licenses',
    'Course Integration',
    'Assignment Templates',
    'Lab Access',
    'Research Data Export',
    'Curriculum Aligned Tools'
  ]
}

export * from './cloudRendering'
export * from './insurance'
export * from './governmentLicensing'
export * from './universityApi'
export * from './payments'
