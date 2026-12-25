import { isSimplePolygonRing, type SimplePolygonPoint as Point } from '@/lib/spatial/simplePolygon'
import { markSheet, sheetBrand } from './sheetBrand'

const same = (a: Point,b: Point) => Math.hypot(a.easting-b.easting,a.northing-b.northing)<1e-8
const cross = (a:Point,b:Point,c:Point) => (b.easting-a.easting)*(c.northing-a.northing)-(b.northing-a.northing)*(c.easting-a.easting)
const area = (r:Point[]) => Math.abs(r.reduce((s,p,i)=>s+cross(r[0],p,r[(i+1)%r.length]),0))/2

export function parcelReview(input:(Point & {name?:string})[], count:number, axis:'easting'|'northing',reserveWidth=0,minFrontage=0) {
  const parent = input.length>1 && same(input[0],input[input.length-1]) ? input.slice(0,-1) : input
  if (!Number.isInteger(count) || count<1 || count>50) throw Error('Choose 1 to 50 plots.')
  if(![reserveWidth,minFrontage].every(v=>Number.isFinite(v)&&v>=0)) throw Error('Enter non-negative widths in metres.')
  const along=axis==='easting'?'northing':'easting'
  const low=Math.min(...parent.map(p=>p[along]))
  const high=Math.max(...parent.map(p=>p[along]))
  if(reserveWidth || minFrontage) {
    if(count<2 || parent.length!==4 || !parent.every((p,i)=>{
      const q=parent[(i+1)%4]
      return p.easting===q.easting || p.northing===q.northing
    }) || !isSimplePolygonRing(parent)) throw Error('Road and frontage checks require a grid-aligned rectangle with four corners.')
    if(reserveWidth>=high-low) throw Error('The road would consume the entire parcel.')
    if(extent(parent.map(p=>p[axis]))/count+1e-9<minFrontage) throw Error('The proposed plots are narrower than the declared minimum frontage.')
  }
  const ring=parent.map(p=>reserveWidth && p[along]===low ? {...p,[along]:low+reserveWidth,name:undefined} : p)
  if (ring.length<3 || ring.some(p=>!Number.isFinite(p.easting)||!Number.isFinite(p.northing)) || !isSimplePolygonRing(ring)) throw Error('Check the ordered boundary coordinates.')
  const turns = ring.map((p,i)=>cross(p,ring[(i+1)%ring.length],ring[(i+2)%ring.length]))
  if (count>1 && turns.some(t=>t>1e-9) && turns.some(t=>t< -1e-9)) throw Error('Equal cuts require a convex boundary. Review recesses and access manually.')
  const total=area(ring), target=total/count
  if (!Number.isFinite(total) || target<0.01) throw Error('Check the grid units and plot count.')
  const clip=(r:Point[],cut:number,left:boolean)=>{
    const out:Point[]=[]
    r.forEach((a,i)=>{
      const b=r[(i+1)%r.length]
      const d=a[axis]-cut, e=b[axis]-cut
      if (left ? d<=0 : d>=0) out.push(a)
      if (d*e<0) {
        const f=d/(d-e)
        out.push({easting:a.easting+f*(b.easting-a.easting),northing:a.northing+f*(b.northing-a.northing),[axis]:cut})
      }
    })
    return out.filter((p,i)=>!same(p,out[(i+1)%out.length]))
  }
  // Bisect cumulative areas on the original ring. Adjacent lots share one cut.
  const coords=ring.map(p=>p[axis])
  const cuts=Array.from({length:count-1},(_,i)=>{
    let lo=Math.min(...coords),hi=Math.max(...coords)
    for(let j=0;j<60;j++) {
      const mid=(lo+hi)/2
      if(area(clip(ring,mid,true))<target*(i+1)) lo=mid
      else hi=mid
    }
    return (lo+hi)/2
  })
  const vertices:Point[]=parent.slice()
  const plots=Array.from({length:count},(_,i)=>{
    let r=i ? clip(ring,cuts[i-1],false) : ring
    if(i<count-1) r=clip(r,cuts[i],true)
    const ids=r.map(p=>{
      const k=vertices.findIndex(q=>same(p,q))
      return k<0 ? vertices.push(p)-1 : k
    })
    const points=ids.map(k=>vertices[k])
    const size=area(points)
    if(!isSimplePolygonRing(points)||!Number.isFinite(size)||Math.abs(size-target)>0.0001) throw Error('Plot check failed. Review the boundary or cut direction.')
    return {ids,size}
  })
  if(Math.abs(plots.reduce((a,p)=>a+p.size,0)-total)>0.0001) throw Error('Parcel areas do not reconcile.')
  const gross=area(parent)
  let reserve:{ids:number[];size:number}|null=null
  if(reserveWidth){
    const byAxis=(a:number,b:number)=>vertices[a][axis]-vertices[b][axis]
    const all=vertices.map((_,i)=>i)
    const outer=all.filter(i=>vertices[i][along]===low).sort(byAxis)
    const inner=all.filter(i=>Math.abs(vertices[i][along]-low-reserveWidth)<1e-8).sort(byAxis).reverse()
    const ids=[...outer,...inner]
    const size=area(ids.map(i=>vertices[i]))
    if(inner.length!==count+1||outer.length!==2||Math.abs(total+size-gross)>0.0001) throw Error('Access strip does not reconcile with the original boundary.')
    reserve={ids,size}
  }
  const names=vertices.map((_,i)=>parent[i]?.name?.trim() || 'P'+(i+1))
  if(new Set(names).size!==names.length || names.some(n=>!/^([A-Za-z0-9][A-Za-z0-9_.-]{0,9})$/.test(n))) throw Error('Use unique short point identifiers, avoiding clashes with proposed P numbers.')
  const legs=(reserve?[...plots,reserve]:plots).flatMap(({ids,size},i)=>ids.map((id,k)=>{
    const next=ids[(k+1)%ids.length], p=vertices[id], q=vertices[next]
    const de=q.easting-p.easting,dn=q.northing-p.northing
    return [i===count?'ROAD':String(i+1),size.toFixed(4),names[id],names[next],p.easting.toFixed(6),p.northing.toFixed(6),String(Number(((Math.atan2(de,dn)*180/Math.PI+360)%360).toFixed(6))%360),Math.hypot(de,dn).toFixed(4)]
  }))
  return {vertices,plots,total,target,legs,axis,names,reserve,gross,reserveWidth,originalCount:parent.length}
}

