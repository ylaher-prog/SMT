import React,{useState} from 'react'
import type {SandboxIdentity} from '../utils/sandboxAccess'
import {learnerAnalyticsPage} from '../utils/learnerAnalytics'
import {Arcade} from './SignInPanel'
import {signOut} from './TeacherAccess'
import {Inbox,useDesk} from './StaffDesk'
import {CalendarDaysIcon,ClockIcon,BellIcon,AcademicCapIcon,BriefcaseIcon,UserGroupIcon,ArrowRightOnRectangleIcon} from './Icons'

const pages=['My Timetable','My Classes & Subjects','My Workload','Leave Applications','Tasks & Notifications','My Profile']
const icons=[CalendarDaysIcon,AcademicCapIcon,ClockIcon,BriefcaseIcon,BellIcon,UserGroupIcon]
function duration(slot:string){
  const time=slot.match(/(\d+):(\d+)–(\d+):(\d+)/)
  return time?(Number(time[3])-Number(time[1]))*60+Number(time[4])-Number(time[2]):0
}
const hours=(m:number)=>[Math.floor(m/60)+'h',m%60?m%60+'m':''].join(' ').trim()

export default function StaffPortal({session,children}:{session:SandboxIdentity,children?:React.ReactNode}){
  const staff=session.staff!
  const lessons=staff.week||[]
  const store=useDesk(session.email,staff.setupId)
  const [tab,setTab]=useState(0)
  const [day,setDay]=useState('')
  const role=staff.phaseHead?'Phase Head':'Teacher'
  const days=Array.from(new Set(lessons.map(x=>x.slot.split(' ')[0])))
  const groups=new Set(lessons.map(l=>JSON.stringify([l.phase,l.group])))
  const minutes=lessons.reduce((total,l)=>total+duration(l.slot),0)
  const pending=store.data?.items.filter(x=>['Open','Unread'].includes(x.status)).length
  const totals=new Map<string,{name:string,description:string,count:number,minutes:number}>()
  for(const l of lessons){
    const key=JSON.stringify(tab===1?[l.phase,l.group,l.subject]:[l.subject])
    const entry=totals.get(key) || {name:l.subject,description:tab===1?l.group+' · '+l.phase:'',count:0,minutes:0}
    entry.count++
    entry.minutes+=duration(l.slot)
    totals.set(key,entry)
  }
  const navigate=(i:number)=>{setTab(i);setDay('')}
  const metrics=[
    {name:'Weekly lessons',value:lessons.length,tab:0},
    {name:'Classes',value:groups.size,tab:1},
    {name:'Teaching time',value:hours(minutes),tab:2},
    {name:'Tasks & unread notices',value:pending??'—',tab:4}
  ]
  return <div className="teacher-hub">
    <div className="hub-strip">SMT HUB <strong>SANDBOX</strong></div>
    <header><div className="hub-width">
      <img src="/qoa.png" alt="Qurtuba Online Academy" width="91"/>
      <div className="mr-auto border-l pl-4"><strong>Teacher dashboard</strong><small>SMT HUB</small></div>
      {session.canViewLearnerAnalytics && <a href={learnerAnalyticsPage}>Learner Analytics</a>}
      <button onClick={()=>void signOut()}><ArrowRightOnRectangleIcon/>Sign out</button>
    </div></header>
    <main className="hub-width">
      <section className="teacher-welcome">
        <Arcade/>
        <div><small>{role} &nbsp; / &nbsp; {staff.code}</small>
          <h1>{staff.name}</h1><p>{session.email}</p></div>
      </section>
      <div className="teacher-metrics">{metrics.map(m=>{
        const Icon=icons[m.tab]
        return <button key={m.name} onClick={()=>navigate(m.tab)}><Icon/><span>{m.name}<b>{m.value}</b></span></button>
      })}</div>
      <nav aria-label="Teacher portal">{pages.map((page,i)=>{
        const Icon=icons[i]
        return <button key={page} aria-pressed={tab===i} onClick={()=>navigate(i)}><Icon/>{page}</button>
      })}</nav>
      <section className="desk-panel">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2>{tab===0?'My published week':pages[tab]}</h2>
          {tab===0 && <select aria-label="Filter lessons by day" value={day} onChange={e=>setDay(e.target.value)}><option value="">All days</option>
            {days.map(d=><option key={d}>{d}</option>)}</select>}
        </div>
        {tab<3 && !lessons.length && <div className="desk-empty"><CalendarDaysIcon/><strong>No published lessons yet</strong>
          <p>Your classes and teaching hours will appear here when SMT publishes your timetable.</p></div>}
        {tab===0 && lessons.length>0 && <><p className="mb-4 text-sm">All times in South African Standard Time (SAST)</p>
          {lessons.filter(l=>!day || l.slot.startsWith(day+' ')).map((l,i)=><div key={i} className="desk-line">
            <strong className="sm:w-60">{l.slot}</strong><span className="mr-auto">{l.subject}</span><span className="desk-tag">{l.group}</span>{l.phase}
          </div>)}</>}
        {tab===2 && lessons.length>0 && <p className="my-3 text-sm">Weekly scheduled teaching time by subject. Preparation and marking are excluded.</p>}
        {(tab===1 || tab===2) && Array.from(totals.entries()).map(([key,x])=><div key={key} className="desk-line">
          <div className="mr-auto"><strong>{x.name}</strong><p>{x.description}</p></div>
          {tab===2 && <progress aria-label={x.name} max={minutes||1} value={x.minutes}/>}
          <span>{x.count} {x.count===1?'lesson':'lessons'}</span><strong>{hours(x.minutes)}</strong>
        </div>)}
        {tab===3 && <><p className="mb-3 text-sm">Choose the first and last day of leave. SMT will review your application.</p><Inbox key="leave" leave store={store}/></>}
        {tab===4 && <Inbox key="tasks" store={store}/>}
        {tab===5 && <dl>{[['Full name',staff.name],['School email',session.email],['Staff code',staff.code],['Role',role],['Academic setup',staff.setupId]].map(([k,v])=>
          <div key={k} className="desk-line"><dt className="sm:w-48">{k}</dt><dd className="font-semibold">{v}</dd></div>)}</dl>}
      </section>
      {staff.phaseHead && <div className="mt-6">{children}</div>}
    </main>
  </div>
}
