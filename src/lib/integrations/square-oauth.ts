import 'server-only';
import {z} from 'zod';
import type {SupabaseClient} from '@supabase/supabase-js';
import {settlementClient} from './stripe';
import {applicationOrigin} from '@/lib/auth/origin';
import {SquareOAuthError,exchangeSquareAuthorization,hashSquareOAuthState,newSquareOAuthState,openSquareTokens,parseSquareOAuthCallback,refreshSquareAuthorization,sealSquareTokens,squareAuthorizationUrl,sameSquareOAuthState,type SquareOAuthTokens,type SquareTokenContext,type SquareTokenEnvelope,type SquareTokenKeyring} from './square-oauth-core';

const Env=z.enum(['test','live']),identity=z.string().regex(/^[A-Za-z0-9_-]{1,191}$/);
const App=z.strictObject({environment:Env,applicationId:identity,applicationSecret:z.string().min(1).max(131072).regex(/^[^\s\x00-\x1f\x7f]+$/),webhookSignatureKey:z.string().min(1).max(4096).regex(/^[^\s\x00-\x1f\x7f]+$/).optional()});
const Context=z.object({provider_id:z.uuid(),tenant_id:z.uuid(),environment:Env,application_id:identity});
const Flow=Context.extend({flow_id:z.uuid(),status:z.enum(['pending','exchanging','completed','denied']),expires_at:z.iso.datetime({offset:true}),connection_status:z.enum(['pending_review','revoked']).nullable(),version:z.number().int().positive().nullable()});
const Claim=Context.extend({flow_id:z.uuid(),status:z.enum(['exchanging','denied']),claim_id:z.uuid().nullable()});
const Envelope=z.strictObject({version:z.literal(1),keyId:identity,iv:z.string().regex(/^[A-Za-z0-9_-]{16}$/),tag:z.string().regex(/^[A-Za-z0-9_-]{22}$/),ciphertext:z.string().min(1).max(524288).regex(/^[A-Za-z0-9_-]+$/)});
const Stored=Context.extend({merchant_id:identity,status:z.enum(['pending_review','revoked']),version:z.number().int().positive(),token_expires_at:z.iso.datetime({offset:true}),token_envelope:Envelope});
export const SquareOAuthStatus=z.object({tenant_id:z.uuid(),connections:z.array(Context.omit({tenant_id:true}).extend({merchant_id:identity,status:z.enum(['pending_review','revoked']),version:z.number().int().positive(),scopes:z.array(z.string()),token_expires_at:z.iso.datetime({offset:true})}))});
export function squareOAuthConfig(environment:'test'|'live'){
 try{
  const apps=App.array().max(2).parse(JSON.parse(process.env.SQUARE_OAUTH_APPS_JSON??'[]'));
  if(new Set(apps.map(a=>a.environment)).size!==apps.length)throw Error('ambiguous');
  const app=apps.find(a=>a.environment===environment);if(!app)throw Error('missing');
  const origin=applicationOrigin();if(environment==='live'&&new URL(origin).protocol!=='https:')throw Error('https');
  return{...app,origin,callbackPath:`/api/payments/square/oauth/${environment}/callback`,cookieName:`solseal-square-oauth-${environment}`,webhookNotificationUrl:new URL(`/api/payments/square/oauth/${environment}/webhook`,origin).toString()};
 }catch{throw new SquareOAuthError('configuration');}
}
export function squareTokenKeyring():SquareTokenKeyring{
 try{
  const data=z.record(identity,z.string()).parse(JSON.parse(process.env.SQUARE_OAUTH_TOKEN_KEYS_JSON??'{}'));
  const activeKeyId=identity.parse(process.env.SQUARE_OAUTH_ACTIVE_TOKEN_KEY);const keys=new Map<string,Uint8Array>();
  for(const[id,value]of Object.entries(data)){const key=Buffer.from(value,'base64');if(key.byteLength!==32||key.toString('base64')!==value)throw Error('invalid');keys.set(id,key);}
  if(!keys.has(activeKeyId))throw Error('missing');return{activeKeyId,keys};
 }catch{throw new SquareOAuthError('configuration');}
}
export function squareOAuthAvailable(environment:'test'|'live'){try{squareOAuthConfig(environment);squareTokenKeyring();return true;}catch{return false;}}
async function rpc(client:SupabaseClient,name:string,args:Record<string,unknown>){const r=await client.rpc(name,args);if(r.error||r.data===null)throw new SquareOAuthError('provider-unavailable');return r.data;}
export async function prepareSquareAuthorization(client:SupabaseClient,tenantId:string,environment:'test'|'live',requestId:string){
 z.uuid().parse(tenantId);z.uuid().parse(requestId);const config=squareOAuthConfig(environment);squareTokenKeyring();const state=newSquareOAuthState();
 const result=z.object({flow_id:z.uuid(),provider_id:z.uuid(),tenant_id:z.uuid(),status:z.literal('pending'),expires_at:z.iso.datetime({offset:true})}).parse(await rpc(client,'prepare_square_oauth_flow',{p_tenant:tenantId,p_environment:environment,p_application:config.applicationId,p_state_sha256:hashSquareOAuthState(state),p_request:requestId}));
 if(result.tenant_id!==tenantId||Date.parse(result.expires_at)<=Date.now())throw new SquareOAuthError('callback');
 return{state,url:squareAuthorizationUrl(config,state),cookie:{name:config.cookieName,path:config.callbackPath,httpOnly:true as const,sameSite:'lax' as const,secure:new URL(config.origin).protocol==='https:',maxAge:600}};
}
type Finished={tenantId:string;status:'pending_review'|'revoked'|'denied'|'uncertain'};
export async function finishSquareAuthorization(client:SupabaseClient,params:URLSearchParams,cookie:string,environment:'test'|'live'):Promise<Finished>{
 const callback=parseSquareOAuthCallback(params),config=squareOAuthConfig(environment),keys=squareTokenKeyring();
 if(!sameSquareOAuthState(cookie,callback.state))throw new SquareOAuthError('callback');
 const args={p_state_sha256:hashSquareOAuthState(callback.state),p_environment:environment,p_application:config.applicationId};
 const read=async()=>{
  const f=Flow.parse(await rpc(client,'read_square_oauth_flow',args));
  if(f.environment!==environment||f.application_id!==config.applicationId)throw new SquareOAuthError('callback');return f;
 };
 const previous=await read();
 const result=(f:z.infer<typeof Flow>):Finished=>({tenantId:f.tenant_id,status:f.status==='completed'&&f.connection_status?f.connection_status:f.status==='denied'?'denied':'uncertain'});
 if(previous.status!=='pending')return result(previous);
 if(Date.parse(previous.expires_at)<=Date.now())throw new SquareOAuthError('callback');
 let claim:z.infer<typeof Claim>;
 try{claim=Claim.parse(await rpc(client,'claim_square_oauth_flow',{...args,p_denied:'denied'in callback}));}
 catch{return result(await read());}
 if(claim.tenant_id!==previous.tenant_id||claim.provider_id!==previous.provider_id||claim.flow_id!==previous.flow_id||claim.application_id!==config.applicationId||claim.environment!==environment)throw new SquareOAuthError('callback');
 if('denied'in callback){if(claim.status!=='denied')throw new SquareOAuthError('callback');return{tenantId:claim.tenant_id,status:'denied'};}
 if(claim.status!=='exchanging'||!claim.claim_id)throw new SquareOAuthError('callback');
 const tokens=await exchangeSquareAuthorization(config,callback.code),context={tenantId:claim.tenant_id,providerId:claim.provider_id,environment,applicationId:config.applicationId,merchantId:tokens.merchantId};
 const envelope=sealSquareTokens(tokens,context,keys),commit={p_flow:claim.flow_id,p_claim:claim.claim_id,p_merchant:tokens.merchantId,p_expires:tokens.expiresAt,p_scopes:tokens.scopes,p_envelope:envelope};
 const server=settlementClient();
 // Retry only the same encrypted database commit. Never redeem the code twice.
 for(let attempt=0;attempt<2;attempt++)try{await rpc(server,'complete_square_oauth_flow',commit);break;}catch{if(attempt===1)return result(await read());}
 return result(await read());
}
function tokenContext(row:z.infer<typeof Stored>):SquareTokenContext{return{tenantId:row.tenant_id,providerId:row.provider_id,environment:row.environment,applicationId:row.application_id,merchantId:row.merchant_id};}
export async function readStoredSquareAuthorization(providerId:string):Promise<{tokens:SquareOAuthTokens;context:SquareTokenContext;version:number}>{
 z.uuid().parse(providerId);const row=Stored.parse(await rpc(settlementClient(),'read_square_oauth_connection',{p_provider:providerId}));
 const config=squareOAuthConfig(row.environment);if(row.provider_id!==providerId||row.application_id!==config.applicationId||row.status==='revoked')throw new SquareOAuthError('token-proof');
 const context=tokenContext(row),tokens=openSquareTokens(row.token_envelope as SquareTokenEnvelope,context,squareTokenKeyring());
 if(Date.parse(tokens.expiresAt)!==Date.parse(row.token_expires_at))throw new SquareOAuthError('token-proof');return{tokens,context,version:row.version};
}
export async function refreshStoredSquareAuthorization(providerId:string){
 const previous=await readStoredSquareAuthorization(providerId),server=settlementClient();
 const raw=await rpc(server,'claim_square_oauth_refresh',{p_provider:providerId,p_version:previous.version});
 if(raw.status==='busy'){const latest=await readStoredSquareAuthorization(providerId);if(Date.parse(latest.tokens.expiresAt)<=Date.now())throw new SquareOAuthError('provider-unavailable');return latest;}
 const claim=Stored.omit({status:true,token_expires_at:true}).extend({status:z.literal('claimed'),claim_id:z.uuid()}).parse(raw);
 if(claim.provider_id!==providerId||JSON.stringify(tokenContext({...claim,status:'pending_review',token_expires_at:previous.tokens.expiresAt}))!==JSON.stringify(previous.context)||claim.version!==previous.version)throw new SquareOAuthError('token-proof');
 const current=openSquareTokens(claim.token_envelope,previous.context,squareTokenKeyring());
 const tokens=await refreshSquareAuthorization(squareOAuthConfig(previous.context.environment),current),envelope=sealSquareTokens(tokens,previous.context,squareTokenKeyring());
 const args={p_provider:providerId,p_version:claim.version,p_claim:claim.claim_id,p_expires:tokens.expiresAt,p_scopes:tokens.scopes,p_envelope:envelope};
 for(let attempt=0;attempt<2;attempt++)try{await rpc(server,'complete_square_oauth_refresh',args);break;}catch{if(attempt===1)throw new SquareOAuthError('provider-unavailable');}
 // Revocation or a newer committed refresh wins over the local request's response.
 return readStoredSquareAuthorization(providerId);
}
