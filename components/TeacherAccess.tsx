import React, {createContext, useContext, useEffect, useState} from 'react'
import {supabase} from '../lib/supabase'
import type {Teacher} from '../types'

type Row = {teacher: Teacher, enabled:boolean, administrator:boolean}
type Identity = {teacher:Teacher, roster:Row[], admin?:boolean}
const Access = createContext<Identity | null>(null)
export const useAccess = () => useContext(Access)

async function request(action:string, teacher?:Teacher) {
  const {data,error} = await supabase.functions.invoke('teacher-access',{
    body:{action,id:teacher?.id,teacher:action === 'approve' ? teacher : undefined}
  })
  if (error || data?.error || !data) throw new Error(data?.error || 'Unable to verify access. Please retry.')
  return data
}

export function SignIn({children}:{children:(identity:Identity)=>React.ReactNode}) {
  const [identity,setIdentity] = useState<Identity|null>(null)
  const [checking,setChecking] = useState(true)
  const [message,setMessage] = useState('')
  const [busy,setBusy] = useState(false)
  useEffect(()=>{
    let version = 0
    async function check() {
      const current = ++version
      try {
        const {data:{session}} = await supabase.auth.getSession()
        const result = session ? await request('session') : null
        if (current === version) setIdentity(result)
      } catch (e) {
        if (current === version) {
          setIdentity(null)
          setMessage((e as Error).message)
        }
      } finally {
        if (current === version) setChecking(false)
      }
    }
    const {data:{subscription}} = supabase.auth.onAuthStateChange(()=>{
      ++version
      setIdentity(null)
      setChecking(true)
      window.setTimeout(check,0)
    })
    const timer = window.setInterval(check,60000)
    return ()=>{ ++version; subscription.unsubscribe(); clearInterval(timer) }
  },[])
  if (checking) return <p className="p-8">Checking access…</p>
  if (identity) return <Access.Provider value={identity}>{children(identity)}</Access.Provider>
  return <main className="min-h-screen bg-slate-100 grid place-items-center p-6">
    <form className="bg-white rounded-xl shadow p-8 space-y-5 max-w-sm w-full" onSubmit={async event=>{
      event.preventDefault()
      const email = String(new FormData(event.currentTarget).get('email')).trim().toLowerCase()
      setBusy(true)
      try {
        await supabase.auth.signInWithOtp({email,options:{shouldCreateUser:false}})
        setMessage('If your account is eligible, check your email for a sign-in link.')
      } catch {setMessage('Connection failed. Try again.')}
      finally {setBusy(false)}
    }}>
      <h1 className="text-2xl font-bold">Sign in to SMT</h1>
      <p>Use the email on your approved teacher profile.</p>
      <label className="block">Email address<input className="mt-2 border rounded p-3 w-full" name="email" type="email" autoComplete="email" required/></label>
      <button disabled={busy} className="w-full bg-indigo-700 text-white rounded p-3">{busy?'Sending…':'Email me a sign-in link'}</button>
      <p role="status">{message}</p>
    </form>
  </main>
}

export function TeacherAccess({teachers}:{teachers:Teacher[]}) {
  const access = useAccess()
  const [rows,setRows] = useState(access?.roster || [])
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  useEffect(()=>setRows(access?.roster || []),[access])
  if (!access?.admin) return null
  async function act(action:string,t:Teacher) {
    if (action !== 'resend' && !window.confirm((action==='approve'?'Approve and invite ':'Revoke access for ')+t.email+'?')) return
    setBusy(true)
    try {
      await request(action,t)
      setMessage(action==='revoke'?'Access revoked.':'Invitation requested for '+t.email)
    } catch(e) {setMessage((e as Error).message)}
    finally {
      try {setRows((await request('session')).roster)}
      catch {setMessage('Refresh to verify access status.')}
      setBusy(false)
    }
  }
  return <section className="p-5 bg-white rounded-lg">
    <h2 className="font-bold text-xl">User access</h2>
    <p>Add teachers under Academic Setup. Approval emails a sign-in link. Revoke before changing the approved email or role.</p>
    <p role="status" className="my-3 font-medium">{message}</p>
    {teachers.map(t=>{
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
