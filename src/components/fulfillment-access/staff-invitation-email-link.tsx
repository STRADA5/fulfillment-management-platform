import {applicationOrigin} from '@/lib/auth/origin';
import {staffInvitationEmailDraft} from '@/lib/fulfillment-access/staff-invitation-links';
export function StaffInvitationEmailLink({invitation,email,company,deliveryStatus}:{invitation:string;email:string;company:string;deliveryStatus?:string|null}){
 let href:string;try{href=staffInvitationEmailDraft({invitation,email,company,origin:applicationOrigin()});}catch{return <p className="mt-3 text-sm text-amber-200">Invitation email link is unavailable. Contact your administrator.</p>;}
 return <div className="mt-3 rounded-lg border border-slate-600 p-3"><a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-lg bg-cyan-300 px-4 py-3 text-sm font-semibold text-slate-950">{['sent','delivered','opened','clicked'].includes(deliveryStatus??'')?'Email invitation again':'Email invitation'}</a><p className="mt-2 text-xs text-slate-300">Opens a prepared Gmail message. Choose the sending account and press Send in Gmail. This button does not mark an email as sent.</p></div>;
}
