import { AuthOptions } from 'next-auth'
import CredentialsProvider from 'next-auth/providers/credentials'
import GoogleProvider from 'next-auth/providers/google'
import AzureADProvider from 'next-auth/providers/azure-ad'
import bcrypt from 'bcryptjs'
import { db, setCurrentUserId } from '@/lib/db'
import { checkLoginAllowed, recordFailedLogin, recordSuccessfulLogin, getFailedAttemptCount } from '@/lib/security/loginLimiter'
import { logger } from '@/lib/logger'
import { activateTrialForVerifiedSignIn } from '@/lib/auth/trialActivation'
import { resolveEffectiveRole } from '@/lib/auth/effectiveRole'

/** Sentinel password hash for OAuth-only users (no password login possible) */
export const OAUTH_NO_PASSWORD = 'OAUTH_NO_PASSWORD'

// ─── Row types ───────────────────────────────────────────────────────────────
interface AuthUserRow {
  id: string
  email: string
  password_hash: string
  full_name: string | null
  isk_number: string | null
  verified_isk: boolean
  role: string | null
  provider: string | null
  oauth_provider_id: string | null
  oauth_avatar_url: string | null
  email_verified: boolean | null
}

interface NewUserRow {
  id: string
  email: string
  full_name: string | null
  role: string
  provider: string | null
}

/**
 * Find or create a user record when they sign in via OAuth for the first time.
 *
 * - Reuse an already linked provider subject even if its email changes.
 * - Linking by email requires verified ownership from both the existing
 *   account and provider (and preserves the existing role/password).
 * - If no user exists, create a new record with role='user' and the
 *   OAUTH_NO_PASSWORD sentinel so that password login is impossible.
 *
 * SECURITY (audit C-06, 2026-08-30): OAuth identity linking no longer trusts a
 * bare email match. Linking into a pre-existing PASSWORD account additionally
 * requires (a) the OAuth provider to have verified the email AND (b) the
 * pre-existing account to be already email-verified.
 * This kills the classic pre-hijacking chain: attacker registers a victim's
 * email with a password, victim later signs in with Google, and their OAuth
 * identity is silently welded onto the attacker's account. New OAuth accounts
 * are marked email_verified only when the provider actually verified it.
 */
