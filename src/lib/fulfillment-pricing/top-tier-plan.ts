import {z} from 'zod';
const cents=z.number().int().min(1).max(1000000000);
const pack=z.strictObject({single:cents.nullable(),six:cents.nullable(),ten:cents.nullable(),twelve:cents.nullable(),hundred:cents.nullable().optional()});
export const TopTierRow=z.object({source_code:z.string().min(1).max(200),name:z.string().min(1).max(500),specification:z.string().min(1).max(1000),tier_3:pack,catalog_status:z.enum(['active','removed']).optional()});
export const topTierPlanName='Top Tier';
export const topTierKitRatios={six:{numerator:2213,denominator:3783},twelve:{numerator:4255,denominator:3783}} as const;
export const hghTopTierPerIuCents=110;
function multiply(amount:number,numerator:number,denominator:number){
 const n=BigInt(amount)*BigInt(numerator),d=BigInt(denominator),result=Number((n+d/BigInt(2))/d);
 if(!Number.isSafeInteger(result)||result<1||result>1000000000)throw Error('Top Tier price outside supported range.');
 return result;
}
const strength=(value:string)=>{const m=/^\s*(\d+)\s*(?:mg|iu)(?:\s|$)/i.exec(value);return m?Number(m[1]):null;};
/** New plan projection only; never mutate a selling book, assignment or invoice. */
export function prepareTopTierRows(input:unknown){
 const rows=z.array(TopTierRow).max(1000).parse(input);
 const result=rows.filter(r=>r.catalog_status!=='removed').filter(r=>{
  if(/\bhgh\b/i.test(r.name))return [24,36,50].includes(strength(r.specification)??-1);
  return !['EL2','MZ5','MZ10','LC120','? lipolisis rojo'].includes(r.source_code);
 }).map(row=>{
  const base=row.tier_3.ten;
  let prices={single:row.tier_3.single,six:base===null?null:multiply(base,2213,3783),ten:base,twelve:base===null?null:multiply(base,4255,3783)};
  const units=strength(row.specification);
  if(/\bhgh\b/i.test(row.name)&&units!==null){const single=units*110;prices={single,six:single*6,ten:single*10,twelve:single*11};}
  else if(/^retatrutide$/i.test(row.name)&&units===20)prices={...prices,six:20500,ten:39000,twelve:42500};
  else if(/^tirzepatide$/i.test(row.name)&&units===30)prices={...prices,six:12500,ten:19400,twelve:22500};
  return {...row,tier_3:pack.parse(prices)};
 });
 const keys=result.map(r=>r.source_code.trim().toLowerCase()+':'+r.specification.trim().toLowerCase());
 if(new Set(keys).size!==keys.length)throw Error('Duplicate Top Tier product identity.');
 return result;
}
