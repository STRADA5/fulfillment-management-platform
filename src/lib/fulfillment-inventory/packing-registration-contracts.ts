import {z} from 'zod';
import {parsePackingForm} from './packing-confirmation';
import {PackingIntentSchema,type PackingIntent} from './packing-intent-contracts';
import {equalEvidence} from './repack-work-contracts';
const base={client:z.uuid(),order:z.uuid()};
const known=z.strictObject({...base,request:z.uuid(),reviewer:z.uuid()});
const query=z.union([z.strictObject({...base,start:z.literal('yes')}),known]);
export type PackingRegistrationScope=z.infer<typeof known>;
export function parsePackingRegistrationQuery(raw:unknown){const p=query.safeParse(raw);return p.success?p.data:null;}
export function packingRegistrationUrl(raw:z.infer<typeof query>){const q=query.parse(raw);return '/fulfillment/packing/prepare?'+new URLSearchParams(q).toString();}
const packingFields=['snapshot','reservationId','rawSku','requestId','identityChecked','lotChecked'];
const fields=new Set([...packingFields,'client','order','reviewer']);
export function parsePackingRegistrationForm(raw:unknown){
 if(!(raw instanceof FormData)||[...raw.keys()].some(k=>!fields.has(k)&&!k.startsWith('$ACTION_')))return null;
 const one=(k:string)=>raw.getAll(k).length===1?raw.get(k):null;
 const scope=known.safeParse({client:one('client'),order:one('order'),request:one('requestId'),reviewer:one('reviewer')});
 if(!scope.success)return null;
 const form=new FormData();for(const k of packingFields){const v=one(k);if(typeof v!=='string')return null;form.set(k,v);}
 const parsed=parsePackingForm(form);
 return parsed&&parsed.snapshot.owner_tenant_id===scope.data.client&&parsed.snapshot.order_id===scope.data.order?{scope:scope.data,form,parsed}:null;
}
export function registrationMatchesForm(raw:unknown,q:NonNullable<ReturnType<typeof parsePackingRegistrationForm>>){
 const p=PackingIntentSchema.safeParse(raw);if(!p.success)return null;const i=p.data,s=q.parsed.snapshot;
 return i.owner_tenant_id===q.scope.client&&i.order_id===q.scope.order&&i.request_id===q.scope.request&&i.actor_user_id===q.scope.reviewer&&
  i.custodian_provider_id===s.custodian_provider_id&&i.location_id===s.location_id&&equalEvidence(i.input,q.parsed.data)&&
  equalEvidence(i.snapshot.lines.find(l=>l.reservation_id===q.parsed.line.reservation_id),q.parsed.line)?i:null;
}
export type PackingRegistrationState={error?:string;uncertain?:true;intent?:PackingIntent};
// Pin only a matching editor or the same original UUID route, never another
// workspace or request. Browser history is navigation, not authorization/storage.
export function pinPackingRegistrationLocation(scope:PackingRegistrationScope,browser:{location:{href:string};history:{state:unknown;replaceState:(state:unknown,unused:string,url:string)=>void}}){
 try{
  const u=new URL(browser.location.href),raw:Record<string,unknown>={};
  for(const k of new Set(u.searchParams.keys())){const v=u.searchParams.getAll(k);raw[k]=v.length===1?v[0]:v;}
  const q=parsePackingRegistrationQuery(raw),s=known.safeParse(scope);
  if(!s.success||u.pathname!=='/fulfillment/packing/prepare'||u.hash||!q||q.client!==scope.client||q.order!==scope.order||
   !('start' in q)&&!equalEvidence(q,scope))return false;
  const path=packingRegistrationUrl(scope);browser.history.replaceState(browser.history.state,'',path);
  const after=new URL(browser.location.href);return after.origin===u.origin&&after.pathname+after.search===path&&!after.hash;
 }catch{return false;}
}
