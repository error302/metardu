import dns from 'node:dns'
import net from 'node:net'

/**
 * Force IPv4-first outbound connections for server-side fetch.
 *
 * The production Docker bridge (Docker Desktop) has no IPv6 route, but
 * resolver results still return AAAA records. Node's Happy Eyeballs
 * auto-selection aborts on the resulting ENETUNREACH instead of falling
 * back to IPv4, which broke every dual-stack HTTPS fetch whose first
 * result was IPv6 — notably NextAuth's Google discovery/token calls
 * (SIGNIN_OAUTH_ERROR AggregateError; verified in-container 2026-12-10:
 * raw TLS and IPv4-forced fetch succeed, default-family fetch fails).
 * IPv4-first ordering + disabling auto-selection makes Node use the
 * IPv4 result deterministically; hosts with only AAAA were already
 * unreachable from this deployment, so nothing regresses.
 */
export function configureIpv4FirstOutbound(): void {
  try {
    dns.setDefaultResultOrder('ipv4first')
  } catch {
    // Older Node without dns.setDefaultResultOrder — auto-select off alone helps.
  }
  try {
    net.setDefaultAutoSelectFamily(false)
  } catch {
    // Node < 20.1 — no-op; IPv4-first ordering still applies.
  }
}
