import {z} from 'zod';
export function staffInvitationJoinPath(id:string){return `/join/staff?invitation=${z.uuid().parse(id)}`;}
export function staffInvitationEmailDraft({invitation,email,company,origin}:{invitation:string;email:string;company:string;origin:string}){
 const to=z.email().max(254).parse(email),base=new URL(origin);if(base.protocol!=='https:'||base.username||base.password)throw Error('Secure origin required.');
 const name=company.replace(/[\r\n\x00-\x1f\x7f]+/g,' ').trim().slice(0,200)||'your company';
 const url=new URL(staffInvitationJoinPath(invitation),base.origin);
 const params=new URLSearchParams({view:'cm',fs:'1',to,su:`Your invitation to ${name} on SolSeal`,body:`You have been invited to ${name} on SolSeal.\n\nOpen your invitation:\n${url.href}\n\nUse ${to}. If you do not have a sign-in account yet, choose Create my sign-in account, confirm your email, then sign in and accept the invitation under Staff invitations.\n\nYour access starts only after you accept the invitation.\n\nSolSeal`});
 return `https://mail.google.com/mail/?${params.toString()}`;
}
