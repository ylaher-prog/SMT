import {groupMergeCsv,previewGroupMerges} from '../utils/groupMergeCsv';
import {test,expect} from '@playwright/test';
import {buildSync} from 'esbuild';
import {configuredSetupYear,initialSetup2027,mergeIssues,setup2027Save,checkSetup,type SetupData} from '../utils/academicSetup2027';
import {academicAllocationModel,applyAcademicAllocations} from '../utils/allocation2027';
import {lessonsFor,timetable} from '../utils/phaseTimetable';
import {phaseData} from '../worker/phaseApprovals';
import {initialCatalogue} from '../utils/setupCatalogue';

function fixture():SetupData {
    return {...initialSetup2027.data,
        programmes:[{Code:'P',ProgramName:'Grade 10',AcademicYear:configuredSetupYear(initialSetup2027.data),SubjectCodes:'AF;AR;EN'}],
        phases:[{Code:'FET',Programmes:'P'}],
        groups:['F1','F2','F3'].map(Code=>({Code,Name:'Grade 10 '+Code,Mode:'Live',Programme:'P',Learners:'35'})),
        subjects:['AF','AR','EN'].map(CourseCode=>({CourseCode,CourseSubjectName:CourseCode,Periods:'Live:2'})),
        teachers:['A','B','C'].map(Code=>({Code,Name:Code,Phases:'FET',TeachingSubjects:'AF;AR;EN',MaxPeriods:'Live:10'})),
        electiveGroups:[{name:'Languages',options:[{code:'AF',percent:60},{code:'AR',percent:40}]}],
        groupMerges:[{code:'M',name:'Languages 10',members:['F1','F2'],subjects:['AF','AR']}]};
}

test('one allocation per merged option, member workloads, scope and simultaneous reservations',()=>{
    const data=fixture();
    expect(mergeIssues(data)).toEqual([]);
    const saved=applyAcademicAllocations(data,[
        {Class:'M',Subject:'AF',Teacher:'A'},{Class:'M',Subject:'AR',Teacher:'B'},
        {Class:'F1',Subject:'EN',Teacher:'A'},{Class:'F2',Subject:'EN',Teacher:'C'}]);
    expect(checkSetup(saved,false).allocations).toEqual([]);
    expect(setup2027Save.parse({version:1,complete:false,data:saved}).data.groupMerges).toEqual(data.groupMerges);
    const model=academicAllocationModel(saved,new Map([['F1',30],['F2',35]]));
    expect(model.slots).toHaveLength(7);
    expect(model.slots.filter(s=>s.group.Code==='M').map(s=>s.learnerCount)).toEqual([39,26]);
    expect(model.teachers.get('A')?.learners).toBe(51);
    expect(model.teachers.get('B')?.byMode.get('Live')).toBe(2);
    const record={...initialSetup2027,data:saved};
    const scoped=phaseData(initialCatalogue.setups[0],record,['FET']).data;
    expect(phaseData(initialCatalogue.setups[0],record,['other']).data.groupMerges).toEqual([]);
    const lessons=lessonsFor(scoped);
    expect(lessons).toHaveLength(6);
    const merged=lessons.find(l=>l.group==='M')!;
    expect(merged.teachers).toEqual(['A','B']);
    const core=lessons.find(l=>l.group==='F2')!;
    const slot=merged.choices[0];
    expect(timetable([merged,core],[slot,slot],[]).conflicts.length).toBeGreaterThan(0);
    const generated=timetable(lessons,[],[],true);
    expect(generated.missing).toBe(0);
    expect(generated.times[lessons.indexOf(merged)]).not.toEqual(generated.times[lessons.indexOf(core)]);
});

test('blocks partial pairs, duplicates, mixed modes and existing assignments',()=>{
    const data=fixture();
    const m=data.groupMerges![0];
    expect(mergeIssues({...data,groupMerges:[{...m,subjects:['AF']}]}).length).toBeGreaterThan(0);
    expect(mergeIssues({...data,groupMerges:[m,{...m,code:'X',name:'Other'}]}).length).toBeGreaterThan(0);
    expect(mergeIssues({...data,allocations:[{Class:'F1',Subject:'AF',Teacher:'A'}]})[0]).toContain('Unassign');
    data.groups[1].Mode='Flipped';
    expect(mergeIssues(data)[0]).toContain('delivery mode');
});

