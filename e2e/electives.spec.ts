import {test,expect} from '@playwright/test';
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
    expect(electiveIssues({...data,electiveGroups:[{...languages,options:languages.options.map(o=>({...o,percent:30}))}]})).toHaveLength(1);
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
    `},bundle:true,write:false,platform:'browser'});
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.getByText('Edit',{exact:true}).click();
    await page.getByLabel('Learner percentage 1').fill('65');
    await expect(page.getByLabel('Learner percentage 2')).toHaveValue('35');
    await page.getByText('Save group').click();
    await expect(page.getByText('AR · 35%')).toBeVisible();
});