async function findOrCreateOAuthUser(params: {
  email: string
  name?: string | null
  image?: string | null
  provider: string
  providerAccountId: string
  emailVerified: boolean
}): Promise<{
  id: string
  email: string
  name: string
  role: string
  isk_number: string
  verified_isk: boolean
  provider: string
  image?: string | null
}> {
  const { email, name, image, provider, providerAccountId, emailVerified } = params
  const normalisedEmail = email.toLowerCase().trim()

  // Resolve the provider's stable subject before considering an email link.
  // A changed/unverified provider email must not move an existing identity to
  // another user's project account.
  const { rows } = await db.query<AuthUserRow>(
    `SELECT id, email, password_hash, full_name, isk_number, verified_isk, role, provider, oauth_provider_id, oauth_avatar_url, email_verified FROM users
     WHERE (provider = $2 AND oauth_provider_id = $3) OR email = $1
     ORDER BY CASE WHEN provider = $2 AND oauth_provider_id = $3 THEN 0 ELSE 1 END
     LIMIT 2`,
    [normalisedEmail, provider, providerAccountId]
  )

  if (rows.length > 0) {
    // ── Existing user — link OAuth account ──
    const user = rows[0]
    if (rows.filter((row) => row.provider === provider && row.oauth_provider_id === providerAccountId).length > 1) {
      throw new Error('Multiple accounts are linked to this provider identity. Contact support to resolve the account records.')
    }

    // SECURITY (audit C-06): refuse to weld an OAuth identity onto a password
    // account that has not proven ownership of the address. Existing accounts
    // created before migration 056 are grandfathered as email_verified.
    const linkedIdentity = user.provider === provider && user.oauth_provider_id === providerAccountId
    const accountEmailVerified = user.email_verified === true
    if (user.provider === provider && user.oauth_provider_id && !linkedIdentity) {
      throw new Error('This provider is already linked to a different identity.')
    }
    if (!linkedIdentity && (!emailVerified || !accountEmailVerified)) {
      logger.warn(
        `[auth] Refusing OAuth link onto unverified password account: ${normalisedEmail} via ${provider}`
      )
      throw new Error(
        'Linking an existing account requires verified ownership of the email address from both the account and provider. Sign in with the existing method to manage your account.'
      )
    }

    // Determine role (reuse the same hierarchy logic as credentials)
    let role = user.role || 'user'
    // SECURITY: Platform owner email MUST be set via env var.
    // Previously hardcoded 'mohameddosho20@gmail.com' as default —
    // anyone controlling that Google account would get permanent
    // super_admin. Now: if env var is unset, no one gets super_admin
    // via this path (must be granted manually in DB).
    // SECURITY (audit C-06): email-matched admin grants additionally require
    // a verified email address — new self-service registrations default to
    // email_verified=false (migration 056), so registering the owner's email
    // first no longer yields super_admin.
    const platformOwnerEmail = process.env.PLATFORM_OWNER_EMAIL?.toLowerCase()
    if (
      platformOwnerEmail &&
      user.email.toLowerCase() === platformOwnerEmail &&
      accountEmailVerified
    ) {
      role = 'super_admin'
    }
    const adminEmails = (process.env.ADMIN_EMAILS || '').split(',').map((e: string) => e.trim().toLowerCase()).filter(Boolean)
    if (adminEmails.includes(user.email.toLowerCase()) && accountEmailVerified) {
      role = 'super_admin'
    }

    // Update provider info and avatar (don't override password_hash or role)
    await db.query(
      `UPDATE users SET
         provider = CASE WHEN oauth_provider_id IS NULL THEN $1 ELSE provider END,
         oauth_provider_id = COALESCE(oauth_provider_id, $2),
         oauth_avatar_url = COALESCE(oauth_avatar_url, $3),
         updated_at = NOW()
       WHERE id = $4`,
      [provider, providerAccountId, image || null, user.id]
    )

    // Ensure surveyor_profile exists
    try {
      await db.query(
        `INSERT INTO surveyor_profiles (id, user_id, role, is_suspended)
         VALUES (gen_random_uuid(), $1, 'surveyor', false)
         ON CONFLICT (user_id) DO NOTHING`,
        [user.id]
      )
    } catch {
      // Non-critical
    }

    return {
      id: user.id,
      email: user.email,
      name: user.full_name || name || user.email.split('@')[0],
      role,
      isk_number: user.isk_number || '',
      verified_isk: user.verified_isk || false,
      provider,
      image: image || user.oauth_avatar_url || null,
    }
  }

  // ── New user — create record ──
  const displayName = name || normalisedEmail.split('@')[0]
  const insertResult = await db.query<NewUserRow>(
    `INSERT INTO users (email, password_hash, full_name, role, provider, oauth_provider_id, oauth_avatar_url, email_verified)
     VALUES ($1, $2, $3, 'user', $4, $5, $6, $7)
     RETURNING id, email, full_name, role, provider`,
    [normalisedEmail, OAUTH_NO_PASSWORD, displayName, provider, providerAccountId, image || null, emailVerified]
  )

  const newUser = insertResult.rows[0]

  // Create surveyor_profile for the new user
  try {
    await db.query(
      `INSERT INTO surveyor_profiles (id, user_id, role, is_suspended)
       VALUES (gen_random_uuid(), $1, 'surveyor', false)
       ON CONFLICT (user_id) DO NOTHING`,
      [newUser.id]
    )
  } catch {
    // Non-critical
  }

  // Create profile entry
  try {
    await db.query(
      `INSERT INTO profiles (id, full_name, avatar_url)
       VALUES ($1, $2, $3)
       ON CONFLICT (id) DO NOTHING`,
      [newUser.id, displayName, image || null]
    )
  } catch {
    // Non-critical
  }

  return {
    id: newUser.id,
    email: newUser.email,
    name: newUser.full_name || displayName,
    role: 'user',
    isk_number: '',
    verified_isk: false,
    provider,
    image: image || null,
  }
}