test('select two groups and a shared elective block by grade',async({page})=>{
    const setup=fixture();
    setup.groupMerges=[];
    setup.programmes[0].Grade='10';
    setup.programmes.push({...setup.programmes[0],Code:'P11',Grade:'11',ProgramName:'Grade 11'});
    for(const id of ['A','B']) setup.groups.push({...setup.groups[0],Programme:'P11',Code:id,Name:'Grade 11 '+id});
    setup.subjects[0].Grades='10;11';
    setup.subjects[1].Grades='10';
    setup.subjects[2].Grades='10;11';
    const bundle=buildSync({stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
        import React from 'react';
        import {createRoot} from 'react-dom/client';
        import GroupMerges from './components/GroupMerges';
        function App(){
            const [data,set]=React.useState(${JSON.stringify(setup)});
            return <GroupMerges data={data} busy={false} save={async groupMerges=>{set({...data,groupMerges});return {ok:true}}}/>;
        }
        createRoot(document.body).render(<App/>);
    `},define:{'import.meta.env.PROD':'false'},jsx:'automatic',bundle:true,write:false,platform:'browser'});
    await page.route('**/merge-test', route=>route.fulfill({contentType:'text/html',body:'<body></body>'}));
    await page.goto('/merge-test');
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.getByText('+ Merge groups').click();
    const grade=page.getByRole('dialog').getByRole('combobox',{name:'Grade',exact:true});
    const programme=page.getByLabel('Programme and delivery mode');
    await expect(programme).toBeDisabled();
    await grade.selectOption('10');
    await expect(programme.getByRole('option')).toHaveCount(2);
    await expect(programme).not.toContainText('Grade 11');
    await page.getByLabel('Merge name').fill('Languages 10');
    await page.getByLabel('Programme and delivery mode').selectOption({index:1});
    await page.getByRole('button',{name:'Groups to merge',exact:true}).click();
    await expect(page.getByRole('checkbox',{name:/Grade 11/})).toHaveCount(0);
    for(const id of ['F1','F2']) await page.getByRole('checkbox',{name:new RegExp(id)}).check();
    await page.getByRole('button',{name:'Elective groups',exact:true}).click();
    await expect(page.getByRole('checkbox',{name:/EN/})).toHaveCount(0);
    await page.getByRole('checkbox',{name:'Languages',exact:true}).check();
    await expect(page.getByText('2 classes · 70 max · 2 periods')).toBeVisible();
    await page.getByText('Save merge').click();
    await expect(page.getByText('Grade 10 F1 + Grade 10 F2')).toBeVisible();
    const filter=page.getByLabel('Filter merged groups by grade');
    await filter.selectOption('11');
    await expect(page.getByText('Languages 10')).toHaveCount(0);
    await expect(page.getByText('Remove all',{exact:true})).toBeDisabled();
    await page.getByText('+ Merge groups').click();
    await expect(grade).toHaveValue('11');
    await programme.selectOption({index:1});
    await page.getByRole('button',{name:'Groups to merge',exact:true}).click();
    for(const id of ['A','B']) await page.getByRole('checkbox',{name:'Grade 11 '+id}).check();
    await page.getByRole('button',{name:'Groups to merge',exact:true}).click();
    await expect(page.getByRole('button',{name:'Elective groups',exact:true})).toBeDisabled();
    await expect(page.getByText('No elective groups shared by these classes')).toBeVisible();
    const mergeBy=page.getByRole('combobox',{name:'Merge by'});
    await mergeBy.selectOption('subject');
    const subject=page.getByRole('combobox',{name:'Subject',exact:true});
    await subject.selectOption('EN');
    await expect(subject.getByRole('option')).toHaveCount(3);
    await grade.selectOption('10');
    await expect(subject).toHaveValue('');
    await expect(programme).toHaveValue('');
    await expect(page.getByRole('button',{name:'Groups to merge',exact:true})).toBeDisabled();
    await page.getByRole('dialog').getByText('Cancel').click();
    await filter.selectOption('');
    await page.getByText('Remove all',{exact:true}).click();
    const dialog=page.getByRole('dialog');
    await dialog.getByText('Cancel').click();
    await expect(page.getByText('Languages 10')).toBeVisible();
    await page.getByText('Remove all',{exact:true}).click();
    await dialog.getByRole('button',{name:'Remove all'}).click();
    await expect(page.getByText('0 merged groups')).toBeVisible();
    await page.getByLabel('Import merged groups CSV').setInputFiles({
        name:'merges.csv',mimeType:'text/csv',buffer:Buffer.from(groupMergeCsv(fixture().groupMerges!,fixture()))});
    await expect(dialog).toContainText('1 new');
    await expect(dialog).toContainText('Languages · 2 subjects');
    await dialog.getByText('Confirm import').click();
    await expect(page.getByText('Grade 10 F1 + Grade 10 F2')).toBeVisible();
});

test('merge CSV updates by name and protects allocated merges',()=>{
    const data=fixture();
    const csv=groupMergeCsv(data.groupMerges!,data);
    expect(csv).toContain('Grade 10 F1;Grade 10 F2');
    expect(csv).toContain('Group names');
    expect(previewGroupMerges(csv,data).merges).toEqual(data.groupMerges);
    expect(()=>previewGroupMerges(csv.replace('Grade 10 F1;Grade 10 F2','F1;UNKNOWN'),data)).toThrow();
    data.allocations=[{Class:'M',Subject:'AF',Teacher:'A'}];
    expect(()=>previewGroupMerges(csv.replace('Grade 10 F1;Grade 10 F2','Grade 10 F1;Grade 10 F3'),data)).toThrow(/Unassign/);
});

test('merged teacher cells span original rows even with a shared subject filter',async({page})=>{
    const setup=fixture();
    setup.programmes[0].SubjectCodes+=';AC;GE;PH;CH;BI';
    setup.subjects.push(...['AC','GE','PH','CH','BI'].map(CourseCode=>({CourseCode,CourseSubjectName:CourseCode,Periods:'Live:2'})));
    setup.electiveGroups!.push({name:'Science',options:[{code:'PH',percent:50},{code:'CH',percent:50}]});
    setup.electiveGroups!.push({name:'Commerce',options:[{code:'AC',percent:50},{code:'GE',percent:50}]});
    for(const grade of ['11','12']) {
        const codes=['GE','AC'].map(name=>grade+name);
        setup.programmes.push({...setup.programmes[0],Code:grade,Grade:grade,Curriculum:'CAPS',SubjectCodes:codes.join(';')});
        setup.groups.push({...setup.groups[0],Code:grade,Name:'Class '+grade,Programme:grade});
        setup.subjects.push(...codes.map(CourseCode=>({CourseCode,CourseSubjectName:CourseCode.slice(2),Periods:'Live:3'})));
        setup.electiveGroups!.push({name:'Grade '+grade+' options',options:codes.map(code=>({code,percent:50}))});
        setup.phases[0].Programmes+=';'+grade;
    }
    const bundle=buildSync({stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
        import React from 'react';
        import {createRoot} from 'react-dom/client';
        import AllocationGrid from './components/AllocationGrid';
        import {academicAllocationModel} from './utils/allocation2027';
        const setup=${JSON.stringify(setup)}; setup.programmes[0].Curriculum='CAPS';setup.programmes[0].Grade='10';const model=academicAllocationModel(setup);
        function App(){
            const [filtered,set]=React.useState(false);
            const [split,showSplit]=React.useState(false);
            const current=split?academicAllocationModel(${JSON.stringify(splitFixture())}):model;
            return <><button onClick={()=>set(true)}>Shared only</button>
                <button onClick={()=>showSplit(true)}>Split example</button>
                <AllocationGrid model={current} slots={current.slots.filter(s=>!filtered || s.members)}
                    curriculumKeys={new Map()} busy={false} readOnly={false} save={async()=>{}}/></>;
        }
        createRoot(document.body).render(<App/>);
    `},define:{'import.meta.env.PROD':'false'},jsx:'automatic',bundle:true,write:false,platform:'browser'});
    await page.route('**/grid-test', route=>route.fulfill({contentType:'text/html',body:'<body></body>'}));
    await page.goto('/grid-test');
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const grid=page.getByRole('table',{name:'Group subject assignments'});
    await expect(grid.locator('th[scope=colgroup]')).toHaveCount(0);
    await expect(grid.locator('thead tr:last-child th span:first-child')).toHaveText(['BI','EN','AC','GE','AF','AR','CH','PH']);
    const backgrounds=await grid.locator('tbody tr:has(th[scope=row])').first().locator('td').evaluateAll(cells=>cells.slice(1).map(cell=>getComputedStyle(cell).backgroundImage));
    const boundaries = grid.locator('thead th').filter({hasText:/^(GE|AR)$/});
    await expect(boundaries).toHaveCount(2);
    for(const header of await boundaries.all()) await expect(header).toHaveCSS('border-right-width','2px');
    await expect(grid.locator('tbody tr:has(th[scope=row])').first().locator('td').nth(3)).toHaveCSS('border-right-width','2px');
    await expect(grid.locator('td[rowspan="2"]').last()).toHaveCSS('border-right-width','2px');
    expect(backgrounds[0]).toBe('none');
    expect(backgrounds[1]).toContain('0.05');
    expect(backgrounds[1]).toBe(backgrounds[2]);
    expect(backgrounds[3]).toContain('gradient');
    expect(backgrounds[5]).toContain('gradient');
    expect(new Set([backgrounds[1],backgrounds[3],backgrounds[5]]).size).toBe(3);
    const headings=await grid.locator('thead th').evaluateAll(cells=>cells.slice(3).map(cell=>getComputedStyle(cell).backgroundColor));
    expect(new Set(headings).size).toBe(3);
    await expect(grid.locator('tbody')).not.toContainText('Commerce');
    await expect(grid.locator('tbody')).not.toContainText('Languages ·');
    await expect(grid.locator('tbody')).toContainText('50%');
    await expect(grid.getByRole('rowheader')).toHaveCount(5);
    await expect(grid.getByRole('rowheader')).toContainText(['Grade 10 F1','Grade 10 F2','Grade 10 F3','Class 11','Class 12']);
    for(const grade of ['11','12']) {
        const cells=grid.getByRole('row').filter({hasText:'Class '+grade}).locator('td');
        for(const index of [2,3]) {
            await expect(cells.nth(index)).toHaveCSS('background-image',backgrounds[1]);
            await expect(cells.nth(index)).toContainText('3 periods');
        }
    }
    await expect(grid.locator('td[rowspan="2"]')).toHaveCount(2);
    await expect(grid.locator('td[rowspan="2"] button')).toHaveCount(2);
    await expect(grid.getByRole('rowheader').filter({hasText:'Grade 10 F1'})).toContainText('10 periods (2 merged)');
    await page.getByText('Shared only').click();
    await expect(grid.locator('thead th')).toHaveText(['Group','AF','AR']);
    await expect(grid.locator('thead th[style*="border-right"]')).toHaveCount(0);
    await expect(grid.locator('td[rowspan="2"]').first()).toHaveCSS('background-image',backgrounds[3]);
    await expect(grid.getByRole('rowheader')).toHaveCount(2);
    await expect(grid.locator('td[rowspan="2"]')).toHaveCount(2);
    await expect(grid.getByRole('rowheader').first()).toContainText('2 periods (2 merged)');
    await page.getByText('Split example').click();
    await expect(grid.getByRole('rowheader')).toHaveCount(4);
    await expect(grid.locator('td[rowspan="4"]')).toContainText('Merged · 4 groups');
    await expect(grid.locator('td[rowspan="4"] p[title]').first()).toHaveAttribute('title',/History F1–4/);
    const pairs=grid.locator('td[rowspan="2"]');
    await expect(pairs).toHaveCount(2);
    await expect(pairs.first().locator('p[title]').first()).toHaveAttribute('title',/Physics F1–2/);
    await expect(pairs.last().locator('p[title]').first()).toHaveAttribute('title',/Physics F3–4/);
    await expect(grid.getByRole('rowheader').filter({hasText:'2 periods (2 merged)'})).toHaveCount(4);
});

