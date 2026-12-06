/**
 * NTRIP Client Tests
 *
 * Tests the NTRIPClient class, Kenya CORS presets, RTCM message detection,
 * and source table parsing.
 */

import {
  NTRIPClient,
  KENYA_NTRIP_PRESETS,
  detectRTCMMessageType,
  RTCM3_MESSAGE_TYPES,
  isNTRIPAvailable,
  type NTRIPConnectionConfig,
  type NTRIPStatus,
} from '@/lib/gnss/ntrip-client'
import { defined } from '@/test-utils/defined'
import { useCorrectionSessionStore } from '../correctionSession'

// ─── Mock WebSocket ────────────────────────────────────────────────────────

type EventCallback = (event: Event) => void

class MockWebSocket {
  static OPEN = 1
  static CLOSED = 3
  static CONNECTING = 0
  static CLOSING = 2

  readyState = MockWebSocket.CONNECTING
  binaryType = 'arraybuffer'
  onopen: (() => void) | null = null
  onmessage: ((event: { data: ArrayBuffer }) => void) | null = null
  onerror: ((event: Event) => void) | null = null
  onclose: ((event: { code: number; reason: string }) => void) | null = null
  send = jest.fn()
  close = jest.fn()

  private listeners: Map<string, Set<EventCallback>> = new Map()

  addEventListener(type: string, callback: EventCallback) {
    const callbacks = this.listeners.get(type) ?? new Set<EventCallback>()
    callbacks.add(callback)
    this.listeners.set(type, callbacks)
  }

  removeEventListener(type: string, callback: EventCallback) {
    this.listeners.get(type)?.delete(callback)
  }

  private emit(type: string, event?: Event) {
    const callbacks = this.listeners.get(type)
    if (callbacks) {
      callbacks.forEach(cb => cb(event as Event))
    }
    // Also call the on* handler
    if (type === 'open' && this.onopen) this.onopen()
    if (type === 'message' && this.onmessage) this.onmessage(event as unknown as { data: ArrayBuffer })
    if (type === 'error' && this.onerror) this.onerror(event as Event)
    if (type === 'close' && this.onclose) this.onclose(event as unknown as { code: number; reason: string })
  }

  constructor(public url: string, public protocols?: string[]) {
    // Auto-open after a microtask
    setTimeout(() => {
      this.readyState = MockWebSocket.OPEN
      this.emit('open')
    }, 10)
  }
}

// Store original WebSocket
let originalWebSocket: typeof WebSocket

beforeAll(() => {
  originalWebSocket = global.WebSocket
  ;(global as unknown as { WebSocket: typeof WebSocket }).WebSocket = MockWebSocket as unknown as typeof WebSocket
})

afterAll(() => {
  ;(global as unknown as { WebSocket: typeof WebSocket }).WebSocket = originalWebSocket
})

// ─── Helper ────────────────────────────────────────────────────────────────

function makeConfig(overrides?: Partial<NTRIPConnectionConfig>): NTRIPConnectionConfig {
  return {
    host: 'test-cors.example.com',
    port: 2101,
    mountpoint: 'RTCM32_TEST',
    username: 'testuser',
    password: 'testpass',
    version: 2,
    secure: false,
    vrsEnabled: false,
    ...overrides,
  }
}

// ─── Tests ─────────────────────────────────────────────────────────────────

