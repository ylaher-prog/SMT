// Build from the committed revision in a private directory. Never deploy or mutate the sandbox.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, symlinkSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const rehearsal = process.argv.includes('--rehearse');
const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'));
const values = rehearsal ? {
    SITE: 'https://school.example.invalid', ACCESS_ISSUER: 'https://rehearsal.cloudflareaccess.com',
    ACCESS_AUDIENCE: '0'.repeat(64), PROJECT: 'x'.repeat(20), KEY:'sb_publishable_rehearsal_only',
} : Object.fromEntries(['SITE','ACCESS_ISSUER','ACCESS_AUDIENCE','PROJECT','KEY'].map(k => [k,process.env['SMT_PROD_'+k] || '']));
const { SITE, ACCESS_ISSUER, ACCESS_AUDIENCE, PROJECT, KEY } = values;
const sandbox = readFileSync('utils/smtProject.ts','utf8');
if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/.test(SITE) || SITE.endsWith('.workers.dev') ||
    !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(ACCESS_ISSUER) ||
    !/^[a-f0-9]{64}$/.test(ACCESS_AUDIENCE) || ACCESS_AUDIENCE === config.vars.ACCESS_AUDIENCE ||
    !/^[a-z0-9]{20}$/.test(PROJECT) || sandbox.includes(PROJECT) ||
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(KEY) || sandbox.includes(KEY)) {
    throw Error('Provide a separate production site, Access issuer and audience, Supabase project reference and publishable key.');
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
output(fn,readFileSync(join(dir,fn),'utf8').replaceAll('https://smt.ylaher.workers.dev/',SITE+'/'));
config.name = 'smt-production';
config.workers_dev = false;
config.preview_urls = false;
config.vars = { ACCESS_ISSUER, ACCESS_AUDIENCE, RELEASE_SHA:sha };
config.observability = { enabled:true, logs:{enabled:true,invocation_logs:false} };
config.assets.run_worker_first = true;
output('wrangler.jsonc',JSON.stringify(config,null,2));
for (const args of [['vite','build'],['wrangler','deploy','--dry-run','--outdir','worker-bundle']]) {
    execFileSync(join(dir,'node_modules','.bin',args[0]),args.slice(1),{cwd:dir,stdio:'inherit'});
}
console.log(rehearsal ? 'Rehearsal only. Discard this bundle.' : 'Unrouted production candidate.', sha, dir);
