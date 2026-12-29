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

export function TeacherAccess({teachers,tenant}:{teachers:Teacher[],tenant:string}) {
  const access = useAccess()
  const [rows,setRows] = useState(access?.roster || [])
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  useEffect(()=>setRows(access?.roster || []),[access])
  if (!access?.admin) return null
  const profiles = new Map<string,Teacher>()
  for (const row of rows) if (row.teacher.tenantIds.includes(tenant)) profiles.set(row.teacher.id,row.teacher)
  for (const teacher of teachers) profiles.set(teacher.id,teacher)
  async function act(action:string,t:Teacher) {
    if (action !== 'resend' && !window.confirm((action==='approve'?'Approve and invite ':'Revoke access for ')+t.email+'?')) return
    setBusy(true)
    try {
      await request(action,t)
      setMessage(action==='revoke'?'Access revoked.':'Invitation requested for '+t.email)
    } catch(e) {setMessage(e instanceof TypeError ? 'Check your connection and retry access.' : (e as Error).message)}
    finally {
      try {setRows((await request('session')).roster)}
      catch {setMessage('Refresh to verify access status.')}
      setBusy(false)
    }
  }
  return <section className="p-5 text-slate-900 bg-white rounded-lg">
    <button className="float-right underline" onClick={()=>void signOut()}>Sign out</button>
    <h2 className="font-bold text-xl">User access</h2>
    <p>Use the email on the active teacher record in Academic Setup. Approving a teacher sends a sign-in link. Revoke before changing the approved email or role.</p>
    <p role="status" className="my-3 font-medium">{message}</p>
    {Array.from(profiles.values()).map(t=>{
      const row = rows.find(r=>r.teacher.id===t.id)
      const button = (action:string,label:string) => <button className="border rounded px-3 py-2 disabled:opacity-50" disabled={busy || (action==='approve' && (!t.email || t.employmentStatus==='Exited'))} onClick={()=>act(action,action==='approve'?t:row!.teacher)}>{label}</button>
      return <div key={t.id} className="flex flex-wrap gap-3 items-center border-t py-4">
        <div className="mr-auto"><strong>{t.fullName}</strong><div>{row?.enabled?row.teacher.email:t.email}</div></div>
        <span>{row?.administrator?'Administrator':row?.enabled?'Approved':row?'Revoked':'Pending'}</span>
        {!row?.administrator && (row?.enabled ? <>{button('resend','Resend')}{button('revoke','Revoke')}</> : button('approve','Approve & invite'))}
      </div>
    })}
  </section>
}
