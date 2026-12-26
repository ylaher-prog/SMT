'use strict';
const curriculum=[
 {name:'Integrated Curriculum',short:'Integrated',color:'#cc0000'},
 {name:'South African National Curriculum (CAPS)',short:'CAPS',color:'#6d9eeb'},
 {name:'International Curriculum (British)',short:'British',color:'#674ea7'},
 {name:'Islamic Studies',short:'Islamic Studies',color:'#6aa84f'},
 {name:'Quran Recitation',short:'Quran Recitation',color:'#93c47d'},
 {name:'Alimiyya',short:'Alimiyya',color:'#ab8a3d'},
 {name:'Hifdh',short:'Hifdh',color:'#8d1d4b'}
];
const phaseRows=[['Foundation Phase',['RR/pre-K','R/K/Year 01','Grade 01/Year 02','Grade 02/Year 03','Grade 03/Year 04']],['Intermediate Phase',['Grade 04/Year 05','Grade 05/Year 06','Grade 06/Year 07']],['Senior Phase',['Grade 07/Year 08','Grade 08/Year 09','Grade 09']],['FET',['Grade 10','Grade 11','Grade 12']],['IGCSE / AS',['International GCSE Year 1','International GCSE Year 2','International AS Levels Year 1','International AS Levels Year 2']],['Other',['Year 01','Year 02','Year 03','Part Time','Full Time']]];
const modes=[{name:'Live Classes',color:'#0b2042'},{name:'Flipped Learning',color:'#8d1d4b'},{name:'Self-Paced',color:'#ab8a3d'},{name:'Other',color:'#a8b3c3'}];
let data=[],available=false,busy=false,lastRead=null,selected='all',groupOpen=false,drill=null,pendingRefresh=false;
const AUTO_REFRESH_MS=60000; let lastAttempt=0;
const $=id=>document.getElementById(id),fmt=n=>Number(n||0).toLocaleString('en-ZA'),esc=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const norm=s=>String(s??'').trim().replace(/\s*\/\s*/g,'/').replace(/\s+/g,' ');
const phaseOf=g=>phaseRows.find(p=>p[1].includes(norm(g)))?.[0]||'Other';
const modeOf=m=>m.startsWith('Flipped Learning')?'Flipped Learning':m==='Live Classes'?'Live Classes':m==='Self-Paced'?'Self-Paced':'Other';
const num=x=>Number.isFinite(Number(x))?Number(x):0;
const sum=(rows,k='learners')=>rows.reduce((s,r)=>s+r[k],0);
function status(kind,msg){$('status').className='status '+kind;$('status').innerHTML='<span class="dot"></span><span>'+esc(msg)+'</span>'}
function showNotice(message,action){$('notice').hidden=false;$('notice').textContent=message;if(action){const b=document.createElement('button');b.className='ghost';b.textContent='Refresh';b.onclick=refresh;$('notice').append(b)}}
let sourceIsDirect=false;
let ready=false;
function clearDashboard(){
 data=[];available=false;lastRead=null;drill=null;groupOpen=false;
 $('groupContents').hidden=true;$('groups').replaceChildren();$('groupSubtitle').textContent='Current selection';
 render();
}
async function refresh(){
 if(!ready)return;
 if(busy){pendingRefresh=true;return;}busy=true;lastAttempt=Date.now();$('refresh').disabled=true;$('refresh').textContent='Refreshing…';
 $('notice').hidden=true;status('','Reading live spreadsheet…');
try{
 let rows;
 let syncedAt;
 let stale=false;
 if(sourceIsDirect){
   rows=await sheetConnection.read();
   syncedAt=new Date();
 } else {
   const response=await fetch('/api/learner-analytics',{cache:'no-store',redirect:'manual'});
   if(response.status===401||response.status===403||response.type==='opaqueredirect'){clearDashboard();throw Error('Sign in to SMT to view learner analytics.');}
   const snapshot=await response.json();
   if(!response.ok)throw Error(snapshot.error||'The shared reporting feed is unavailable.');
   rows=snapshot.rows.map(r=>[r.group,r.curriculum,r.grade,r.mode,r.learners,r.male,r.female,r.id]);
   syncedAt=new Date(snapshot.lastSync);
   stale=snapshot.stale;
 }
 let map=new Map();for(const r of rows){if(!r[0]||r[7]==null||r[7]===''||!r[1])continue;let id=String(r[7]);if(map.has(id))continue;map.set(id,{group:String(r[0]),curriculum:String(r[1]),grade:norm(r[2]),mode:String(r[3]||''),learners:num(r[4]),male:num(r[5]),female:num(r[6]),id})}
 if(!map.size)throw Error('No core class groups were returned by the source spreadsheet. Check the selected tab and class-group summary range.');
 data=[...map.values()];available=true;lastRead=syncedAt;status(stale?'error':'live',(stale?'Last successful refresh • ':'Live • auto-refresh every minute • ')+lastRead.toLocaleTimeString('en-ZA',{hour:'2-digit',minute:'2-digit'}));render();
}catch(e){if(e.name==='AbortError')return;status('error',available?'Refresh failed • previous data shown':'Connection required');showNotice('Could not read the live Google Sheet. '+String(e.message||e)+(available?' The displayed values are from the last successful refresh.':' Check the sheet connection and tab, then refresh.'),true);render()}finally{busy=false;$('refresh').disabled=false;$('refresh').innerHTML='<span aria-hidden="true">↻</span> Refresh data';if(pendingRefresh){pendingRefresh=false;queueMicrotask(refresh);}}}
function filtered(){const phase=$('phase').value,mode=$('mode').value,q=$('search').value.toLowerCase().trim();return data.filter(r=>(selected==='all'||r.curriculum===selected)&&(phase==='all'||phaseOf(r.grade)===phase)&&(mode==='all'||modeOf(r.mode)===mode)&&(!q||[r.group,r.grade,r.curriculum].some(x=>x.toLowerCase().includes(q))))}
function render(){const rows=filtered(),total=sum(rows),school=sum(rows.filter(r=>curriculum.slice(0,3).some(c=>c.name===r.curriculum))),male=sum(rows,'male'),female=sum(rows,'female'),active=rows.filter(r=>r.learners>0).length;
 let kpi=[{label:selected==='all'?'School enrolments':'Learner enrolments',value:selected==='all'?school:total,note:selected==='all'?'Integrated, CAPS and British':'Current filter selection'},{label:'All product enrolments',value:total,note:'Counted across selected curricula'},{label:'Class groups',value:rows.length,note:fmt(active)+' with enrolled learners'},{label:'Gender split',value:available?fmt(male)+' / '+fmt(female):'—',note:'Male / Female'}];$('kpis').innerHTML=kpi.map(k=>'<article class="kpi"><div class="kpi-label">'+esc(k.label)+'</div><div class="kpi-number">'+(available?typeof k.value==='number'?fmt(k.value):esc(k.value):'—')+'</div><div class="kpi-note">'+esc(k.note)+'</div></article>').join('');
 if(!available){$('curriculumBars').innerHTML='<div class="empty">Waiting for live enrolment data</div>';$('modeChart').innerHTML='<div class="empty">Data will display after connection.</div>';$('modeLegend').innerHTML='';$('matrix').innerHTML='<tbody><tr><td class="empty">Connect a Google Sheet and refresh to view the learner overview.</td></tr></tbody>';return}
 let cs=selected==='all'?curriculum:curriculum.filter(c=>c.name===selected);for(const c of new Set(rows.map(r=>r.curriculum)))if(!cs.some(x=>x.name===c))cs=[...cs,{name:c,short:c,color:'#64748b'}];let vals=cs.map(c=>({...c,value:sum(rows.filter(r=>r.curriculum===c.name))})),max=Math.max(1,...vals.map(c=>c.value));$('curriculumBars').innerHTML=vals.map(c=>'<div class="bar-row"><span class="bar-label" title="'+esc(c.name)+'">'+esc(c.short)+'</span><div class="track"><div class="bar-fill" style="width:'+c.value/max*100+'%;background:'+c.color+'"></div></div><span class="bar-num">'+fmt(c.value)+'</span></div>').join('');
 let segs=modes.map(m=>({...m,value:sum(rows.filter(r=>modeOf(r.mode)===m.name))}));let angle=0;const gradients=segs.filter(m=>m.value>0).map(m=>{let start=angle;angle+=m.value/total*360;return m.color+' '+start+'deg '+angle+'deg'});$('modeChart').innerHTML='<div class="mode-summary"><div class="donut" style="background:'+(gradients.length?'conic-gradient('+gradients.join(',')+')':'#edf0f4')+'"><div class="donut-inner"><strong>'+fmt(total)+'</strong><small>Enrolments</small></div></div></div>';$('modeLegend').innerHTML=segs.map(m=>'<div class="legend-row"><span><i class="curr-dot" style="background:'+m.color+'"></i>'+esc(m.name)+'</span><strong>'+fmt(m.value)+' <span style="color:#8490a0;font-weight:500;font-size:12px">('+ (total?Math.round(m.value/total*100):0)+'%)</span></strong></div>').join('');
 renderMatrix(rows,cs);renderGroups(rows);
}
function renderMatrix(rows,cs){let head='<thead><tr><th>Grade / Year</th>'+cs.map(c=>'<th style="background:'+c.color+'">'+esc(c.short)+'</th>').join('')+'<th>Total</th></tr></thead>';let phases=phaseRows.map(([p,g])=>[p,[...g]]);for(const r of rows)if(!phases.some(p=>p[1].includes(r.grade)))phases.at(-1)[1].push(r.grade);let selectedPhase=$('phase').value;let html='';function row(label,rs,kind){let total=sum(rs);return '<tr class="'+kind+'"><th>'+esc(label)+'</th>'+cs.map(c=>{let cr=rs.filter(r=>r.curriculum===c.name),n=sum(cr);if(kind)return '<td class="num">'+(cr.length?fmt(n):'—')+'</td>';return cr.length?'<td class="num" style="background:color-mix(in srgb,'+c.color+' '+(n?Math.min(35,12+n/5):6)+'%,white)"><button data-grade="'+esc(label)+'" data-curriculum="'+esc(c.name)+'" title="Show class groups">'+fmt(n)+'</button></td>':'<td class="missing">—</td>'}).join('')+'<td class="total">'+fmt(total)+'</td></tr>'}
 for(const [p,grades] of phases){if(!Array.from($('phase').options).some(option=>option.value===p))continue;if(selectedPhase!=='all'&&selectedPhase!==p)continue;let display=grades.filter(g=>!$('search').value.trim()||rows.some(r=>r.grade===g));if(!display.length)continue;for(const grade of display)html+=row(grade,rows.filter(r=>r.grade===grade),'');html+=row(p.toUpperCase()+' TOTAL',rows.filter(r=>phaseOf(r.grade)===p),'phase-row')}html+=row('TOTAL',rows,'grand-row');$('matrix').innerHTML=head+'<tbody>'+html+'</tbody>';$('matrix').querySelectorAll('button').forEach(b=>b.onclick=()=>{drill={grade:b.dataset.grade,curriculum:b.dataset.curriculum};groupOpen=true;renderGroups(rows);$('groupPanel').scrollIntoView({behavior:'smooth',block:'start'})})}
