import type { DurableObjectStorage } from '@cloudflare/workers-types'
import { z } from 'zod'
import { projectUrl, publishableKey } from '../utils/smtProject'
import { catalogueStorageKey, initialCatalogue, setupStorageKey, type SetupCatalogue } from '../utils/setupCatalogue'
import { checkSetup, setup2027Save, type Setup2027 } from '../utils/academicSetup2027'

const job = z.object({id:z.string().uuid(),name:z.string().trim().min(1).max(120),
  code:z.string().trim().regex(/^[a-z0-9_-]{1,40}$/i),email:z.string().trim().email().toLowerCase()})
const norm = (value?:string)=>value?.trim().toLowerCase()

// Only the sandbox administrator's verified session can read that admin's queued row.
// The browser cannot supply the teacher fields or insert jobs.
export async function runImport(token:string, save:(body:string)=>Promise<string>) {
  const url = projectUrl+'/rest/v1/sandbox_teacher_import'
  const headers = {apikey:publishableKey,Authorization:'Bearer '+token,'Content-Type':'application/json'}
  const result = await fetch(url+'?select=id,name,code,email&outcome=eq.queued&limit=1',
    {headers,redirect:'error',signal:AbortSignal.timeout(3000)})
  if (!result.ok) return
  const [item] = z.array(job).parse(await result.json())
  if (!item) return
  const outcome = await save(JSON.stringify(item))
  await fetch(url+'?id=eq.'+item.id+'&outcome=eq.queued',{method:'PATCH',headers,
    body:JSON.stringify({outcome}),redirect:'error',signal:AbortSignal.timeout(3000)})
}

export async function saveTeacher(storage:DurableObjectStorage, input:unknown) {
  const item = job.parse(input)
  return storage.transaction(async tx=>{
    const marker = 'teacher-import:'+item.id
    const prior = await tx.get<string>(marker)
    if (prior) return prior
    const catalogue = await tx.get<SetupCatalogue>(catalogueStorageKey) ?? initialCatalogue
    const key = setupStorageKey(catalogue.activeId)
    const current = await tx.get<Setup2027>(key)
    if (!current || !catalogue.setups.some(s=>s.id===catalogue.activeId)) return 'check_setup'
    const {teachers,positions,phases,allocations} = current.data
    const code = norm(item.code)
    const matches = teachers.filter(t=>norm(t.Code)===code || norm(t.Email)===item.email || norm(t.Name)===norm(item.name))
    if (matches.length) {
      const [t] = matches
      const outcome = matches.length===1 && norm(t.Code)===code && norm(t.Email)===item.email &&
        norm(t.Name)===norm(item.name) ? 'saved' : 'conflict'
      await tx.put(marker,outcome)
      return outcome
    }
    if (phases.some(p=>norm(p.Lead)===code) || allocations.some(a=>norm(a.Teacher)===code)) return 'conflict'
    const ordinary = positions.filter(p=>norm(p.Name)==='teacher' && p.CanHeadPhase!=='Yes' && p.CanHeadDepartment!=='Yes')
    if (ordinary.length!==1) return 'check_setup'
    const row = {Code:item.code,Name:item.name,Email:item.email,Position:ordinary[0].Code,Status:'Active'}
    const data = {...current.data,teachers:[...teachers,row]}
    const complete = !!current.completedAt
    if (!setup2027Save.safeParse({version:current.version,data,complete}).success ||
        Object.values(checkSetup(data,complete)).some(errors=>errors.length)) return 'check_setup'
    const version = current.version+1
    const audit = {version,at:new Date().toISOString(),action:'Saved' as const}
    await tx.put(key,{...current,data,version,audit:[audit,...current.audit].slice(0,25)})
    await tx.put(marker,'saved')
    return 'saved'
  })
}
