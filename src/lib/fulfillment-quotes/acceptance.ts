import 'server-only';
import {z} from 'zod';
import {applicationOrigin} from '@/lib/auth/origin';
import {staffMailService,googleMailSecretKey} from '@/lib/fulfillment-access/staff-mail';
import {googleMailConfiguration} from '@/lib/fulfillment-access/google-mail-configuration';
import {GoogleMailEnvelope,openGoogleMailRefreshToken,refreshGoogleMailAccess,sealGoogleMailRefreshToken,sendGoogleQuote} from '@/lib/fulfillment-access/google-mail-core';
import {EmailedQuoteOffer,QuoteOfferToken,type QuoteAcceptanceResult} from './acceptance-contracts';
import {quoteOfferHash} from './acceptance-links';
export async function readEmailedQuote(token:unknown){const p=QuoteOfferToken.safeParse(token);if(!p.success)return{state:'unavailable'}as const;try{const r=await staffMailService().rpc('read_emailed_fulfillment_quote',{p_token_hash:quoteOfferHash(p.data)});return !r.error?EmailedQuoteOffer.safeParse(r.data).data??{state:'unavailable' as const}:{state:'unavailable' as const};}catch{return{state:'unavailable'}as const;}}
const accepted=z.object({state:z.literal('accepted'),quote_id:z.uuid(),accepted_at:z.string().datetime({offset:true}),newly_accepted:z.boolean()});
export async function acceptEmailedQuote(token:unknown):Promise<QuoteAcceptanceResult>{const p=QuoteOfferToken.safeParse(token);if(!p.success)return{state:'unavailable'};try{const r=await staffMailService().rpc('accept_emailed_fulfillment_quote',{p_token_hash:quoteOfferHash(p.data)}),a=accepted.safeParse(r.data);if(r.error)return{state:'uncertain'};if(!a.success)return{state:'unavailable'};if(a.data.newly_accepted)await notifyQuoteAcceptance(a.data.quote_id,false,false);return{state:'accepted',accepted_at:a.data.accepted_at};}catch{return{state:'uncertain'};}}
const claim=z.object({acquired:z.literal(true),attempt_id:z.uuid(),quote_id:z.uuid(),tenant_id:z.uuid(),quote_number:z.string(),customer_name:z.string(),accepted_at:z.string().datetime({offset:true}),recipient:z.email(),sender:z.email(),credential:GoogleMailEnvelope,connection_version:z.number().int().positive()});
export async function notifyQuoteAcceptance(quote:string,retry:boolean,ack:boolean){
 let attempt:string|undefined,started=false;
 try{
  const service=staffMailService(),r=await service.rpc('acquire_quote_acceptance_notification',{p_quote:quote,p_retry:retry,p_unconfirmed_ack:ack}),p=claim.safeParse(r.data);if(r.error||!p.success||p.data.quote_id!==quote)return;
  const a=p.data;attempt=a.attempt_id;const app=googleMailConfiguration(),key=googleMailSecretKey(),refresh=openGoogleMailRefreshToken(app,key,a.sender,a.credential),access=await refreshGoogleMailAccess(app,refresh);
  if(access.rotatedRefreshToken&&access.rotatedRefreshToken!==refresh){const next=sealGoogleMailRefreshToken(app,key,a.sender,a.credential.subject,access.rotatedRefreshToken),rotated=await service.rpc('rotate_google_mail_refresh_token',{p_version:a.connection_version,p_previous:a.credential,p_credential:next});if(rotated.error||!z.object({rotated:z.literal(true),version:z.literal(a.connection_version)}).safeParse(rotated.data).success)throw Error('Sender changed');}
  const url=new URL('/fulfillment/quotes?'+new URLSearchParams({client:a.tenant_id,quote:a.quote_id}),applicationOrigin()).href;
  const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
  const title=`Quote ${a.quote_number} accepted`.replace(/[\x00-\x1f\x7f]/g,' ').slice(0,500),detail=`${a.customer_name} accepted the emailed quote. Acceptance does not reserve stock or record payment.`;
  started=true;const sent=await sendGoogleQuote({sender:a.sender,recipient:a.recipient,messageId:`<solseal-quote-${attempt}@solsealos.com>`,subject:title,text:detail+'\n\nReview accepted quote: '+url,html:`<p>${escape(detail)}</p><p><a href="${escape(url)}">Review accepted quote</a></p>`},access.accessToken);
  await service.rpc('finish_quote_acceptance_notification',{p_attempt:attempt,p_state:sent.state,p_message_id:sent.state==='sent'?sent.messageId:null});
 }catch{if(attempt)try{await staffMailService().rpc('finish_quote_acceptance_notification',{p_attempt:attempt,p_state:started?'unconfirmed':'failed',p_message_id:null});}catch{}}
}