function renderGroups(rows){$('groupContents').hidden=!groupOpen;$('showGroups').textContent=groupOpen?'Hide groups':'Show groups';let groupRows=drill?rows.filter(r=>r.grade===drill.grade&&r.curriculum===drill.curriculum):rows;$('groupSubtitle').textContent=drill?drill.grade+' • '+(curriculum.find(c=>c.name===drill.curriculum)?.short||drill.curriculum)+' • '+groupRows.length+' groups':fmt(groupRows.length)+' class groups in current selection';if(!groupOpen)return;groupRows=[...groupRows].sort((a,b)=>b.learners-a.learners||a.group.localeCompare(b.group));$('groups').innerHTML='<thead><tr><th>Class group</th><th>Curriculum</th><th>Grade</th><th>Learning mode</th><th>Learners</th><th>Male</th><th>Female</th></tr></thead><tbody>'+groupRows.map(r=>'<tr><th>'+esc(r.group)+'</th><td>'+esc(curriculum.find(c=>c.name===r.curriculum)?.short||r.curriculum)+'</td><td>'+esc(r.grade)+'</td><td>'+esc(r.mode)+'</td><td class="n">'+fmt(r.learners)+'</td><td class="n">'+fmt(r.male)+'</td><td class="n">'+fmt(r.female)+'</td></tr>').join('')+'</tbody>'}
function choose(c){selected=c;drill=null;$('pageTitle').textContent=c==='all'?'Learner Overview':curriculum.find(x=>x.name===c)?.short+' Overview';document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.cur===c));render()}
for(const c of curriculum){let b=document.createElement('button');b.className='nav-item';b.dataset.cur=c.name;b.innerHTML='<span class="curr-dot" style="background:'+c.color+'"></span>'+esc(c.short);$('nav').append(b)}$('nav').querySelectorAll('button').forEach(b=>b.onclick=()=>choose(b.dataset.cur));for(const id of ['phase','mode','search'])$(id).addEventListener(id==='search'?'input':'change',()=>{drill=null;render()});$('reset').onclick=()=>{$('phase').value=$('mode').value='all';$('search').value='';choose('all')};$('refresh').onclick=refresh;$('showGroups').onclick=()=>{groupOpen=!groupOpen;if(!groupOpen)drill=null;renderGroups(filtered())};$('export').onclick=()=>{if(!available)return;const rows=filtered();let csv=[['Group ID','Group','Curriculum','Grade','Learning Mode','Learners','Male','Female'],...rows.map(r=>[r.id,r.group,r.curriculum,r.grade,r.mode,r.learners,r.male,r.female])].map(r=>r.map(v=>'"'+(typeof v==='string'&&/^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(v)?"'"+v:String(v)).replace(/"/g,'""')+'"').join(',')).join('\r\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download='QOA-learner-enrolments-2027.csv';a.click();URL.revokeObjectURL(a.href)};
const sheetConnection=createSheetConnection({
 onSelect(source){
  clearDashboard();
  $('sourceSheet').href='https://docs.google.com/spreadsheets/d/'+source.id+'/edit#gid='+source.gid;
  $('sourceSheet').hidden=false;
  refresh();
 },
 onDisconnect(){
  clearDashboard();
  $('sourceSheet').hidden=true;
  status('','Connect a Google Sheet to begin.');
 }
});
async function start(){
 render();
 try{
  const response=await fetch('/api/learner-analytics?access=check',{cache:'no-store',redirect:'manual'});
  if(!response.ok)throw Error('Sign in to SMT to use Learner Analytics.');
  const scope=await response.json();
  ready=true;
  if(scope.role==='phase'){
   for(const option of Array.from($('phase').options)){
    if(option.value!=='all'&&!scope.phases.includes(option.value))option.remove();
   }
   $('sourceSheet').hidden=true;
   refresh();
   return;
  }
  sourceIsDirect=true;
  $('sourceSheet').hidden=true;
  sheetConnection.show();
  $('connection').hidden=false;
  status('','Connect a Google Sheet to begin.');
  const session=await fetch('/api/session',{cache:'no-store'}).then(result=>result.ok?result.json():null);
  $('manageAccess').hidden=!session?.isSuperAdmin;
 }catch(error){
  status('error','Connection unavailable');
  showNotice(error.message,false);
 }
}
start();
function refreshIfDue(){if((!sourceIsDirect||sheetConnection.isConnected())&&document.visibilityState==='visible'&&!busy&&Date.now()-lastAttempt>=AUTO_REFRESH_MS)refresh()}
setInterval(refreshIfDue,1000);
document.addEventListener('visibilitychange',refreshIfDue);
window.addEventListener('focus',refreshIfDue);


const focusWorkspace = $('focusWorkspace');
const analyticsFilters = $('analyticsFilters');
function showAnalyticsFilters(expanded) {
 document.body.classList.toggle('analytics-filters-open', expanded);
 analyticsFilters.setAttribute('aria-expanded', String(expanded));
}
function setWorkspaceFocus(focused) {
 document.body.classList.toggle('analytics-focus', focused);
 focusWorkspace.setAttribute('aria-pressed', String(focused));
 focusWorkspace.textContent = focused ? 'Restore' : 'Maximise';
 analyticsFilters.hidden = !focused;
 showAnalyticsFilters(false);
}
try { setWorkspaceFocus(sessionStorage.getItem('smt.workspace-focus') === 'on'); } catch { /* Storage is optional. */ }
focusWorkspace.addEventListener('click', () => {
 const focused = focusWorkspace.getAttribute('aria-pressed') !== 'true';
 setWorkspaceFocus(focused);
 try { sessionStorage.setItem('smt.workspace-focus', focused ? 'on' : 'off'); } catch { /* Storage is optional. */ }
});
analyticsFilters.addEventListener('click', () => showAnalyticsFilters(analyticsFilters.getAttribute('aria-expanded') !== 'true'));
