import {SignInPanel} from './SignInPanel'
import React, {createContext, useContext, useEffect, useState} from 'react'
import {supabase} from '../lib/supabase'
import type {Teacher} from '../types'

type Row = {teacher: Teacher, enabled:boolean, administrator:boolean}
type Identity = {session: import('../utils/sandboxAccess').SandboxIdentity, teacher:Teacher, roster:Row[], admin?:boolean}
const Access = createContext<Identity | null>(null)
export const useAccess = () => useContext(Access)

async function request(action:string, teacher?:Teacher) {
  const {data,error} = await supabase.functions.invoke('teacher-access',{
    body:{action,id:teacher?.id,teacher:action === 'approve' ? teacher : undefined}
  })
  if (error || data?.error || !data) throw new Error(data?.error || 'Unable to verify access. Please retry.')
  return data
}

export async function signOut() {
  try { await fetch('/api/session',{method:'DELETE', redirect:'error'}) }
  finally {
    try { await supabase.auth.signOut({scope:'local'}) }
    finally { window.location.replace('/') }
  }
}

export function SignIn({children}:{children:(identity:Identity)=>React.ReactNode}) {
  const [identity,setIdentity] = useState<Identity|null>(null)
  const [checking,setChecking] = useState(true)
  const [message,setMessage] = useState('')
  const [attempt,retry] = useState(0)
  const [invalid,setInvalid] = useState(false)
  useEffect(()=>{

    let version = 0
    let pending = 0
    let activeToken: string | undefined
    let running = false
    let queued = false
    async function check() {
      if (running) { queued = true; return }
      running = true
      const current = ++version
      try {
        const {error} = await supabase.auth.initialize()
        const {data:{session}} = await supabase.auth.getSession()
        if (current !== version) return
        activeToken = session?.access_token
        if (/(?:^#|&)error=/.test(location.hash) || location.href.endsWith('#')) {
          history.replaceState(history.state,'',location.pathname + location.search)
        }
        if (error && !session) setInvalid(true)
        if (session) {
          let exchange = await fetch('/api/session', {
            method:'POST', redirect:'error', headers:{'X-SMT-Session':session.access_token}
          })
          if (!exchange.ok && exchange.status >= 500) {
            await new Promise(resolve=>setTimeout(resolve,1200))
            if (current !== version) return
            exchange = await fetch('/api/session',{method:'POST',redirect:'error',headers:{'X-SMT-Session':session.access_token}})
          }
          if (!exchange.ok) throw new Error(exchange.status === 403
            ? 'SMT could not confirm account approval. Ask your administrator to check access.'
            : 'Your email was verified, but SMT could not start your session. Retry without requesting a new link.')
          const gate = await exchange.json()
          if (!gate.ok) throw new Error('Unable to verify your sandbox account.')
          const result = await request('session')
          const response = await fetch('/api/session', {cache:'no-store',redirect:'error'})
          if (response.status === 401) throw new Error('Allow cookies for this site, then retry access.')
          if (!response.ok) throw new Error('Ask SMT to verify your active staff record and employment status.')
          const verified = await response.json()
          if (!result.teacher?.id || !verified.email || verified.email !== result.teacher.email ||
              verified.email !== session.user.email?.trim().toLowerCase() ||
              verified.isSuperAdmin !== (gate.admin === true && result.admin === true) ||
              (!verified.isSuperAdmin && !verified.staff?.code)) {
            throw new Error('Unable to confirm your staff identity. Please sign in again.')
          }
          if (current === version) setIdentity({...result, session:verified, admin:verified.isSuperAdmin})
          return
        }
        if (current === version) { setIdentity(null); setMessage('') }
      } catch (e) {
        if (current === version) {
          setIdentity(null)
          setMessage(e instanceof TypeError ? 'Check your connection and retry access.' : (e as Error).message)
        }
      } finally {
        running = false
        if (current === version) setChecking(false)
        if (queued) { queued = false; void check() }
      }
    }
    void check()
    const {data:{subscription}} = supabase.auth.onAuthStateChange((event,session)=>{
      if (event === 'INITIAL_SESSION' || (event === 'SIGNED_IN' && session?.access_token === activeToken)) return
      window.clearTimeout(pending)
      if (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') { pending = window.setTimeout(()=>{if (activeToken !== session?.access_token) void check()},0); return }
      ++version
      setIdentity(null)
      setChecking(true)
      pending = window.setTimeout(check,0)
    })
    const restore = (event:PageTransitionEvent) => { if (event.persisted) window.location.reload() }
    window.addEventListener('pageshow', restore)
    window.addEventListener('focus', check)
    const timer = window.setInterval(check,60000)
    return ()=>{ window.removeEventListener('pageshow',restore); window.removeEventListener('focus',check); ++version; queued = false; window.clearTimeout(pending); subscription.unsubscribe(); clearInterval(timer) }
  },[attempt])
  if (identity) return <Access.Provider value={identity}>{children(identity)}</Access.Provider>
  return <SignInPanel checking={checking} failure={message} invalid={invalid}
    retry={()=>{setChecking(true); retry(n=>n+1)}} switchAccount={signOut}/>
}

const tabs = ['Pending','Approved','Revoked'] as const
type Status = typeof tabs[number]
type Action = 'approve' | 'resend' | 'revoke'

export function TeacherAccess({teachers,tenant}:{teachers:Teacher[],tenant:string}) {
  const access = useAccess()
  const [rows,setRows] = useState(access?.roster || [])
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  const [errors,setErrors] = useState<string[]>([])
  const [tab,setTab] = useState<Status>('Pending')
  const labels = {approve:tab==='Revoked'?'Reapprove & invite':'Approve & invite', resend:'Reinvite', revoke:'Revoke'}
  const [query,setQuery] = useState('')
  const [selected,setSelected] = useState<string[]>([])
  useEffect(()=>setRows(access?.roster || []),[access])
  useEffect(()=>{setSelected([]); setQuery(''); setMessage(''); setErrors([])},[tenant])
  if (!access?.admin) return null

  const roster = new Map(rows.map(row=>[row.teacher.id,row]))
  const profiles = new Map(teachers.map(t=>[t.id,t]))
  const entries = teachers.map(teacher=>teacher.id)
  for (const {teacher} of rows) {
    if (!profiles.has(teacher.id) && teacher.tenantIds.includes(tenant)) entries.push(teacher.id)
  }
  // Exclude the retired demo profile, independent of the email on a new teacher record.
  const people = entries.filter(id=>id!=='smt-01' && !roster.get(id)?.administrator).map(id=>{
    const row = roster.get(id)
    const current = profiles.get(id)
    const teacher = row?.enabled || !current ? row!.teacher : current
    const email = teacher.email?.trim().toLowerCase()
    const status:Status = row?.enabled ? 'Approved' : row ? 'Revoked' : 'Pending'
    const reason = !current ? 'No matching teacher in this setup'
      : current.employmentStatus==='Exited' ? 'Employment ended'
      : !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? 'Add a valid email in Academic Setup'
      : row?.enabled && email!==current.email?.trim().toLowerCase() ? 'Email changed · revoke before approving again'
      : !teacher.fullName || !teacher.positionId || !teacher.tenantIds?.length ? 'Complete the teacher profile'
      : ''
    return {teacher,status,reason,key:JSON.stringify([tenant,id,status,email,teacher.positionId])}
  }).sort((a,b)=>a.teacher.fullName.localeCompare(b.teacher.fullName))
  type Entry = typeof people[number]
  const visible = people.filter(p=>p.status===tab &&
    [p.teacher.fullName,p.teacher.email].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const eligible = visible.filter(p=>!p.reason || tab==='Approved')
  const chosen = eligible.filter(p=>selected.includes(p.key))
  const all = eligible.length>0 && chosen.length===eligible.length

  async function act(action:Action,targets:Entry[]) {
    if (busy || !targets.length || (action!=='revoke' && targets.some(t=>t.reason))) return
    const names = targets.slice(0,6).map(t=>t.teacher.email).join('\n')
    const extra = targets.length>6 ? '\nand '+(targets.length-6)+' more' : ''
    const effect = action==='revoke' ? 'They will lose access immediately.' : 'Each teacher will receive a sign-in email.'
    if (!window.confirm(labels[action]+' '+targets.length+' teacher(s)?\n'+effect+'\n\n'+names+extra)) return
    setBusy(true)
    setErrors([])
    const failed:string[] = []
    let completed = 0
    try {
      for (const {teacher} of targets) {
        setMessage(labels[action]+' · '+(completed+1)+' of '+targets.length)
        try { await request(action,teacher) }
        catch(e) { failed.push(teacher.fullName+' — '+(e instanceof Error ? e.message : 'Check access before retrying.')) }
        completed++
      }
      setSelected([])
      setErrors(failed)
      setMessage(labels[action]+' · '+(completed-failed.length)+' of '+completed+' successful.')
      try { setRows((await request('session')).roster) }
      catch { setMessage(m=>m+' Refresh to verify the latest status.') }
    } finally {setBusy(false)}
  }
  function actions(targets:Entry[],bulk=false) {
    const button = (action:Action)=>{
      const count = bulk ? ' ('+targets.length+')' : ''
      const disabled = busy || !targets.length || (action!=='revoke' && targets.some(t=>t.reason))
      return <button type="button" disabled={disabled} onClick={()=>void act(action,targets)}
        className={'rounded-md border px-3 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 '+(action==='revoke'?'border-red-200 text-red-700 dark:border-red-800 dark:text-red-300':'border-transparent bg-brand-primary text-white hover:brightness-110')}>
        {labels[action]}{bulk && all?' all':''}{count}
      </button>
    }
    return <div className="flex flex-wrap gap-2">{tab==='Approved'?<>{button('resend')}{button('revoke')}</>:button('approve')}</div>
  }
  return <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-brand-text-dark dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 sm:p-5">
    <button className="float-right font-semibold text-brand-primary hover:underline dark:text-rose-300" disabled={busy} onClick={()=>void signOut()}>Sign out</button>
    <h2 className="text-lg font-semibold">User access</h2>
    <p className="mt-1 text-brand-text-light dark:text-slate-300">Administrator · {access.teacher.email}</p>
    <p className="my-3 text-brand-text-light dark:text-slate-300">Use the email saved on each active teacher in Academic Setup. Approval sends a sign-in link. Revoke access before changing an approved email or role.</p>
    <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-700">
      {tabs.map(status=><button type="button" key={status} aria-pressed={tab===status} disabled={busy}
        className={'border-b-2 px-3 py-3 text-[0.925rem] font-semibold transition-colors '+(tab===status?'border-brand-primary text-brand-primary dark:border-rose-400 dark:text-rose-300':'border-transparent text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white')}
        onClick={()=>{setTab(status);setSelected([]);setQuery('')}}>{status} ({people.filter(p=>p.status===status).length})</button>)}
    </div>
    {tab==='Revoked' && <p className="mt-3 text-brand-text-light dark:text-slate-300">Reapprove a teacher to restore access and send a new sign-in link to their current school email. Their record will return to Approved.</p>}
    <input type="search" disabled={busy} aria-label="Search teachers" placeholder="Search name or email" value={query}
      onChange={e=>{setQuery(e.target.value);setSelected([])}} className="my-3 w-full rounded-md border border-slate-200 bg-white px-3 py-2 focus-visible:outline-brand-primary dark:border-slate-700 dark:bg-slate-800 dark:text-white"/>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-800">
      <label className="flex items-center gap-2 font-medium">
        <input className="h-4 w-4 accent-brand-primary" type="checkbox" checked={all} disabled={busy || !eligible.length}
          ref={el=>{if(el) el.indeterminate=chosen.length>0 && !all}}
          onChange={()=>setSelected(all?[]:eligible.map(p=>p.key))}/>
        Select all ({eligible.length}) · {chosen.length} selected
      </label>
      {actions(chosen,true)}
    </div>
    <p role="status" className="my-3 font-medium">{message}</p>
    {errors.length>0 && <details open className="text-red-800 dark:text-red-300"><summary>{errors.length} need attention</summary>
      {errors.map((error,i)=><p key={i}>{error}</p>)}</details>}
    {!visible.length && <p className="py-6 text-center text-slate-500">No matching teachers in {tab}.</p>}
    {visible.map(entry=>{
      const {teacher,reason,key} = entry
      return <div key={key} className="flex flex-wrap items-center gap-3 border-t border-slate-200 py-3 dark:border-slate-700">
        <input className="h-4 w-4 accent-brand-primary" type="checkbox" aria-label={'Select '+teacher.fullName} disabled={busy || (!!reason && tab!=='Approved')}
          checked={chosen.includes(entry)} onChange={()=>setSelected(ids=>ids.includes(key)?ids.filter(id=>id!==key):[...ids,key])}/>
        <div className="mr-auto min-w-0 break-words"><strong>{teacher.fullName}</strong><div className="text-brand-text-light dark:text-slate-300">{teacher.email || 'No email'}</div>
          {reason && <div className="text-amber-800 dark:text-amber-300">{reason}</div>}</div>
        {actions([entry])}
      </div>
    })}
  </section>
}
