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

test('select two groups and a shared elective block',async({page})=>{
    const bundle=buildSync({stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
        import React from 'react';
        import {createRoot} from 'react-dom/client';
        import GroupMerges from './components/GroupMerges';
        function App(){
            const [data,set]=React.useState(${JSON.stringify({...fixture(),groupMerges:[]})});
            return <GroupMerges data={data} busy={false} save={async groupMerges=>{set({...data,groupMerges});return {ok:true}}}/>;
        }
        createRoot(document.body).render(<App/>);
    `},define:{'import.meta.env.PROD':'false'},jsx:'automatic',bundle:true,write:false,platform:'browser'});
    await page.route('**/merge-test', route=>route.fulfill({contentType:'text/html',body:'<body></body>'}));
    await page.goto('/merge-test');
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.getByText('+ Merge groups').click();
    await page.getByLabel('Merge name').fill('Languages 10');
    await page.getByLabel('Programme and delivery mode').selectOption({index:1});
    await page.getByRole('button',{name:'Groups to merge',exact:true}).click();
    for(const id of ['F1','F2']) await page.getByRole('checkbox',{name:new RegExp(id)}).check();
    await page.getByRole('button',{name:'Shared subjects and elective groups',exact:true}).click();
    await page.getByRole('checkbox',{name:/Languages/}).check();
    await expect(page.getByText('2 classes · 70 max · 2 periods')).toBeVisible();
    await page.getByText('Save merge').click();
    await expect(page.getByText('Grade 10 F1 + Grade 10 F2')).toBeVisible();
    await page.getByText('Remove all',{exact:true}).click();
    const dialog=page.getByRole('dialog');
    await dialog.getByText('Cancel').click();
    await expect(page.getByText('Languages 10')).toBeVisible();
    await page.getByText('Remove all',{exact:true}).click();
    await dialog.getByRole('button',{name:'Remove all'}).click();
    await expect(page.getByText('0 merged groups')).toBeVisible();
    await page.getByLabel('Import merged groups CSV').setInputFiles({
        name:'merges.csv',mimeType:'text/csv',buffer:Buffer.from(groupMergeCsv(fixture().groupMerges!))});
    await expect(dialog).toContainText('1 new');
    await dialog.getByText('Confirm import').click();
    await expect(page.getByText('Grade 10 F1 + Grade 10 F2')).toBeVisible();
});

test('merge CSV updates by name and protects allocated merges',()=>{
    const data=fixture();
    const csv=groupMergeCsv(data.groupMerges!);
    expect(previewGroupMerges(csv,data).merges).toEqual(data.groupMerges);
    expect(()=>previewGroupMerges(csv.replace('F1;F2','F1;UNKNOWN'),data)).toThrow();
    data.allocations=[{Class:'M',Subject:'AF',Teacher:'A'}];
    expect(()=>previewGroupMerges(csv.replace('F1;F2','F1;F3'),data)).toThrow(/Unassign/);
});
