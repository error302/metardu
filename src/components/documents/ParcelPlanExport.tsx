'use client'

import { useSubscription } from '@/lib/subscription/subscriptionContext'
import Link from 'next/link'
import type { StageReference } from '@/lib/workspaces/stageReference'
import { useState } from 'react'
import { downloadCSV, toCSV } from '@/lib/export/helpers'
import type { SimplePolygonPoint } from '@/lib/spatial/simplePolygon'

export function ParcelPlanExport({points,job,grid,revision}:{
  points:SimplePolygonPoint[]
  job:string
  grid:string
  revision:string
}) {
  const {hasFeature}=useSubscription()
  const [language,setLanguage]=useState<'en'|'fr'|'ar'|'de'>('en')
  const [secondary,setSecondary]=useState(false)
  const [lots,setLots]=useState('1')
  const [axis,setAxis]=useState<'easting'|'northing'>('easting')
  const [reserve,setReserve]=useState('')
  const [frontage,setFrontage]=useState('')
  const [planMessage,setPlanMessage]=useState('')
  async function exportPlan(format:'PDF'|'CSV'|'DXF'|'LandXML') {
    try {
      const {parcelReview,parcelPdf,boundarySchedule}=await import('@/lib/export/parcelReview')
      const codes=grid.match(/EPSG:\s*\d+/gi)
      if(codes){
        const {assertProjectedCrs,validateCoordinateRange}=await import('@/lib/spatial/projectCrs')
        if(codes.length!==1) throw Error('Use only one projected grid per drawing.')
        const crs=assertProjectedCrs(codes[0].replace(/\s/g,'').toUpperCase())
        if(crs.units!=='metres' || points.some(p=>!validateCoordinateRange(p.easting,p.northing,crs.code).valid)) throw Error('Check the project grid, units and coordinate order. This tool requires projected metres.')
      }
      const plan=parcelReview(points,Number(lots),axis,Number(lots)>1?Number(reserve):0,Number(lots)>1?Number(frontage):0)
      const file='parcel-review-'+plan.plots.length
      if(format==='PDF') (await parcelPdf(plan,job,grid,revision)).save(file+'.pdf')
      else if(format==='DXF'||format==='LandXML'){
        if(!hasFeature(format==='DXF'?'dxf_export':'landxml')) throw Error('This format requires a paid plan.')
        const {parcelExchange}=await import('@/lib/export/parcelExchange')
        const content=parcelExchange(plan,job,grid,revision,format)
        const url=URL.createObjectURL(new Blob([content],{type:format==='DXF'?'application/dxf':'application/xml'}))
        const link=document.createElement('a')
        link.href=url
        link.download=file+(format==='DXF'?'.dxf':'.xml')
        link.click()
        setTimeout(()=>URL.revokeObjectURL(url),1000)
      }
      else {
        const schedule=boundarySchedule(plan,language,secondary)
        downloadCSV(toCSV(schedule.headers,schedule.rows),file+'.csv')
      }
      setPlanMessage(plan.plots.length+' plot(s) at '+plan.target.toFixed(4)+' m² each. Net '+plan.total.toFixed(4)+' m².'+(plan.reserve?' Road '+plan.reserve.size.toFixed(4)+' m². Gross '+plan.gross.toFixed(4)+' m².':''))
    } catch(error) { setPlanMessage(error instanceof Error ? error.message : 'Check the boundary and retry.') }
  }
  return (<section className="mt-5 space-y-3 rounded-xl border border-[var(--border-color)] p-4">
            <h2 className="font-semibold">Cadastral plan and boundary schedule</h2>
            <p className="text-sm">Use one plot for the existing parcel. Equal-area splits require a convex boundary. Confirm access and local planning rules before use.</p>
            <label className="block">Plots<input className="input" type="number" min="1" max="50" value={lots} onChange={e=>{setLots(e.target.value);setPlanMessage('')}} /></label>
            {Number(lots)>1 && <label className="block">Cut direction<select className="input" value={axis} onChange={e=>{setAxis(e.target.value==='easting'?'easting':'northing');setPlanMessage('')}}><option value="easting">North to south</option><option value="northing">East to west</option></select></label>}
            {Number(lots)>1 && <details>
              <summary className="cursor-pointer py-3">Road reserve and minimum frontage</summary>
              <p className="text-sm">For grid-aligned rectangles only. A strip along the {axis==='easting'?'south':'west'} edge serves every lot. Enter approved widths in metres. External connections and easements require separate review.</p>
              <label className="block">Proposed road width (m)<input className="input" type="number" min="0" step="any" value={reserve} onChange={e=>{setReserve(e.target.value);setPlanMessage('')}} /></label>
              <label className="block">Minimum frontage (m)<input className="input" type="number" min="0" step="any" value={frontage} onChange={e=>{setFrontage(e.target.value);setPlanMessage('')}} /></label>
            </details>}
            <details>
              <summary className="cursor-pointer py-3">CSV language and units</summary>
              <label>Column headings<select value={language} className="input" onChange={e=>setLanguage(e.target.value as typeof language)}>
                <option value="en">English</option><option value="fr">Français</option><option value="ar">العربية</option><option value="de">Deutsch</option>
              </select></label>
              <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={secondary} onChange={e=>setSecondary(e.target.checked)} />Add international feet and acres alongside metres</label>
              <p className="text-sm">Grid coordinates stay in metres. Area repeats on each boundary leg. Count each parcel once.</p>
            </details>
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-primary" onClick={()=>exportPlan('PDF')}>A3 plan PDF</button>
              <button className="btn btn-secondary" onClick={()=>exportPlan('CSV')}>Boundary CSV</button>
              {hasFeature('dxf_export') && <button type="button" className="btn btn-secondary" onClick={()=>exportPlan('DXF')}>Boundary DXF</button>}
              {hasFeature('landxml') && <button type="button" className="btn btn-secondary" onClick={()=>exportPlan('LandXML')}>LandXML linework</button>}
            </div>
            <a href="/projects#branding"  className="inline-block py-2 text-sm underline" target="_blank" rel="noreferrer">Manage company logo</a>
            <p role="status">{planMessage}</p>
          </section>
  )
}

export function ProjectParcelReview({stations,job,reference}:{
  stations?: {pointName?:string;adjustedEasting?: number | null;adjustedNorthing?: number | null}[] | null
  job:string
  reference:StageReference
}) {
  const points=stations?.map(s=>({name:s.pointName,easting:s.adjustedEasting ?? NaN,northing:s.adjustedNorthing ?? NaN}))
  return <details className="my-3">
    <summary className="cursor-pointer py-3 font-medium">Cadastral deliverables · One plot or equal-area plots</summary>
    {reference.source === 'declared' && reference.distanceMode === 'grid' && points && points.length>=3 &&
      points.every(p=>Number.isFinite(p.easting) && Number.isFinite(p.northing))
      ? <>
        <p className="text-sm">Review the adjusted station order before export. Existing point names are retained where supplied.</p>
        <ParcelPlanExport points={points} job={job} grid={reference.code} revision="Draft" />
      </>
      : <p>Declare a metric grid and compute the adjusted boundary first. <Link className="underline" href="/tools/area">Use the standalone coordinate tool</Link> for manual entry.</p>}
  </details>
}
