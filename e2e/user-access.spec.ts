import {test,expect} from '@playwright/test'
import {build} from 'esbuild'

test('bulk staff actions respect status, search, sample records and partial failures',async({page})=>{
  const app = await build({
    stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
      import React from 'react'
      import {createRoot} from 'react-dom/client'
      import {TeacherAccess,SignIn} from './components/TeacherAccess'
      import {supabase} from './lib/supabase'
      const make = id=>({id,fullName:id,email:id+'@example.org',tenantIds:['school'],positionId:'staff'})
      const teacher = make('admin')
      const teachers = [make('smt-01'),make('Ada'),make('Ava'),{...make('Ben'),email:''}]
      const roster = [{teacher,administrator:true,enabled:true},{teacher:make('smt-01'),enabled:false}]
      window.actions=[]
      supabase.auth.initialize=async()=>({})
      supabase.auth.getSession=async()=>({data:{session:{user:teacher,access_token:'fixture'}}})
      const invoke=async(_, {body})=>{
        if(body.action==='session') return {data:{admin:true,teacher,roster:structuredClone(roster)}}
        window.actions.push(body.action+' '+body.id)
        if(body.action==='approve') {
          const existing=roster.find(r=>r.teacher.id===body.id)
          if(existing) Object.assign(existing,{teacher:body.teacher,enabled:true})
          else roster.push({teacher:body.teacher,enabled:true})
        }
        if(body.action==='revoke') roster.find(r=>r.teacher.id===body.id).enabled=false
        if(body.action==='resend' && body.id==='Ada') return {data:{error:'Email failed'}}
        return {data:{ok:true}}
      }
      Object.defineProperty(supabase,"functions",{value:{invoke}})
      createRoot(document.body).render(<SignIn>{()=> <TeacherAccess teachers={teachers} tenant="school"/>}</SignIn>)
    `},bundle:true,write:false,loader:{'.css':'empty'},define:{'process.env.NODE_ENV':'"production"'}
  })
  await page.route('**/*',route=>route.fulfill({json:route.request().method()==='POST'?
    {ok:true,admin:true}:{email:'admin@example.org',isSuperAdmin:true}}))
  await page.route('**/fixture',route=>route.fulfill({contentType:'text/html',body:'<body></body>'}))
  await page.goto('/fixture')
  await page.addScriptTag({content:app.outputFiles[0].text})
  page.on('dialog',d=>d.accept())
  const click=(name:RegExp)=>page.getByRole('button',{name}).click({timeout:4000})
  const select=()=>page.getByLabel(/Select all/).check()
  await expect(page.getByLabel('Select Ben')).toBeDisabled()
  await page.getByRole('searchbox').fill('Ada')
  await select()
  await expect(page.getByRole('button',{name:/Approve & invite all \(1\)/})).toBeEnabled()
  await page.getByRole('searchbox').clear()
  await expect(page.getByLabel('Select Ada')).not.toBeChecked()
  await select()
  await click(/Approve & invite all/)
  await click(/Approved \(2\)/)
  await select()
  await click(/Reinvite all/)
  await expect(page.getByText(/Ada — Email failed/)).toBeVisible()
  await select()
  await click(/Revoke all/)
  await click(/Revoked \(2\)/)
  await expect(page.getByLabel('Select smt-01')).toHaveCount(0)
  await select()
  await expect(page.getByLabel('Select Ava')).toBeChecked()
  await click(/Reapprove & invite all/)
  await click(/Approved \(2\)/)
  await page.getByRole('searchbox').fill('Ada')
  await click(/^Revoke$/)
  await click(/Revoked \(1\)/)
  await page.getByRole('searchbox').fill('Ada')
  await click(/^Reapprove & invite$/)
  await click(/Approved \(2\)/)
  await expect(page.getByLabel('Select Ada')).toBeVisible()
  await expect(page.getByLabel('Select Ava')).toBeVisible()
  expect(await page.evaluate(()=>(window as any).actions)).toEqual(['approve Ada','approve Ava','resend Ada','resend Ava','revoke Ada','revoke Ava','approve Ada','approve Ava','revoke Ada','approve Ada'])
})