export const legHeaders=['Plot','Area (m²)','From','To','From E (m)','From N (m)','Grid azimuth (deg)','Length (m)']

export function boundarySchedule(plan:ReturnType<typeof parcelReview>,language:'en'|'fr'|'ar'|'de'='en',secondary=false) {
  const labels={
    en:legHeaders,
    fr:['Lot','Superficie (m²)','Départ','Arrivée','Est initial (m)','Nord initial (m)','Azimut de grille (°)','Longueur (m)'],
    ar:['القطعة','المساحة (م²)','من','إلى','إحداثي شرق البداية (م)','إحداثي شمال البداية (م)','سمت الشبكة (درجة)','الطول (م)'],
    de:['Flurstück','Fläche (m²)','Von','Nach','Ostwert Anfang (m)','Nordwert Anfang (m)','Gitterazimut (Grad)','Länge (m)'],
  }
  if(!secondary) return {headers:labels[language],rows:plan.legs}
  return {headers:[...labels[language],'ft (international)','ac (international)'],
    rows:plan.legs.map(row=>[...row,(Number(row[7])/0.3048).toFixed(4),(Number(row[1])/4046.8564224).toFixed(7)])}
}

const scales = [250,500,1000,2500,5000,10000,25000,50000,100000,250000]
const hectares = (m2:number) => (m2/10000).toFixed(m2<=10000?4:m2<=100000?3:2)
const pad = (n:number) => String(n).padStart(2,'0')
function bearing(e:number,n:number) {
  const seconds = Math.round((Math.atan2(e,n)*180/Math.PI+360)*3600) % 1296000
  return String(Math.floor(seconds/3600)).padStart(3,'0')+'°'+pad(Math.floor(seconds/60)%60)+"'"+pad(seconds%60)+'"'
}

