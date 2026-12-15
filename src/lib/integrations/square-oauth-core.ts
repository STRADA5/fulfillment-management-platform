import 'server-only';
import {createCipheriv,createDecipheriv,createHash,randomBytes,timingSafeEqual} from 'node:crypto';

export const squareCheckoutScopes=Object.freeze(['DISPUTES_READ','MERCHANT_PROFILE_READ','ORDERS_READ','ORDERS_WRITE','PAYMENTS_READ','PAYMENTS_WRITE']);
export type SquareOAuthApp={environment:'test'|'live';applicationId:string;applicationSecret:string};
export type SquareOAuthTokens={accessToken:string;refreshToken:string;merchantId:string;expiresAt:string;scopes:string[]};
export type SquareTokenContext={tenantId:string;providerId:string;environment:'test'|'live';applicationId:string;merchantId:string};
export type SquareTokenKeyring={activeKeyId:string;keys:ReadonlyMap<string,Uint8Array>};
export type SquareTokenEnvelope={version:1;keyId:string;iv:string;tag:string;ciphertext:string};
const identifier=/^[A-Za-z0-9_-]{1,191}$/;
const isIdentifier=(v:unknown):v is string=>typeof v==='string'&&identifier.test(v);
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=131072&&!/[\s\x00-\x1f\x7f]/.test(v);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export class SquareOAuthError extends Error{constructor(readonly code:'configuration'|'callback'|'provider-unavailable'|'token-proof'|'encrypted-token'){super(`Square connection ${code}`);}}
const fail=(code:SquareOAuthError['code']):never=>{throw new SquareOAuthError(code);};
function appOrigin(app:SquareOAuthApp){
 if(!['test','live'].includes(app.environment)||!isIdentifier(app.applicationId)||!opaque(app.applicationSecret))return fail('configuration');
 return app.environment==='live'?'https://connect.squareup.com':'https://connect.squareupsandbox.com';
}
export function newSquareOAuthState(){return randomBytes(32).toString('base64url');}
export function sameSquareOAuthState(a:string,b:string){return /^[A-Za-z0-9_-]{43}$/.test(a)&&/^[A-Za-z0-9_-]{43}$/.test(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));}
export function hashSquareOAuthState(state:string){if(!/^[A-Za-z0-9_-]{43}$/.test(state))return fail('callback');return createHash('sha256').update(state).digest('hex');}
export function squareAuthorizationUrl(app:SquareOAuthApp,state:string){
 hashSquareOAuthState(state);const url=new URL('/oauth2/authorize',appOrigin(app));
 url.searchParams.set('client_id',app.applicationId);url.searchParams.set('scope',squareCheckoutScopes.join(' '));url.searchParams.set('session','false');url.searchParams.set('state',state);return url.toString();
}
export function parseSquareOAuthCallback(params:URLSearchParams):{state:string;code:string}|{state:string;denied:true}{
 const allowed=new Set(['state','code','response_type','error','error_description']);
 for(const key of params.keys())if(!allowed.has(key)||params.getAll(key).length!==1)return fail('callback');
 const state=params.get('state')??'';hashSquareOAuthState(state);
 if(params.has('error')){if(params.has('code')||params.has('response_type')||params.get('error')!=='access_denied')return fail('callback');return{state,denied:true};}
 const code=params.get('code');if(!opaque(code)||code.length>4096||params.has('error_description')||(params.has('response_type')&&params.get('response_type')!=='code'))return fail('callback');
 return{state,code};
}
type Json=Record<string,unknown>;
async function squareOAuthRequest(app:SquareOAuthApp,path:'/oauth2/token'|'/oauth2/token/status',body:Json|undefined,token?:string):Promise<Json>{
 const response=await fetch(appOrigin(app)+path,{method:'POST',headers:{'Content-Type':'application/json','Square-Version':'2026-11-18',...(token?{Authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)}).catch(()=>fail('provider-unavailable'));
 if(!response.ok){await response.body?.cancel();return fail('provider-unavailable');}
 if(!response.body)return fail('provider-unavailable');
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let bytes=0;
 try{while(true){const next=await reader.read();if(next.done)break;bytes+=next.value.length;if(bytes>524288){await reader.cancel();return fail('provider-unavailable');}chunks.push(next.value);}}
 catch{return fail('provider-unavailable');}
 finally{reader.releaseLock();}
 let value:unknown;try{value=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return fail('provider-unavailable');}
 if(!value||typeof value!=='object'||Array.isArray(value))return fail('provider-unavailable');
 const errors=(value as Json).errors;if(errors&&(!Array.isArray(errors)||errors.length))return fail('provider-unavailable');return value as Json;
}
function assertTokens(value:unknown,now:number):SquareOAuthTokens{
 if(!value||typeof value!=='object')return fail('token-proof');const v=value as SquareOAuthTokens;
 if(!opaque(v.accessToken)||!opaque(v.refreshToken)||!isIdentifier(v.merchantId)||typeof v.expiresAt!=='string'||!Array.isArray(v.scopes)||v.scopes.length!==squareCheckoutScopes.length||new Set(v.scopes).size!==v.scopes.length||squareCheckoutScopes.some(s=>!v.scopes.includes(s))||!Number.isFinite(Date.parse(v.expiresAt))||Date.parse(v.expiresAt)<=now)return fail('token-proof');
 return{accessToken:v.accessToken,refreshToken:v.refreshToken,merchantId:v.merchantId,expiresAt:v.expiresAt,scopes:[...v.scopes]};
}
async function obtainSquareTokens(app:SquareOAuthApp,grant:Json,expectedMerchant?:string):Promise<SquareOAuthTokens>{
 const data=await squareOAuthRequest(app,'/oauth2/token',{client_id:app.applicationId,client_secret:app.applicationSecret,...grant,use_jwt:true});
 if(data.token_type!=='bearer'||!opaque(data.access_token)||!opaque(data.refresh_token)||typeof data.merchant_id!=='string'||!identifier.test(data.merchant_id)||typeof data.expires_at!=='string'||(expectedMerchant&&data.merchant_id!==expectedMerchant))return fail('token-proof');
 const proof=await squareOAuthRequest(app,'/oauth2/token/status',undefined,data.access_token);
 if(proof.client_id!==app.applicationId||proof.merchant_id!==data.merchant_id||typeof proof.expires_at!=='string'||Date.parse(proof.expires_at)!==Date.parse(data.expires_at))return fail('token-proof');
 const tokens=assertTokens({accessToken:data.access_token,refreshToken:data.refresh_token,merchantId:data.merchant_id,expiresAt:data.expires_at,scopes:proof.scopes},Date.now());
 return{...tokens,scopes:[...tokens.scopes].sort()};
}
/** The caller must consume its actor/tenant-bound one-time state before exchange.
 * No provider, membership or live-checkout grant is created by this transport. */
export function exchangeSquareAuthorization(app:SquareOAuthApp,code:string){if(!opaque(code)||code.length>4096)return Promise.reject(new SquareOAuthError('callback'));return obtainSquareTokens(app,{grant_type:'authorization_code',code});}
export function refreshSquareAuthorization(app:SquareOAuthApp,previous:SquareOAuthTokens){
 // An expired access token may be refreshed; the merchant and grant are still pinned.
 assertTokens(previous,0);return obtainSquareTokens(app,{grant_type:'refresh_token',refresh_token:previous.refreshToken},previous.merchantId);
}
function aad(context:SquareTokenContext){
 if(!uuid.test(context.tenantId)||!uuid.test(context.providerId)||!['test','live'].includes(context.environment)||!isIdentifier(context.applicationId)||!isIdentifier(context.merchantId))return fail('encrypted-token');
 return Buffer.from(JSON.stringify(['solseal-square-oauth-v1',context.tenantId,context.providerId,context.environment,context.applicationId,context.merchantId]));
}
function key(ring:SquareTokenKeyring,id:string){const value=ring.keys.get(id);if(!isIdentifier(id)||!value||value.byteLength!==32)return fail('configuration');return value;}
export function sealSquareTokens(tokens:SquareOAuthTokens,context:SquareTokenContext,ring:SquareTokenKeyring):SquareTokenEnvelope{
 const validated=assertTokens(tokens,0);if(validated.merchantId!==context.merchantId)return fail('encrypted-token');
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(ring,ring.activeKeyId),iv);cipher.setAAD(aad(context));
 const ciphertext=Buffer.concat([cipher.update(JSON.stringify(validated),'utf8'),cipher.final()]);
 return{version:1,keyId:ring.activeKeyId,iv:iv.toString('base64url'),tag:cipher.getAuthTag().toString('base64url'),ciphertext:ciphertext.toString('base64url')};
}
export function openSquareTokens(envelope:SquareTokenEnvelope,context:SquareTokenContext,ring:SquareTokenKeyring):SquareOAuthTokens{
 try{
  if(envelope.version!==1||!isIdentifier(envelope.keyId)||typeof envelope.ciphertext!=='string'||!/^[A-Za-z0-9_-]+$/.test(envelope.ciphertext)||envelope.ciphertext.length>524288||!/^[A-Za-z0-9_-]{16}$/.test(envelope.iv)||!/^[A-Za-z0-9_-]{22}$/.test(envelope.tag))return fail('encrypted-token');
  const decipher=createDecipheriv('aes-256-gcm',key(ring,envelope.keyId),Buffer.from(envelope.iv,'base64url'));decipher.setAAD(aad(context));decipher.setAuthTag(Buffer.from(envelope.tag,'base64url'));
  const data=JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext,'base64url')),decipher.final()]).toString('utf8'));
  const tokens=assertTokens(data,0);if(tokens.merchantId!==context.merchantId)return fail('encrypted-token');return tokens;
 }catch{return fail('encrypted-token');}
}