test('rejects ambiguous group names in merge CSV',()=>{
    const data=fixture();
    const csv=groupMergeCsv(data.groupMerges!,data);
    data.groups[2].Name=data.groups[0].Name.toUpperCase();
    expect(()=>previewGroupMerges(csv,data)).toThrow(/Multiple groups/);
});

test('merged CSV expands multiple named electives and rejects individual or incompatible subjects',()=>{
    const data=fixture();
    data.programmes[0].Grade='10';
    data.programmes[0].SubjectCodes+=';MA;SC';
    for(const code of ['MA','SC']) data.subjects.push({CourseCode:code,Grades:'10',Periods:'Live:2'});
    data.electiveGroups!.push({name:'STEAM',options:['EN','MA','SC'].map(code=>({code,count:5}))});
    const merge=data.groupMerges![0];
    merge.subjects.push('EN','MA','SC');
    const csv=groupMergeCsv([merge],data);
    expect(csv).toBe('"Merge name","Group names","Elective group names"\r\n"Languages 10","Grade 10 F1;Grade 10 F2","Languages;STEAM"');
    data.groupMerges=[];
    expect(previewGroupMerges(csv.replace('Languages;STEAM','languages; steam'),data).preview[0].subjects).toEqual(merge.subjects);
    expect(()=>previewGroupMerges(csv.replace('STEAM','MA'),data)).toThrow(/Unknown elective group/);
    expect(()=>previewGroupMerges(csv.replace('STEAM','LANGUAGES'),data)).toThrow(/only once/);
    expect(()=>groupMergeCsv([{...merge,subjects:['EN']}],data)).toThrow(/complete elective group/);
    data.subjects.at(-1)!.Grades='11';
    expect(()=>previewGroupMerges(csv,data)).toThrow(/apply to 10/);
});

