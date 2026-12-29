import { createClient } from 'npm:@supabase/supabase-js@2'

const url = Deno.env.get('SUPABASE_URL')!
const server = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info'
}
const reply = (data: unknown) => Response.json(data, {headers})
const denied = () => reply({error:'Access requires an approved teacher account.'})

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok',{headers})
  try {
    const token = req.headers.get('authorization')?.replace(/^Bearer /i,'')
    if (!token) return denied()
    const {data:{user}} = await server.auth.getUser(token)
    if (!user?.email_confirmed_at || !user.email) return denied()
    const table = () => server.from('teacher_access')
    const {data:me} = await table().select().eq('email',user.email.toLowerCase()).eq('enabled',true).maybeSingle()
    if (!me) return denied()
    const {action,teacher,id} = await req.json()
    if (action === 'identity') return reply({email:me.email,admin:me.administrator})
    if (action === 'session') {
      if (!me.administrator) return reply({teacher:me.teacher, roster:[]})
      const {data,error} = await table().select('teacher,enabled,administrator')
      if (error) throw error
      return reply({teacher:me.teacher,roster:data,admin:true})
    }
    if (!me.administrator || !id || id === me.id) return denied()
    const {data:existing,error} = await table().select().eq('id',id).maybeSingle()
    if (error) throw error
    if (existing?.administrator) return denied()
    if (action === 'revoke') {
      const result = await table().update({enabled:false}).eq('id',id).eq('administrator',false)
      if (result.error) throw result.error
      return reply({ok:true})
    }
    if (action === 'approve' && !existing?.enabled) {
      const email = teacher?.email?.trim().toLowerCase()
      if (teacher?.id !== id || !teacher.fullName || !teacher.positionId ||
          !teacher.tenantIds?.length || teacher.employmentStatus === 'Exited' ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({error:'Check the teacher profile and email.'})
      delete teacher.passwordHash
      teacher.email = email
      const record = {id,email,teacher,enabled:true,approved_by:user.id,approved_at:new Date().toISOString()}
      const saved = existing
        ? await table().update(record).eq('id',id).eq('administrator',false).eq('enabled',false).select().single()
        : await table().insert(record).select().single()
      if (saved.error) return reply({error:'Could not approve. Check for duplicate email or refresh.'})
    } else if (action !== 'resend') return denied()

    const {data:recipient} = await table().select('email').eq('id',id).eq('enabled',true).single()
    if (!recipient) return denied()
    const invite = await server.auth.admin.inviteUserByEmail(recipient.email,{redirectTo:'https://smt.ylaher.workers.dev/'})
    if (invite.error) {
      const client = createClient(url,Deno.env.get('SUPABASE_ANON_KEY')!)
      const retry = await client.auth.signInWithOtp({email:recipient.email,options:{shouldCreateUser:false,emailRedirectTo:'https://smt.ylaher.workers.dev/'}})
      if (retry.error) return reply({error:'Approved, but email failed. Try Resend later.'})
    }
    return reply({ok:true})
  } catch {
    return reply({error:'Unable to complete request. Refresh and try again.'})
  }
})
