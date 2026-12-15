import 'server-only';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {staffMailService,staffMailServiceAvailable,googleMailSecretKey} from '@/lib/fulfillment-access/staff-mail';
import {googleMailConfiguration} from '@/lib/fulfillment-access/google-mail-configuration';
import {GoogleMailEnvelope,openGoogleMailRefreshToken,refreshGoogleMailAccess,sealGoogleMailRefreshToken,sendGoogleQuote} from '@/lib/fulfillment-access/google-mail-core';
import {ClientQuoteReceipt,QuoteMailInput,QuoteMailSummary,type QuoteMailSummary as Summary} from './contracts';
import {clientQuoteEmail} from './email-content';
import {quoteOfferToken,quoteOfferHash,quoteOfferUrl} from './acceptance-links';
const acquired=z.strictObject({acquired:z.literal(true),attempt_id:z.uuid(),quote_id:z.uuid(),sender:z.email(),credential:GoogleMailEnvelope,connection_version:z.number().int().positive(),quote:ClientQuoteReceipt});
export async function deliverClientQuote(input:unknown):Promise<Summary>{
 const parsed=QuoteMailInput.safeParse(input);if(!parsed.success)return{state:'failed'};const v=parsed.data;let attempt:string|undefined;
 try{
  if(!staffMailServiceAvailable())return{state:'not_configured'};
  const {client}=await getFulfillmentAccessSession(),begin=await client.rpc('begin_fulfillment_quote_email',{p_tenant:v.tenant,p_quote:v.quote,p_request:v.request,p_resend:v.resend,p_unconfirmed_ack:v.unconfirmed_ack}),p=QuoteMailSummary.safeParse(begin.data);if(begin.error||!p.success)return{state:'unconfirmed'};
  if(p.data.state!=='prepared'||!p.data.attempt_id)return p.data;attempt=p.data.attempt_id;
  const service=staffMailService(),claim=await service.rpc('acquire_fulfillment_quote_email',{p_attempt:attempt}),d=acquired.safeParse(claim.data);
  if(claim.error||!d.success){const read=await client.rpc('read_fulfillment_quote_email',{p_tenant:v.tenant,p_quote:v.quote});return QuoteMailSummary.safeParse(read.data).data??{state:'unconfirmed',attempt_id:attempt};}
  const a=d.data;if(a.attempt_id!==attempt||a.quote_id!==v.quote||a.quote.id!==v.quote||a.quote.tenant_id!==v.tenant||!a.quote.customer_email)return{state:'unconfirmed',attempt_id:attempt};
  let outcome:'sent'|'failed'|'unconfirmed'='failed',messageId:string|null=null,startedSend=false;
  try{
   const app=googleMailConfiguration(),key=googleMailSecretKey(),refresh=openGoogleMailRefreshToken(app,key,a.sender,a.credential),access=await refreshGoogleMailAccess(app,refresh);
   if(access.rotatedRefreshToken&&access.rotatedRefreshToken!==refresh){const next=sealGoogleMailRefreshToken(app,key,a.sender,a.credential.subject,access.rotatedRefreshToken),r=await service.rpc('rotate_google_mail_refresh_token',{p_version:a.connection_version,p_previous:a.credential,p_credential:next});if(r.error||!z.object({rotated:z.literal(true),version:z.literal(a.connection_version)}).safeParse(r.data).success)throw Error('Sender changed');}
   const token=quoteOfferToken(attempt,key),offer=await service.rpc('prepare_fulfillment_quote_offer',{p_attempt:attempt,p_token_hash:quoteOfferHash(token)});if(offer.error||!z.object({ready:z.literal(true),quote_id:z.literal(a.quote_id)}).safeParse(offer.data).success)throw Error('Quote offer unavailable');
   startedSend=true;const sent=await sendGoogleQuote({sender:a.sender,recipient:a.quote.customer_email,messageId:`<solseal-quote-${attempt}@solsealos.com>`,...clientQuoteEmail(a.quote,quoteOfferUrl(token))},access.accessToken);outcome=sent.state;if(sent.state==='sent')messageId=sent.messageId;
  }catch{outcome=startedSend?'unconfirmed':'failed';}
  const finish=await service.rpc('finish_fulfillment_quote_email',{p_attempt:attempt,p_state:outcome,p_message_id:messageId}),receipt=QuoteMailSummary.safeParse(finish.data);return !finish.error&&receipt.success&&receipt.data.attempt_id===attempt&&receipt.data.state===outcome?receipt.data:{state:'unconfirmed',attempt_id:attempt};
 }catch{return{state:'unconfirmed',...(attempt?{attempt_id:attempt}:{})};}
}
