/**
 * Adversarial tests for sanitizeObject's prototype-pollution guard.
 *
 * JSON.parse creates `__proto__` as an own enumerable property, so a payload
 * like `{"__proto__":{"polluted":true}}` reaches sanitizeObject with that key.
 * Assigning it onto a fresh object would mutate the object's prototype, so the
 * key must be dropped at every level (top-level, nested and inside arrays).
 */
import { sanitizeObject } from '../validation'

describe('sanitizeObject — prototype pollution', () => {
  it('drops a top-level __proto__ key instead of polluting Object.prototype', () => {
    const payload = JSON.parse('{"safe":{"__proto__":{"polluted":true}},"__proto__":{"polluted":true}}') as Record<string, unknown>

    const clean = sanitizeObject(payload)

    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(Object.prototype.hasOwnProperty.call(clean, '__proto__')).toBe(false)
    expect(Object.getPrototypeOf(clean)).toBe(Object.prototype)
    expect(clean.safe).toEqual({})
  })

  it('drops constructor and prototype keys at every nesting level', () => {
    const payload = {
      constructor: { prototype: { polluted: true } },
      prototype: { polluted: true },
      nested: { constructor: 'x', prototype: 'y', keep: 'value' },
      list: JSON.parse('[{"__proto__":{"polluted":true},"keep":"value"}]') as Array<Record<string, unknown>>,
    }

    const clean = sanitizeObject(payload) as Record<string, unknown>

    expect(Object.prototype.hasOwnProperty.call(clean, 'constructor')).toBe(false)
    expect(Object.prototype.hasOwnProperty.call(clean, 'prototype')).toBe(false)
    expect(clean.nested).toEqual({ keep: 'value' })
    expect(clean.list).toEqual([{ keep: 'value' }])
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('still sanitizes string values in retained keys', () => {
    const clean = sanitizeObject({ name: '  <script>alert(1)</script>Ada  ', keep: 'ok' })

    expect(clean).toEqual({ name: 'Ada', keep: 'ok' })
  })

  it('does not mutate the input object', () => {
    const payload = JSON.parse('{"__proto__":{"polluted":true},"keep":"value"}') as Record<string, unknown>
    const before = JSON.stringify(payload)

    sanitizeObject(payload)

    expect(JSON.stringify(payload)).toBe(before)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })
})
