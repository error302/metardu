/** @jest-environment node */
import { buildPrintDocument, type PrintMeta } from '../buildPrintDocument'
import type { SurveyingCountry } from '@/lib/country/standards'

const base: PrintMeta = {
  title: 'Synthetic computation sheet',
  projectName: 'Example project',
  surveyorName: 'Example surveyor',
  regNo: 'REG-001',
  date: '2026-11-29',
}

describe('shared print shell certification and jurisdiction', () => {
  it('is draft-only by default and never asserts accuracy on the surveyor behalf', () => {
    const html = buildPrintDocument('<p>result</p>', base)

    expect(html).toContain('DRAFT — NOT CERTIFIED')
    expect(html).not.toMatch(/I certify/i)
    expect(html).not.toMatch(/accurate and correct/i)
    expect(html).not.toContain('Cap. 299')
    expect(html).not.toContain('ISK/EBK')
    expect(html).not.toContain('Survey Regulations 1994, Regulation 3(2)')
  })

  it('shows a declared jurisdiction without inventing applicable standards', () => {
    const html = buildPrintDocument('<p>result</p>', { ...base, jurisdiction: 'kenya' })

    expect(html).toContain('Jurisdiction: Kenya')
    expect(html).toContain('Applicable standards: Not declared')
    expect(html).not.toContain('Cap. 299')
  })

  it('marks an undeclared jurisdiction honestly', () => {
    const html = buildPrintDocument('<p>result</p>', base)

    expect(html).toContain('Jurisdiction: Not declared')
    expect(html).toContain('Applicable standards: Not declared')
  })

  it('renders an explicit attestation without prewritten certification wording', () => {
    const html = buildPrintDocument('<p>result</p>', {
      ...base,
      jurisdiction: 'kenya',
      certification: {
        signedName: 'Named surveyor',
        registration: 'REG-999',
        jurisdiction: 'kenya',
        date: '2026-11-29',
      },
    })

    expect(html).toContain("Surveyor's declaration")
    expect(html).toContain('Named surveyor')
    expect(html).toContain('REG-999')
    expect(html).not.toMatch(/I certify/i)
    expect(html).not.toContain('Cap. 299')
  })

  it('fails closed to draft when an attestation names an unknown jurisdiction', () => {
    const html = buildPrintDocument('<p>result</p>', {
      ...base,
      certification: {
        signedName: 'Named surveyor',
        registration: 'REG-999',
        jurisdiction: 'atlantis' as SurveyingCountry,
        date: '2026-11-29',
      },
    })

    expect(html).toContain('DRAFT — NOT CERTIFIED')
    expect(html).not.toContain("Surveyor's declaration")
  })
})
