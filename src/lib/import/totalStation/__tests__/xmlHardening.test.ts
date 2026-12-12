import { parseLandXML } from '../parseLandXML'
import { parseJobXML } from '../parseJobXML'

const LANDXML_SAMPLE = `<?xml version="1.0"?>
<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" version="1.2">
  <Units>
    <Metric linearUnit="meter" angularUnit="decimal degrees" />
  </Units>
  <CgPoints>
    <CgPoint name="BP1" code="IRON_PIN">9860100.500 254100.250 1650.000</CgPoint>
    <CgPoint name="BP2" code="TREE">9860250.750 254220.800 1655.200</CgPoint>
  </CgPoints>
</LandXML>`

const JOBXML_SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<JOBFile JobName="ControlSurvey">
  <PointRecord>
    <Name>TP01</Name>
    <Grid><East>984321.456</East><North>1234567.890</North><Elev>1542.345</Elev></Grid>
    <Code>A&amp;B</Code>
  </PointRecord>
</JOBFile>`

/** Classic billion-laughs entity expansion. */
const BILLION_LAUGHS = `<?xml version="1.0"?>
<!DOCTYPE lolz [
  <!ENTITY lol "lol">
  <!ENTITY lol1 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;">
  <!ENTITY lol2 "&lol1;&lol1;&lol1;&lol1;&lol1;&lol1;&lol1;&lol1;&lol1;&lol1;">
  <!ENTITY lol3 "&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;">
  <!ENTITY lol4 "&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;">
  <!ENTITY lol5 "&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;">
  <!ENTITY lol6 "&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;">
  <!ENTITY lol7 "&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;">
  <!ENTITY lol8 "&lol7;&lol7;&lol7;&lol7;&lol7;&lol7;&lol7;&lol7;&lol7;&lol7;">
  <!ENTITY lol9 "&lol8;&lol8;&lol8;&lol8;&lol8;&lol8;&lol8;&lol8;&lol8;&lol8;">
]>
<LandXML><CgPoints><CgPoint name="X">&lol9;</CgPoint></CgPoints></LandXML>`

describe('untrusted XML hardening', () => {
  describe('parseLandXML', () => {
    test('still parses a normal LandXML document', () => {
      const parsed = parseLandXML(LANDXML_SAMPLE)

      expect(parsed.records).toHaveLength(2)
      expect(parsed.records[0]).toMatchObject({
        pointId: 'BP1',
        northing: 9860100.5,
        easting: 254100.25,
        elevation: 1650,
        code: 'IRON_PIN',
      })
      expect(parsed.errors).toEqual([])
    })

    test('rejects a billion-laughs entity document without expanding it', () => {
      const parsed = parseLandXML(BILLION_LAUGHS)

      expect(parsed.records).toHaveLength(0)
      expect(parsed.pointCount).toBe(0)
      expect(parsed.errors.length).toBeGreaterThan(0)
    })

    test('rejects content beyond the configured size limit', () => {
      const parsed = parseLandXML(LANDXML_SAMPLE, { maxContentLength: 16 })

      expect(parsed.records).toHaveLength(0)
      expect(parsed.errors.length).toBeGreaterThan(0)
    })

    test('does not count predefined entities against the entity budget', () => {
      const xml = `<LandXML><CgPoints><CgPoint name="P1" code="${'&amp;'.repeat(200)}">1 2 3</CgPoint></CgPoints></LandXML>`

      const parsed = parseLandXML(xml)

      expect(parsed.errors).toEqual([])
      expect(parsed.records).toHaveLength(1)
      expect(parsed.records[0].code).toBe('&'.repeat(200))
    })
  })

  describe('parseJobXML', () => {
    test('still parses a normal JobXML document and resolves standard entities', () => {
      const parsed = parseJobXML(JOBXML_SAMPLE)

      expect(parsed.ok).toBe(true)
      expect(parsed.jobName).toBe('ControlSurvey')
      expect(parsed.records).toHaveLength(1)
      expect(parsed.records[0]).toMatchObject({
        pointId: 'TP01',
        easting: 984321.456,
        northing: 1234567.89,
        elevation: 1542.345,
        code: 'A&B',
      })
    })

    test('rejects a billion-laughs entity document without expanding it', () => {
      const parsed = parseJobXML(BILLION_LAUGHS)

      expect(parsed.ok).toBe(false)
      expect(parsed.records).toHaveLength(0)
    })

    test('rejects content beyond the configured size limit', () => {
      const parsed = parseJobXML(JOBXML_SAMPLE, { maxContentLength: 16 })

      expect(parsed.ok).toBe(false)
      expect(parsed.records).toHaveLength(0)
    })
  })
})
