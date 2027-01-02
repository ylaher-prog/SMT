import {test,expect} from '@playwright/test';
import {electiveCsv,previewElectives} from '../utils/electiveCsv';
import {buildSync} from 'esbuild';
import {initialSetup2027,configuredSetupYear,electiveIssues,electiveCounts,type SetupData} from '../utils/academicSetup2027';
import {academicAllocationModel} from '../utils/allocation2027';
import {lessonsFor,teacherSubject,reservations} from '../utils/phaseTimetable';

const languages={name:'Languages',options:[{code:'AF',percent:60},{code:'AR',percent:40}]};
function fixture(periods=4):SetupData {
    const codes=['AF','AR','SC','EN','IT','MA','PE'];
    return {...initialSetup2027.data,electiveGroups:[languages],
        programmes:[{Code:'P',AcademicYear:configuredSetupYear(initialSetup2027.data),SubjectCodes:codes.join(';')}],
        subjects:codes.map((code,i)=>({CourseCode:code,CourseSubjectName:code,Periods:'Live:'+(periods===4?[4,4,6,8,4,8,2]:[1,1,2,2,1,2,0])[i]})),
        groups:[{Code:'C',Name:'Class',Programme:'P',Mode:'Live'}],
        teachers:codes.map(Code=>({Code,MaxPeriods:'Live:10'})),
        allocations:codes.slice(0,periods===4?7:6).map(Subject=>({Class:'C',Subject,Teacher:Subject}))};
}
test('one slot per parallel lesson, both teachers booked at full load',()=>{
    const data=fixture();
    expect(electiveIssues(data)).toEqual([]);
    const lessons=lessonsFor(data);
    expect(lessons).toHaveLength(32);
    expect(lessonsFor(fixture(1))).toHaveLength(8);
    const paired=lessons.filter(l=>l.parts);
    expect(paired).toHaveLength(4);
    for(const code of ['AF','AR']) {
        expect(teacherSubject(paired[0],code)).toBe(code);
        expect(new Map(reservations(paired,[0,1,2,3])).get(code)?.length).toBe(4);
    }
    const model=academicAllocationModel(data,new Map([['C',35]]));
    for(const [code,count] of [['AF',21],['AR',14]] as const) {
        expect(model.teachers.get(code)?.byMode.get('Live')).toBe(4);
        expect(model.teachers.get(code)?.learners).toBe(count);
    }
    expect([...electiveCounts(languages,33).values()].sort()).toEqual([13,20]);
    expect(lessonsFor({...data,electiveGroups:[]})).toHaveLength(36);
});
test('rejects bad splits, incompatible periods and double booking',()=>{
    const data=fixture();
    expect(electiveIssues({...data,electiveGroups:[{...languages,options:languages.options.map(o=>({...o,percent:60}))}]})).toHaveLength(1);
    data.allocations[1].Teacher='AF';
    expect(electiveIssues(data)).toHaveLength(1);
    data.subjects[0].Periods='Live:3';
    expect(electiveIssues(data)).toHaveLength(2);
});
test('edit a two-way learner split and save',async({page})=>{
    const bundle=buildSync({stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
        import React from 'react';
        import {createRoot} from 'react-dom/client';
        import {ElectiveGroups} from './components/ElectiveGroups';
        function App(){
            const [data,set]=React.useState(${JSON.stringify(fixture())});
            return <ElectiveGroups data={data} busy={false} save={async electiveGroups=>{set({...data,electiveGroups});return {ok:true}}}/>;
        }
        createRoot(document.body).render(<App/>);
    `},jsx:'automatic',bundle:true,write:false,platform:'browser'});
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.getByText('Edit',{exact:true}).click();
    await page.getByLabel('Learner percentage 1').fill('45');
    await expect(page.getByLabel('Learner percentage 2')).toHaveValue('40');
    await page.getByText('Save group').click();
    await expect(page.getByText('85% · 15% unassigned')).toBeVisible();
    await page.getByLabel('Import elective groups CSV').setInputFiles({
        name:'groups.csv',mimeType:'text/csv',buffer:Buffer.from(electiveCsv([languages]))});
    await expect(page.getByText('0 new · 1 replaced by name')).toBeVisible();
    await page.getByText('Confirm import').click();
    await expect(page.getByText('AF · 60%')).toBeVisible();
    await page.getByRole('button',{name:'Remove all'}).click();
    await page.getByRole('dialog').getByRole('button',{name:'Remove all'}).click();
    await expect(page.getByText('0 elective groups')).toBeVisible();
});

test('partial splits leave learners unassigned, count splits survive CSV and pending projections',()=>{
    const data=fixture();
    const partial={name:'Languages',options:[{code:'AF',percent:25},{code:'AR',percent:25}]};
    expect([...electiveCounts(partial,40).values()]).toEqual([10,10]);
    const manual={name:'Languages',options:[{code:'AF',count:14},{code:'AR',count:8}]};
    const preview=previewElectives(electiveCsv([manual]),data);
    expect(preview.updated).toBe(1);
    expect(preview.groups).toEqual([manual]);
    data.electiveGroups=preview.groups;
    expect(electiveIssues(data,new Map([['C',20]]))[0]).toContain('22');
    expect(electiveIssues(data,new Map([['C',25]]))).toEqual([]);
    const model=academicAllocationModel(data);
    expect(model.teachers.get('AR')?.learners).toBe(8);
    expect(model.teachers.get('AF')?.unknownLearners).toBe(false);
    expect(lessonsFor(data)).toHaveLength(32);
    expect(()=>previewElectives(electiveCsv([{...manual,options:[manual.options[0],partial.options[1]]}]),data)).toThrow();
});
test('filter by type and add three manual options',async({page})=>{
    const subjects=['AF','AR','EN','MA'].map((CourseCode,i)=>({CourseCode,CourseSubjectName:CourseCode,Grades:i===2?'6':'5',Type:i===3?'Core':'Language'}));
    const data={...fixture(),grades:[{Grade:'7'}],subjectTypes:['Language','Core','Custom'],subjects,electiveGroups:[],groups:[]};
    const bundle=buildSync({stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
        import React from 'react';
        import {createRoot} from 'react-dom/client';
        import {ElectiveGroups} from './components/ElectiveGroups';
        function App(){
            const [data,set]=React.useState(${JSON.stringify(data)});
            return <ElectiveGroups data={data} busy={false} save={async electiveGroups=>{set({...data,electiveGroups});return {ok:true}}}/>;
        }
        createRoot(document.body).render(<App/>);
    `},jsx:'automatic',bundle:true,write:false,platform:'browser'});
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.getByLabel('Filter elective groups by grade').selectOption('5');
    await page.getByText('+ Add elective group').click();
    await expect(page.getByLabel('Subject type').getByRole('option',{name:'Custom'})).toHaveCount(1);
    await expect(page.getByLabel('Filter subjects by grade')).toHaveValue('5');
    await page.getByLabel('Subject type').selectOption('Language');
    await expect(page.getByText('Add all matching subjects (2)')).toBeVisible();
    await expect(page.getByRole('button',{name:/EN.*Add/})).toHaveCount(0);
    await page.getByLabel('Filter subjects by grade').selectOption('');
    await page.getByLabel('Group name').fill('Languages');
    await expect(page.getByRole('button',{name:/MA.*Add/})).toHaveCount(0);
    for(const code of ['AF','AR','EN']) await page.getByRole('button',{name:new RegExp(code+'.*Add')}).click();
    await page.getByLabel('Split method').selectOption('count');
    for(const i of [1,2,3]) await page.getByLabel('Learner count '+i).fill('4');
    await page.getByText('Save group').click();
    await expect(page.getByText('12 learners',{exact:true})).toBeVisible();
    await expect(page.getByText('Remove all',{exact:true})).toBeDisabled();
    await page.getByLabel('Filter elective groups by grade').selectOption('7');
    await expect(page.getByText('Languages',{exact:true})).toHaveCount(0);
    await page.getByLabel('Filter elective groups by grade').selectOption('6');
    await expect(page.getByText('Languages',{exact:true})).toBeVisible();
});

test('subject type catalogue survives saves and Base Items copies, including an empty list',async()=>{
    const {subjectTypeOptions,setup2027Save}=await import('../utils/academicSetup2027');
    const {createSetupRecord}=await import('../utils/setupCatalogue');
    for(const subjectTypes of [[],['Language','Workshop']]){
        const data={...initialSetup2027.data,subjectTypes};
        const saved=setup2027Save.parse({data,version:0,complete:false});
        const copy=createSetupRecord('2028',{...initialSetup2027,data:saved.data},['base']);
        expect(subjectTypeOptions(copy.data)).toEqual(subjectTypes);
    }
});
