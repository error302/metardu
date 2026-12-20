/** @jest-environment node */
import {join} from 'node:path'
import {writeFileSync} from 'node:fs'
import {roadRevision} from '../roadRevision'
import {buildRoadSchedules} from '../roadProjectOutputs'
import {roadSchedulePdfSections} from '../roadSchedulePresentation'
import {generateEngineeringSchedulePdf} from '../engineeringSchedulePdf'
import {roadGroundAlignmentKey} from '../roadGroundAssociation'
import type { RoadDesignData } from '@/types/engineering'

const reference = {
  code: 'EPSG:32737',
  verticalDatum: 'SYNTHETIC BM',
  distanceMode: 'grid' as const,
}
const workbenchRoad = (): RoadDesignData => ({
  roadName: 'SYNTHETIC road',
  startChainage: 0,
  datum: 'Declared',
  coordinateSystem: reference.code,
  designSpeed: 40,
  roadClass: 'C',
  ips: [
    { id: 'a', name: 'Start', easting: 500000, northing: 9500000, radius: 0 },
    { id: 'b', name: 'End', easting: 500000, northing: 9500020, radius: 0 },
  ],
  vips: [
    { id: 'v1', chainage: 0, reducedLevel: -1 },
    { id: 'v2', chainage: 20, reducedLevel: -1 },
  ],
  crossSectionTemplate: {
    carriagewayWidth: 6,
    shoulderWidth: 0,
    camber: 0,
    subgradeDepth: 0,
    cutSlope: '1:1',
    fillSlope: '1:1',
  },
  stations: [0, 20].map((chainage) => ({
    chainage,
    groundLevel: 0,
    designLevelSource: 'vertical-alignment',
    groundProfile: [
      { offset: -10, level: 0 },
      { offset: 0, level: 0 },
      { offset: 10, level: 0 },
    ],
  })),
})

it('versions the source across targets and quantities and blocks stale measured ground',async()=>{
  const road=workbenchRoad()
  road.groundSectionAlignmentKey=roadGroundAlignmentKey(road)
  const revision=()=>roadRevision('synthetic',road,reference.code,reference.verticalDatum,reference.distanceMode)
  const id=await revision()
  const data=buildRoadSchedules(road,reference.code,reference.verticalDatum)
  expect(data.centrelineSetout.rows).toHaveLength(2)
  expect(data.earthworks.rows[1][7]).toBeCloseTo(140)
  const dir=process.env.PARCEL_SAMPLE_DIR
  if(dir){
    const pdf=generateEngineeringSchedulePdf({
      projectName:'SYNTHETIC   /   20 m test reach',title:'Road survey   /   Station review',
      coordinateReference:reference.code+'   /   Grid metres   /   '+reference.verticalDatum,
      revision:id.slice(0,16),sections:roadSchedulePdfSections([data.centrelineSetout,data.earthworks,data.profiles]),
      notes:['Source SHA-256 '+id,'Constant 1.000 m cut over a 6.000 m formation with 1 in 1 side slopes. Check area 7.000 m² per section. Expected cut 140.000 m³.']
    })
    writeFileSync(join(dir,'Road-review.pdf'),pdf)
  }
  road.ips[1].easting+=1
  expect(await revision()).not.toBe(id)
  const after=buildRoadSchedules(road,reference.code,reference.verticalDatum)
  expect(after.earthworks.rows).toHaveLength(0)
  expect(after.centrelineSetout.rows).toHaveLength(0)
})
