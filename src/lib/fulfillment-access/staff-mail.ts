import 'server-only';
import {createCipheriv,createDecipheriv,hkdfSync,randomBytes} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import nodemailer from 'nodemailer';
import {z} from 'zod';
import {requireSupabasePublicConfig} from '@/lib/supabase/env';
import {applicationOrigin} from '@/lib/auth/origin';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {staffInvitationJoinPath} from './staff-invitation-links';
import {clientOwnerInvitationPath} from './client-onboarding';
import {GoogleMailEnvelope,openGoogleMailRefreshToken,refreshGoogleMailAccess,sealGoogleMailRefreshToken,sendGoogleInvitation} from './google-mail-core';
import {googleMailConfiguration} from './google-mail-configuration';
import {StaffMailEnvelope,StaffMailInput,StaffMailSummary,type MailSummary} from './staff-mail-contracts';

function serviceConfiguration(){
 const {url}=requireSupabasePublicConfig(),secret=process.env.SUPABASE_SECRET_KEY;
 let serviceKey=false;
 if(secret&&secret.length>=24&&secret.length<=4096){
  serviceKey=secret.startsWith('sb_secret_');
  // Classify a legacy server API key, not a user's authorization claims. The
  // Supabase gateway still validates the key before any worker RPC can run.
  if(!serviceKey)try{const parts=secret.split('.'),claims=JSON.parse(Buffer.from(parts[1]??'','base64url').toString());serviceKey=parts.length===3&&claims.role==='service_role'&&(!claims.ref||new URL(url).hostname===claims.ref+'.supabase.co');}catch{}
 }
 if(!secret||!serviceKey)throw Error('Mail service is unavailable.');
 return{url,secret};
}
export function staffMailServiceAvailable(){try{serviceConfiguration();return true;}catch{return false;}}
export function staffMailService(){const {url,secret}=serviceConfiguration();return createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});}
function key(){const {url,secret}=serviceConfiguration();return Buffer.from(hkdfSync('sha256',Buffer.from(secret),Buffer.from(url),Buffer.from('solseal-staff-mail-aes-v1'),32));}
export function googleMailSecretKey(){const {url,secret}=serviceConfiguration();return Buffer.from(hkdfSync('sha256',Buffer.from(secret),Buffer.from(url),Buffer.from('solseal-google-mail-refresh-v1'),32));}
const aad=(sender:string)=>Buffer.from(JSON.stringify(['solseal-staff-mail-v1',z.email().parse(sender)]));
export function sealStaffMailPassword(sender:string,password:string){
 if(!/^[A-Za-z0-9]{16}$/.test(password))throw Error('Invalid mail credential.');const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv);cipher.setAAD(aad(sender));
 const ciphertext=Buffer.concat([cipher.update(password,'utf8'),cipher.final()]);return{version:1 as const,iv:iv.toString('base64url'),tag:cipher.getAuthTag().toString('base64url'),ciphertext:ciphertext.toString('base64url')};
}
export function openStaffMailPassword(sender:string,envelope:unknown){
 try{const v=StaffMailEnvelope.parse(envelope),decipher=createDecipheriv('aes-256-gcm',key(),Buffer.from(v.iv,'base64url'));decipher.setAAD(aad(sender));decipher.setAuthTag(Buffer.from(v.tag,'base64url'));const password=Buffer.concat([decipher.update(Buffer.from(v.ciphertext,'base64url')),decipher.final()]).toString('utf8');if(!/^[A-Za-z0-9]{16}$/.test(password))throw Error();return password;}catch{throw Error('Mail credential could not be opened.');}
}
function transport(sender:string,password:string){return nodemailer.createTransport({host:'smtp.gmail.com',port:465,secure:true,auth:{user:sender,pass:password},tls:{rejectUnauthorized:true,minVersion:'TLSv1.2'},connectionTimeout:8000,greetingTimeout:8000,socketTimeout:12000,logger:false,debug:false,disableFileAccess:true,disableUrlAccess:true});}
export async function verifyStaffMailSender(sender:string,password:string){const smtp=transport(sender,password);try{return await smtp.verify()===true;}catch{return false;}finally{smtp.close();}}
const escapeHtml=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
function message(kind:'staff'|'client_owner',invitation:string,recipient:string,company:string){
 const origin=applicationOrigin();if(new URL(origin).protocol!=='https:')throw Error('Secure mail origin required.');
 const url=new URL(kind==='client_owner'?clientOwnerInvitationPath(invitation):staffInvitationJoinPath(invitation),origin).href,name=company.replace(/[\x00-\x1f\x7f]+/g,' ').trim().slice(0,200)||'your company';
 if(kind==='client_owner'){
  const text=`Your ${name} workspace has been created on SolSeal. You are invited to sign in and accept your workspace.\n\n${url}\n\nUse ${recipient}. Choose Create my sign-in account if needed, confirm your email if prompted, then sign in and accept the workspace invitation.\n\nAccess starts only after you accept.\n\nEspañol: Tu espacio de trabajo de ${name} se ha creado en SolSeal. Abre el enlace con ${recipient}, crea tu cuenta si es necesario, confirma tu correo e inicia sesión para aceptar la invitación.`;
  return{subject:`Your ${name} workspace invitation on SolSeal`,text,html:`<p>Your <strong>${escapeHtml(name)}</strong> workspace has been created on SolSeal.</p><p>You are invited to sign in and accept your workspace.</p><p><a href="${escapeHtml(url)}">Open your workspace invitation / Abrir invitación</a></p><p>Use <strong>${escapeHtml(recipient)}</strong>. Choose <strong>Create my sign-in account</strong> if needed, confirm your email if prompted, then sign in and accept the workspace invitation.</p><p>Access starts only after you accept.</p>`};
 }
 const text=`You are invited to ${name} on SolSeal.\n\n${url}\n\nUse ${recipient}. Choose Create my sign-in account if needed, confirm your email if prompted, then sign in and choose Accept access under Staff invitations.\n\nAccess starts only after you accept the invitation.\n\nEspañol: Abre el enlace con ${recipient}. Crea tu cuenta si es necesario, confirma tu correo y luego inicia sesión. En Staff invitations, elige Accept access para ${name}.`;
 return{subject:`Your invitation to ${name} on SolSeal`,text,html:`<p>You are invited to <strong>${escapeHtml(name)}</strong> on SolSeal.</p><p><a href="${escapeHtml(url)}">Open invitation / Abrir invitación</a></p><p>Use <strong>${escapeHtml(recipient)}</strong>. Choose <strong>Create my sign-in account</strong> if needed, confirm your email if prompted, then sign in and choose <strong>Accept access</strong> under <strong>Staff invitations</strong>.</p><p>Español: Crea tu cuenta si es necesario, confirma tu correo y luego inicia sesión. En <strong>Staff invitations</strong>, elige <strong>Accept access</strong> para ${escapeHtml(name)}.</p><p>Access starts only after you accept the invitation.</p>`};
}
const acquiredBase={attempt_id:z.uuid(),invitation_id:z.uuid(),sender:z.email(),recipient:z.email(),company:z.string().max(500)};
const acquired=z.union([z.strictObject({...acquiredBase,credential:StaffMailEnvelope}),z.strictObject({...acquiredBase,credential:GoogleMailEnvelope,connection_version:z.number().int().positive()})]);
function definitelyNotAccepted(error:unknown){const e=error as {code?:string;command?:string};return e?.code==='EAUTH'||['CONN','AUTH','AUTH LOGIN','AUTH PLAIN','RCPT TO'].includes(e?.command??'');}
export async function deliverStaffInvitation(input:unknown):Promise<MailSummary>{return deliverStoredInvitation('staff',input);}
export async function deliverClientOwnerInvitation(input:unknown):Promise<MailSummary>{return deliverStoredInvitation('client_owner',input);}
async function deliverStoredInvitation(kind:'staff'|'client_owner',input:unknown):Promise<MailSummary>{
 const parsed=StaffMailInput.safeParse(input);if(!parsed.success)return{state:'denied'};
 let attempt:string|undefined;
 try{
  const {client}=await getFulfillmentAccessSession(),v=parsed.data;
  const begin=await client.rpc(`begin_${kind}_invitation_delivery`,{p_invitation:v.invitation,p_version:v.version,p_request:v.request,p_resend:v.resend,p_unconfirmed_ack:v.unconfirmedAck});
  if(begin.error)return{state:begin.error.code==='42501'?'denied':begin.error.code==='40001'?'changed':'unconfirmed'};
  const summary=StaffMailSummary.safeParse(begin.data);if(!summary.success)return{state:'unconfirmed'};
  if(begin.data?.can_send!==true)return summary.data;
  attempt=z.uuid().parse(begin.data.attempt_id);const service=staffMailService();
  const claim=await service.rpc(`acquire_${kind}_invitation_delivery`,{p_attempt:attempt}),details=acquired.safeParse(claim.data);
  if(claim.error||!details.success){const r=await client.rpc(`read_${kind}_invitation_delivery`,{p_invitation:v.invitation});return StaffMailSummary.safeParse(r.data).data??{state:'unconfirmed'};}
  if(details.data.attempt_id!==attempt||details.data.invitation_id!==v.invitation)return{state:'unconfirmed'};
  const d=details.data;let outcome:'sent'|'failed'|'unconfirmed'='failed',messageId:string|null=null;
  try{
   if(d.credential.version===2&&'connection_version'in d){
    const app=googleMailConfiguration(),tokenKey=googleMailSecretKey(),refreshToken=openGoogleMailRefreshToken(app,tokenKey,d.sender,d.credential);
    const access=await refreshGoogleMailAccess(app,refreshToken);
    if(access.rotatedRefreshToken&&access.rotatedRefreshToken!==refreshToken){
     const next=sealGoogleMailRefreshToken(app,tokenKey,d.sender,d.credential.subject,access.rotatedRefreshToken);
     const rotated=await service.rpc('rotate_google_mail_refresh_token',{p_version:d.connection_version,p_previous:d.credential,p_credential:next});
     if(rotated.error||!z.strictObject({rotated:z.literal(true),version:z.literal(d.connection_version)}).safeParse(rotated.data).success)throw Error('Google mail connection changed.');
    }
    const sent=await sendGoogleInvitation({sender:d.sender,recipient:d.recipient,messageId:`<solseal-invitation-${attempt}@solsealos.com>`,...message(kind,d.invitation_id,d.recipient,d.company)},access.accessToken);
    outcome=sent.state;if(sent.state==='sent')messageId=sent.messageId;
   }else{
   const password=openStaffMailPassword(d.sender,d.credential),smtp=transport(d.sender,password);
   try{const info=await smtp.sendMail({from:{name:'SolSeal',address:d.sender},to:d.recipient,messageId:`<solseal-invitation-${attempt}@solsealos.com>`,...message(kind,d.invitation_id,d.recipient,d.company)});
    const accepted=info.accepted?.some((a:string|{address:string})=>(typeof a==='string'?a:a.address).toLowerCase()===d.recipient.toLowerCase());
    if(accepted&&!info.rejected?.length&&/^250\b/.test(info.response??'')&&typeof info.messageId==='string'&&info.messageId.length<=512&&!/[\r\n]/.test(info.messageId)){outcome='sent';messageId=info.messageId;}else outcome='unconfirmed';
   }catch(error){outcome=definitelyNotAccepted(error)?'failed':'unconfirmed';}finally{smtp.close();}
   }
  }catch{outcome='failed';}
  const finished=await service.rpc(`finish_${kind}_invitation_delivery`,{p_attempt:attempt,p_state:outcome,p_message_id:messageId}),receipt=StaffMailSummary.safeParse(finished.data);
  if(finished.error||!receipt.success||receipt.data.attempt_id!==attempt||receipt.data.state!==outcome)return{state:'unconfirmed',attempt_id:attempt};return receipt.data;
 }catch{return{state:'unconfirmed',...(attempt?{attempt_id:attempt}:{})};}
}
