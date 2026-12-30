// Only the identity provider is simulated. Each browser has its own cookie jar
// and talks to the local Worker through Playwright, without external network I/O.
import { chromium } from '@playwright/test';
import { build } from 'esbuild';
import assert from 'node:assert/strict';

const fixture = `
const role = location.pathname.slice(1);
const email = role + '@example.org';
const session = role ? {access_token:'pilot.'+role+'.fixture',user:{email}} : null;
export const supabase = {
    auth: {
        initialize: async () => ({error:null}),
        getSession: async () => ({data:{session}}),
        signOut: async () => ({}),
        onAuthStateChange(callback) {
            const id = setTimeout(()=>callback('INITIAL_SESSION'),0);
            return {data:{subscription:{unsubscribe(){ clearTimeout(id) }}}};
        }
    },
    functions:{invoke:async()=>({data:{
        teacher:{email,fullName:'Pilot '+role,id:role,positionId:role==='admin'?'pos-super-admin':'T',tenantIds:['tenant-1']},
        admin:role==='admin',roster:[]
    }})}
};`;

export async function pilotBrowser(runtime,origin) {
    const app = await build({
        entryPoints:['index.tsx'], bundle:true, write:false, jsx:'automatic', loader:{'.css':'empty'},
        define:{'import.meta.env.PROD':'true','import.meta.env.DEV':'false','process.env.NODE_ENV':'"production"'},
        plugins:[{name:'local-identity',setup(builder){
            builder.onLoad({filter:/lib\/supabase\.ts$/},()=>({contents:fixture}));
        }}],
    });
    const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH});
    try {
        for (const role of ['visitor','teacher','lead','other','admin']) {
            const context = await browser.newContext({viewport: role==='teacher'?{width:390,height:844}:{width:1366,height:900}});
            const page = await context.newPage();
            const errors = [];
            page.on('pageerror',error=>errors.push(error.message));
            page.setDefaultTimeout(15000);
            await page.route('**/*', async route=>{
                const request = route.request();
                const url = new URL(request.url());
                if (url.origin!==origin) return route.abort();
                if (url.pathname.startsWith('/api/')) {
                    const headers = await request.allHeaders();
                    const result = await runtime.dispatchFetch(request.url(),{
                        method:request.method(), headers, body:request.postData() ?? undefined,
                    });
                    const responseHeaders = Object.fromEntries(result.headers);
                    delete responseHeaders['content-length'];
                    delete responseHeaders['content-encoding'];
                    return route.fulfill({status:result.status,headers:responseHeaders,body:await result.text()});
                }
                if (url.pathname==='/app.js') return route.fulfill({contentType:'text/javascript',body:app.outputFiles[0].text});
                if (url.pathname==='/' || url.pathname==='/'+role) return route.fulfill({
                    contentType:'text/html',body:'<div id="root"></div><script src="/app.js"></script>',
                });
                return route.abort();
            });
            await page.goto(origin+'/'+role);
            try {
                if (role==='visitor') await page.getByText(/verify your active staff record/).waitFor();
                if (role==='teacher') await page.getByText('My published week').waitFor();
                if (role==='lead'||role==='other') {
                    await page.getByText(role==='lead'?'Alpha':'Beta',{exact:false}).first().waitFor({state:'attached'});
                    assert.equal(await page.getByText(role==='lead'?'Beta':'Alpha',{exact:true}).count(),0);
                }
                if (role==='admin') {
                    const button=name=>page.getByRole('button',{name,exact:true});
                    await button('Operations').click();
                    await button('Leave').click();
                    await page.getByRole('heading',{name:'Teacher leave applications'}).waitFor();
                    await page.locator('.desk-panel').getByText('Annual',{exact:true}).waitFor();
                    await button('Tasks').click();
                    await page.getByRole('heading',{name:'Teacher tasks and notifications'}).waitFor();
                    await page.locator('.desk-panel').getByText('Review lessons',{exact:true}).waitFor();
                    await button('Profile menu').click();
                }
                if (role!=='visitor') {
                    await page.getByText('Sign out',{exact:true}).click();
                    await page.waitForURL(origin+'/');
                    assert.equal((await context.cookies()).some(c=>c.name==='__Host-smt-session'),false);
                }
                assert.deepEqual(errors,[]);
                console.log('Browser passed:',role);
            } catch(error) {
                console.error(role,errors,(await page.locator('body').innerText()).slice(0,300));
                throw error;
            } finally { await context.close(); }
        }
    } finally { await browser.close(); }
}
