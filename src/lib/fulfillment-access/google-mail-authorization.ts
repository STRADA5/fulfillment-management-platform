import 'server-only';
import {randomUUID} from 'node:crypto';
import {cookies} from 'next/headers';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {googleMailConfiguration} from './google-mail-configuration';
import {googleMailSecretKey,staffMailService} from './staff-mail';
import {googleMailAuthorizationUrl,newGoogleMailState,hashGoogleMailState,googleMailClientFingerprint,parseGoogleMailCallback,sameGoogleMailState,exchangeGoogleMailCode,sealGoogleMailRefreshToken} from './google-mail-core';
import {GoogleMailStartInput,type GoogleMailStartResult,type GoogleMailCallbackResult} from './google-mail-contracts';
export const googleMailStateCookie='__Host-solseal_google_mail_state';
export async function beginGoogleMailAuthorization(input:unknown):Promise<GoogleMailStartResult>{
 const parsed=GoogleMailStartInput.safeParse(input);if(!parsed.success)return{status:'invalid'};
 try{
  const app=googleMailConfiguration(),key=googleMailSecretKey(),{client}=await getFulfillmentAccessSession(),state=newGoogleMailState();
  const r=await client.rpc('begin_google_mail_connection',{p_sender:parsed.data.sender,p_version:parsed.data.version,p_state_sha256:hashGoogleMailState(state),p_client_id_sha256:googleMailClientFingerprint(app),p_redirect_uri:app.redirectUri,p_request:randomUUID()});
  if(r.error)return{status:r.error.code==='42501'?'denied':r.error.code==='40001'?'changed':'unavailable'};
  const receipt=z.strictObject({authorization_id:z.uuid(),expires_at:z.iso.datetime({offset:true})}).safeParse(r.data);if(!receipt.success)return{status:'unavailable'};
  const jar=await cookies();jar.set(googleMailStateCookie,state,{secure:true,httpOnly:true,sameSite:'lax',path:'/',maxAge:600});
  return{status:'redirect',url:googleMailAuthorizationUrl(app,key,state,parsed.data.sender)};
 }catch{return{status:'unavailable'};}
}
export async function finishGoogleMailAuthorization(params:URLSearchParams):Promise<GoogleMailCallbackResult>{
 let matched=false,stateHash:string|undefined,client:Awaited<ReturnType<typeof getFulfillmentAccessSession>>['client']|undefined;
 try{
  const callback=parseGoogleMailCallback(params),jar=await cookies(),saved=jar.get(googleMailStateCookie)?.value??'';
  if(!sameGoogleMailState(callback.state,saved))return'denied';matched=true;stateHash=hashGoogleMailState(callback.state);
  const session=await getFulfillmentAccessSession();client=session.client;
  if('denied'in callback){await client.rpc('fail_google_mail_connection',{p_state_sha256:stateHash});return'cancelled';}
  const app=googleMailConfiguration(),key=googleMailSecretKey();
  const claim=await client.rpc('claim_google_mail_connection',{p_state_sha256:stateHash,p_client_id_sha256:googleMailClientFingerprint(app),p_redirect_uri:app.redirectUri});
  const parsed=z.strictObject({authorization_id:z.uuid(),actor_user_id:z.uuid(),sender:z.email(),version:z.number().int().nonnegative().max(2147483646)}).safeParse(claim.data);
  if(claim.error||!parsed.success||parsed.data.actor_user_id!==session.user.id)return'denied';
  const grant=await exchangeGoogleMailCode(app,key,callback.state,callback.code,parsed.data.sender);
  if(grant.refreshExpiresIn!==null&&grant.refreshExpiresIn<=604800){await client.rpc('fail_google_mail_connection',{p_state_sha256:stateHash});return'temporary_permission';}
  const credential=sealGoogleMailRefreshToken(app,key,grant.sender,grant.subject,grant.refreshToken);
  const savedConnection=await staffMailService().rpc('save_google_mail_connection',{p_authorization:parsed.data.authorization_id,p_credential:credential});
  const receipt=z.strictObject({configured:z.literal(true),sender:z.literal(parsed.data.sender),version:z.literal(parsed.data.version+1),method:z.literal('google_oauth')}).safeParse(savedConnection.data);
  if(savedConnection.error||!receipt.success)return'uncertain';
  return'connected';
 }catch{if(client&&stateHash)try{await client.rpc('fail_google_mail_connection',{p_state_sha256:stateHash});}catch{}return'unavailable';}
 finally{if(matched)try{(await cookies()).set(googleMailStateCookie,'',{secure:true,httpOnly:true,sameSite:'lax',path:'/',maxAge:0});}catch{}}
}
