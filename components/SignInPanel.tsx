import React, {useEffect, useState} from 'react'
import {supabase} from '../lib/supabase'
import './signin.css'

function Arcade() {
  return <svg aria-hidden="true" className="arcade" viewBox="0 0 680 440" fill="none" stroke="currentColor">
    <defs>
      <linearGradient id="sky" x2="0" y2="1">
        <stop stopColor="#104540"/><stop offset="1" stopColor="#ab925e"/>
      </linearGradient>
      <pattern id="tile" width="40" height="40" patternUnits="userSpaceOnUse">
        <path d="M0 0H40V40H0Z M20 0L40 20 20 40 0 20Z M6 6H34V34H6Z" strokeWidth=".7"/>
      </pattern>
      <g id="arch">
        <path fill="url(#sky)" d="M-115 440V268C-222 126 -70 71 0 36C70 71 222 126 115 268V440"/>
        <circle cy="209" r="38" fill="#eed8a1" stroke="none"/>
        {Array.from({length:5},(_,i)=><circle key={i} cy="209" r={46+i*9} opacity=".28" strokeWidth=".6"/>)}
        <path fill="#40665a" d="M-115 440V266Q-80 234 10 262T115 240V440"/>
        <path fill="#24534b" d="M-115 440V298Q-80 304 0 272T115 280V440"/>
        <path fill="#113d38" d="M-115 440V294Q-60 264 10 300T115 303V440"/>
        {[-83,-57,65,91].map((x,i)=><path key={x} transform={`translate(${x} ${212+i%2*36})`} fill="#0a332f" strokeWidth=".5" d="M0 0Q-26 100 0 110Q26 100 0 0M0 65V135"/>)}
        <path d="M-115 440V345H115V440" fill="#0b3631"/>
        {[350,359,373,396,430].map(y=><path key={y} d={`M-115 ${y}h230`} opacity=".55"/>)}
        {[-110,-55,0,55,110].map(x=><path key={x} d={`M${x/5} 345L${x} 440`} opacity=".55"/>)}
        {[-1,1].map(k=><g key={k} transform={`scale(${k} 1)`}>
          <path d="M0 22C85 63 238 124 128 268M0 16C94 57 245 125 134 268"/>
          <path fill="#103c36" d="M103 268H157V276H103ZM107 276H153L145 297H115ZM111 297H149V304H111ZM115 304H145V440H115Z"/>
          <path d="M120 304V440M139 304V440M111 284H149M115 290H145"/>
        </g>)}
      </g>
    </defs>
    <rect width="680" height="440" fill="url(#tile)" opacity=".16"/>
    {[0,340,680].map(x=><use key={x} href="#arch" x={x}/>)}
  </svg>
}

function remaining(){
  try {return Math.max(0,Math.ceil((Number(sessionStorage.getItem('smt-resend'))-Date.now())/1000))}
  catch {return 0}
}

type Props = {checking:boolean, failure:string, invalid:boolean, retry:()=>void, switchAccount:()=>void}
export function SignInPanel({checking,failure,invalid,retry,switchAccount}:Props){
  const [sent,setSent] = useState('')
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  const [seconds,setSeconds] = useState(remaining)
  useEffect(()=>{
    if (!seconds) return
    const timer = setTimeout(()=>setSeconds(seconds-1),1000)
    return ()=>clearTimeout(timer)
  },[seconds])
  async function send(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault()
    if (busy || seconds) return
    const email = sent || String(new FormData(event.currentTarget).get('email')).trim().toLowerCase()
    setBusy(true)
    setMessage('')
    try {
      const {error} = await supabase.auth.signInWithOtp({
        email,options:{shouldCreateUser:false,emailRedirectTo:location.origin+'/'}
      })
      if (error?.status === 429) setMessage('Too many requests. Wait a few minutes or open the most recent unused link.')
      else if (error && !['otp_disabled','user_not_found'].includes(error.code || '')){
        setMessage('Could not request a link. Ask your administrator to check email delivery.')
        return
      } else setSent(email)
      setSeconds(60)
      try {sessionStorage.setItem('smt-resend',String(Date.now()+60000))} catch { /* in-memory countdown */ }
    } catch {setMessage('Check your connection and try again.')}
    finally {setBusy(false)}
  }
  return <main className="smt-login">
    <aside>
      <div className="academy"><BookOpen size={36} strokeWidth={1.4}/> Qurtuba Online Academy</div>
      <div className="academy-title">School Management<br/><i>Team</i></div>
      <Arcade/>
    </aside>
    <section>
      <form onSubmit={send}>
        <div className="smt-kicker">SMT &nbsp; / &nbsp; Sandbox</div>
        <h1>{checking?'Checking access…':failure?'Access interrupted':sent?'Check your email':'Staff sign-in'}</h1>
        {checking ? <p role="status">Verifying your session…</p> : failure ? <>
          <p role="alert">{failure}</p>
          <button type="button" onClick={retry}>Retry access <ArrowRight size={19}/></button>
          <button type="button" className="alternate" onClick={switchAccount}>Sign out and switch accounts</button>
        </> : <>
          {sent ? <p role="status">If <strong>{sent}</strong> is approved, you’ll receive a one-time link. Open the latest email to continue.</p> : <>
            <p>Enter your approved school email to receive a secure sign-in link.</p>
            <label>Email address<span><Mail size={19}/><input name="email" type="email" placeholder="name@qurtubaonline.co.za" autoComplete="email" required/></span></label>
          </>}
          <button disabled={busy || seconds>0}>{busy?'Sending…':seconds?'Try again in '+seconds+'s':sent?'Resend link':'Email me a sign-in link'} <ArrowRight size={19}/></button>
          {sent && <button type="button" className="alternate" disabled={busy} onClick={()=>setSent('')}>Use another email</button>}
          {(message || (invalid && !sent)) && <p role="alert">{message || 'This link is invalid or has expired. Open the latest unused link or request a new one.'}</p>}
        </>}
        <footer><LockKeyhole size={15}/> Restricted to approved staff</footer>
      </form>
    </section>
  </main>
}

const icon = (d:string)=>({size,strokeWidth=1.7}:{size:number,strokeWidth?:number})=>
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinejoin="round" strokeLinecap="round"><path d={d}/></svg>
const BookOpen = icon('M12 7Q7 3 2 4V19Q7 18 12 21Q17 18 22 19V4Q17 3 12 7V21M5 8L9 10M15 10L19 8')
const Mail = icon('M2 5H22V19H2ZM2 5L12 13L22 5')
const ArrowRight = icon('M3 12H21M14 5L21 12L14 19')
const LockKeyhole = icon('M4 10H20V22H4ZM7 10V7A5 5 0 0 1 17 7V10M12 15V17')
