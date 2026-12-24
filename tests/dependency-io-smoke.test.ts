/** @jest-environment node */
import ExcelJS from 'exceljs'
import Papa from 'papaparse'
import { Readable } from 'node:stream'

test('reads the same survey coordinates using ordinary and streaming XLSX readers', async () => {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('survey')
  sheet.addRow(['ID', 'Easting', 'Northing'])
  sheet.addRow(['P1', 500000, 9600000])
  const data = await workbook.xlsx.writeBuffer()

  const parsed = new ExcelJS.Workbook()
  await parsed.xlsx.load(data)
  expect(parsed.getWorksheet('survey')?.getCell('B2').value).toBe(500000)

  // ExcelJS uses unzipper.Parse for its streaming API. Verify that the
  // patched, narrowly overridden unzipper retains this read contract.
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(Readable.from([Buffer.from(data)]), {
    worksheets: 'emit',
    sharedStrings: 'cache',
    styles: 'cache',
    entries: 'ignore',
  })
  const observations: ExcelJS.CellValue[] = []
  for await (const worksheet of reader) {
    for await (const row of worksheet) {
      if (row.number === 2) {
        observations.push(row.getCell(1).value, row.getCell(2).value, row.getCell(3).value)
      }
    }
  }
  expect(observations).toEqual(['P1', 500000, 9600000])
})

test('preserves quoted survey identifiers and numeric CSV coordinates', () => {
  const parsed = Papa.parse<{Point: string; E: number; N: number}>(
    'Point,E,N\n"P,1",500000,9600000',
    { header: true, dynamicTyping: true },
  )
  expect(parsed.errors).toEqual([])
  expect(parsed.data).toEqual([{ Point: 'P,1', E: 500000, N: 9600000 }])
})
