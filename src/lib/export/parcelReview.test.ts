/** @jest-environment node */
import { writeFileSync } from 'node:fs'
import { parcelExchange } from './parcelExchange'
import { join } from 'node:path'
import { parcelReview, parcelPdf, legHeaders, boundarySchedule } from './parcelReview'

const rectangle=[[0,0],[60,0],[60,40],[0,40]].map(([e,n])=>({easting:500000+e,northing:9600000+n}))
it.each([1,4])('prepares %i plot review',async count=>{
  const plan=parcelReview(rectangle,count,'easting')
  expect(plan.total).toBe(2400)
  expect(plan.vertices).toHaveLength(2+2*count)
  expect(plan.plots.map(p=>p.size)).toEqual(Array(count).fill(2400/count))
  const pdf=await parcelPdf(plan,'SYNTHETIC   /   Kijani Block 7','Local metric test grid','A')
  expect(pdf.getNumberOfPages()).toBe(1)
  const dir=process.env.PARCEL_SAMPLE_DIR
  if(dir){
    writeFileSync(join(dir,'Plots-'+count+'.pdf'),Buffer.from(pdf.output('arraybuffer')))
    writeFileSync(join(dir,'Plots-'+count+'.csv'),[legHeaders,...plan.legs].map(r=>r.join(',')).join('\n'))
  }
})
it('checks unequal widths and reversed winding on both axes',()=>{
  const r=rectangle.map((p,i)=>i===2?{...p,easting:500030}:p).reverse()
  for(const axis of ['northing','easting'] as const){
    const plan=parcelReview([...r,r[0]],7,axis)
    for(const lot of plan.plots) expect(lot.size).toBeCloseTo(1800/7,5)
  }
})
it('rejects concavity for splits and invalid counts',()=>{
  const r=rectangle.slice()
  r.splice(2,0,{easting:500020,northing:9600020})
  expect(()=>parcelReview(r,3,'northing')).toThrow(/convex/)
  expect(()=>parcelReview(rectangle,1.5,'northing')).toThrow()
})

it('prints an irregular five-point review from projected coordinates',async()=>{
  const r=[[6,32],[35,39],[46,16],[19,0],[0,14]].map(([e,n])=>({easting:500000+e,northing:9600000+n}))
  const plan=parcelReview(r,1,'easting')
  const pdf=await parcelPdf(plan,'SYNTHETIC   /   Kijani Block 8','Local metric test grid','A')
  const dir=process.env.PARCEL_SAMPLE_DIR
  if(dir){
    writeFileSync(join(dir,'Plots-5.pdf'),Buffer.from(pdf.output('arraybuffer')))
    writeFileSync(join(dir,'Plots-5.csv'),[legHeaders,...plan.legs].map(r=>r.join(',')).join('\n'))
  }
  expect(pdf.getNumberOfPages()).toBe(1)
})

it('gives a tapered parent four equal areas with unequal frontage',async()=>{
  const ring=[[0,0],[60,0],[56,40],[4,40]].map(([e,n])=>({easting:500000+e,northing:9600000+n}))
  const plan=parcelReview(ring,4,'easting')
  expect(plan.plots.map(l=>l.size)).toEqual([560,560,560,560])
  const pdf=await parcelPdf(plan,'SYNTHETIC   /   Kijani Block 9','Local metric test grid','A')
  const dir=process.env.PARCEL_SAMPLE_DIR
  if(dir){
    writeFileSync(join(dir,'Plots-9.pdf'),Buffer.from(pdf.output('arraybuffer')))
    writeFileSync(join(dir,'Plots-9.csv'),[legHeaders,...plan.legs].map(r=>r.join(',')).join('\n'))
  }
  expect(pdf.getNumberOfPages()).toBe(1)
})

it('keeps the actual demo traverse names and projected grid on the plan',async()=>{
  const {sampleTraverse,CRS}=await import('@/app/demo/survey')
  const sample=sampleTraverse(true)
  const plan=parcelReview(sample.points,1,'easting')
  expect(plan.names).toEqual(['MB1','MB2','MB3','MB4','MB5'])
  const xml=parcelExchange(plan,'Sample Parcel 01',CRS,'A','LandXML')
  const dxf=parcelExchange(plan,'Sample Parcel 01',CRS,'A','DXF')
  expect(xml).toContain('epsgCode="21037"')
  expect(dxf).toContain('DRAFT_EPSG_21037')
  const pdf=await parcelPdf(plan,'SYNTHETIC   /   Sample Parcel 01',CRS,'A')
  const dir=process.env.PARCEL_SAMPLE_DIR
  if(dir){
    writeFileSync(join(dir,'Plots-demo.xml'),xml)
    writeFileSync(join(dir,'Plots-demo.dxf'),dxf)
    writeFileSync(join(dir,'Plots-demo.pdf'),Buffer.from(pdf.output('arraybuffer')))
    writeFileSync(join(dir,'Plots-demo.csv'),[legHeaders,...plan.legs].map(r=>r.join(',')).join('\n'))
  }
  expect(pdf.getNumberOfPages()).toBe(1)
})

it('reconciles road reserve with net lots and checks minimum frontage',async()=>{
  const plan=parcelReview(rectangle,4,'easting',10,15)
  expect(plan.reserve?.size).toBe(600)
  expect(plan.target).toBe(450)
  expect(plan.total).toBe(1800)
  expect(plan.gross).toBe(2400)
  expect(()=>parcelReview(rectangle,4,'easting',10,16)).toThrow(/frontage/)
  expect(()=>parcelReview(rectangle,4,'northing',60)).toThrow(/entire/)
  const pdf=await parcelPdf(plan,'SYNTHETIC   /   Kijani Block 7B','Local metric test grid','A')
  const dir=process.env.PARCEL_SAMPLE_DIR
  if(dir){
    writeFileSync(join(dir,'Plots-access.pdf'),Buffer.from(pdf.output('arraybuffer')))
    writeFileSync(join(dir,'Plots-access.csv'),[legHeaders,...plan.legs].map(r=>r.join(',')).join('\n'))
  }
  expect(pdf.getNumberOfPages()).toBe(1)
})

it('keeps metric coordinates unchanged alongside supplemental international units',()=>{
  const plan=parcelReview(rectangle,1,'easting')
  for (const [language, label] of [['en','Plot'],['fr','Lot'],['ar','القطعة'],['de','Flurstück']] as const) {
    const csv=boundarySchedule(plan,language,true)
    expect(csv.headers[0]).toBe(label)
    expect(csv.rows[0].slice(0,8)).toEqual(plan.legs[0])
    expect(Number(csv.rows[0][8])).toBeCloseTo(196.8504,4)
    expect(Number(csv.rows[0][9])).toBeCloseTo(0.593053,5)
  }
})
