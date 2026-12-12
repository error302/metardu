import {
  DEFAULT_NEW_BOOK_METHOD,
  FIELDBOOK_METHODS,
  bookMethods,
  captureMethods,
  getFieldbookMethod,
} from '../bookMethods'

describe('fieldbook method registry', () => {
  it('has unique method ids', () => {
    const ids = FIELDBOOK_METHODS.map(method => method.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('has one order value per section', () => {
    for (const family of ['book', 'capture'] as const) {
      const orders = FIELDBOOK_METHODS.filter(method => method.family === family).map(method => method.order)
      expect(new Set(orders).size).toBe(orders.length)
    }
  })

  it('gives every book method rows and a closure computation', () => {
    const books = bookMethods()
    expect(books.length).toBeGreaterThan(0)
    for (const method of books) {
      expect(method.family).toBe('book')
      expect(method.rows).not.toBeNull()
      expect(method.computes).toBe(true)
      expect(method.capture).toBeNull()
    }
  })

  it('gives every capture method a capture destination and never a closure', () => {
    const captures = captureMethods()
    expect(captures.length).toBeGreaterThan(0)
    for (const method of captures) {
      expect(method.family).toBe('capture')
      expect(method.rows).toBeNull()
      expect(method.capture).not.toBeNull()
      expect(method.computes).toBe(false)
    }
  })

  it('has no default method', () => {
    expect(DEFAULT_NEW_BOOK_METHOD).toBeNull()
  })

  it('returns each section in display order', () => {
    expect(bookMethods().map(method => method.id)).toEqual(['leveling', 'traverse', 'control'])
    expect(captureMethods().map(method => method.id)).toEqual(['detail', 'gnss', 'radiation', 'stakeout'])
  })

  it('resolves every registry id and refuses empty or unknown ids', () => {
    for (const method of FIELDBOOK_METHODS) {
      expect(getFieldbookMethod(method.id)).toBe(method)
    }
    expect(getFieldbookMethod(null)).toBeUndefined()
    expect(getFieldbookMethod(undefined)).toBeUndefined()
    expect(getFieldbookMethod('')).toBeUndefined()
    expect(getFieldbookMethod('not-a-method')).toBeUndefined()
  })
})
