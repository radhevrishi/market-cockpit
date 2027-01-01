// The same rubric drives scoring and both disclosure panels. Keep subtests
// separate even when two of them carry the same number of points.
export const rubric={
 trend:[0,20,'Comparable quarterly sales growth'],
 outlook:[0,10,'Next-quarter revenue guidance vs year-ago sales'],
 revenue:[1,5,'Revenue vs analyst consensus'],
 eps:[1,7,'EPS vs analyst consensus'],
 direction:[1,13,'Raised, maintained or reduced guidance'],
 salesRevision:[2,7,'Full-year sales estimates before and after results'],
 epsRevision:[2,7,'Full-year EPS estimates before and after results'],
 questions:[2,6,'Attributed analyst comments'],
 outcomes:[3,10,'Reported figures from management'],
 tone:[3,5,'Confidence or risk language from management'],
 delivery:[4,10,'Earlier target matched to this result'],
} as const;
export type Criterion=keyof typeof rubric;
type Factor={available:number;assessed?:Criterion[]};
export function gaps(factor:Factor,i:number){
 const group=(Object.keys(rubric) as Criterion[]).filter(k=>rubric[k][0]===i);
 const missing=group.filter(k=>!factor.assessed?.includes(k));
 const left=group.reduce((n,k)=>n+rubric[k][1],0)-factor.available;
 if(left<=0)return [];
 // Older clients may have stored only the total. Never infer which of
 // two seven-point estimate series was missing from an ambiguous total.
 const subset=group.map((_,j)=>j).reduce<number[]>((sets,j)=>sets.concat(sets.map(n=>n|(1<<j))),[0])
   .map(bits=>group.filter((_,j)=>bits&(1<<j))).filter(keys=>keys.reduce((sum,k)=>sum+rubric[k][1],0)===left);
 const keys=factor.assessed?missing:subset.length===1?subset[0]:[];
 if(keys.reduce((n,k)=>n+rubric[k][1],0)!==left)return [{label:'Additional comparable evidence',points:left}];
 return keys.map(k=>({label:rubric[k][2],points:rubric[k][1]}));
}