test('elective membership changes reach every linked merge, matrix and timetable',async()=>{
    const {planElectiveUpdate}=await import('../utils/electiveLinks');
    const {lessonSignature}=await import('../utils/phaseTimetable');
    const {previewElectives,electiveCsv}=await import('../utils/electiveCsv');
    const data=fixture();
    data.groups.push({...data.groups[0],Code:'F4',Name:'Grade 10 F4'});
    data.groupMerges!.push({code:'N',name:'Languages B',members:['F3','F4'],subjects:['AF','AR']});
    data.allocations=['M','N'].flatMap(Class=>[
        {Class,Subject:'AF',Teacher:'A'},{Class,Subject:'AR',Teacher:'B'}]);
    for(const Class of ['F1','F2']) data.allocations.push({Class,Subject:'EN',Teacher:'C'});
    const expanded=[{name:'All languages',options:['AF','AR','EN'].map(code=>({code,percent:30}))}];
    const {updated,changes}=planElectiveUpdate(data,expanded,0);
    expect(changes).toHaveLength(2);
    expect(updated.groupMerges?.map(m=>m.subjects)).toEqual([['AF','AR','EN'],['AF','AR','EN']]);
    expect(updated.allocations.filter(a=>a.Subject==='EN')).toEqual([{Class:'M',Subject:'EN',Teacher:'C'}]);
    const model=academicAllocationModel(updated);
    expect(model.slots.filter(s=>s.subject.CourseCode==='EN').map(s=>s.group.Code)).toEqual(['M','N']);
    expect(model.teachers.get('C')?.byMode.get('Live')).toBe(2);
    const lessons=lessonsFor(updated);
    expect(lessons).toHaveLength(4);
    expect(lessons.every(l=>l.parts?.length===3)).toBe(true);
    expect(lessonSignature(lessons)).not.toEqual(lessonSignature(lessonsFor(data)));
    expect(mergeIssues(updated)).toEqual([]);
    const reduced=[{...data.electiveGroups![0],name:'All languages'}];
    const csv=previewElectives(electiveCsv(reduced),updated);
    expect(csv.changes).toHaveLength(2);
    const restored=planElectiveUpdate(updated,csv.groups).updated;
    expect(restored.groupMerges).toEqual(data.groupMerges);
    expect(restored.allocations).toEqual(data.allocations);
    expect(lessonsFor(restored)).toEqual(lessonsFor(data));
    expect(academicAllocationModel(restored).teachers.get('C')?.byMode.get('Live')).toBe(4);
    expect(planElectiveUpdate(updated,[]).updated.groupMerges).toEqual([]);
});

