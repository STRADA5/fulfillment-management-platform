import 'server-only';
import {createCipheriv,createDecipheriv,createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import MailComposer from 'nodemailer/lib/mail-composer';
import {z} from 'zod';

export const googleMailScopes=Object.freeze(['openid','email','https://www.googleapis.com/auth/gmail.send']);
export type GoogleMailApp={clientId:string;clientSecret:string;redirectUri:string};
export class GoogleMailError extends Error{constructor(readonly code:'configuration'|'callback'|'provider'|'proof'|'credential'){super(`Google mail ${code}`);}}
const fail=(code:GoogleMailError['code']):never=>{throw new GoogleMailError(code);};
const opaque=z.string().min(1).max(4096).regex(/^[^\s\x00-\x1f\x7f]+$/);
const subject=z.string().regex(/^[A-Za-z0-9_-]{1,255}$/);
const email=z.email().max(254).transform(value=>value.toLowerCase());
function appConfig(app:GoogleMailApp){
 if(!/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(app.clientId)||!opaque.safeParse(app.clientSecret).success)return fail('configuration');
 let callback:URL;try{callback=new URL(app.redirectUri);}catch{return fail('configuration');}
 if(callback.protocol!=='https:'||callback.username||callback.password||callback.search||callback.hash||callback.pathname!=='/api/mail/google/callback')return fail('configuration');
 return app;
}
const appFingerprint=(app:GoogleMailApp)=>createHash('sha256').update(appConfig(app).clientId).digest('hex');
export function validateGoogleMailApp(app:GoogleMailApp){return appConfig(app);}
export function googleMailClientFingerprint(app:GoogleMailApp){return appFingerprint(app);}
function secretKey(key:Uint8Array){if(!(key instanceof Uint8Array)||key.byteLength!==32)return fail('configuration');return Buffer.from(key);}
export function newGoogleMailState(){return randomBytes(32).toString('base64url');}
export function hashGoogleMailState(state:string){if(!/^[A-Za-z0-9_-]{43}$/.test(state))return fail('callback');return createHash('sha256').update(state).digest('hex');}
export function sameGoogleMailState(first:string,second:string){return /^[A-Za-z0-9_-]{43}$/.test(first)&&/^[A-Za-z0-9_-]{43}$/.test(second)&&timingSafeEqual(Buffer.from(first),Buffer.from(second));}
// The public state cannot reveal its verifier; only this server's secret can derive it.
export function googleMailCodeVerifier(app:GoogleMailApp,key:Uint8Array,state:string){hashGoogleMailState(state);return createHmac('sha256',secretKey(key)).update(JSON.stringify(['solseal-google-mail-pkce-v1',appFingerprint(app),state])).digest('base64url');}
export function googleMailAuthorizationUrl(app:GoogleMailApp,key:Uint8Array,state:string,sender:string){
 appConfig(app);const verifier=googleMailCodeVerifier(app,key,state),url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
 const fields={client_id:app.clientId,redirect_uri:app.redirectUri,response_type:'code',scope:googleMailScopes.join(' '),access_type:'offline',prompt:'consent',include_granted_scopes:'false',state,nonce:createHash('sha256').update(verifier+':openid-nonce').digest('base64url'),login_hint:email.parse(sender),code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'};
 for(const[name,value]of Object.entries(fields))url.searchParams.set(name,value);return url.href;
}
export function parseGoogleMailCallback(params:URLSearchParams):{state:string;code:string}|{state:string;denied:true}{
 const allowed=new Set(['state','code','scope','authuser','prompt','hd','iss','error','error_description','error_uri']);
 for(const name of params.keys())if(!allowed.has(name)||params.getAll(name).length!==1)return fail('callback');
 // Validate RFC 9207 issuer when supplied; older code-flow responses can omit it.
 if(params.has('iss')&&params.get('iss')!=='https://accounts.google.com')return fail('callback');
 const state=params.get('state')??'';hashGoogleMailState(state);
 if(params.toString().length>16384)return fail('callback');
 if(params.has('error')){if(params.has('code')||! /^[a-z_]{1,80}$/.test(params.get('error')??''))return fail('callback');return{state,denied:true};}
 const code=opaque.safeParse(params.get('code'));if(!code.success||params.has('error_description')||params.has('error_uri'))return fail('callback');
 return{state,code:code.data};
}
async function readJson(response:Response):Promise<unknown>{
 if(!response.body)return fail('provider');const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const item=await reader.read();if(item.done)break;size+=item.value.length;if(size>65536){await reader.cancel();return fail('provider');}chunks.push(item.value);}}
 catch{return fail('provider');}finally{reader.releaseLock();}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return fail('provider');}
}
const Token=z.object({access_token:opaque,token_type:z.literal('Bearer'),expires_in:z.number().int().positive().max(86400),refresh_token:opaque.optional(),scope:z.string().max(4096).optional(),refresh_token_expires_in:z.number().int().positive().max(315360000).optional()});
function validScopes(scope:string|undefined,required:boolean){
 if(scope===undefined)return !required;
 const scopes=new Set(scope.split(/\s+/).filter(Boolean)),allowed=new Set([...googleMailScopes,'https://www.googleapis.com/auth/userinfo.email']);
 return scopes.has('https://www.googleapis.com/auth/gmail.send')&&scopes.has('openid')&&(scopes.has('email')||scopes.has('https://www.googleapis.com/auth/userinfo.email'))&&[...scopes].every(value=>allowed.has(value));
}
async function tokenRequest(app:GoogleMailApp,fields:Record<string,string>,transport:typeof fetch){
 appConfig(app);let response:Response;
 try{response=await transport('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({...fields,client_id:app.clientId,client_secret:app.clientSecret}),headers:{'content-type':'application/x-www-form-urlencoded'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});}catch{return fail('provider');}
 if(response.status!==200){await response.body?.cancel();return fail('provider');}
 const parsed=Token.safeParse(await readJson(response));if(!parsed.success)return fail('proof');return parsed.data;
}
export async function exchangeGoogleMailCode(app:GoogleMailApp,key:Uint8Array,state:string,code:string,expectedSender:string,transport:typeof fetch=fetch){
 const sender=email.parse(expectedSender),token=await tokenRequest(app,{code:opaque.parse(code),code_verifier:googleMailCodeVerifier(app,key,state),grant_type:'authorization_code',redirect_uri:app.redirectUri},transport);
 if(!token.refresh_token||!validScopes(token.scope,true))return fail('proof');
 let response:Response;try{response=await transport('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:`Bearer ${token.access_token}`},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});}catch{return fail('provider');}
 if(response.status!==200){await response.body?.cancel();return fail('provider');}
 const identity=z.object({sub:subject,email,email_verified:z.literal(true)}).safeParse(await readJson(response));
 if(!identity.success||identity.data.email!==sender)return fail('proof');
 return{sender,subject:identity.data.sub,refreshToken:token.refresh_token,refreshExpiresIn:token.refresh_token_expires_in??null};
}
export async function refreshGoogleMailAccess(app:GoogleMailApp,refreshToken:string,transport:typeof fetch=fetch){
 const token=await tokenRequest(app,{grant_type:'refresh_token',refresh_token:opaque.parse(refreshToken)},transport);
 if(!validScopes(token.scope,false))return fail('proof');
 return{accessToken:token.access_token,expiresIn:token.expires_in,rotatedRefreshToken:token.refresh_token??null};
}
export const GoogleMailEnvelope=z.strictObject({version:z.literal(2),kind:z.literal('google_oauth'),subject,client_id_sha256:z.string().regex(/^[a-f0-9]{64}$/),iv:z.string().regex(/^[A-Za-z0-9_-]{16}$/),tag:z.string().regex(/^[A-Za-z0-9_-]{22}$/),ciphertext:z.string().regex(/^[A-Za-z0-9_-]{2,8192}$/)});
const aad=(app:GoogleMailApp,sender:string,sub:string)=>Buffer.from(JSON.stringify(['solseal-google-mail-refresh-v1',appFingerprint(app),app.redirectUri,email.parse(sender),subject.parse(sub)]));
export function sealGoogleMailRefreshToken(app:GoogleMailApp,key:Uint8Array,sender:string,sub:string,refreshToken:string){
 opaque.parse(refreshToken);const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',secretKey(key),iv);cipher.setAAD(aad(app,sender,sub));
 const ciphertext=Buffer.concat([cipher.update(refreshToken,'utf8'),cipher.final()]);return{version:2 as const,kind:'google_oauth' as const,subject:subject.parse(sub),client_id_sha256:appFingerprint(app),iv:iv.toString('base64url'),tag:cipher.getAuthTag().toString('base64url'),ciphertext:ciphertext.toString('base64url')};
}
export function openGoogleMailRefreshToken(app:GoogleMailApp,key:Uint8Array,sender:string,envelope:unknown){
 try{const v=GoogleMailEnvelope.parse(envelope);if(v.client_id_sha256!==appFingerprint(app))return fail('credential');
  const decipher=createDecipheriv('aes-256-gcm',secretKey(key),Buffer.from(v.iv,'base64url'));decipher.setAAD(aad(app,sender,v.subject));decipher.setAuthTag(Buffer.from(v.tag,'base64url'));
  return opaque.parse(Buffer.concat([decipher.update(Buffer.from(v.ciphertext,'base64url')),decipher.final()]).toString('utf8'));
 }catch{return fail('credential');}
}
const Message=z.strictObject({sender:email,recipient:email,subject:z.string().min(1).max(500).regex(/^[^\x00-\x1f\x7f]+$/),text:z.string().min(1).max(32768),html:z.string().min(1).max(65536),messageId:z.string().regex(/^<solseal-(invitation|quote)-[a-f0-9-]{36}@solsealos\.com>$/i)});
async function sendGoogleMessage(input:unknown,accessToken:string,kind:'invitation'|'quote',transport:typeof fetch):Promise<{state:'sent';messageId:string}|{state:'failed'|'unconfirmed'}>{
 const parsed=Message.safeParse(input),token=opaque.safeParse(accessToken);if(!parsed.success||!token.success||!parsed.data.messageId.startsWith(`<solseal-${kind}-`))return{state:'failed'};
 let raw:string;try{const v=parsed.data;raw=(await new MailComposer({from:{name:'SolSeal',address:v.sender},to:v.recipient,subject:v.subject,text:v.text,html:v.html,messageId:v.messageId,disableFileAccess:true,disableUrlAccess:true}).compile().build()).toString('base64url');}catch{return{state:'failed'};}
 let response:Response;
 try{response=await transport('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',headers:{Authorization:`Bearer ${token.data}`,'content-type':'application/json'},body:JSON.stringify({raw}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});}catch{return{state:'unconfirmed'};}
 if(response.status!==200){await response.body?.cancel();return{state:response.status>=400&&response.status<500&&response.status!==408?'failed':'unconfirmed'};}
 try{const result=z.object({id:z.string().regex(/^[a-f0-9]{1,64}$/i)}).safeParse(await readJson(response));return result.success?{state:'sent',messageId:`gmail:${result.data.id}`}:{state:'unconfirmed'};}catch{return{state:'unconfirmed'};}
}

export async function sendGoogleInvitation(input:unknown,accessToken:string,transport:typeof fetch=fetch){return sendGoogleMessage(input,accessToken,'invitation',transport);}
export async function sendGoogleQuote(input:unknown,accessToken:string,transport:typeof fetch=fetch){return sendGoogleMessage(input,accessToken,'quote',transport);}
