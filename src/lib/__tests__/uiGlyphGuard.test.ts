/**
 * The operator standard: no pictographic emoji anywhere in the UI. Typographic
 * status glyphs (check marks, multiplication signs, middots, dashes) remain
 * allowed — they are text, not emoji.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const SRC_ROOT = join(__dirname, '..', '..')
const ALLOWED = /[\u2713\u2717\u2715\u00D7\u00B7\u2014\u2013\u2192\u2190\u25CF\u25CB\u25B2\u25BC]/

/** Emoji and symbol codepoint blocks that must never appear in UI source. */
const EMOJI_PATTERN = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{26FF}\u{2705}\u{274C}\u{2B00}-\u{2BFF}\u{FE0F}\u{1F1E6}-\u{1F1FF}]/gu

function walk(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (entry === '__tests__' || entry === 'node_modules' || entry === '__mocks__') continue
      walk(full, files)
    } else if (/\.(tsx|ts)$/.test(entry) && !entry.endsWith('.test.ts') && !entry.endsWith('.test.tsx')) {
      files.push(full)
    }
  }
  return files
}

it('keeps pictographic emoji out of shipped UI source', () => {
  const offenders: string[] = []
  for (const file of walk(SRC_ROOT)) {
    const content = readFileSync(file, 'utf8')
    for (const match of content.matchAll(EMOJI_PATTERN)) {
      const glyph = match[0]
      if (glyph === undefined) continue
      // Typographic glyphs are permitted; real emoji never are.
      if (ALLOWED.test(glyph)) continue
      const codePoint = glyph.codePointAt(0) ?? 0
      offenders.push(`${file}: U+${codePoint.toString(16).toUpperCase()}`)
    }
  }
  expect(offenders).toEqual([])
})
