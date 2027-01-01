import {electiveIssues, type ElectiveGroup, type SetupData} from './academicSetup2027';
import {readUploadCsv} from './readCsv';
import {writeCsvRows} from './subjectPeriods2027';

const columns = ['Group','Subject code','Learner %','Learner count'];

export function electiveCsv(groups:ElectiveGroup[]) {
    return writeCsvRows([columns,...groups.flatMap(g=>g.options.map(o=>[g.name,o.code,String(o.percent??''),String(o.count??'')]))]);
}

export function previewElectives(text:string,data:SetupData) {
    const [header,...rows] = readUploadCsv(text);
    if (!rows.length || header.length!==4 || columns.some((c,i)=>header[i].toLowerCase()!==c.toLowerCase()))
        throw Error('Use the template with one row per subject.');
    const incoming=new Map<string,ElectiveGroup>();
    const current=new Map((data.electiveGroups??[]).map(g=>[g.name.toLowerCase(),g]));
    rows.forEach(([name,code,raw,count,...extra],i)=>{
        const value=count || raw?.replace(/%$/,'').trim();
        if (!name || !code || (raw && count) || extra.length || !/^\d+(\.\d{1,2})?$/.test(value??'') || !Number(value))
            throw Error('Enter a group, subject code and either a percentage or a learner count on row '+(i+2)+'.');
        const key=name.toLowerCase();
        const group=incoming.get(key)??{name,options:[]};
        group.options.push(count ? {code,count:Number(count)} : {code,percent:Number(value)});
        incoming.set(key,group);
    });
    const updated=[...incoming.keys()].filter(k=>current.has(k)).length;
    const groups=[...new Map([...current,...incoming]).values()];
    const issue=electiveIssues({...data,electiveGroups:groups})[0];
    if(issue) throw Error(issue);
    return {groups,preview:[...incoming.values()],updated};
}
