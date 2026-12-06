import { PDFDocument } from 'pdf-lib'
import type { jsPDF } from 'jspdf'
import { exportSample } from './exports'
import { sampleTraverse } from './survey'

let mockCapturedPdf: Buffer | undefined

jest.mock('jspdf', () => {
  const actual = jest.requireActual<typeof import('jspdf')>('jspdf')
  const ActualJsPdf = actual.jsPDF
  const CapturingJsPdf = class extends ActualJsPdf {
    constructor(...args: unknown[]) {
      super(...(args as []))
      this.save = (function (this: jsPDF, _filename: string): jsPDF {
        mockCapturedPdf = Buffer.from(this.output('arraybuffer'))
        return this
      }) as unknown as jsPDF['save']
    }
  }
  return {
    ...actual,
    jsPDF: CapturingJsPdf,
  }
})

async function generatePracticePdf(): Promise<Uint8Array> {
  mockCapturedPdf = undefined
  await exportSample('pdf', sampleTraverse(true))
  if (!mockCapturedPdf) throw new Error('The practice PDF did not reach its download boundary.')
  return new Uint8Array(mockCapturedPdf)
}

describe('guided demo practice plan', () => {
  it('creates one A3 landscape sheet with practice metadata', async () => {
    const bytes = await generatePracticePdf()
    const document = await PDFDocument.load(bytes)
    const page = document.getPage(0)

    expect(document.getPageCount()).toBe(1)
    expect(page.getWidth()).toBeCloseTo(1190.55, 1)
    expect(page.getHeight()).toBeCloseTo(841.89, 1)
    expect(document.getTitle()).toBe('METARDU | Sample Parcel 01 | Practice Boundary Plan')
  })
})
