import {test,expect} from '@playwright/test';
import {buildSync} from 'esbuild';
import {initialSetup2027,type SetupData} from '../utils/academicSetup2027';
import {unlinkSubject,subjectLinks} from '../utils/setupRemovalImpact';

const data:SetupData={...initialSetup2027.data,
    subjects:[{CourseCode:'IT',CourseSubjectName:'Information Technology'},{CourseCode:'IT2',CourseSubjectName:'Computing'}],
    programmes:[{Code:'P',ProgramName:'Grade 10',SubjectCodes:'IT;IT2',SubjectNames:'Information Technology;Computing'}],
    teachers:[{Code:'T',Name:'Taylor',TeachingSubjects:'IT;IT2',LeadSubjects:'IT'}],
    groups:[{Code:'G',Name:'F1',Subjects:'IT;IT2'}],
    departments:[{Code:'D',Name:'Technology',Subjects:'IT;IT2'}],
};

test('subject removal rejects incomplete or protected changes',()=>{
    const ids=subjectLinks(data,'IT').flatMap(link=>link.records.map(r=>r.id));
    expect(()=>unlinkSubject(data,data.subjects[0],[],true)).toThrow(/Review/);
    expect(()=>unlinkSubject({...data,allocations:[{Teacher:'T',Subject:'IT',Class:'G'}]},data.subjects[0],ids,true)).toThrow(/Allocations/);
    expect(()=>unlinkSubject({...data,electiveGroups:[{name:'Computers',options:[{code:'IT'},{code:'IT2'}]}]},data.subjects[0],ids,true)).toThrow(/Elective Groups/);
    expect(()=>unlinkSubject({...data,groupMerges:[{code:'M',name:'Merge',members:['G','G2'],subjects:['IT']}]},data.subjects[0],ids,true)).toThrow(/Merged Groups/);
});

test('review subject links, unlink a teacher only, cancel and confirm automatic removal',async({page})=>{
    const bundle=buildSync({stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
        import {createRoot} from 'react-dom/client';
        import SubjectRemoval from './components/SubjectRemoval';
        const data=${JSON.stringify(data)};
        window.saves=[];
        createRoot(document.body).render(<SubjectRemoval subject={data.subjects[0]} data={data}
            busy={false} close={()=>{}} done={()=>{}} save={async next=>{window.saves.push(next);return {ok:true}}}/>);
    `},jsx:'automatic',bundle:true,write:false,platform:'browser'});
    await page.setContent('<body></body>');
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.getByRole('link',{name:'Teachers (1)'}).click();
    await expect(page.getByText('Taylor',{exact:false})).toBeVisible();
    await page.getByRole('button',{name:'Unlink',exact:true}).click();
    await page.getByText('Unlink selected (1) and keep subject').click();
    const saves=()=>page.evaluate(()=>(window as any).saves as SetupData[]);
    const [manual]=await saves();
    expect(manual.subjects).toEqual(data.subjects);
    expect(manual.teachers[0]).toMatchObject({TeachingSubjects:'IT2',LeadSubjects:''});
    expect(manual.programmes).toEqual(data.programmes);
    await page.getByText('Auto-unlink and remove').click();
    await expect(page.getByRole('alert')).toContainText('Are you sure');
    await page.getByText('Cancel').click();
    expect(await saves()).toHaveLength(1);
    await page.getByText('Auto-unlink and remove').click();
    await page.getByText('Yes, unlink and remove').click();
    const [,removed]=await saves();
    expect(removed.subjects).toEqual([data.subjects[1]]);
    expect(removed.programmes[0]).toMatchObject({SubjectCodes:'IT2',SubjectNames:'Computing'});
    expect(removed.teachers).toEqual(manual.teachers);
    expect(removed.groups[0].Subjects).toBe('IT2');
    expect(removed.departments[0].Subjects).toBe('IT2');
});
