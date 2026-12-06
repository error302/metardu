import type { NamedPoint2D } from '@/lib/engine/types'
import { CONTROL } from './survey'
import { practiceBoundaryLegs } from './practicePlanPdf'

const adjustedPoints: NamedPoint2D[] = [
  { name: 'MB1', easting: CONTROL.easting, northing: CONTROL.northing },
  { name: 'MB2', easting: 257560.24819464766, northing: 9857245.392319767 },
  { name: 'MB3', easting: 257615.24695891808, northing: 9857115.385710515 },
  { name: 'MB4', easting: 257480.24490804263, northing: 9857020.377819544 },
  { name: 'MB5', easting: 257386.24358442743, northing: 9857105.371887414 },
]

describe('practice plan boundary schedule', () => {
  it('derives bearings and distances from the adjusted coordinates', () => {
    const legs = practiceBoundaryLegs(adjustedPoints)

    expect(legs.map(({ from, to }) => ({ from, to }))).toEqual([
      { from: 'MB1', to: 'MB2' },
      { from: 'MB2', to: 'MB3' },
      { from: 'MB3', to: 'MB4' },
      { from: 'MB4', to: 'MB5' },
      { from: 'MB5', to: 'MB1' },
    ])
    expect(legs.map(leg => leg.distance.toFixed(3))).toEqual([
      '154.026', '141.162', '165.082', '126.729', '107.737',
    ])
    expect(legs[0].bearing).toBeCloseTo(76.8686, 4)
    expect(legs[1].bearing).toBeCloseTo(157.0694, 4)
    expect(legs[2].bearing).toBeCloseTo(234.8640, 4)
    expect(legs[3].bearing).toBeCloseTo(312.1192, 4)
    expect(legs[4].bearing).toBeCloseTo(12.8750, 4)
  })

  it('closes the displayed schedule back on the opening station', () => {
    const legs = practiceBoundaryLegs(adjustedPoints)

    expect(legs[0].from).toBe('MB1')
    expect(legs.at(-1)?.to).toBe('MB1')
  })

  it('rejects an open or incomplete boundary', () => {
    expect(() => practiceBoundaryLegs(adjustedPoints.slice(0, 2))).toThrow('A closed boundary needs at least three stations.')
  })
})