test('incompatible additions fail without modifying saved classes or assignments',async()=>{
    const {planElectiveUpdate}=await import('../utils/electiveLinks');
    const data=fixture();
    const expanded=[{name:'Languages',options:['AF','AR','EN'].map(code=>({code,percent:30}))}];
    data.allocations=[{Class:'F1',Subject:'EN',Teacher:'A'},{Class:'F2',Subject:'EN',Teacher:'C'}];
    const before=structuredClone(data);
    expect(()=>planElectiveUpdate(data,expanded)).toThrow(/different or incomplete/);
    expect(data).toEqual(before);
    data.allocations=[];
    data.subjects[2].Periods='Live:3';
    expect(()=>planElectiveUpdate(data,expanded)).toThrow(/matching Live periods/);
    data.subjects[2].Periods='Live:2';
    data.groups[1].Subjects='AF;AR';
    expect(()=>planElectiveUpdate(data,expanded)).toThrow(/does not offer/);
});

test('saving the elective editor and importing a replacement both refresh the linked matrix',async({page})=>{
    const {electiveCsv}=await import('../utils/electiveCsv');
    const data=fixture();
    const bundle=buildSync({stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
        import React from 'react';
        import {createRoot} from 'react-dom/client';
        import {ElectiveGroups} from './components/ElectiveGroups';
        import {academicAllocationModel} from './utils/allocation2027';
        function App(){
            const [data,set]=React.useState(${JSON.stringify(data)});
            const merged=academicAllocationModel(data).slots.filter(s=>s.members);
            return <><ElectiveGroups data={data} busy={false} save={async next=>{set(next);return {ok:true}}}/>
                <output>{merged.map(s=>s.subject.CourseCode).join(',')}</output></>;
        }
        createRoot(document.body).render(<App/>);
    `},jsx:'automatic',bundle:true,write:false,platform:'browser'});
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const codes=page.locator('output');
    await expect(codes).toHaveText('AF,AR');
    await page.getByText('Edit',{exact:true}).click();
    await page.getByRole('button',{name:/EN.*Add/}).click();
    await page.getByText('Split equally').click();
    await expect(page.getByText('Updates 1 linked merge')).toBeVisible();
    await page.getByText('Save group').click();
    await expect(codes).toHaveText('AF,AR,EN');
    await page.getByLabel('Import elective groups CSV').setInputFiles({
        name:'electives.csv',mimeType:'text/csv',buffer:Buffer.from(electiveCsv(data.electiveGroups!))});
    await expect(page.getByRole('dialog')).toContainText('Return EN to 2 classes');
    await page.getByText('Confirm import').click();
    await expect(codes).toHaveText('AF,AR');
});

function splitFixture(){
    const data=fixture();
    data.programmes[0].SubjectCodes='H;P';
    data.groups=['F1','F2','F3','F4'].map(Code=>({...data.groups[0],Code,Name:Code}));
    data.subjects=['H','P'].map(CourseCode=>({CourseCode,CourseSubjectName:CourseCode==='H'?'History':'Physics',Periods:'Live:2'}));
    data.electiveGroups=[{name:'History / Physics',options:[{code:'H',percent:60},{code:'P',percent:40}]}];
    data.teachers.forEach(t=>t.TeachingSubjects=t.Code==='A'?'H':'P');
    data.groupMerges=[
        {name:'History F1–4',code:'H4',subjectOnly:true,members:['F1','F2','F3','F4'],subjects:['H']},
        {name:'Physics F1–2',code:'P12',subjectOnly:true,members:['F1','F2'],subjects:['P']},
        {name:'Physics F3–4',code:'P34',subjectOnly:true,members:['F3','F4'],subjects:['P']},
    ];
    data.programmes[0].Grade='10';
    data.programmes[0].Curriculum='CAPS';
    return data;
}

test('History F1–4 and Physics F1–2 and F3–4 share one elective time with three independent teachers',async()=>{
    const {allocateProgrammes}=await import('../utils/allocation2027');
    const {teacherGroup,teacherSubject}=await import('../utils/phaseTimetable');
    const data=splitFixture();
    expect(mergeIssues(data)).toEqual([]);
    expect(setup2027Save.parse({version:1,complete:false,data}).data.groupMerges).toEqual(data.groupMerges);
    expect(previewGroupMerges(groupMergeCsv(data.groupMerges!,data),data).merges).toEqual(data.groupMerges);
    const model=academicAllocationModel(data,new Map(data.groups.map(g=>[g.Code,30])));
    expect(model.slots.map(s=>s.learnerCount)).toEqual([72,24,24]);
    const plan=allocateProgrammes(data,model,new Set(model.slots.map(s=>s.key)));
    expect(plan.additions).toHaveLength(3);
    expect(new Set(plan.additions.map(a=>a.Teacher)).size).toBe(3);
    const assigned=applyAcademicAllocations(data,plan.additions);
    expect(()=>applyAcademicAllocations(assigned,[{Class:'P34',Subject:'P',Teacher:assigned.allocations.find(a=>a.Class==='P12')!.Teacher}])).toThrow(/different teachers/);
    const lessons=lessonsFor(assigned);
    expect(lessons).toHaveLength(2);
    expect(lessons[0].members?.sort()).toEqual(['F1','F2','F3','F4']);
    expect(lessons[0].teachers).toEqual(['A','B','C']);
    for(const a of assigned.allocations) {
        expect(teacherGroup(lessons[0],a.Teacher)).toBe(a.Class);
        expect(teacherSubject(lessons[0],a.Teacher)).toBe(a.Subject);
        expect(academicAllocationModel(assigned).teachers.get(a.Teacher)?.byMode.get('Live')).toBe(2);
    }
    expect(timetable(lessons,[],[],true).missing).toBe(0);
    const partial={...data,groupMerges:data.groupMerges.slice(0,1)};
    expect(academicAllocationModel(partial).slots).toHaveLength(5);
    expect(lessonsFor({...partial,allocations:[{Class:'H4',Subject:'H',Teacher:'A'}]})[0].parts).toHaveLength(5);
});

test('one elective merge saves distinct History and Physics sets together',async({page})=>{
    const setup=splitFixture();
    setup.groupMerges=[];
    const bundle=buildSync({stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
        import React from 'react';
        import {createRoot} from 'react-dom/client';
        import GroupMerges from './components/GroupMerges';
        function App(){
            const [data,set]=React.useState(${JSON.stringify(setup)});
            return <GroupMerges data={data} busy={false} save={async groupMerges=>{window.saved=groupMerges;set({...data,groupMerges});return {ok:true}}}/>;
        }
        createRoot(document.body).render(<App/>);
    `},define:{'import.meta.env.PROD':'false'},jsx:'automatic',bundle:true,write:false,platform:'browser'});
    await page.route('**/merge-test', route=>route.fulfill({contentType:'text/html',body:'<body></body>'}));
    await page.goto('/merge-test');
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.getByText('+ Merge groups').click();
    const grade=page.getByRole('dialog').getByRole('combobox',{name:'Grade',exact:true});
    const programme=page.getByLabel('Programme and delivery mode');
    await expect(programme).toBeDisabled();
    await grade.selectOption('10');
    await page.getByLabel('Merge name').fill('History and Physics');
    await page.getByLabel('Programme and delivery mode').selectOption({index:1});
    await page.getByRole('button',{name:'Groups to merge',exact:true}).click();
    for(const name of ['F1','F2','F3','F4']) await page.getByRole('checkbox',{name,exact:true}).check();
    const choose=page.getByRole('button',{name:'Elective groups',exact:true});
    await choose.click();
    await page.getByRole('checkbox',{name:'History / Physics',exact:true}).check();
    await choose.click();
    const physics=page.getByRole('group',{name:'Physics',exact:true});
    await expect(physics.getByText(/56 \/ 35 learners .*21 over/)).toBeVisible();
    await physics.getByText('Use suggestion').click();
    await expect(physics.getByText(/28 \/ 35 learners/)).toHaveCount(2);
    await physics.getByText('Merge all').click();
    await page.getByLabel('Physics · F3').selectOption('1');
    await expect(page.getByText('Save merge')).toBeDisabled();
    await page.getByLabel('Physics · F4').selectOption('1');
    await expect(page.getByText('Save merge')).toBeEnabled();
    await physics.getByText('Merge all').click();
    await physics.getByText('Pair in order').click();
    await expect(page.getByLabel('Physics · F3')).toHaveValue('1');
    await page.getByText('Save merge').click();
    await expect(page.getByRole('dialog')).toBeHidden();
    setup.groupMerges=await page.evaluate(()=>(window as any).saved);
    expect(setup.groupMerges).toHaveLength(1);
    expect(mergeIssues(setup)).toEqual([]);
    expect(previewGroupMerges(groupMergeCsv(setup.groupMerges,setup),setup).merges).toEqual(setup.groupMerges);
    const model=academicAllocationModel(setup,new Map(setup.groups.map(g=>[g.Code,30])));
    expect(model.slots.map(s=>s.learnerCount)).toEqual([72,24,24]);
    const saved=applyAcademicAllocations(setup,model.slots.map((s,i)=>({Class:s.group.Code,Subject:s.subject.CourseCode,Teacher:['A','B','C'][i]})));
    const scoped=phaseData(initialCatalogue.setups[0],{...initialSetup2027,data:saved},["FET"]).data;
    expect(lessonsFor(scoped)).toEqual(lessonsFor(saved));
    const lessons=lessonsFor(saved);
    expect(lessons).toHaveLength(2);
    expect(lessons[0].teachers).toEqual(['A','B','C']);
    await page.getByText('Edit',{exact:true}).click();
    await expect(page.getByLabel('Physics · F3')).toHaveValue('1');
    await physics.getByText('Separate',{exact:true}).first().click();
    await page.getByText('Save merge').click();
    await expect(page.getByRole('dialog')).toBeHidden();
    setup.groupMerges=await page.evaluate(()=>(window as any).saved);
    expect(academicAllocationModel(setup).slots).toHaveLength(5);
});

