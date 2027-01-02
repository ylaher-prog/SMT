import type {SetupData} from './academicSetup2027';

export const subjectIdentity = (name:string) => name.trim().replace(/\s+/g,' ').toLowerCase();

// Grade-specific codes remain the allocation keys. Only the visual identity is shared.
export function electiveColours(data:Pick<SetupData,'subjects'|'electiveGroups'>) {
    const names=new Map(data.subjects.map(s=>[s.CourseCode,s.CourseSubjectName]));
    const keys=new Map<string,string>();
    for(const group of data.electiveGroups??[]) {
        const key=JSON.stringify(group.options.map(o=>subjectIdentity(names.get(o.code)||o.code)).sort());
        for(const option of group.options) keys.set(option.code,key);
    }
    const palette=new Map([...new Set(keys.values())].sort().map((key,index)=>{
        const hue=(174+index*137.507764)%360;
        const tint=`hsl(${hue} 75% 50% / 9%)`;
        const accent=`hsl(${hue} 65% 47%)`;
        const backgroundImage=`linear-gradient(${tint}, ${tint})`;
        const matrixHeading=`hsl(${hue} 35% 27%)`;
        const matrixTint=`hsl(${hue} 64% 58% / 5%)`;
        return [key,{key,matrixHeading,matrixImage:`linear-gradient(${matrixTint}, ${matrixTint})`,heading:`hsl(${hue} 60% 24%)`,accent,backgroundImage,style:{backgroundImage,boxShadow:`inset 3px 0 ${accent}`}}] as const;
    }));
    return new Map([...keys].map(([code,key])=>[code,palette.get(key)!] as const));
}
