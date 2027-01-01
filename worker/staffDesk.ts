import type {DurableObjectStorage,Request as WorkerRequest} from '@cloudflare/workers-types'
import {z} from 'zod'
import {catalogueStorageKey,initialCatalogue,setupStorageKey,type SetupCatalogue} from '../utils/setupCatalogue'
import {type Setup2027} from '../utils/academicSetup2027'
import {leaveTypes,type DeskItem} from '../utils/staffDesk'
import {resolveStaff} from './staffAccess'

const date = z.iso.date()
const action = z.discriminatedUnion('kind',[
  z.object({kind:z.literal('test-aisha')}).strict(),
  z.object({kind:z.literal('leave'),title:z.enum(leaveTypes),start:date,end:date}).strict(),
  z.object({kind:z.enum(['task','notice']),email:z.string().email(),code:z.string(),title:z.string().trim().min(1).max(300),end:date.optional()}).strict(),
  z.object({kind:z.literal('update'),id:z.uuid(),status:z.enum(['Approved','Declined','Withdrawn','Done','Read'])}).strict()
])
const reply = (body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
const fail=(error:string,status=400)=>reply({error},status)

export async function staffDesk(storage:DurableObjectStorage,request:WorkerRequest){
  const account=request.headers.get('X-Smt-Email') || ''
  const admin=request.headers.get('X-Smt-Admin')==='1'
  const input=request.method==='PUT'?z.object({setup:z.string(),account:z.string(),action}).strict().safeParse(await request.json().catch(()=>null)):null
  if(input && !input.success) return fail('Check your dates and required fields.')
  return storage.transaction(async tx=>{
    const setup=(await tx.get<SetupCatalogue>(catalogueStorageKey)??initialCatalogue).activeId
    const data=(await tx.get<Setup2027>(setupStorageKey(setup)))?.data
    if(!data || !account) return fail('No active roster available.',403)
    const teacher=admin?null:resolveStaff(data,setup,account)
    if(!admin && !teacher) return fail('Active teacher access required.',403)
    if(input && (input.data.setup!==setup || input.data.account!==account)) return fail('Account or setup changed. Refresh before continuing.',409)
    const recipients=admin?data.teachers.flatMap(t=>{
      const email=t.Email?.trim().toLowerCase()
      const match=email && resolveStaff(data,setup,email)
      return match?[{name:match.name,code:match.code,email}]:[]
    }):[]
    const prefix='desk:'+JSON.stringify(setup)+':'
    const scope=admin?prefix:prefix+JSON.stringify([account,teacher!.code])+':'
    const records=await tx.list<DeskItem>({prefix:scope})
    const op=input?.data.action
    const canTestAisha=admin && account==='ylaher@qurtubaonline.co.za' &&
      new URL(request.url).origin==='https://smt.ylaher.workers.dev'
    if(op?.kind==='test-aisha'){
      if(!canTestAisha) return fail('Sandbox owner required.',403)
      const target=recipients.find(r=>r.code==='AA' && r.email==='yl@qurtubaonline.co.za' && r.name.toLowerCase()==='aisha ahmed')
      if(!target) return fail('Check Aisha Ahmed’s active teacher record, code AA and email before running the test.',409)
      const prior=Array.from(records.values()).filter(r=>r.email===target.email && r.code===target.code)
      if(prior.some(r=>r.sandboxTest && ['Open','Unread','Pending'].includes(r.status)))
        return fail('A test is still active. Finish the task, read the notification and resolve the leave request before running again.',409)

      // Use the first free weekday from 11 January or tomorrow in South Africa.
      const day=new Date(Math.max(Date.UTC(2027,0,11),Date.now()+26*3600000))
      let start=day.toISOString().slice(0,10)
      for(let i=0;i<366;i++){
        start=day.toISOString().slice(0,10)
        if(day.getUTCDay()%6!==0 && !prior.some(r=>r.kind==='leave' && ['Pending','Approved'].includes(r.status)
          && r.start && r.end && r.start<=start && r.end>=start)) break
        if(i===365) return fail('No free leave date found.',409)
        day.setUTCDate(day.getUTCDate()+1)
      }
      const base={...target,created:new Date().toISOString(),sandboxTest:true}
      const batch:DeskItem[]=[
        {...base,id:crypto.randomUUID(),kind:'task',title:'Review your weekly timetable',status:'Open'},
        {...base,id:crypto.randomUUID(),kind:'notice',title:'Please check your new timetable task.',status:'Unread'},
        {...base,id:crypto.randomUUID(),kind:'leave',title:'Annual',start,end:start,status:'Pending'}
      ]
      for(const item of batch){
        const key=prefix+JSON.stringify([item.email,item.code])+':'+item.id
        await tx.put(key,item)
        records.set(key,item)
      }
    } else if(op){
      let item:DeskItem
      if(op.kind==='update'){
        const existing=Array.from(records.values()).find(x=>x.id===op.id)
        if(!existing) return fail('Record unavailable.',404)
        const allowed=existing.kind==='leave' && existing.status==='Pending' ?
          (admin?['Approved','Declined']:['Withdrawn']) :
          !admin && existing.kind==='task' && existing.status==='Open'?['Done']:
          !admin && existing.kind==='notice' && existing.status==='Unread'?['Read']:[]
        if(!allowed.includes(op.status)) return fail('This action is unavailable. Refresh to see the latest status.',403)
        item={...existing,status:op.status}
      } else {
        const base={id:crypto.randomUUID(),created:new Date().toISOString(),title:op.title}
        if(op.kind==='leave'){
          if(!teacher) return fail('A teacher account is required.',403)
          if(op.end<op.start) return fail('End date must be on or after the start date.')
          if(Array.from(records.values()).some(r=>r.kind==='leave' && ['Approved','Pending'].includes(r.status) && r.start && r.end && r.start<=op.end && r.end>=op.start))
            return fail('These dates overlap an existing leave request.',409)
          item={...base,code:teacher.code,name:teacher.name,email:account,kind:'leave',start:op.start,end:op.end,status:'Pending'}
        } else {
          const recipient=recipients.find(r=>r.email===op.email && r.code===op.code)
          if(!admin || !recipient) return fail('Choose an active teacher.',403)
          item={...base,...recipient,kind:op.kind,end:op.end,status:op.kind==='task'?'Open':'Unread'}
        }
      }
      const key=prefix+JSON.stringify([item.email,item.code])+':'+item.id
      await tx.put(key,item)
      records.set(key,item)
    }
    const items=Array.from(records.values()).sort((a,b)=>b.created.localeCompare(a.created))
    return reply({setup,account,items,recipients,canTestAisha})
  })
}
