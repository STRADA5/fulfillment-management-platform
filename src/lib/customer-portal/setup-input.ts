import {z} from 'zod';
import {BuyerAccountPricePlan} from './buyer-price-plans';
const clean=(min:number,max:number)=>z.string().refine(v=>!/[\x00-\x1f\x7f\u2028\u2029]/.test(v)).transform(v=>v.trim()).pipe(z.string().min(min).max(max));
const cents=(max:number)=>z.string().regex(/^(0|[1-9]\d{0,6})(\.\d{1,2})?$/).refine(v=>v.trim()===v).transform(v=>{
 const [whole,fraction='']=v.split('.');return Number(whole)*100+Number(fraction.padEnd(2,'0'));
}).pipe(z.number().int().min(0).max(max));
const version=z.string().regex(/^[1-9]\d{0,9}$/).refine(v=>v.trim()===v).transform(Number).pipe(z.number().int().min(1).max(2147483646));
const account=z.strictObject({tenantId:z.uuid(),requestId:z.uuid(),name:clean(2,120),email:clean(1,254).pipe(z.email()),line1:clean(1,200),line2:clean(0,200),
 city:clean(1,100),region:z.string().regex(/^[A-Z]{2}$/).refine(v=>v.trim()===v),postalCode:clean(1,20),shipping:cents(1000000),taxPercent:cents(10000),
 pricingTier:z.enum(['standard',...BuyerAccountPricePlan.options]),locationId:z.uuid()});
const source=z.strictObject({tenantId:z.uuid(),accountId:z.uuid(),locationId:z.uuid(),version});
const portal=z.strictObject({tenantId:z.uuid(),slug:clean(3,63).pipe(z.string().regex(/^[a-z0-9][a-z0-9-]*$/)),name:clean(2,120),enabled:z.enum(['true','false'])});
function parse<T extends z.ZodRawShape>(schema:z.ZodObject<T>,form:FormData){
 const input:Record<string,string>={};
 for(const[k,v]of form){if(k.startsWith('$ACTION_'))continue;if(!Object.hasOwn(schema.shape,k)||Object.hasOwn(input,k)||typeof v!=='string')return null;input[k]=v;}
 const p=schema.safeParse(input);return p.success?p.data:null;
}
export const parseBuyerAccountSetupForm=(form:FormData)=>parse(account,form);
export const parseBuyerSourceSetupForm=(form:FormData)=>parse(source,form);
export const parseBuyerPortalSetupForm=(form:FormData)=>parse(portal,form);
// This legacy shape is a returned pointer, NOT immutable saved transaction proof.
export const BuyerAccountPointerSchema=z.strictObject({account_id:z.uuid()});
