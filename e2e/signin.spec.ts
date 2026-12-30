import { test, expect } from '@playwright/test'
import { preview, type PreviewServer } from 'vite'
import { execFileSync } from 'node:child_process'

let server: PreviewServer
const site = 'http://127.0.0.1:4195'
const email = 'teacher@example.org'
const user = { id:'u1', email, aud:'authenticated', role:'authenticated', app_metadata:{},user_metadata:{} }
const callback = '#access_token=test.only.signature&refresh_token=mockrefresh&expires_in=3600&token_type=bearer&type=magiclink'

test.beforeAll(async () => {
  test.setTimeout(120000)
  execFileSync('npm',['run','build'],{stdio:'pipe'})
  server = await preview({preview:{host:'127.0.0.1',port:4195,strictPort:true}})
})
test.afterAll(async()=>{ await server?.close() })
test.beforeEach(async({page})=>{
  await page.route('https://*.supabase.co/**',route=>{
    const path = new URL(route.request().url()).pathname
    const data = path==='/auth/v1/user' ? user : path==='/functions/v1/teacher-access' ?
      {teacher:{id:'t1', email},roster:[]} : {}
    return route.fulfill({json:data})
  })
  await page.route('**/api/session',route=>route.fulfill({json:route.request().method()==='POST'?
    {ok:true,admin:false}:{email,isSuperAdmin:false,staff:{name:'Test Teacher',code:'T1',phaseHead:false}}}))
})

test('email callback opens the approved staff portal and persists on reload',async({page})=>{
  await page.goto(site+'/'+callback)
  await expect(page.getByRole('heading',{name:'Test Teacher'})).toBeVisible()
  await expect(page).not.toHaveURL(/access_token/)
  await page.reload()
  await expect(page.getByRole('heading',{name:'Test Teacher'})).toBeVisible()
})

test('interrupted exchange retries the existing session',async({page})=>{
  await page.route('**/api/session',r=>r.fulfill({status:403,json:{}}),{times:1})
  await page.goto(site+'/'+callback)
  await page.getByRole('button',{name:'Retry access'}).click({timeout:5000})
  await expect(page.getByRole('heading',{name:'Test Teacher'})).toBeVisible()
})
test('expired email explains recovery and rate limit prevents repeat sends',async({page})=>{
  await page.route('**/auth/v1/otp*',r=>r.fulfill({status:429,json:{message:'rate limited'}}))
  await page.goto(site+'/#error=access_denied&error_code=otp_expired&error_description=expired')
  await expect(page.getByRole('alert')).toContainText('expired')
  await page.getByLabel('Email address').fill(email)
  await page.getByRole('button',{name:/Email me/}).click()
  await expect(page.getByRole('alert')).toContainText('Too many')
  await expect(page.getByRole('button',{name:/Try again/})).toBeDisabled()
})
test('approved email request shows inbox instructions',async({page})=>{
  await page.goto(site)
  await expect(page.getByLabel('Email address')).toBeVisible()
  if(process.env.SMT_SCREENSHOT) await page.screenshot({path:'/workspace/smt-signin.png'})
  await page.setViewportSize({width:375,height:800})
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(375)
  await page.getByLabel('Email address').fill(email)
  await page.getByRole('button',{name:/Email me/}).click()
  await expect(page.getByRole('heading',{name:'Check your email'})).toBeVisible()
})

test('teacher uses the published week, workload, inbox, profile and leave form', async({page})=>{
  const week=[
    {slot:'Monday 08:00–08:45',group:'Grade 8A',subject:'Mathematics',phase:'Senior'},
    {slot:'Tuesday 09:00–09:30',group:'Grade 8A',subject:'Mathematics',phase:'Senior'},
    {slot:'Tuesday 11:00–11:30',group:'Grade 9B',subject:'Mathematics',phase:'Senior'}
  ]
  const items=[{id:'1',kind:'task',title:'Review lesson plans',created:'2027-01-03',status:'Open'}]
  await page.route('**/api/session',r=>r.request().method()==='POST'?r.fallback():r.fulfill({json:{
    email,isSuperAdmin:false,staff:{name:'Test Teacher',code:'T1',phaseHead:false,setupId:'2027',week}}}))
  await page.route('**/api/staff-desk',r=>{
    if(r.request().method()==='PUT'){
      const {action}=r.request().postDataJSON()
      if(action.kind==='leave') items.push({...action,created:'2027-01-03',id:'2',status:'Pending'})
      else items[0].status=action.status
    }
    return r.fulfill({json:{items,account:email,setup:'2027',recipients:[]}})
  })
  await page.goto(site+'/'+callback)
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  await expect(page.getByText('My published week')).toBeVisible()
  if(process.env.SMT_SCREENSHOT) await page.screenshot({path:'/workspace/staff-desktop.png',fullPage:true})
  await page.getByLabel('Filter lessons by day').selectOption('Monday')
  await expect(page.locator('.desk-line')).toHaveCount(1)
  await button('My Classes & Subjects').click()
  await expect(page.getByText('2 lessons')).toBeVisible()
  await button('My Workload').click()
  await expect(page.locator('.desk-line')).toContainText('1h 45m')
  await page.setViewportSize({width:375,height:810})
  await button('Tasks & Notifications').click()
  await button('Mark complete').click()
  await expect(page.getByText('Done',{exact:true})).toBeVisible()
  await button('My Profile').click()
  await expect(page.locator('dd').filter({hasText:email})).toBeVisible()
  await button('Leave Applications').click()
  await page.locator('[name=start]').fill('2027-04-15')
  await page.locator('[name=end]').fill('2027-04-16')
  await button('Submit application').click()
  await expect(button('Withdraw')).toBeVisible()
  await button('My Timetable').click()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(375)
  if(process.env.SMT_SCREENSHOT) await page.screenshot({path:'/workspace/staff-phone.png',fullPage:true})
})
