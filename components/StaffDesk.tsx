import React,{useState,useEffect,useRef} from 'react'
import {deskPath,leaveTypes,type Desk,type DeskItem} from '../utils/staffDesk'
import './staff.css'

export function useDesk(account:string,setup?:string){
  const [data,setData]=useState<Desk>()
  const [message,setMessage]=useState('')
  const [busy,setBusy]=useState(false)
  const lock=useRef(false)
  async function load(action?:object){
    if(lock.current) return false
    lock.current=true
    setBusy(true)
    if(action) setMessage('')
    try{
      const response=await fetch(deskPath,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000),
        ...(action?{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({account,setup:data?.setup,action})}:{})})
      const next=await response.json()
      if(!response.ok) throw new Error(next.error || 'Could not load records. Refresh and try again.')
      if(next.account!==account || (setup && next.setup!==setup)) throw new Error('Session changed. Refresh to continue.')
      setData(next)
      const pending=next.items.find((item:DeskItem)=>item.sandboxTest && item.status==='Pending')
      setMessage(action && 'kind' in action && action.kind==='test-aisha' && pending?.start
        ? 'Task assigned and notification posted. Review Aisha’s request for '+pretty(pending.start)+' under Operations → Leave.'
        : action?'Saved.':'')
      return true
    }catch(e){
      if(!action) setData(undefined)
      setMessage(e instanceof Error?e.message:'Refresh and try again.')
      return false
    }finally{lock.current=false;setBusy(false)}
  }
  useEffect(()=>{
    const refresh=()=>void load()
    refresh()
    window.addEventListener('focus',refresh)
    const timer=setInterval(refresh,60000)
    return ()=>{clearInterval(timer);window.removeEventListener('focus',refresh)}
  },[account,setup])
  return {data,load,busy,message}
}
type Store=ReturnType<typeof useDesk>
const pretty=(date:string)=>new Date(date.slice(0,10)+'T12:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})

export function Inbox({store,leave=false,admin=false}:{store:Store,leave?:boolean,admin?:boolean}){
  const {data,load,busy,message}=store
  const items=data?.items.filter(x=>leave ? x.kind==="leave" : x.kind!=="leave" || (!admin && ["Approved","Declined"].includes(x.status))) || []
  const [kind,setKind]=useState('task')
  async function submit(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault()
    const form=event.currentTarget
    const {recipient,title,start,end}=Object.fromEntries(new FormData(form))
    const target=data?.recipients.find(x=>x.email===recipient)
    const ok=await load(leave?{kind:'leave',title,start,end}:{kind,title,code:target?.code,email:target?.email,end:end||undefined})
    if(ok){form.reset();setKind('task')}
  }
  function update(item:DeskItem,status:string,label:string){
    return <button className="desk-action" disabled={busy} onClick={()=>{
      if((admin || status==='Withdrawn') && !confirm(label+' this leave request for '+item.name+'?'))return
      void load({kind:'update',id:item.id,status})
    }}>{label}</button>
  }
  return <div className="desk-content">
    {data && (admin!==leave) && <form className="desk-form" onSubmit={submit}>
      {leave?<><label>Leave type<select name="title">{leaveTypes.map(t=><option key={t}>{t}</option>)}</select></label>
        <label>From<input type="date" name="start" required/></label>
        <label>To<input type="date" name="end" required/></label></>:<>
        <label>Teacher<select name="recipient" required defaultValue=""><option value="">Select teacher</option>
          {data.recipients.map(t=><option key={t.email} value={t.email}>{t.name} · {t.code}</option>)}</select></label>
        <label>Type<select value={kind} onChange={e=>setKind(e.target.value)}><option value="task">Task</option><option value="notice">Notification</option></select></label>
        <label>{kind==='task'?'Task description':'Message'}<input name="title" required maxLength={300}/></label>
        {kind==='task' && <label>Due date<input name="end" type="date"/></label>}</>}
      <button className="desk-action" disabled={busy}>{leave?'Submit application':kind==='task'?'Assign task':'Post notification'}</button>
    </form>}
    <div role="status">{message || (!data && busy?'Loading…':'')}</div>
    {data && !items.length && <p className="desk-empty">{leave?'No leave applications yet.':'No tasks or notifications yet.'}</p>}
    {items.map(item=><div className="desk-line" key={item.id}>
      <div className="mr-auto"><small>{item.sandboxTest && <b className="text-rose-700">Sandbox test · </b>}{admin?item.name+' · '+item.code+' · ':''}{item.kind==='notice'?'Notification':item.kind==='leave'?'Leave':'Task'} · {pretty(item.created)}</small>
        <strong className="block">{item.title}</strong>
        {item.start && pretty(item.start)+' – '}{item.end && (item.start?'':'Due ')+pretty(item.end)}</div>
      <span className="desk-tag">{item.status}</span>
      {item.status==='Pending' && (admin?<>{update(item,'Approved','Approve')}{update(item,'Declined','Decline')}</>:update(item,'Withdrawn','Withdraw'))}
      {!admin && item.status==='Open' && update(item,'Done','Mark complete')}
      {!admin && item.status==='Unread' && update(item,'Read','Mark read')}
    </div>)}
  </div>
}

export function AdminDesk({account,leave}:{account:string,leave:boolean}){
  const store=useDesk(account)
  return <section className="desk-panel mb-5">
    <h2>{leave?'Teacher leave applications':'Teacher tasks and notifications'}</h2>
    <p className="mb-3 text-sm">Active academic setup · {leave?'Decisions appear in the teacher’s portal.':'Assignments and messages appear in the teacher’s portal.'}</p>
    {!leave && store.data?.canTestAisha && store.data.account===account &&
      <div className="desk-line flex-wrap">
        <div className="mr-auto flex-1">
          <strong>Sandbox testing</strong>
          <p className="text-sm">Assign Aisha Ahmed (AA) a timetable review, send an in-app notification and create one day of pending annual leave.</p>
        </div>
        <button type="button" className="desk-action" disabled={store.busy}
          onClick={()=>void store.load({kind:'test-aisha'})}>Run Aisha Test</button>
      </div>}
    <Inbox admin leave={leave} store={store}/>
  </section>
}
