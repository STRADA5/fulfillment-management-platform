import {z} from 'zod';
import {MixedKitCartDiscoverySchema,type MixedKitCartDiscovery} from './mixed-kit-cart-contracts';
import {MixedKitRequestScopeSchema,type MixedKitRequestScope} from './mixed-kit-request-contracts';
import {equalEvidence} from '../fulfillment-inventory/repack-work-contracts';
const uuid=z.uuid().transform(v=>v.toLowerCase());
export const MixedKitCartScopeSchema=z.strictObject({account_id:uuid,actor_user_id:uuid});
export type MixedKitCartScope=z.infer<typeof MixedKitCartScopeSchema>;
export type MixedKitCartPage=Extract<MixedKitCartDiscovery,{status:'mixed_cart_context'}>;
const query=z.union([z.strictObject({account:uuid,start:z.literal('yes')}),z.strictObject({account:uuid,request:uuid})]);
export function parseMixedKitCartQuery(value:unknown){const p=query.safeParse(value);return p.success?p.data:null;}
export function mixedKitCartUrl(value:z.infer<typeof query>){return '/order/mixed?'+new URLSearchParams(query.parse(value)).toString();}
export function checkedMixedKitCartPage(value:unknown,scope:MixedKitCartScope){
 const p=MixedKitCartDiscoverySchema.safeParse(value),s=MixedKitCartScopeSchema.safeParse(scope);
 return p.success&&s.success&&p.data.account_id.toLowerCase()===s.data.account_id&&p.data.actor_user_id.toLowerCase()===s.data.actor_user_id?p.data:null;
}
export function coherentMixedKitCartPages(value:unknown,scope:MixedKitCartScope):MixedKitCartPage[]|null{
 if(!Array.isArray(value)||!value.length)return null;
 const pages:MixedKitCartPage[]=[],ids=new Set<string>(),pairs=new Set<string>();let cursor:string|null=null;
 for(const raw of value){
  const p=checkedMixedKitCartPage(raw,scope),first=pages[0];
  if(!p||p.status!=='mixed_cart_context'||p.after!==cursor||first&&cursor===null||first&&
   (!equalEvidence(p.record,first.record)||!equalEvidence(p.account,first.account)||!equalEvidence(p.portal,first.portal)))return null;
  for(const item of p.catalog){const id=item.id.toLowerCase(),pair=`${item.variant_id.toLowerCase()}/${item.batch_id.toLowerCase()}`;
   if(ids.has(id)||pairs.has(pair))return null;ids.add(id);pairs.add(pair);}
  pages.push(p);cursor=p.next_cursor;
 }
 return pages;
}
export function mixedKitCartPageForm(scope:MixedKitCartScope,after:string){const f=new FormData();f.set('accountId',scope.account_id);f.set('actorId',scope.actor_user_id);f.set('after',after);return f;}
export function parseMixedKitCartPageForm(value:unknown){
 if(!(value instanceof FormData))return null;const names=['accountId','actorId','after'];
 if([...value.keys()].some(k=>!names.includes(k)&&!k.startsWith('$ACTION_'))||names.some(k=>value.getAll(k).length!==1||typeof value.get(k)!=='string'))return null;
 const p=MixedKitCartScopeSchema.extend({after:uuid}).safeParse({account_id:value.get('accountId'),actor_user_id:value.get('actorId'),after:value.get('after')});
 return p.success?p.data:null;
}
// Navigation only, never authorization or storage of policy/review data. Pin
// the original UUID reference before the first POST; preserve Next's state.
export function pinMixedKitCartOriginal(scope:MixedKitRequestScope,browser:{location:{href:string};history:{state:unknown;replaceState:(state:unknown,unused:string,url:string)=>void}}){
 try{
  const s=MixedKitRequestScopeSchema.safeParse(scope),u=new URL(browser.location.href),raw:Record<string,unknown>={};
  for(const key of new Set(u.searchParams.keys())){const all=u.searchParams.getAll(key);raw[key]=all.length===1?all[0]:all;}
  const q=parseMixedKitCartQuery(raw);
  if(!s.success||!q||u.pathname!=='/order/mixed'||u.hash||q.account!==s.data.account_id||'request' in q&&q.request!==s.data.request_id)return false;
  const path=mixedKitCartUrl({account:s.data.account_id,request:s.data.request_id});browser.history.replaceState(browser.history.state,'',path);
  const after=new URL(browser.location.href);return after.origin===u.origin&&after.pathname+after.search===path&&!after.hash;
 }catch{return false;}
}