type XY = {x:number;y:number}
const extent = (v:number[]) => Math.max(...v)-Math.min(...v)
function contains(r:XY[],x:number,y:number) {
  let inside=false
  r.forEach((a,i)=>{
    const b=r[(i+1)%r.length]
    if ((a.y>y)!==(b.y>y) && x<a.x+(b.x-a.x)*(y-a.y)/(b.y-a.y)) inside=!inside
  })
  return inside
}

// A3 review drawing. Preserve one metric scale in both axes, including on irregular sites.
export async function parcelPdf(plan:ReturnType<typeof parcelReview>,job:string,grid:string,revision:string) {
  const {vertices,plots,total,target,names}=plan
  if(/[^\x20-\x7e\xa0-\xff]/.test(job+grid+revision)) throw Error('This sheet font cannot print a character in the title block. Use a Latin transcription for this draft.')
  if(new Set(vertices.map(p=>p.easting.toFixed(2)+','+p.northing.toFixed(2))).size!==vertices.length) throw Error('Two points would have identical printed coordinates. Use the full precision schedule.')
  const east=vertices.map(p=>p.easting), north=vertices.map(p=>p.northing)
  const scale=scales.find(s=>extent(east)*1000/s<=240.001 && extent(north)*1000/s<=164.001)
  if(!scale || target*1e6/(scale*scale)<500) throw Error('This layout needs a larger sheet or detail insets. Export the boundary CSV for review.')
  const k=1000/scale, step=scale/10
  const centreE=Math.min(...east)+extent(east)/2, centreN=Math.min(...north)+extent(north)/2
  const X=(e:number)=>156+(e-centreE)*k
  const Y=(n:number)=>150-(n-centreN)*k
  const xy=vertices.map(p=>({x:X(p.easting),y:Y(p.northing)}))
  const {default:PDF}=await import('jspdf')
  const doc=new PDF({orientation:'landscape',format:'a3',unit:'mm',compress:true})
  const brand=await sheetBrand()
  const ink='#173e34', green='#12624e', muted='#46645c', light='#aec4ba', white='#ffffff', gold='#9a4c1c'
  const line=(x:number,y:number,u:number,v:number,color=light,w=0.22)=>doc.setDrawColor(color).setLineWidth(w).line(x,y,u,v)
  const fill=(x:number,y:number,w:number,h:number,color:string)=>doc.setFillColor(color).rect(x,y,w,h,'F')
  function text(s:string,x:number,y:number,size=10,color=ink,bold=false,align:'left'|'center'|'right'='left',width=400) {
    doc.setFont('helvetica',bold?'bold':'normal').setFontSize(size).setTextColor(color)
    if(doc.getTextWidth(s)>width || /[\r\n]/.test(s)) throw Error('Shorten the sheet title, grid or revision to fit the drawing.')
    doc.text(s,x,y,{align})
  }
  const cap=(s:string,x:number,y:number)=>text(s,x,y,8.5,muted,true)
  const coordPages=1+Math.ceil(Math.max(0,vertices.length-12)/24)
  const lengthRows:string[][]=[]
  let pages=coordPages
  const title=plots.length>1?'Equal-area subdivision':'Parcel boundary plan'
  doc.setProperties({title:title+' | '+job,subject:'Cadastral review drawing'})
  function frame(page:number) {
    doc.setDrawColor(ink).setLineWidth(.45).rect(10,10,400,277)
    fill(10.2,10.2,3,28.6,green)
    cap('CADASTRAL SURVEY    /    REVIEW DRAWING',19,20)
    text(page===1?title:page>coordPages?'Boundary details':'Coordinate register',19,32,22,ink,true)
    line(148,15,148,34)
    cap('PROJECT   /   SITE',155,20)
    text(job.trim()||'Unspecified parcel',155,31,14,ink,true,'left',182)
    line(345,15,345,34)
    if(brand==='free') text('METARDU',377,27,16,green,true,'center')
    else markSheet(doc,brand,351,15,53,18)
    line(10,39,410,39,ink,.4)
    line(10,264,410,264,ink,.4)
    for(const x of [155,221,290,350]) line(x,264,x,287)
    cap('COORDINATE REFERENCE',16,272)
    text(grid.trim()||'Unspecified metric grid',16,281,11,ink,true,'left',134)
    cap('PRINT   /   A3 AT 100%',161,272)
    text(page===1?'1 : '+scale:'Schedule',161,281,12,ink,true)
    cap('ISSUE STATUS',227,272)
    text('DRAFT FOR REVIEW',227,281,11,gold,true)
    cap('REVISION',296,272)
    text(revision.trim()||'Unassigned',296,281,11,ink,true,'left',48)
    cap('SHEET',356,272)
    text(pad(page)+'   /   '+pad(pages),356,281,12,ink,true)
  }
  fill(10.3,39.3,291.5,224.4,'#f7faf6')
  line(302,39,302,264,ink,.4)
  const regions=plan.reserve?[...plots,plan.reserve]:plots
  regions.forEach(({ids},i)=>{
    const path=ids.map(id=>xy[id])
    doc.setFillColor(i===plots.length?'#f3e5cf':i%2?'#d9ebe3':'#c6e1d4')
    doc.lines(path.slice(1).map((b,j)=>[b.x-path[j].x,b.y-path[j].y]),path[0].x,path[0].y,[1,1],'F',true)
  })
  // Grid marks are anchored to grid coordinates, never to the paper edge.
  for(let j=-10;j<=11;j++){
    const e=(Math.floor(centreE/(step/5))+j)*step/5
    const n=(Math.floor(centreN/(step/5))+j)*step/5
    const x=X(e), y=Y(n)
    const major=(v:number)=>Math.abs(v/step-Math.round(v/step))<1e-7
    if(x>20 && x<280){
      line(x,48,x,248,major(e)?'#99b9aa':'#bcd3c8',major(e)?.2:.09)
      if(major(e) && x>26 && x<286) text(Math.round(e)+' E',x,46,8.5,muted,false,'center')
    }
    if(y>=48 && y<=248){
      line(20,y,280,y,major(n)?'#99b9aa':'#bcd3c8',major(n)?.2:.09)
      if(major(n) && y>58 && y<237) {
        doc.setFont('helvetica','normal').setFontSize(8.5).setTextColor(muted)
        doc.text(Math.round(n)+' N',16,y+8,{angle:90})
      }
    }
  }
  text('N',288,49,12,ink,true,'center')
  line(288,53,288,69,ink,.52)
  doc.setFillColor(ink).triangle(288,52,284.8,61,288,59,'F')
  line(288,52,291.2,61,ink,.35)
  line(291.2,61,288,59,ink,.35)
  text('GRID',288,74,8,muted,true,'center')
  const bar=step/5
  for(let j=0;j<4;j++){
    fill(23+20*j,249,20,2.6,j%2?white:ink)
    doc.setDrawColor(ink).setLineWidth(.23).rect(23+20*j,249,20,2.6)
  }
  for(let j=0;j<=4;j++) text(String(bar*j)+(j===4?' m':''),23+j*20,257,9,ink,false,'center')
  text('Major grid  '+step+' m     /     Minor grid  '+bar+' m     /     Grid north',292,256,9,muted,false,'right')
  const edges=new Map<string,{a:number;b:number;shared:boolean}>()
  regions.forEach(({ids})=>ids.forEach((a,i)=>{
    const b=ids[(i+1)%ids.length]
    const key=[Math.min(a,b),Math.max(a,b)].join('/')
    const prior=edges.get(key)
    if(prior) prior.shared=true
    else edges.set(key,{a,b,shared:false})
  }))
  const boxes:{x:number;y:number;w:number;h:number}[]=[]
  const clear=(x:number,y:number,w:number,h:number)=>!boxes.some(b=>Math.abs(x-b.x)<(b.w+w)/2+.6 && Math.abs(y-b.y)<(b.h+h)/2+.6)
  const noRoom=()=>Error('The lettering would overlap. Try fewer parcels or another cut direction, or use the CSV for a detail drawing.')
  edges.forEach(({a,b,shared})=>{
    const p=xy[a],q=xy[b],u=vertices[a],v=vertices[b]
    line(p.x,p.y,q.x,q.y,shared?green:ink,shared?.42:.65)
    const dx=q.x-p.x,dy=q.y-p.y,d=Math.hypot(dx,dy)
    const de=v.easting-u.easting,dn=v.northing-u.northing
    const az=bearing(de,dn), len=Math.hypot(de,dn).toFixed(2)+' m'
    const mx=(p.x+q.x)/2,my=(p.y+q.y)/2
    const reverse=dx<0 || (dx===0 && dy>0)
    const cos=dx/d*(reverse?-1:1),sin=dy/d*(reverse?-1:1)
    const angle=Math.atan2(-sin,cos)*180/Math.PI
    doc.setFont('helvetica','bold').setFontSize(10).setTextColor(ink)
    const w=Math.max(doc.getTextWidth(az),doc.getTextWidth(len))+2
    const bw=w*Math.abs(cos)+13*Math.abs(sin),bh=w*Math.abs(sin)+13*Math.abs(cos)
    if(d<w+12 || !clear(mx,my,bw,bh)){
      lengthRows.push([names[a],names[b],az,len])
      return
    }
    boxes.push({x:mx,y:my,w:bw,h:bh})
    function along(value:string,h:number) {
      const half=doc.getTextWidth(value)/2
      doc.text(value,mx-half*cos-h*sin,my-half*sin+h*cos,{angle})
    }
    along(az,-2.4)
    along(len,5)
    const sign=reverse?-1:1
    const tx=mx+sign*2*cos,ty=my+sign*2*sin
    doc.setFillColor(ink).triangle(tx,ty,tx-sign*4*cos+sin,ty-sign*4*sin-cos,tx-sign*4*cos-sin,ty-sign*4*sin+cos,'F')
  })
  function marker(x:number,y:number,added:boolean,start=false){
    doc.setLineWidth(.48).setDrawColor(added?green:white).setFillColor(added?white:green).circle(x,y,start?2.1:1.45,'FD')
    if(start) doc.setLineWidth(.25).setDrawColor(green).circle(x,y,2.6)
  }
  xy.forEach(({x,y},i)=>{
    if(!clear(x,y,4,4)) throw noRoom()
    boxes.push({x,y,w:4,h:4})
    marker(x,y,i>=plan.originalCount,i===0)
  })
  xy.forEach(({x,y},i)=>{
    const away=y<150?-1:1
    const side=x<156?-1:1
    doc.setFont('helvetica','bold').setFontSize(10)
    const labelWidth=Math.max(9,doc.getTextWidth(names[i])+1)
    const choice=[[0,away*7],[side*7,away*5],[side*8,0],[-side*7,away*5],[0,-away*7],[-side*8,0]].find(([dx,dy])=>
      clear(x+dx,y+dy,labelWidth,4) && x+dx+labelWidth/2<286 && x+dx-labelWidth/2>19 && y+dy<242 && y+dy>54)
    if(!choice) throw noRoom()
    const [dx,dy]=choice
    boxes.push({x:x+dx,y:y+dy,w:labelWidth,h:4})
    const region=regions.findIndex(r=>contains(r.ids.map(k=>xy[k]),x+dx,y+dy))
    const background=region<0?'#f7faf6':region===plots.length?'#f3e5cf':region%2?'#d9ebe3':'#c6e1d4'
    fill(x+dx-labelWidth/2,y+dy-2.1,labelWidth,4.2,background)
    text(names[i],x+dx,y+dy+1.2,10,ink,true,'center')
  })
  plots.forEach(({ids,size},i)=>{
    const ring=ids.map(id=>xy[id])
    const xs=ring.map(p=>p.x),ys=ring.map(p=>p.y)
    const cx=Math.min(...xs)+extent(xs)/2,cy=Math.min(...ys)+extent(ys)/2
    const options=Array.from({length:441},(_,j)=>[j%21-10,Math.floor(j/21)-10])
      .sort(([a,b],[c,d])=>a*a+b*b-c*c-d*d)
    const areaLabel=hectares(size)+' ha'
    const metric=size.toFixed(2)+' m²'
    doc.setFont('helvetica','bold').setFontSize(13)
    const width=Math.max(33,doc.getTextWidth(areaLabel)+2,doc.getTextWidth(metric)+2)
    const pos=options.map(([a,b])=>[cx+a*extent(xs)/22,cy+b*extent(ys)/22]).find(([x,y])=>
      clear(x,y,width,24) && [-1,0,1].every(dx=>[-1,0,1].every(dy=>contains(ring,x+dx*width/2,y+dy*12))))
    if(!pos) throw noRoom()
    const [x,y]=pos
    boxes.push({x,y,w:width,h:24})
    fill(x-width/2,y-11,width,23,i%2?'#d9ebe3':'#c6e1d4')
    text(plots.length===1?'P A R C E L':'R E F    '+pad(i+1),x,y-6,11,green,true,'center')
    text(areaLabel,x,y+2,15,ink,true,'center')
    text(metric,x,y+9,10,muted,false,'center')
  })
  if(plan.reserve){
    const r=plan.reserve.ids.map(i=>xy[i])
    const x=(Math.min(...r.map(p=>p.x))+Math.max(...r.map(p=>p.x)))/2
    const y=(Math.min(...r.map(p=>p.y))+Math.max(...r.map(p=>p.y)))/2
    const horizontal=plan.axis==='easting'
    const label='PROPOSED ROAD RESERVE   /   '+plan.reserveWidth+' m'
    doc.setFont('helvetica','bold').setFontSize(10).setTextColor(gold)
    const w=doc.getTextWidth(label)
    if(plan.reserveWidth*k<20 || w+20>extent(r.map(p=>horizontal?p.x:p.y)) || !clear(x,y,horizontal?w:5,horizontal?5:w)) throw noRoom()
    if(horizontal) fill(x-w/2-2,y-3,w+4,6,'#f3e5cf')
    else fill(x-3,y-w/2-2,6,w+4,'#f3e5cf')
    doc.text(label,horizontal?x-w/2:x+1,horizontal?y+1:y+w/2,{angle:horizontal?0:90})
  }
  function section(y:number,label:string){
    fill(302.2,y,107.5,11,ink)
    text(label,308,y+7.1,10,white,true)
  }
  section(39.2,'01    /    AREA SUMMARY')
  const perimeter=vertices.slice(0,plan.originalCount).reduce((sum,p,i)=>{
    const q=vertices[(i+1)%plan.originalCount]
    return sum+Math.hypot(q.easting-p.easting,q.northing-p.northing)
  },0)
  const summary=plan.reserve?[['Gross area',hectares(plan.gross)+' ha'],['Road reserve',hectares(plan.reserve.size)+' ha'],['Net area',hectares(total)+' ha']]:plots.length===1 ? [['Area',hectares(total)+' ha'],['Perimeter',perimeter.toFixed(2)+' m'],['Boundary vertices',String(plan.originalCount)]] : [['Parent area',hectares(total)+' ha'],['Parcels',String(plots.length)],['Area per parcel',hectares(target)+' ha']]
  summary.forEach(([label,value],i)=>{
    text(label,308,59+i*8,10,muted)
    text(value,404,59+i*8,11,ink,true,'right')
  })
  text(plan.reserve?plots.length+' parcels at approx. '+hectares(target)+' ha each':'Approximate grid areas. No reserve deducted.',308,84,9,muted)
  section(89,'02    /    GRID COORDINATES')
  cap('POINT',308,107)
  cap('EASTING (m)',334,107)
  cap('NORTHING (m)',372,107)
  function row(i:number,y:number,x=308) {
    const p=vertices[i]
    if(i%2===0) fill(x-2,y-4.8,100,5.8,'#edf4f0')
    text(names[i],x,y,10,green,true,'left',17)
    text(p.easting.toFixed(2),x+51,y,10,ink,false,'right',34)
    text(p.northing.toFixed(2),x+96,y,10,ink,false,'right',38)
  }
  vertices.slice(0,12).forEach((_,i)=>row(i,115+i*6))
  if(vertices.length>12) text('Additional points on sheet 02',308,187,8,muted)
  const keyY=Math.max(143,115+Math.min(vertices.length,12)*6+(vertices.length>12?4:0))
  section(keyY,'03    /    DRAWING KEY')
  marker(311,keyY+19,false,true)
  text(names[0]+'    Start of input boundary',319,keyY+20,10)
  marker(311,keyY+27,false)
  text('Input vertex',319,keyY+28,10)
  if(plots.length>1){
    marker(311,keyY+35,true)
    text('Proposed intersection',319,keyY+36,10)
  }
  else {
    line(308,keyY+35,315,keyY+35,ink,.65)
    text('Survey boundary',319,keyY+36,10)
  }
  line(308,keyY+43,315,keyY+43,ink,.5)
  doc.setFillColor(ink).triangle(314,keyY+43,310,keyY+42,310,keyY+44,'F')
  text('Direction of grid bearing',319,keyY+44,10)
  const noteY=keyY+52
  line(308,noteY,404,noteY)
  if(noteY<215){
    cap('REVIEW NOTES',308,noteY+9)
    text('Lengths and coordinates are in metres. Areas use',308,noteY+17,10)
    text('unrounded coordinates. Bearings are measured',308,noteY+23,10)
    text('clockwise from grid north.',308,noteY+29,10)
  }
  if(lengthRows.length) text('Short boundary details on sheet '+pad(coordPages+1),308,244,9,gold,true)
  if(noteY<=205 && !lengthRows.length){
    line(308,241,353,241)
    line(359,241,404,241)
    cap('REVIEWER',308,246)
    cap('DATE',359,246)
  }
  text('Temporary references only. Verify access and',308,252,9.5,muted)
  text('adjoining boundaries before submission.',308,258,9.5,muted)
  pages+=Math.ceil(lengthRows.length/24)
  frame(1)
  for(let page=2;page<=pages;page++){
    if(page>coordPages){
      doc.addPage()
      frame(page)
      const first=(page-coordPages-1)*24
      ;['FROM','TO','GRID BEARING','LENGTH'].forEach((s,i)=>cap(s,30+90*i,55))
      lengthRows.slice(first,first+24).forEach((values,i)=>{
        if(i%2===0) fill(22,60+i*8,375,8,'#edf4f0')
        values.forEach((v,j)=>text(v,30+j*90,65+i*8,11))
      })
      continue
    }
    doc.addPage()
    frame(page)
    cap('POINT',26,55)
    cap('EASTING (m)',52,55)
    cap('NORTHING (m)',90,55)
    const first=12+(page-2)*24
    vertices.slice(first,first+24).forEach((_,i)=>row(first+i,65+i*8,26))
  }
  return doc
}
