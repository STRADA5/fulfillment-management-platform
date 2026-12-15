import data from './peptide-sections.json';

export const peptideSections=data.sections;
export type PeptideSection=typeof data.sections[number]['id'];
const names:Readonly<Record<string,string>>=data.names;
export const normalizeSectionName=(name:string)=>name.toLowerCase().replace(/[^a-z0-9]/g,'');
const sectionIds=new Set(peptideSections.map(section=>section.id));
const researchTags:ReadonlyArray<readonly [string,RegExp]>= [
 ['weight-management',/\b(retatrutide|tirzepatide|semaglutide|cagrilintide|cagrilinitide|cagri|eloralintide|eloralinitide|mazdutide|survodutide|aod\s*[-_]?9604|adipotide|lipo[- ]?c)\b/i],
 ['inflammation-repair-recovery',/\b(bpc\s*[-_]?157|tb\s*[-_]?500|thymosin\s*b4|kpv|ll\s*[-_]?37|ara\s*[-_]?290|cartalax|ahk\s*[-_]?cu|dermorphin)\b/i],
 ['longevity-cellular-health',/\b(ghk\s*[-_]?cu|nad\s*\+?|ss\s*[-_]?31|mots\s*[-_]?c|epithalon|epitalon|glutathione|fox[o0]4|slu[_ -]?pp[_ -]?332)\b/i],
 ['energy-performance-growth',/\b(ipamorelin|tesamorelin|cjc\s*[-_]?1295|hgh|somatropin|sermorelin|igf\s*[-_]?1|peg\s*[-_]?mgf|ghrp\s*[-_]?2|ghrp\s*[-_]?6|hexarelin|5[- ]?amino[-_]?1mq)\b/i],
 ['cognitive-mood-sleep',/\b(selank|semax|cerebrolysin|dsip|pinealon|pe\s*[-_]?22[-_]?28|adamax)\b/i],
 ['reproductive-sexual-health',/\b(pt\s*[-_]?141|kisspeptin|hmg|hcg|gonadorelin|oxytocin)\b/i],
 ['immune-regulatory-support',/\b(thymosin\s*alpha\s*[-_]?1|thymalin|vip\b|gaz\s*immune|ll\s*[-_]?37)\b/i],
 ['aesthetic-cosmetic',/\b(ghk\s*[-_]?cu|ahk\s*[-_]?cu|melanotan|lemon\s*bottle)\b/i],
 ['hair-regrowth-regeneration',/\b(ghk\s*[-_]?cu|ahk\s*[-_]?cu|bpc\s*[-_]?157|tb\s*[-_]?500|mots\s*[-_]?c)\b/i],
 ['research-support',/\b(bac(?:\s+water)?|bacteriostatic|vitamin|l[- ]?carnitine|superhuman|hhb)\b/i],
];
export function peptideSectionsFor(name:string,sourceSection?:string):string[]{
 const result=new Set<string>();
 if(sourceSection&&sectionIds.has(sourceSection)&&sourceSection!=='uncategorized')result.add(sourceSection);
 const direct=names[normalizeSectionName(name)];
 if(direct&&direct!=='uncategorized')result.add(direct);
 for(const [section,pattern] of researchTags)if(pattern.test(name))result.add(section);
 if(/\b(blend|stack)\b|\+/.test(name))result.add('blends');
 return result.size?[...result]:['uncategorized'];
}
export function peptideSection(name:string,sourceSection?:string):string{
 const sections=peptideSectionsFor(name,sourceSection);
 return sections.find(section=>section!=='blends')??sections[0];
}
export function sectionFilter(value:unknown):string{return typeof value==='string'&&(value==='all'||peptideSections.some(s=>s.id===value))?value:'all';}
export function sectionLabel(value:string):string{return peptideSections.find(s=>s.id===value)?.label??'Other / Uncategorized';}
export function groupPeptideRows<T>(rows:readonly T[],name:(row:T)=>string,sourceSection?:(row:T)=>string|undefined){
 // Retain source indices: costs and package mappings refer to original positions.
 return peptideSections.map(section=>({...section,rows:rows.map((row,index)=>({row,index})).filter(({row})=>peptideSectionsFor(name(row),sourceSection?.(row)).includes(section.id))})).filter(section=>section.rows.length>0);
}
