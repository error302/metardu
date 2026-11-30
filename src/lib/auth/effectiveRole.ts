/**
 * Authoritative role resolution for a signed-in account.
 *
 * The database is the source of truth. Email-based grants are a deliberate
 * override, but only for an address the account has actually verified. This
 * mirrors the sign-in hierarchy in `src/lib/auth.ts` and the per-request
 * resolution in `src/lib/apiHandler.ts`; keeping it in one pure function stops
 * the three copies from drifting.
 */
export interface EffectiveRoleInput {
  /** `users.role` as stored, or null when the column is unset. */
  databaseRole?: string | null
  /** `surveyor_profiles.role`, used only when the account has no assigned role. */
  profileRole?: string | null
  email?: string | null
  emailVerified?: boolean | null
  /** Raw comma-separated ADMIN_EMAILS value. */
  adminEmails?: string | null
  platformOwnerEmail?: string | null
  /** Role used when neither the account nor a profile assigns one. */
  fallbackRole?: string
}

export const DEFAULT_SURVEYOR_ROLE = 'surveyor'

function normaliseEmail(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase()
}

function parseAdminEmails(raw: string | null | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
}

export function resolveEffectiveRole(input: EffectiveRoleInput): string {
  const databaseRole = input.databaseRole?.trim() || ''
  let role = databaseRole || input.fallbackRole || DEFAULT_SURVEYOR_ROLE

  // Email-matched authority is only valid for a verified address. Otherwise a
  // self-service registration claiming an admin address would inherit it.
  const verified = input.emailVerified === true
  const email = normaliseEmail(input.email)
  if (!verified || !email) {
    // Still allow the profile fallback below.
  } else {
    const ownerEmail = normaliseEmail(input.platformOwnerEmail)
    if (ownerEmail && email === ownerEmail) return 'super_admin'
    if (parseAdminEmails(input.adminEmails).includes(email)) return 'super_admin'
  }

  if ((!databaseRole || databaseRole === 'user') && input.profileRole?.trim()) {
    role = input.profileRole.trim()
  }

  return role
}
