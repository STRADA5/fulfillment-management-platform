import {z} from 'zod';
import {MixedKitStaffScopeSchema,MixedKitStaffContextReadSchema,MixedKitStaffHistorySchema,MixedKitStaffRequestReadSchema,mixedKitStaffUrl,parseMixedKitStaffQuery} from './mixed-kit-staff-contracts';
import {MixedKitStaffWriteSchema,type MixedKitStaffWrite} from './mixed-kit-staff-write-contracts';
export type MixedKitStaffScope=z.infer<typeof MixedKitStaffScopeSchema>;
export const MixedKitStaffOriginalScopeSchema=MixedKitStaffScopeSchema.extend({request_id:MixedKitStaffScopeSchema.shape.account_id});
export type MixedKitStaffOriginalScope=z.infer<typeof MixedKitStaffOriginalScopeSchema>;
export type MixedKitPolicyScreenState={document?:z.infer<typeof MixedKitStaffRequestReadSchema>;uncertain?:true;error?:string};
export function mixedKitPolicyOriginalScope(input:MixedKitStaffWrite):MixedKitStaffOriginalScope{
 const {owner_tenant_id,account_id,actor_user_id,request_id}=input;return{owner_tenant_id,account_id,actor_user_id,request_id};
}
export function checkedMixedKitPolicyDocument(value:unknown,scope:MixedKitStaffOriginalScope){
 const p=MixedKitStaffRequestReadSchema.safeParse(value),s=MixedKitStaffOriginalScopeSchema.safeParse(scope);
 return p.success&&s.success&&p.data.event&&Object.entries(s.data).every(([k,v])=>p.data[k as keyof typeof s.data]===v)?p.data:null;
}
export function mixedKitPolicyChoices(scope:MixedKitStaffScope,context:unknown,history:unknown){
 const s=MixedKitStaffScopeSchema.safeParse(scope),c=MixedKitStaffContextReadSchema.safeParse(context),h=MixedKitStaffHistorySchema.safeParse(history);
 const same=(v:MixedKitStaffScope)=>s.success&&Object.entries(s.data).every(([k,id])=>v[k as keyof MixedKitStaffScope]===id);
 const ctx=c.success&&same(c.data)?c.data:null,hist=h.success&&same(h.data)&&h.data.before===null?h.data:null;
 const canReview=!!ctx&&!!hist&&ctx.context.previous_policy_id===(hist.latest?.id??null)&&ctx.context.previous_policy_version===(hist.latest?.policy_version??'0');
 return {context:ctx,history:hist,canReview,withdrawal:hist?.latest?.decision==='reviewed'?hist.latest:null};
}
function json(value:unknown,names:string[],key:string):unknown{
 if(!(value instanceof FormData)||[...value.keys()].some(k=>!names.includes(k)&&!k.startsWith('$ACTION_'))||
  names.some(k=>value.getAll(k).length!==1||typeof value.get(k)!=='string'))throw Error('Invalid form');
 const raw=value.get(key) as string;if(raw.length>250000)throw Error('Oversized form');
 const parsed:unknown=JSON.parse(raw),stack:{object:boolean;key:boolean;keys:Set<string>}[]=[];
 for(const[token]of raw.matchAll(/"(?:\\[\s\S]|[^"\\])*"|[{}\[\]:,]/g)){
  if(token==='{'||token==='[')stack.push({object:token==='{',key:token==='{',keys:new Set()});
  else if(token==='}'||token===']')stack.pop();
  else if(token===','){if(stack.at(-1)?.object)stack.at(-1)!.key=true;}
  else if(token.startsWith('"')&&stack.at(-1)?.object&&stack.at(-1)!.key){const frame=stack.at(-1)!,name=JSON.parse(token) as string;if(frame.keys.has(name))throw Error('Duplicate field');frame.keys.add(name);frame.key=false;}
 }return parsed;
}
export function mixedKitPolicySaveForm(input:MixedKitStaffWrite){const f=new FormData();f.set('original',JSON.stringify(input));f.set('acknowledged','yes');return f;}
export function parseMixedKitPolicySaveForm(form:unknown){
 try{const v=json(form,['original','acknowledged'],'original');if((form as FormData).get('acknowledged')!=='yes')return null;const p=MixedKitStaffWriteSchema.safeParse(v);return p.success?p.data:null;}catch{return null;}
}
export function mixedKitPolicyLookupForm(scope:MixedKitStaffOriginalScope){const f=new FormData();f.set('scope',JSON.stringify(scope));return f;}
export function parseMixedKitPolicyLookupForm(form:unknown){try{const p=MixedKitStaffOriginalScopeSchema.safeParse(json(form,['scope'],'scope'));return p.success?p.data:null;}catch{return null;}}
// URL reference only. No policy or review payload enters browser storage.
export function pinMixedKitPolicyOriginal(scope:MixedKitStaffOriginalScope,browser:{location:{href:string};history:{state:unknown;replaceState:(state:unknown,unused:string,url:string)=>void}}){
 try{const s=MixedKitStaffOriginalScopeSchema.safeParse(scope),u=new URL(browser.location.href),raw:Record<string,unknown>={};
  for(const key of new Set(u.searchParams.keys())){const v=u.searchParams.getAll(key);raw[key]=v.length===1?v[0]:v;}
  const q=parseMixedKitStaffQuery(raw);
  if(!s.success||!q||u.pathname!=='/fulfillment/buyers/policy'||u.hash||q.client!==s.data.owner_tenant_id||q.account!==s.data.account_id||
   'before'in q||'request'in q&&q.request!==s.data.request_id)return false;
  const path=mixedKitStaffUrl({client:s.data.owner_tenant_id,account:s.data.account_id,request:s.data.request_id});browser.history.replaceState(browser.history.state,'',path);
  const after=new URL(browser.location.href);return after.origin===u.origin&&after.pathname+after.search===path&&!after.hash;
 }catch{return false;}
}
