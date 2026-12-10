/** @jest-environment node */
import dns from 'node:dns'
import net from 'node:net'
import { configureIpv4FirstOutbound } from '../networkDefaults'

it('forces IPv4-first DNS ordering and disables family auto-selection', () => {
  configureIpv4FirstOutbound()
  expect(dns.getDefaultResultOrder()).toBe('ipv4first')
  expect(net.getDefaultAutoSelectFamily()).toBe(false)
})
