import {z} from 'zod';
import {PackingVerificationSchema} from './packing-confirmation';
import {equalEvidence} from './repack-work-contracts';
import {type PackingLocalEditModel} from './packing-local-edit-client';
const text=z.strictObject({reservationId:z.uuid(),rawSku:z.string().max(36).regex(/^[A-Za-z0-9._-]*$/)});
const model=z.strictObject({
 scope:z.strictObject({client:z.uuid(),order:z.uuid(),reviewer:z.uuid(),request:z.uuid()}),
 source:z.strictObject({location:z.uuid(),custodian:z.uuid().nullable()}),
 review:z.strictObject({revision:z.number().int().min(1).max(999999),snapshot:PackingVerificationSchema,text}),
 saved:z.boolean(),may_submit:z.literal(false)
});
const start=z.strictObject({consent:z.literal(true),model});
const completed=z.strictObject({mode:z.literal('editing'),model});
export const PACKING_LOCAL_AUTOSAVE_DELAY=600;
export type PackingLocalAutosaveState={mode:'watching'|'saving'|'paused'|'unavailable';pending:boolean;dirty:boolean;model:PackingLocalEditModel};
export type PackingLocalAutosaveUpdate={kind:'update';scope:PackingLocalEditModel['scope'];source:PackingLocalEditModel['source'];review:PackingLocalEditModel['review'];consent:true;text:z.infer<typeof text>};
type Port={update:(input:PackingLocalAutosaveUpdate)=>Promise<unknown>;schedule:(work:()=>void,delay:number)=>unknown;cancel:(handle:unknown)=>void;observe:(state:PackingLocalAutosaveState)=>void};
// Consent-bound scheduler. The staff adapter obtains fresh consent and delegates
// every update to runPackingLocalEditOperation. This local
// model is never authentication, stored proof or permission to submit packing.
export function createPackingLocalAutosave(raw:unknown,port:Port){
 let p:ReturnType<typeof start.safeParse>;try{p=start.safeParse(raw);}catch{return null;}if(!p.success)return null;
 let baseline: PackingLocalEditModel=p.data.model,desired=structuredClone(baseline.review.text);
 const s=baseline.review.snapshot,scope=baseline.scope,source=baseline.source;
 const safeText=(t:z.infer<typeof text>)=>t.reservationId===baseline.review.text.reservationId&&s.lines.some(l=>l.reservation_id===t.reservationId&&l.remaining_packages>0&&l.sku.startsWith(t.rawSku));
 if(baseline.review.revision>=999999||s.owner_tenant_id!==scope.client||s.order_id!==scope.order||s.location_id!==source.location||s.custodian_provider_id!==source.custodian||!safeText(desired))return null;
 let active=true,pending=false,disposed=false,unavailable=false,observerFailed=false,observing=false;
 let timer:{handle:unknown}|null=null;
 const state=():PackingLocalAutosaveState=>({mode:unavailable?'unavailable':!active?'paused':pending?'saving':'watching',pending,dirty:unavailable||!equalEvidence(desired,baseline.review.text),model:structuredClone(baseline)});
 const cancel=()=>{
  const old=timer;timer=null;
  if(old)try{port.cancel(old.handle);}catch{active=false;unavailable=true;}
 };
 const notify=()=>{
  if(disposed||observerFailed||observing)return;
  observing=true;try{port.observe(state());}catch{observerFailed=true;active=false;unavailable=true;cancel();}finally{observing=false;}
 };
 const fail=()=>{active=false;unavailable=true;cancel();notify();};
 const queue=()=>{
  if(!active||pending||disposed||timer||equalEvidence(desired,baseline.review.text))return;
  const ticket={handle:undefined as unknown};timer=ticket;
  try{ticket.handle=port.schedule(()=>{
   // A cancelled callback may still be delivered. Only this current ticket
   // can start a write, never another generation or a stopped queue.
   if(timer!==ticket||!active||pending||disposed)return;
   timer=null;void save();
  },PACKING_LOCAL_AUTOSAVE_DELAY);}catch{timer=null;fail();}
 };
 const save=async()=>{
  if(!active||pending||disposed||equalEvidence(desired,baseline.review.text))return;
  const before=structuredClone(baseline),sent=structuredClone(desired);
  pending=true;notify();
  // An observer failure must not start an unobservable write.
  if(!active||disposed){pending=false;notify();return;}
  try{
   const result=completed.safeParse(await port.update({kind:'update',scope:structuredClone(before.scope),source:structuredClone(before.source),review:structuredClone(before.review),consent:true,text:structuredClone(sent)}));
   pending=false;if(disposed)return;
   if(!result.success)return fail();const next=result.data.model;
   if(!next.saved||!equalEvidence(next.scope,before.scope)||!equalEvidence(next.source,before.source)||!equalEvidence(next.review.snapshot,before.review.snapshot)||next.review.revision!==before.review.revision+1||!equalEvidence(next.review.text,sent))return fail();
   baseline=next;
   if(baseline.review.revision>=999999)active=false;
   notify();queue();
  }catch{pending=false;if(!disposed)fail();}
 };
 return {
  status:state,
  change(rawText:unknown){
   if(!active||disposed)return false;
   let parsed:ReturnType<typeof text.safeParse>;try{parsed=text.safeParse(rawText);}catch{fail();return false;}if(!parsed.success||!safeText(parsed.data)){fail();return false;}
   desired=parsed.data;cancel();if(!active){notify();return false;}
   notify();queue();return active;
  },
  pause(){if(disposed)return;active=false;cancel();notify();},
  // No pagehide/unload flush or new write: an already started operation may
  // commit after disposal. A future explicit original read must reconcile it.
  dispose(){disposed=true;active=false;if(pending)unavailable=true;cancel();}
 };
}
