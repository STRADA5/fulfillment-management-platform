import {z} from 'zod';
import {readPackingLocalDraftContextAction} from './packing-local-draft-actions';
import {changePackingLocalRecord} from './packing-local-journal';
import {preparePackingLocalStorageSession} from './packing-local-storage-session';
import type {PackingLocalBrowser} from './packing-local-browser';
import {PackingLocalContextSchema,inspectPackingLocalText} from './packing-local-restore-contracts';
import {parsePackingRegistrationQuery,type PackingRegistrationScope} from './packing-registration-contracts';
import {equalEvidence} from './repack-work-contracts';
const scope=z.strictObject({client:z.uuid(),order:z.uuid(),reviewer:z.uuid(),request:z.uuid()});
const base={scope,source:z.strictObject({location:z.uuid(),custodian:z.uuid().nullable()})};
const operation=z.discriminatedUnion('kind',[
 z.strictObject({...base,kind:z.literal('read')}),z.strictObject({...base,kind:z.literal('list'),after:z.uuid().refine(v=>v===v.toLowerCase()).nullable()}),
 z.strictObject({...base,kind:z.literal('upgrade'),consent:z.literal(true)}),
 z.strictObject({...base,kind:z.literal('save'),consent:z.literal(true),text:z.strictObject({reservationId:z.uuid(),rawSku:z.string().max(36).regex(/^[A-Za-z0-9._-]*$/)})})
]);
export function packingLocalDraftUrl(raw:unknown){const q=parsePackingRegistrationQuery(raw);if(!q)throw Error('Invalid local draft scope');return '/fulfillment/packing/local?'+new URLSearchParams(q).toString();}
type Browser={location:{href:string};history:{state:unknown;replaceState:(state:unknown,unused:string,url:string)=>void}};
export function pinPackingLocalDraftLocation(q:PackingRegistrationScope,browser:Browser){
 try{
  const u=new URL(browser.location.href),raw:Record<string,unknown>={};
  for(const k of new Set(u.searchParams.keys())){const values=u.searchParams.getAll(k);raw[k]=values.length===1?values[0]:values;}
  const p=parsePackingRegistrationQuery(raw),known=scope.safeParse(q);
  if(!known.success||u.pathname!=='/fulfillment/packing/local'||u.hash||!p||p.client!==q.client||p.order!==q.order||!('start'in p)&&!equalEvidence(p,q))return false;
  const url=packingLocalDraftUrl(q);browser.history.replaceState(browser.history.state,'',url);
  const after=new URL(browser.location.href);return after.origin===u.origin&&after.pathname+after.search===url&&!after.hash;
 }catch{return false;}
}
type TextView={mode:'text';scope:PackingRegistrationScope;saved:boolean;text:{reservationId:string;rawSku:string};sku:string;pack:1|6|10|12|100;lot:string;expires:string;url:string};
export type PackingLocalDraftView=TextView|{mode:'index';items:{request:string;mode:string;url:string}[];next:string|null}|{mode:'storage-ready';transition:'existing-v2'|'upgraded-v2'}|{mode:'original';url:string}|{mode:'unavailable';error:string};
// Only explicit preparation can migrate storage; it never captures new text.
// Capture is consented/create-once. Ordinary reads/index/edit opens cannot upgrade.
export async function runPackingLocalDraftOperation(raw:unknown,browser:PackingLocalBrowser):Promise<PackingLocalDraftView>{
 const bad=():PackingLocalDraftView=>({mode:'unavailable',error:'Local text is unavailable or changed. Keep the original key. This device may need explicit storage preparation; a failed preparation may already have upgraded storage. Nothing is reset. Missing text is not proof a scan failed; no packing or replacement request was sent.'});
 const parsed=operation.safeParse(raw);if(!parsed.success)return bad();const op=parsed.data;
 let journal:Extract<Awaited<ReturnType<typeof preparePackingLocalStorageSession>>,{mode:'ready'}>['session']|null=null;
 try{
  if(browser.isCurrent()!==true)return bad();
  const read=await readPackingLocalDraftContextAction(op.scope),c=PackingLocalContextSchema.safeParse('context'in read?read.context:null);
  if(!c.success||!equalEvidence(c.data.scope,op.scope))return bad();
  if(c.data.mode==='original-record-only')return {mode:'original',url:'/fulfillment/packing/prepare?'+new URLSearchParams(op.scope)};
  const s=c.data.snapshot;
  if(s.location_id!==op.source.location||s.custodian_provider_id!==op.source.custodian)return bad();
  const localScope={client:op.scope.client,order:op.scope.order,reviewer:op.scope.reviewer,location:s.location_id,custodian:s.custodian_provider_id},now=Date.now();
  if(op.kind==='save'){
   const proposal=changePackingLocalRecord(undefined,localScope,op.scope.request,null,now,{kind:'edit',consent:true,text:op.text});
   if(inspectPackingLocalText(c.data,proposal.record,now).mode!=='text-only')return bad();
  }
  if(browser.isCurrent()!==true||!pinPackingLocalDraftLocation(op.scope,browser))return bad();
  const origin=new URL(browser.location.href).origin,path=packingLocalDraftUrl(op.scope);
  const opened=await preparePackingLocalStorageSession({...baseFor(op),kind:op.kind==='upgrade'?'upgrade':'open',...(op.kind==='upgrade'?{consent:true}:{})},browser);
  if(opened.mode!=='ready')return bad();journal=opened.session;
  const current=async()=>{const last=await readPackingLocalDraftContextAction(op.scope),final=PackingLocalContextSchema.safeParse('context'in last?last.context:null),u=new URL(browser.location.href);return browser.isCurrent()===true&&u.origin===origin&&u.pathname+u.search===path&&!u.hash&&final.success&&equalEvidence(final.data,c.data);};
  if(op.kind==='upgrade')return await current()?{mode:'storage-ready',transition:opened.transition}:bad();
  if(op.kind==='list'){
   const list=await journal.listPage(now,op.after);if(list.mode!=='ready'||!await current())return bad();
   return {mode:'index',items:list.items.map(i=>({request:i.request,mode:i.mode,url:packingLocalDraftUrl({...op.scope,request:i.request})})),next:list.next};
  }
  const response=op.kind==='save'?await journal.edit(null,now,op.text,true):await journal.read(now);
  if(!await current())return bad();
  // Storage may have committed before a long verification wait or device sleep.
  // Recheck expiry with the current clock; never renew or retry that original.
  const text=inspectPackingLocalText(c.data,response.record,Date.now());
  if(text.mode==='original-record-only')return {mode:'original',url:text.original};
  if(text.mode!=='text-only'||response.mode!=='editing'||op.kind==='save'&&(response.record?.revision!==1||!equalEvidence(response.record.text,op.text)||!pinPackingLocalDraftLocation(op.scope,browser)))return bad();
  const line=s.lines.find(l=>l.reservation_id===text.reservationId)!;
  return {mode:'text',scope:op.scope,saved:op.kind==='save',text:{reservationId:text.reservationId,rawSku:text.rawSku},sku:line.sku,pack:line.units_per_pack,lot:line.lot_number,expires:line.expires_at,url:packingLocalDraftUrl(op.scope)};
 }catch{return bad();}finally{journal?.close();}
}
const baseFor=(op:{scope:z.infer<typeof scope>;source:{location:string;custodian:string|null}})=>({scope:op.scope,source:op.source});
