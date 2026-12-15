import {z} from 'zod';

// Counts are sellable packages, not the contents of a kit. Do not coerce hex,
// exponents, whitespace, files or repeated fields into a different instruction.
// JS `$` alone can match before a final line terminator. Check without
// normalizing so scanner/control whitespace is rejected, not silently removed.
const count=z.string().regex(/^(0|[1-9]\d{0,5})$/).refine(value=>value.trim()===value).transform(Number).pipe(z.number().int().max(100000));
const money=z.string().regex(/^(0|[1-9]\d{0,6})(\.\d{1,2})?$/).refine(value=>value.trim()===value).transform(value=>{
 const [whole,fraction='']=value.split('.');
 return Number(whole)*100+Number(fraction.padEnd(2,'0'));
}).pipe(z.number().int().max(100000000));
const CatalogInputSchema=z.object({
 tenantId:z.uuid(),accountId:z.uuid(),
 product:z.string().transform(value=>value.split(':')).pipe(z.tuple([z.uuid(),z.uuid()])),
 price:money.pipe(z.number().min(1)),minimum:count.pipe(z.number().min(1)),
 increment:count.pipe(z.number().min(1)),maximum:count.pipe(z.number().min(1)),
 tierMinimum:count,tierPrice:money,
}).strict().refine(value=>{
 if(value.minimum>value.maximum||Boolean(value.tierMinimum)!==Boolean(value.tierPrice))return false;
 if(!value.tierMinimum)return true;
 // Thresholds between valid quantities apply at the next valid quantity, not
 // at an impossible count. That next quantity must still fit the maximum.
 const firstDiscountQuantity=value.minimum+Math.max(0,Math.ceil((value.tierMinimum-value.minimum)/value.increment))*value.increment;
 return firstDiscountQuantity<=value.maximum&&value.tierPrice<=value.price;
});
const fields=new Set(Object.keys(CatalogInputSchema.shape));

export function parseBuyerCatalogForm(form:FormData) {
 const input:Record<string,string>={};
 for(const [key,value] of form){
  // Native server-action transport metadata is not business input.
  if(key.startsWith('$ACTION_'))continue;
  if(!fields.has(key)||Object.hasOwn(input,key)||typeof value!=='string')return null;
  input[key]=value;
 }
 const parsed=CatalogInputSchema.safeParse(input);
 return parsed.success?parsed.data:null;
}
