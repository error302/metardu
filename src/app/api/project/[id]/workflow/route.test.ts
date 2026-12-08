/** @jest-environment node */
import {NextRequest} from 'next/server'
import {GET,POST} from './route'
import {db} from '@/lib/db'
import {canAccessProject} from '@/lib/auth/rbac'
const projectId='22222222-2222-4222-8222-222222222222',actor='11111111-1111-4111-8111-111111111111'
let requestBody: Record<string, unknown> = {}
let projectRow: Record<string, unknown>
let qualityRows: Array<Record<string, unknown>> = []
let outcomeRows: Array<Record<string, unknown>> = []
let countValue = 2
let failOutcomeInsert = false
jest.mock('@/lib/db',()=>({db:{query:jest.fn(),transaction:jest.fn()}}))
jest.mock('@/lib/auth/rbac',()=>({canAccessProject:jest.fn()}))
jest.mock('@/lib/apiHandler',()=>({apiHandler:(_options:unknown,handler:(request:NextRequest,context:unknown)=>unknown)=>
  async(request:NextRequest)=>handler(request,{params:{id:'22222222-2222-4222-8222-222222222222'},userId:'11111111-1111-4111-8111-111111111111',body:requestBody})}))
const context={params:Promise.resolve({id:projectId})}
const request=(method='GET')=>new NextRequest(`http://localhost/api/project/${projectId}/workflow`,{method})
const project={id:projectId,name:'SYNTHETIC shared workflow',survey_type:'topographic',location:null,utm_zone:37,hemisphere:'S',boundary_data:null,workflow_step:1,workflow_max_unlocked:1}
beforeEach(()=>{
 jest.clearAllMocks()
 requestBody = {}
 qualityRows = []
 outcomeRows = []
 countValue = 2
 failOutcomeInsert = false
 projectRow = {...project}
 jest.mocked(db.query).mockImplementation(async(sql)=>{
  if(sql.includes('INSERT INTO project_workflow_review_outcomes') && failOutcomeInsert) throw new Error('outcome insert failed')
  if(sql.includes('FROM projects p'))return{rows:sql.includes('p.user_id = $2')?[]:[projectRow]} as never
  if(sql.includes('COUNT(*)'))return{rows:[{cnt:countValue}]} as never
  if(sql.includes('FROM quality_checks'))return{rows:qualityRows} as never
  if(sql.includes('FROM project_workflow_review_outcomes'))return{rows:outcomeRows} as never
  return{rows:[]} as never
 })
 jest.mocked(db.transaction).mockImplementation(async(callback: (...args: never[])=>unknown)=>callback({query:jest.mocked(db.query)} as never))
})
test.each(['viewer','surveyor','project_manager'] as const)('%s reads the shared workflow counts without a creator filter',async(role)=>{
 jest.mocked(canAccessProject).mockResolvedValue(role)
 const result=await GET(request(),context)
 expect(result.status).toBe(200)
 expect(await result.json()).toMatchObject({projectData:{id:projectId,pointCount:2,fieldbookEntryCount:2}})
 expect(canAccessProject).toHaveBeenCalledWith(actor,projectId)
 expect(jest.mocked(db.query).mock.calls[0][0]).not.toContain('p.user_id = $2')
 expect(result.headers.get('Cache-Control')).toBe('private, no-store')
})
test('a removed or unrelated actor receives the same 404 as a missing project before workflow contents are read',async()=>{
 jest.mocked(canAccessProject).mockResolvedValue(null)
 expect((await GET(request(),context)).status).toBe(404)
 expect(db.query).not.toHaveBeenCalled()
})
test('viewer cannot acknowledge tolerance or advance even when also recorded as creator',async()=>{
 jest.mocked(canAccessProject).mockResolvedValue('viewer')
 expect((await POST(request('POST'),context)).status).toBe(403)
 expect(db.query).not.toHaveBeenCalled()
})
test('an unrelated actor receives 404 rather than workflow existence or contents on POST',async()=>{
 jest.mocked(canAccessProject).mockResolvedValue(null)
 expect((await POST(request('POST'),context)).status).toBe(404)
 expect(db.query).not.toHaveBeenCalled()
})
test('shared editing role reads the project without a creator filter before advancing',async()=>{
 jest.mocked(canAccessProject).mockResolvedValue('surveyor')
 const result=await POST(request('POST'),context)
 // The member must get past project loading (advance may still be blocked
 // by workflow gates, which is a 400 with blockers — never a silent 404).
 expect(result.status).not.toBe(404)
 expect(jest.mocked(db.query).mock.calls[0][0]).not.toContain('p.user_id = $2')
})

function atReview(overrides: Record<string, unknown> = {}) {
 projectRow = {...project, survey_type:'engineering', location:'Nairobi', workflow_step:4, workflow_max_unlocked:4, ...overrides}
 countValue = 5
}
function outcomeInsert() {
 return jest.mocked(db.query).mock.calls.find(call => String(call[0]).includes('INSERT INTO project_workflow_review_outcomes'))
}
function projectUpdate() {
 return jest.mocked(db.query).mock.calls.find(call => String(call[0]).includes('UPDATE projects'))
}

