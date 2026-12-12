/**
 * CSV / spreadsheet formula-injection defence (directive §11.1).
 *
 * A text cell whose first character is `=`, `+`, `-` or `@` is interpreted as
 * a formula by Excel, LibreOffice and Google Sheets. Survey attributes (point
 * names, descriptions, monument text, photo captions) are operator- or
 * device-supplied, so an exported CSV is an injection surface: a cell such as
 * `=HYPERLINK("http://evil","click")` executes when the recipient opens it.
 *
 * The defence is an explicit text prefix (`'`), not deletion: the original
 * value stays readable and round-trips through a spreadsheet as text.
 */

/** Leading characters a spreadsheet treats as the start of a formula. */
const FORMULA_TRIGGER = /^[=+\-@\t\r]/

/**
 * A plain number (optionally signed) is data, not a formula. Prefixing it
 * would turn a real coordinate or elevation into text and corrupt the export,
 * so only non-numeric cells that start with a trigger are neutralised.
 */
const PLAIN_NUMBER = /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/

/** Prefix a formula-like text value so a spreadsheet stores it as text. */
export function neutralizeCsvFormula(value: string): string {
  if (!value) return value
  if (!FORMULA_TRIGGER.test(value)) return value
  if (PLAIN_NUMBER.test(value)) return value
  return `'${value}`
}

/** Quote a text cell (always quoted) after neutralising a formula prefix. */
export function csvTextCell(value: string | null | undefined): string {
  const safe = neutralizeCsvFormula(value ?? '')
  return `"${safe.replace(/"/g, '""')}"`
}

/** Quote only when required (comma, quote, CR/LF) after neutralising. */
export function csvField(value: string | null | undefined): string {
  const safe = neutralizeCsvFormula(value ?? '')
  if (safe === '') return ''
  if (/[",\r\n]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`
  return safe
}
