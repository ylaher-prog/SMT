import {planSubjectRemoval} from '../utils/subjectRecordLinks';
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
    await page.getByText('Confirm listed changes').click();
    await page.getByText('Yes, unlink and remove').click();
    const [,removed]=await saves();
    expect(removed.subjects).toEqual([data.subjects[1]]);
    expect(removed.programmes[0]).toMatchObject({SubjectCodes:'IT2',SubjectNames:'Computing'});
    expect(removed.teachers).toEqual(manual.teachers);
    expect(removed.groups[0].Subjects).toBe('IT2');
    expect(removed.departments[0].Subjects).toBe('IT2');
});

for(const auto of [false,true]) test(auto?'preview all subject links and confirm twice before a single save':'open exact links, return after each save and remove only when clear',async({page})=>{
    const setup:SetupData={...data,
        groups:['F1','F2'].map(Code=>({Code,Name:Code,Programme:'P',Mode:'Live',Learners:'35'})),
        subjects:data.subjects.map(s=>({...s,Periods:'Live:2'})),
        electiveGroups:[{name:'Options',options:[{code:'IT',percent:50},{code:'IT2',percent:50}]}],
        groupMerges:[{code:'M',name:'Shared classes',members:['F1','F2'],subjects:['IT','IT2']}],
        allocations:[{Subject:'IT',Class:'M',Teacher:'T'},{Subject:'IT',Class:'M',Teacher:'B'}],
    };
    if(auto) setup.allocations.push({Subject:'IT2',Class:'M',Teacher:'C'});
    const bundle=buildSync({stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
        import {useState} from 'react';
        import {createRoot} from 'react-dom/client';
        import SubjectRemoval from './components/SubjectRemoval';
        window.saves=0;
        function App(){
            const [current,set]=useState(${JSON.stringify(setup)});
            window.current=current;
            if(!current.subjects.some(s=>s.CourseCode==='IT')) return <p>Removed</p>;
            return <SubjectRemoval data={current} subject={current.subjects[0]} busy={false}
                close={()=>{}} done={()=>{}} save={async next=>{window.saves++;set(structuredClone(next));return {ok:true}}}/>;
        }
        createRoot(document.body).render(<App/>);
    `},jsx:'automatic',bundle:true,write:false,platform:'browser'});
    await page.setContent('<body></body>');
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const snapshot=()=>page.evaluate(()=>(window as any).current as SetupData);
    const review=page.getByRole('region',{name:'Review linked record'});
    const unlink=review.getByText('Unlink and return');
    const merge=page.getByRole('link',{name:'Merged group · Shared classes'});
    const elective=page.getByRole('link',{name:'Elective group · Options'});
    const remove=page.getByText('Auto-unlink and remove');
    const everything=page.getByText('Auto-unlink everything');
    await expect(everything).toBeEnabled();
    if(auto) {
        const saves=()=>page.evaluate(()=>(window as any).saves);
        await everything.click();
        const preview=page.getByRole('region',{name:'Removal preview'});
        for(const text of ['Allocations · remove (2)','Taylor','Dissolve pairing','Shared classes','Remove merge','Computing · F1','Computing · F2','Grade 10','Technology']) {
            await expect(preview).toContainText(text);
        }
        await preview.getByText('Confirm listed changes').click();
        await expect(preview.getByRole('alert')).toContainText('Final confirmation');
        await preview.getByText('Cancel').click();
        expect(await saves()).toBe(0);
        expect(await snapshot()).toEqual(setup);
        await everything.click();
        await preview.getByText('Confirm listed changes').click();
        expect(await saves()).toBe(0);
        await preview.getByText('Yes, unlink and remove').click();
        await expect(page.getByText('Removed')).toBeVisible();
        expect(await saves()).toBe(1);
        const result=await snapshot();
        expect(result.allocations).toEqual(['F1','F2'].map(Class=>({Class,Teacher:'C',Subject:'IT2'})));
        expect(result.groupMerges).toEqual([]);
        expect(result.electiveGroups).toEqual([]);
        expect(result.programmes[0].SubjectCodes).toBe('IT2');
        expect(result.teachers[0].TeachingSubjects).toBe('IT2');
        expect(result.departments[0].Subjects).toBe('IT2');
        expect(result.groups).toEqual(setup.groups);
        return;
    }
    await merge.click();
    await expect(unlink).toBeDisabled();
    await review.getByText('Back to removal').click();
    await page.getByRole('link',{name:/Allocation .*Taylor/}).click();
    await unlink.click();
    await expect(merge).toBeVisible();
    expect((await snapshot()).allocations).toEqual([setup.allocations[1]]);
    await page.getByRole('link',{name:/Allocation .*\(B\)/}).click();
    await unlink.click();
    await merge.click();
    await expect(review).toContainText('F1 + F2');
    await unlink.click();
    await expect(merge).toHaveCount(0);
    await elective.click();
    await expect(review).toContainText('dissolves the pairing');
    await unlink.click();
    await expect(remove).toBeEnabled();
    expect((await snapshot()).subjects).toHaveLength(2);
    await remove.click();
    await page.getByText('Confirm listed changes').click();
    await page.getByText('Yes, unlink and remove').click();
    await expect(page.getByText('Removed')).toBeVisible();
    expect((await snapshot()).subjects.map(s=>s.CourseCode)).toEqual(['IT2']);
});

test('automatic removal preserves a surviving elective and its remaining merged assignments',()=>{
    const setup:SetupData={...data,
        groups:['F1','F2'].map(Code=>({Code,Name:Code,Programme:'P',Mode:'Live',Learners:'35'})),
        programmes:[{...data.programmes[0],SubjectCodes:'IT;IT2;ART'}],
        subjects:[...data.subjects,{CourseCode:'ART',CourseSubjectName:'Art'}].map(s=>({...s,Periods:'Live:2'})),
        electiveGroups:[{name:'Options',options:['IT','IT2','ART'].map(code=>({code,percent:30}))}],
        groupMerges:[{code:'M',name:'Shared classes',members:['F1','F2'],subjects:['IT','IT2','ART'],
            layouts:[{subject:'IT',sets:[{code:'IT-set',members:['F1','F2']}]}]}],
        allocations:[{Subject:'IT',Class:'IT-set',Teacher:'T'},{Subject:'IT2',Class:'M',Teacher:'B'}],
    };
    const before=structuredClone(setup);
    const {next}=planSubjectRemoval(setup,setup.subjects[0]);
    expect(setup).toEqual(before);
    expect(next.electiveGroups![0].options).toEqual(setup.electiveGroups![0].options.slice(1));
    expect(next.groupMerges![0]).toMatchObject({code:'M',subjects:['IT2','ART'],layouts:[]});
    expect(next.allocations).toEqual([setup.allocations[1]]);
});