test('a passed quality check is persisted as a passed review outcome when leaving Review',async()=>{
 jest.mocked(canAccessProject).mockResolvedValue('surveyor')
 atReview()
 qualityRows = [{id:'check-pass',status:'pass',score:'99.5'}]
 const result=await POST(request('POST'),context)
 expect(result.status).toBe(200)
 expect(await result.json()).toMatchObject({data:{newStep:6}})
 expect(outcomeInsert()?.[0]).toContain("'passed'")
 expect(outcomeInsert()?.[1]).toEqual(expect.arrayContaining([expect.any(String), projectId, 'check-pass', expect.stringMatching(/^[a-f0-9]{64}$/), actor]))
 expect(projectUpdate()?.[1]).toEqual([6, projectId])
})

test('a failed quality check can be acknowledged with a reason and remains failed in source evidence',async()=>{
 jest.mocked(canAccessProject).mockResolvedValue('surveyor')
 atReview()
 qualityRows = [{id:'check-fail',status:'fail',score:'4.2'}]
 requestBody = {acknowledgeTolerance:true,acknowledgementReason:'  Closure documented after site constraints.  '}
 const result=await POST(request('POST'),context)
 expect(result.status).toBe(200)
 expect(await result.json()).toMatchObject({data:{newStep:6}})
 expect(outcomeInsert()?.[0]).toContain("'failed_acknowledged'")
 expect(outcomeInsert()?.[1]).toEqual(expect.arrayContaining([expect.any(String), projectId, 'check-fail', expect.stringMatching(/^[a-f0-9]{64}$/), actor, 'Closure documented after site constraints.']))
})

test('a failed quality check cannot advance without an acknowledgement reason',async()=>{
 jest.mocked(canAccessProject).mockResolvedValue('surveyor')
 atReview()
 qualityRows = [{id:'check-fail',status:'fail',score:'4.2'}]
 requestBody = {acknowledgeTolerance:true,acknowledgementReason:'   '}
 const result=await POST(request('POST'),context)
 expect(result.status).toBe(400)
 const responseBody = (await result.json()) as { error?: unknown }
 expect(String(responseBody.error ?? '')).toMatch(/reason/i)
 expect(outcomeInsert()).toBeUndefined()
 expect(projectUpdate()).toBeUndefined()
})

test('a failed quality check cannot advance silently without acknowledgement',async()=>{
 jest.mocked(canAccessProject).mockResolvedValue('surveyor')
 atReview()
 qualityRows = [{id:'check-fail',status:'fail',score:'4.2'}]
 const result=await POST(request('POST'),context)
 expect(result.status).toBe(400)
 expect(outcomeInsert()).toBeUndefined()
 expect(projectUpdate()).toBeUndefined()
})

test('acknowledging a passing quality check is rejected instead of writing a misleading outcome',async()=>{
 jest.mocked(canAccessProject).mockResolvedValue('surveyor')
 atReview()
 qualityRows = [{id:'check-pass',status:'pass',score:'99.5'}]
 requestBody = {acknowledgeTolerance:true,acknowledgementReason:'Not needed'}
 const result=await POST(request('POST'),context)
 expect(result.status).toBe(400)
 expect(outcomeInsert()).toBeUndefined()
 expect(projectUpdate()).toBeUndefined()
})

test('warning evidence cannot be acknowledged into completion',async()=>{
 jest.mocked(canAccessProject).mockResolvedValue('surveyor')
 atReview()
 qualityRows = [{id:'check-warn',status:'warn',score:null}]
 requestBody = {acknowledgeTolerance:true,acknowledgementReason:'Proceed anyway'}
 const result=await POST(request('POST'),context)
 expect(result.status).toBe(400)
 expect(outcomeInsert()).toBeUndefined()
 expect(projectUpdate()).toBeUndefined()
})

test('a failed cadastral computation can be acknowledged with its reason',async()=>{
 jest.mocked(canAccessProject).mockResolvedValue('surveyor')
 atReview({
  survey_type:'cadastral',
  boundary_data:{computation:{source:'field-observations',passes:false},adjustedStations:[{},{},{}]},
 })
 requestBody = {acknowledgeTolerance:true,acknowledgementReason:'Boundary evidence reviewed; constraint documented.'}
 const result=await POST(request('POST'),context)
 expect(result.status).toBe(200)
 const insert = outcomeInsert()
 expect(insert?.[0]).toContain('quality_check_id')
 expect(insert?.[0]).toContain("'failed_acknowledged'")
 expect(insert?.[1]).toEqual(expect.arrayContaining([expect.any(String), projectId, null, expect.stringMatching(/^[a-f0-9]{64}$/), actor, 'Boundary evidence reviewed; constraint documented.']))
})

test('outcome persistence failure prevents the step update',async()=>{
 jest.mocked(canAccessProject).mockResolvedValue('surveyor')
 atReview()
 qualityRows = [{id:'check-fail',status:'fail',score:'4.2'}]
 requestBody = {acknowledgeTolerance:true,acknowledgementReason:'Documented failure'}
 failOutcomeInsert = true
 await expect(POST(request('POST'),context)).rejects.toThrow('outcome insert failed')
 expect(projectUpdate()).toBeUndefined()
})