export const authOptions: AuthOptions = {
  providers: [
    // ── Credentials (email + password) ──────────────────────────────────────
    CredentialsProvider({
      name: 'credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials, req) {
        if (!credentials?.email || !credentials?.password) return null

        // Get client IP from the request
        // Note: In NextAuth v4, req can be a Request or an IncomingMessage
        // headers may be a Headers object (with .get()) or a plain object (with direct access)
        let forwarded = ''
        try {
          const headers = req?.headers
          if (headers && typeof (headers as Record<string, unknown>).get === 'function') {
            forwarded = (headers as { get: (n: string) => string | null }).get('x-forwarded-for') || ''
          } else if (headers) {
            forwarded = (headers as Record<string, string>)['x-forwarded-for'] || ''
          }
        } catch {
          forwarded = ''
        }
        // SECURITY (audit H-08, 2026-08-30): use the RIGHTMOST X-Forwarded-For
        // hop — the one appended by our own reverse proxy. The first entry is
        // client-controlled behind an appending proxy and let attackers rotate
        // a fake IP per request to dodge the login lockout.
        const clientIp = forwarded.split(',').map((h: string) => h.trim()).filter(Boolean).pop() || 'unknown'

        // Check brute-force lockout BEFORE checking credentials
        const loginCheck = await checkLoginAllowed(credentials.email, clientIp)
        if (!loginCheck.allowed) {
          logger.warn(`[auth] Login blocked for ${credentials.email} from ${clientIp}: ${loginCheck.reason}`)
          throw new Error('ACCOUNT_TEMPORARILY_LOCKED')
        }

        try {
          const { rows } = await db.query<Omit<AuthUserRow, 'oauth_avatar_url'>>(
            'SELECT id, email, password_hash, full_name, isk_number, verified_isk, role, provider, email_verified FROM users WHERE email = $1 LIMIT 1',
            [credentials.email.toLowerCase().trim()]
          )

          if (rows.length === 0) {
            await recordFailedLogin(credentials.email, clientIp)
            return null
          }

          const user = rows[0]

          // Block password login for OAuth-only accounts
          if (user.password_hash === OAUTH_NO_PASSWORD) {
            logger.warn(`[auth] Password login attempted on OAuth-only account: ${user.email}`)
            await recordFailedLogin(credentials.email, clientIp)
            return null
          }

          const valid = await bcrypt.compare(credentials.password, user.password_hash)
          if (!valid) {
            await recordFailedLogin(credentials.email, clientIp)
            const remaining = 5 - await getFailedAttemptCount(credentials.email, clientIp)
            if (remaining <= 2 && remaining > 0) {
              logger.warn(`[auth] ${remaining} attempts remaining for ${credentials.email} from ${clientIp}`)
            }
            return null
          }

          setCurrentUserId(user.id)
          // Check if account is suspended
          try {
            const { rows: profileRows } = await db.query<{ is_suspended: boolean; suspension_reason: string | null }>(
              'SELECT is_suspended, suspension_reason FROM surveyor_profiles WHERE user_id = $1 LIMIT 1',
              [user.id]
            )
            if (profileRows.length > 0 && profileRows[0].is_suspended) {
              logger.warn(`[auth] Suspended account login attempt: ${user.email}`)
              return null
            }
          } catch (profileErr) {
            // SECURITY (audit H-07, 2026-08-30): only tolerate a MISSING
            // table (pre-migration environments). Any other database error
            // fails CLOSED — previously a transient DB error let suspended
            // accounts sign in.
            const pgCode = (profileErr as { code?: string })?.code
            if (pgCode !== '42P01' && pgCode !== '42703') {
              logger.error('[auth] Suspension check DB error — failing closed:', { error: profileErr })
              return null
            }
          }

          // Successful login — clear failure count
          await recordSuccessfulLogin(credentials.email, clientIp)

          // Determine role — priority: hardcoded owner > ADMIN_EMAILS > users.role > surveyor_profiles.role > 'surveyor'
          let role = user.role || 'surveyor'

          // Platform owner always gets super_admin regardless of env var or DB state
          // SECURITY: env var required — see comment above
          // SECURITY (audit C-06, 2026-08-30): email-matched super_admin grants
          // additionally require a verified email address. Self-service
          // registrations default to email_verified=false (migration 056), so
          // registering the owner's email address first no longer produces a
          // super_admin account. All pre-existing accounts are grandfathered
          // as verified by the same migration.
          const accountEmailVerified = (user as AuthUserRow).email_verified === true
          const platformOwnerEmail = process.env.PLATFORM_OWNER_EMAIL?.toLowerCase()
          if (platformOwnerEmail && user.email.toLowerCase() === platformOwnerEmail && accountEmailVerified) {
            role = 'super_admin'
          }

          const adminEmails = (process.env.ADMIN_EMAILS || '').split(',').map((e: string) => e.trim().toLowerCase()).filter(Boolean)
          if (adminEmails.includes(user.email.toLowerCase()) && accountEmailVerified) {
            role = 'super_admin'
          } else if (!role || role === 'user') {
            // Fallback: check surveyor_profiles table
            try {
              const { rows: profileRows } = await db.query<{ role: string | null }>(
                'SELECT role FROM surveyor_profiles WHERE user_id = $1 LIMIT 1',
                [user.id]
              )
              if (profileRows.length > 0 && profileRows[0].role) {
                role = profileRows[0].role
              }
            } catch {
              // Table may not exist — keep default
            }

            // Ensure the user has a surveyor_profile (auto-create if missing)
            try {
              await db.query(
                `INSERT INTO surveyor_profiles (id, user_id, role, is_suspended)
                 VALUES (gen_random_uuid(), $1, 'surveyor', false)
                 ON CONFLICT (user_id) DO NOTHING`,
                [user.id]
              )
            } catch {
              // Non-critical — continue login
            }
          }

          return {
            id: user.id,
            email: user.email,
            name: user.full_name || user.email.split('@')[0],
            isk_number: user.isk_number || '',
            verified_isk: user.verified_isk || false,
            role,
            provider: user.provider || 'credentials',
          }
        } catch (err) {
          logger.error('[auth] Login DB error:', { error: err })
          throw new Error('AUTH_SERVICE_UNAVAILABLE')
        }
      },
    }),

    // Show OAuth providers only when both credentials exist. This prevents
    // NextAuth from advertising an empty-config provider that cannot complete.
    ...(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()
      ? [GoogleProvider({
          clientId: process.env.GOOGLE_CLIENT_ID,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET,
          allowDangerousEmailAccountLinking: false,
        })]
      : []),
    ...(process.env.AZURE_AD_CLIENT_ID?.trim() && process.env.AZURE_AD_CLIENT_SECRET?.trim()
      ? [AzureADProvider({
          clientId: process.env.AZURE_AD_CLIENT_ID,
          clientSecret: process.env.AZURE_AD_CLIENT_SECRET,
          tenantId: 'common', // Allow both work/school and personal Microsoft accounts
          allowDangerousEmailAccountLinking: false,
        })]
      : []),
  ],
  callbacks: {
    /**
     * signIn callback — controls whether a sign-in is allowed.
     * Resolve stable provider identities, and require verified email ownership
     * on both sides before linking accounts by email.
     */
    async signIn({ user, account, profile }) {
      // Credentials provider handles its own auth in authorize() — always allow
      if (account?.provider === 'credentials') {
        return true
      }

      // OAuth providers (google, azure-ad)
      if (account?.provider === 'google' || account?.provider === 'azure-ad') {
        if (!user.email || !account.providerAccountId?.trim()) {
          logger.warn(`[auth] OAuth sign-in rejected: no email from ${account.provider}`)
          return false
        }

        // Google specifically provides email_verified in the profile
        const oauthProfile = profile as Record<string, unknown> | undefined
        if (account.provider === 'google' && oauthProfile?.email_verified !== true) {
          logger.warn(`[auth] Google OAuth sign-in rejected: email not verified for ${user.email}`)
          return false
        }

        // Microsoft email claims are mutable, including tenant-provided
        // claims. Google is authoritative for Gmail/hosted Workspace addresses;
        // email_verified alone can reflect old ownership of a third-party
        // mailbox. Other addresses require a separate account-owner challenge
        // before linking. Previously linked subjects can still sign in.
        const emailAtProvider = user.email.trim().toLowerCase()
        const emailDomain = emailAtProvider.split('@').pop()
        const hostedDomain = typeof oauthProfile?.hd === 'string' ? oauthProfile.hd.toLowerCase() : ''
        const providerEmailVerified = account.provider === 'google'
          && oauthProfile?.email_verified === true
          && (emailDomain === 'gmail.com' || Boolean(hostedDomain && hostedDomain === emailDomain))

        try {
          const oauthUser = await findOrCreateOAuthUser({
            email: user.email,
            name: user.name,
            image: user.image,
            provider: account.provider,
            providerAccountId: account.providerAccountId,
            emailVerified: providerEmailVerified,
          })

          // Attach DB fields to the user object so jwt callback can access them
          user.id = oauthUser.id
          user.email = oauthUser.email
          user.name = oauthUser.name
          user.role = oauthUser.role
          user.isk_number = oauthUser.isk_number
          user.verified_isk = oauthUser.verified_isk
          user.provider = oauthUser.provider
          user.image = oauthUser.image

          // Check if account is suspended
          try {
            const { rows: profileRows } = await db.query<{ is_suspended: boolean }>(
              'SELECT is_suspended FROM surveyor_profiles WHERE user_id = $1 LIMIT 1',
              [oauthUser.id]
            )
            if (profileRows.length > 0 && profileRows[0].is_suspended) {
              logger.warn(`[auth] Suspended OAuth account login attempt: ${user.email}`)
              return false
            }
          } catch (profileErr) {
            logger.error('[auth] OAuth suspension check failed — denying sign-in:', { error: profileErr })
            return false
          }

          if (providerEmailVerified && oauthUser.email === emailAtProvider) {
            await activateTrialForVerifiedSignIn(oauthUser).catch(error => {
              logger.error('[auth] Verified trial activation needs a retry.', { error })
            })
          }

          return true
        } catch (err) {
          logger.error('[auth] OAuth user creation/linking error:', { error: err })
          return false
        }
      }

      // Unknown provider — reject
      logger.warn(`[auth] Unknown provider: ${account?.provider}`)
      return false
    },

    async jwt({ token, user, account }) {
      // On first sign-in, `user` is populated from the provider/authorize()
      if (user) {
        token.id = user.id
        token.email = user.email
        token.name = user.name || user.email?.split('@')[0] || ''
        token.isk_number = user.isk_number || ''
        token.verified_isk = user.verified_isk || false
        token.role = (user as { role?: string }).role || 'user'
        token.provider = (user as { provider?: string }).provider || account?.provider || 'credentials'
      }

      // JWTs are otherwise valid until expiry. Compare their per-user session
      // version on every server session read so password/account-wide revocation
      // takes effect across devices without relying on a process-local cache.
      const userId = typeof token.id === 'string' ? token.id : ''
      if (!userId || token.metarduSessionRevoked) {
        token.metarduSessionRevoked = true
        return token
      }

      setCurrentUserId(userId)
      const { rows } = await db.query<{
        session_version: string | number
        is_suspended: boolean
        role: string | null
        email: string | null
        email_verified: boolean | null
        profile_role: string | null
      }>(
        `SELECT u.session_version,
                COALESCE(sp.is_suspended, FALSE) AS is_suspended,
                u.role,
                u.email,
                u.email_verified,
                sp.role AS profile_role
           FROM users u LEFT JOIN surveyor_profiles sp ON sp.user_id = u.id
          WHERE u.id = $1 LIMIT 1`,
        [userId],
      )
      const currentVersion = Number(rows[0]?.session_version)
      if (rows[0]?.is_suspended !== false || !Number.isSafeInteger(currentVersion) || currentVersion < 1) {
        token.metarduSessionRevoked = true
        return token
      }

      // The token may outlive a role grant or revocation by days. Re-resolve
      // the authoritative role from the same row this read already touches, so
      // an ADMIN_EMAILS update or a demotion takes effect on the next session
      // read instead of at the 7-day token expiry. A stale token must not keep
      // privileges the database no longer grants.
      token.role = resolveEffectiveRole({
        databaseRole: rows[0]?.role,
        profileRole: rows[0]?.profile_role,
        email: rows[0]?.email ?? (typeof token.email === 'string' ? token.email : undefined),
        emailVerified: rows[0]?.email_verified === true,
        adminEmails: process.env.ADMIN_EMAILS,
        platformOwnerEmail: process.env.PLATFORM_OWNER_EMAIL,
      })

      // Tokens created before migration 081 intentionally fail closed and
      // require one fresh sign-in; silently adopting the current version here
      // would let an old, offline token survive a revocation.
      if (user) {
        token.sessionVersion = currentVersion
      } else if (Number(token.sessionVersion) !== currentVersion) {
        token.metarduSessionRevoked = true
        return token
      }
      return token
    },

    async session({ session, token }) {
      if (token.metarduSessionRevoked) {
        // NextAuth's session endpoint and getServerSession both treat a null
        // callback result as no authenticated session.
        return null as unknown as typeof session
      }
      if (session.user) {
        session.user.id = token.id as string
        session.user.email = token.email as string
        session.user.name = token.name as string
        session.user.isk_number = token.isk_number as string
        session.user.verified_isk = token.verified_isk as boolean
        session.user.role = token.role as string
        session.user.provider = token.provider as string
      }
      return session
    },
  },
  pages: {
    signIn: '/login',
    error: '/login',
  },
  session: {
    strategy: 'jwt',
    maxAge: 7 * 24 * 60 * 60, // 7 days (reduced from 30 for security)
  },
  secret: (() => {
    const s = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET
    if (!s) {
      // During build, provide a dummy value — the app won't actually run
      if (process.env.NEXT_PHASE === 'phase-production-build') {
        logger.warn('[auth] AUTH_SECRET not set during build — using dummy. Set it before running the app.')
        return 'build-time-dummy-secret-do-not-use-in-production'
      }
      // Fail hard at runtime — never use a dummy secret in production
      throw new Error('AUTH_SECRET is not set. Run: openssl rand -base64 32')
    }
    return s
  })(),
}