test('merge suggestions respect the smallest limit, projected splits and manual counts',async()=>{
    const {mergeCapacity}=await import('../utils/mergeCapacity');
    const data=splitFixture();
    data.groups[0].Learners='20';
    const groups=new Map(data.groups.map(g=>[g.Code,g]));
    const ids=[...groups.keys()];
    const plan=mergeCapacity(ids,'H',data.electiveGroups![0],groups,new Map([['F1',10],['F2',20]]));
    expect(plan.measure(['F1','F2'])).toEqual({count:18,limit:20,estimated:false});
    expect(plan.measure(['F3','F4'])).toEqual({count:42,limit:35,estimated:true});
    expect(plan.suggestion!.flat().sort()).toEqual(ids);
    for(const set of plan.suggestion!) {
        const {count,limit}=plan.measure(set);
        expect(count).toBeLessThanOrEqual(limit!);
    }
    const manual={name:'Choices',options:[{code:'H',count:8},{code:'P',count:12}]};
    expect(mergeCapacity(ids,'H',manual,groups,new Map()).measure(ids)).toEqual({count:32,limit:20,estimated:false});
    data.groups[0].Learners='0';
    expect(mergeCapacity(ids,'H',manual,groups,new Map()).suggestion).toBeUndefined();
});

test('allocated sets stay locked while other classes and subjects can be regrouped',async({page})=>{
    const setup=splitFixture();
    setup.subjects[1].CourseSubjectName='Life Sciences';
    const members=setup.groups.map(g=>g.Code);
    setup.groupMerges=[{code:'shared',name:'Options',members,subjects:['H','P'],
        layouts:[{subject:'P',sets:[{code:'pair',members:['F1','F2']}]}]}];
    setup.allocations=[{Class:'pair',Subject:'P',Teacher:'B'},{Class:'pair',Subject:'P',Teacher:'C'}];
    const bundle=buildSync({stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
        import React from 'react';
        import {createRoot} from 'react-dom/client';
        import GroupMerges from './components/GroupMerges';
        function App(){
            const [data,set]=React.useState(${JSON.stringify(setup)});
            return <GroupMerges data={data} busy={false} saveAllocations={async allocations=>{
                window.remaining=allocations;set({...data,allocations});return {ok:true}
            }} save={async groupMerges=>{
                window.saved=groupMerges;set({...data,groupMerges,allocations:[...data.allocations,{Class:'shared',Subject:'H',Teacher:'A'}]});return {ok:true}}}/>;
        }
        createRoot(document.body).render(<App/>);
    `},define:{'import.meta.env.PROD':'false'},jsx:'automatic',bundle:true,write:false,platform:'browser'});
    await page.route('**/locks-test', route=>route.fulfill({contentType:'text/html',body:'<body></body>'}));
    await page.goto('/locks-test');
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const edit=page.getByText('Edit',{exact:true});
    await edit.click();
    const life=page.getByRole('group',{name:'Life Sciences',exact:true});
    await expect(life).toContainText('Locked · Assigned to B, C');
    await expect(page.getByLabel('Life Sciences · F1')).toBeDisabled();
    await expect(page.getByLabel('Life Sciences · F2')).toBeDisabled();
    await expect(page.getByLabel('History · F1')).toBeEnabled();
    const third=page.getByLabel('Life Sciences · F3');
    await expect(third).toBeEnabled();
    await expect(third.locator('option[value="0"]')).toBeDisabled();
    await third.selectOption('1');
    await page.getByLabel('Life Sciences · F4').selectOption('1');
    await page.getByText('Save merge').click();
    await expect(page.getByRole('dialog')).toBeHidden();
    const saved=await page.evaluate(()=>(window as any).saved);
    expect(saved[0].layouts[0].sets[0]).toEqual(setup.groupMerges[0].layouts![0].sets[0]);
    expect(saved[0].layouts[0].sets[1].members).toEqual(['F3','F4']);
    expect(saved[0].subjects).toEqual(['H','P']);
    expect(previewGroupMerges(groupMergeCsv(saved,setup),setup).merges[0].layouts![0].sets[0].code).toBe('pair');
    const bad=structuredClone(saved);
    bad[0].layouts[0].sets.reverse();
    bad[0].layouts[0].sets[0].members=['F1','F3'];
    bad[0].layouts[0].sets[1].members=['F2','F4'];
    expect(()=>previewGroupMerges(groupMergeCsv(bad,setup),setup)).toThrow(/Unassign/);
    await edit.click();
    await life.getByText('Separate unlocked').click();
    await expect(third).toHaveValue('-1');
    await expect(page.getByLabel('Life Sciences · F1')).toBeDisabled();
    const remove=life.getByRole('button',{name:/Unassign B from Life Sciences/});
    page.once('dialog',dialog=>dialog.dismiss());
    await remove.click();
    await expect(remove).toBeVisible();
    page.once('dialog',dialog=>dialog.accept());
    await remove.click();
    await expect(life).toContainText('Locked · Assigned to C');
    await expect(page.getByLabel('Life Sciences · F1')).toBeDisabled();
    page.once('dialog',dialog=>dialog.accept());
    await life.getByRole('button',{name:/Unassign C from Life Sciences/}).click();
    await expect(page.getByLabel('Life Sciences · F1')).toBeEnabled();
    await expect(third).toHaveValue('-1');
    await expect(page.getByLabel('History · F1')).toBeDisabled();
    expect(await page.evaluate(()=>(window as any).remaining)).toEqual([{Class:'shared',Subject:'H',Teacher:'A'}]);
    const picker=life.getByRole('combobox',{name:'Assign teacher for Life Sciences — F1 + F2'});
    await expect(picker).toContainText('B · 10 Live periods left');
    await expect(picker.locator('option[value="A"]')).toHaveCount(0);
    page.once('dialog',dialog=>dialog.accept());
    await picker.selectOption('B');
    await expect(page.getByLabel('Life Sciences · F1')).toBeDisabled();
    page.once('dialog',dialog=>dialog.accept());
    await life.getByRole('combobox',{name:/Replace B for Life Sciences/}).selectOption('C');
    expect(await page.evaluate(()=>(window as any).remaining)).toEqual([
        {Class:'shared',Subject:'H',Teacher:'A'},{Class:'pair',Subject:'P',Teacher:'C'}]);
});

test('explicit zero allows Flipped Afternoon staffing without booking lessons',()=>{
    const data=fixture();
    data.groupMerges=[];
    data.groups=[{...data.groups[0],Mode:'Flipped Afternoon'}];
    data.subjects[2].CourseSubjectName='Life Orientation';
    expect(academicAllocationModel(data).slots).toHaveLength(0);
    data.subjects[2].Periods+=';Flipped Afternoon:0';
    const [slot]=academicAllocationModel(data).slots;
    expect(slot.scheduled).toBe(false);
    const saved=applyAcademicAllocations(data,[{Subject:'EN',Class:'F1',Teacher:'A'}]);
    expect(lessonsFor(saved)).toEqual([]);
    expect(academicAllocationModel(saved).teachers.get('A')?.byMode.get('Flipped Afternoon')).toBe(0);
});
