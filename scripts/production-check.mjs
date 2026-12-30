// Build from the committed revision in a private directory. Never deploy or mutate the sandbox.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, symlinkSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const rehearsal = process.argv.includes('--rehearse');
const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'));
const productionSite = 'https://smt-production.ylaher.workers.dev';
if (!rehearsal && process.env.SMT_PROD_SITE && process.env.SMT_PROD_SITE !== productionSite)
    throw Error('Production site must match ' + productionSite);
const values = rehearsal ? {
    SITE: 'https://school.example.invalid',
    PROJECT: 'x'.repeat(20), KEY:'sb_publishable_rehearsal_only',
} : { SITE:productionSite, PROJECT:process.env.SMT_PROD_PROJECT || '', KEY:process.env.SMT_PROD_KEY || '' };
const { SITE, PROJECT, KEY } = values;
const sandbox = readFileSync('utils/smtProject.ts','utf8');
if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/.test(SITE) || (!rehearsal && SITE !== productionSite) ||
    !/^[a-z0-9]{20}$/.test(PROJECT) || sandbox.includes(PROJECT) ||
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(KEY) || sandbox.includes(KEY)) {
    throw Error('Provide a separate production site, Supabase project reference and publishable key.');
}
const root = mkdtempSync(join(tmpdir(),'smt-release-'));
const sha = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
execFileSync('git',['archive','--format=tar','-o',join(root,'source.tar'),sha]);
const dir = join(root,'source');
mkdirSync(dir);
execFileSync('tar',['-xf',join(root,'source.tar'),'-C',dir]);
symlinkSync(join(process.cwd(),'node_modules'),join(dir,'node_modules'),'dir');
const output = (path,value) => writeFileSync(join(dir,path),value);
output('utils/smtProject.ts', "export const projectUrl = 'https://"+PROJECT+".supabase.co';\nexport const publishableKey = '"+KEY+"';\n");
const fn = 'supabase/functions/teacher-access/index.ts';
const inviteSource = readFileSync(join(dir,fn),'utf8');
const sandboxRedirect = 'https://smt.ylaher.workers.dev/';
if (inviteSource.split(sandboxRedirect).length !== 3)
    throw Error('Review invitation and resend redirects before releasing.');
output(fn,inviteSource.replaceAll(sandboxRedirect,SITE+'/'));
const label = rehearsal ? 'REHEARSAL' : 'LIVE';
for (const path of ['index.html','components/Layout.tsx','components/SignInPanel.tsx','components/StaffPortal.tsx']) {
    const source = readFileSync(join(dir,path),'utf8');
    if (!source.includes('SANDBOX')) throw Error('Review environment label in '+path);
    output(path, source.replaceAll('SANDBOX',label).replaceAll('>Sandbox<','>'+label+'<'));
}
if (config.routes || config.route) throw Error('Remove inherited routes before building the unrouted candidate.');
config.name = 'smt-production';
config.workers_dev = !rehearsal;
config.preview_urls = false;
config.vars = { RELEASE_SHA:sha };
config.observability = { enabled:true, logs:{enabled:true,invocation_logs:false} };
config.assets.run_worker_first = true;
output('wrangler.jsonc',JSON.stringify(config,null,2));
for (const args of [['vite','build'],['wrangler','deploy','--dry-run','--outdir','worker-bundle']]) {
    execFileSync(join(dir,'node_modules','.bin',args[0]),args.slice(1),{cwd:dir,stdio:'inherit'});
}
console.log(rehearsal ? 'Rehearsal only. Discard this bundle.' : 'Production candidate (dry run only).', sha, dir);
