import Drawing from 'dxf-writer'
import { assertProjectedCrs, validateCoordinateRange } from '@/lib/spatial/projectCrs'
import { generateLandXML } from './landXmlDocument'
import type { parcelReview } from './parcelReview'

type Review = ReturnType<typeof parcelReview>

export function parcelExchange(plan:Review,job:string,grid:string,revision:string,format:'DXF'|'LandXML'){
  const codes=grid.match(/EPSG:\d+/gi)
  if(codes?.length!==1) throw Error('Enter one supported EPSG code for CAD exchange. Local grid coordinates must first be tied to a declared reference.')
  const crs=assertProjectedCrs(codes[0].toUpperCase())
  if(crs.units!=='metres') throw Error('The exchange requires a projected grid in metres.')
  const points=plan.vertices.map((p,i)=>{
    const range=validateCoordinateRange(p.easting,p.northing,crs.code)
    if(!range.valid) throw Error(plan.names[i]+' lies outside the declared grid.')
    return {name:plan.names[i],easting:p.easting,northing:p.northing,is_control:false}
  })
  const regions=plan.plots.map((p,i)=>({...p,label:'REVIEW_'+String(i+1).padStart(2,'0')}))
  if(plan.reserve) regions.push({...plan.reserve,label:'ROAD_RESERVE'})
  if(format==='LandXML'){
    const xml=generateLandXML({name:job,utm_zone:crs.zone,hemisphere:crs.hemisphere,datum:crs.datum,
      metadata:{revision,status:'Draft for review',sourceCrs:crs.code}},
      points,regions.map(p=>({name:p.label,pointRefs:[...p.ids,p.ids[0]].map(i=>points[i].name),metadata:{area_m2:p.size.toFixed(4)}})))
    if(!xml.includes('epsgCode="'+crs.code.split(':')[1]+'"')) throw Error('LandXML would change the declared reference. Review the source grid.')
    return xml
  }
  const d=new Drawing()
  d.setUnits('Meters')
  const layer='DRAFT_'+crs.code.replace(':','_')
  d.addLayer(layer,7,'CONTINUOUS')
  d.addLayer('PROPOSED_ROAD',30,'CONTINUOUS')
  d.addLayer('INPUT_POINTS',3,'CONTINUOUS')
  d.addLayer('PROPOSED_POINTS',4,'CONTINUOUS')
  for(const region of regions){
    d.setActiveLayer(region.label==='ROAD_RESERVE'?'PROPOSED_ROAD':layer)
    d.drawPolyline(region.ids.map(i=>[points[i].easting,points[i].northing]),true)
  }
  points.forEach((p,i)=>{
    d.setActiveLayer(i<plan.originalCount?'INPUT_POINTS':'PROPOSED_POINTS')
    d.drawPoint(p.easting,p.northing)
  })
  return d.toDxfString()
}
