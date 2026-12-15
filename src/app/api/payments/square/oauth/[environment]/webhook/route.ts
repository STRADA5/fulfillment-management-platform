import {z} from 'zod';
import {boundedWebhookBody} from '@/lib/integrations/stripe-body';
import {verifySquareSignature} from '@/lib/integrations/square-core';
import {squareOAuthConfig} from '@/lib/integrations/square-oauth';
import {settlementClient} from '@/lib/integrations/stripe';
const identity=z.string().regex(/^[A-Za-z0-9_-]{1,255}$/);
const Revocation=z.object({event_id:identity,merchant_id:identity,type:z.literal('oauth.authorization.revoked'),created_at:z.iso.datetime({offset:true}),data:z.object({type:z.literal('revocation'),id:identity,object:z.object({revocation:z.object({revoked_at:z.iso.datetime({offset:true}),revoker_type:z.enum(['APPLICATION','MERCHANT','SQUARE'])})})})});
/** Dedicated OAuth revocation subscription. Payment events retain their own receiver. */
export async function POST(request:Request,{params}:{params:Promise<{environment:string}>}){
 const{environment}=await params;if(environment!=='live'&&environment!=='test')return new Response(null,{status:404});
 let config;try{config=squareOAuthConfig(environment);}catch{return Response.json({error:'Square connection unavailable'},{status:503});}
 if(!config.webhookSignatureKey)return Response.json({error:'Square connection unavailable'},{status:503});
 const body=await boundedWebhookBody(request);if(body===null)return new Response(null,{status:413});
 if(!await verifySquareSignature(body,request.headers.get('x-square-hmacsha256-signature')??'',{webhookSignatureKey:config.webhookSignatureKey,webhookNotificationUrl:config.webhookNotificationUrl}))return Response.json({error:'Invalid Square signature'},{status:400});
 let data:unknown;try{data=JSON.parse(body);}catch{return Response.json({error:'Invalid Square event'},{status:400});}
 if(!data||typeof data!=='object'||!('type'in data)||data.type!=='oauth.authorization.revoked')return Response.json({error:'Event requires a separate receiver'},{status:422});
 const parsed=Revocation.safeParse(data);if(!parsed.success)return Response.json({error:'Invalid Square event'},{status:400});
 const event=parsed.data,effective=event.data.object.revocation.revoked_at;
 if(Date.parse(effective)>Date.parse(event.created_at)||Date.parse(event.created_at)>Date.now()+300000)return Response.json({error:'Invalid Square event time'},{status:400});
 try{
  const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(body))),b=>b.toString(16).padStart(2,'0')).join('');
  const result=await settlementClient().rpc('record_square_oauth_revocation',{p_environment:environment,p_application:config.applicationId,p_merchant:event.merchant_id,p_event:event.event_id,p_created:effective,p_sha256:sha256});
  if(result.error||!['recorded-unmatched','recorded-stale','recorded-revoked','already-recorded'].includes(result.data?.reason))throw Error('Durable receipt required');
  return Response.json({received:true});
 }catch{return Response.json({error:'Square revocation requires reconciliation'},{status:503});}
}