describe('NTRIPClient', () => {
  describe('constructor', () => {
    it('stores the config', () => {
      const config = makeConfig()
      const client = new NTRIPClient(config)
      expect(client.getConfig).toEqual(config)
    })

    it('starts with disconnected status', () => {
      const client = new NTRIPClient(makeConfig())
      expect(client.currentStatus).toBe('disconnected')
      expect(client.isConnected).toBe(false)
    })
  })

  describe('KENYA_NTRIP_PRESETS', () => {
    it('has all 4 Kenya CORS presets', () => {
      expect(Object.keys(KENYA_NTRIP_PRESETS)).toEqual(
        expect.arrayContaining(['MUYA', 'AGL', 'KENCORS', 'KPLC'])
      )
    })

    it('MUYA preset has correct host and port', () => {
      expect(KENYA_NTRIP_PRESETS.MUYA.host).toBe('muya-cors.com')
      expect(KENYA_NTRIP_PRESETS.MUYA.port).toBe(2101)
      expect(KENYA_NTRIP_PRESETS.MUYA.version).toBe(2)
    })

    it('KENCORS preset has Survey of Kenya host', () => {
      expect(KENYA_NTRIP_PRESETS.KENCORS.host).toBe('ntrip.surveyofkenya.go.ke')
    })

    it('all presets have required fields', () => {
      for (const [_key, preset] of Object.entries(KENYA_NTRIP_PRESETS)) {
        expect(preset.name).toBeTruthy()
        expect(preset.host).toBeTruthy()
        expect(preset.port).toBeGreaterThan(0)
        expect(preset.mountpoint).toBeTruthy()
        expect(preset.version).toBeDefined()
        expect(preset.notes).toBeTruthy()
      }
    })
  })

  describe('onStatus / onCorrection / onError', () => {
    it('registers and calls status callback', async () => {
      const client = new NTRIPClient(makeConfig())
      const statusChanges: NTRIPStatus[] = []

      client.onStatus((status) => {
        statusChanges.push(status)
      })

      await client.connect()

      // Should have gone through connecting → connected
      expect(statusChanges).toContain('connecting')
      expect(statusChanges).toContain('connected')

      client.disconnect()
    })

    it('unsubscribes when returned function is called', async () => {
      const client = new NTRIPClient(makeConfig())
      const statusChanges: NTRIPStatus[] = []

      const unsub = client.onStatus((status) => {
        statusChanges.push(status)
      })

      unsub()
      await client.connect()

      // Should not have received any status changes after unsubscribe
      expect(statusChanges).toHaveLength(0)

      client.disconnect()
    })
  })

  describe('connect()', () => {
    it('transitions from connecting to connected', async () => {
      const client = new NTRIPClient(makeConfig())
      const statuses: NTRIPStatus[] = []

      client.onStatus((s) => statuses.push(s))
      await client.connect()

      expect(statuses).toEqual(['connecting', 'connected'])
      expect(client.isConnected).toBe(true)

      client.disconnect()
    })

    it('throws if already connected', async () => {
      const client = new NTRIPClient(makeConfig())
      await client.connect()

      await expect(client.connect()).rejects.toThrow('Already connected')

      client.disconnect()
    })
  })

  describe('disconnect()', () => {
    it('sets status to disconnected', async () => {
      const client = new NTRIPClient(makeConfig())
      await client.connect()
      expect(client.isConnected).toBe(true)

      client.disconnect()
      expect(client.currentStatus).toBe('disconnected')
      expect(client.isConnected).toBe(false)
    })
  })

  describe('getStats', () => {
    it('returns initial stats with zeros', () => {
      const client = new NTRIPClient(makeConfig())
      const stats = client.getStats
      expect(stats.bytesReceived).toBe(0)
      expect(stats.messagesReceived).toBe(0)
      expect(stats.connectedAt).toBeNull()
      expect(stats.lastCorrectionAt).toBeNull()
    })
  })
})

describe('detectRTCMMessageType', () => {
  it('detects RTCM 3.x preamble (0xD3)', () => {
    // Construct a minimal RTCM 3.x message for type 100
    // type = (data[3] << 4) | ((data[4] & 0xF0) >> 4)
    // 100 = 0x064, so data[3] = 0x06, data[4] = 0x40
    const data = new Uint8Array([0xD3, 0x00, 0x03, 0x06, 0x40, 0x00])
    const result = detectRTCMMessageType(data)
    expect(result).not.toBeNull()
    expect(defined(result).type).toBe(100)
  })

  it('returns null for too short data', () => {
    expect(detectRTCMMessageType(new Uint8Array([0xD3, 0x00]))).toBeNull()
    expect(detectRTCMMessageType(new Uint8Array([]))).toBeNull()
  })

  it('returns null for invalid preamble', () => {
    const data = new Uint8Array([0xAA, 0x00, 0x03, 0x06, 0x40, 0x00])
    expect(detectRTCMMessageType(data)).toBeNull()
  })

  it('detects message type 1074 (GPS MSM4)', () => {
    // type = (data[3] << 4) | ((data[4] & 0xF0) >> 4)
    // 1074 = 0x432, so data[3] = 0x43, data[4] = 0x20
    const data = new Uint8Array([0xD3, 0x00, 0x03, 0x43, 0x20, 0x00])
    const result = detectRTCMMessageType(data)
    expect(result).not.toBeNull()
    expect(defined(result).type).toBe(1074)
  })
})

describe('RTCM3_MESSAGE_TYPES', () => {
  it('contains common message types', () => {
    expect(RTCM3_MESSAGE_TYPES[1005]).toBe('Station Coordinates (No AR)')
    expect(RTCM3_MESSAGE_TYPES[1074]).toBe('GPS MSM4')
    expect(RTCM3_MESSAGE_TYPES[1127]).toBe('BDS MSM7')
    expect(RTCM3_MESSAGE_TYPES[1230]).toBe('GLONASS Code-Phase Biases')
  })

  it('has more than 30 defined types', () => {
    expect(Object.keys(RTCM3_MESSAGE_TYPES).length).toBeGreaterThan(30)
  })
})

describe('isNTRIPAvailable', () => {
  it('returns true when WebSocket is available', () => {
    // In our test environment, WebSocket is mocked
    expect(isNTRIPAvailable()).toBe(true)
  })
})

describe('correction session publishing', () => {
  afterEach(() => {
    useCorrectionSessionStore.getState().stopSession()
  })

  it('publishes the caster session on connect and records RTCM arrival', async () => {
    const client = new NTRIPClient(makeConfig())
    await client.connect()

    const session = useCorrectionSessionStore.getState()
    expect(session.active).toBe(true)
    expect(session.caster).toBe('test-cors.example.com')
    expect(session.mountpoint).toBe('RTCM32_TEST')
    expect(session.lastCorrectionAt).toBeNull()

    client.getSocket?.onmessage?.({ data: new ArrayBuffer(8) } as MessageEvent)
    expect(useCorrectionSessionStore.getState().lastCorrectionAt).not.toBeNull()

    client.disconnect()
    expect(useCorrectionSessionStore.getState().active).toBe(false)
  })
})
