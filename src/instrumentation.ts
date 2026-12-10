import { logger } from './lib/logger'

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    // Docker bridge has no IPv6 route; without this, dual-stack server
    // fetch (e.g. NextAuth -> Google) aborts on ENETUNREACH instead of
    // falling back to IPv4. See src/lib/net/networkDefaults.ts.
    const { configureIpv4FirstOutbound } = await import('./lib/net/networkDefaults')
    configureIpv4FirstOutbound()
    logger.info('[net] IPv4-first outbound DNS configured (dual-stack fallback fix)')
  }
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.METARDU_SURVEY_REMINDERS_ENABLED === 'true') {
    const { startSurveyReminderRunner } = await import('./lib/notifications/surveyReminderRunner')
    startSurveyReminderRunner()
  }
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN
  if (!dsn || dsn.includes('mockup')) return
  const Sentry = await import('@sentry/nextjs')

  if (process.env.NEXT_RUNTIME === 'nodejs') {
    Sentry.init({
      dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
      environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || 'production',
      tracesSampleRate: 0.05,
      debug: false,
    })
  }

  if (process.env.NEXT_RUNTIME === 'edge') {
    Sentry.init({
      dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
      environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || 'production',
      tracesSampleRate: 0.05,
    })
  }
}
