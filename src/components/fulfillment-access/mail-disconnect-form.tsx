'use client';
import {useRef,useState} from 'react';
import {disconnectStaffMail} from '@/app/(fulfillment)/fulfillment/access/email/actions';
export function MailDisconnectForm({version}:{version:number}){
 const [pending,setPending]=useState(false),[message,setMessage]=useState(''),busy=useRef(false);
 return <form className="mt-6 grid gap-3 border-t border-slate-600 pt-5" onSubmit={async e=>{e.preventDefault();if(busy.current)return;const data=new FormData(e.currentTarget);busy.current=true;setPending(true);try{const r=await disconnectStaffMail({version,request:crypto.randomUUID(),confirmed:data.get('confirmed')==='yes'});setMessage(r.status==='saved'?'Sender disconnected. Refresh to see the updated connection.':'Could not confirm disconnection. Refresh to check the current sender.');}catch{setMessage('Could not confirm disconnection. Refresh to check the current sender.');}finally{busy.current=false;setPending(false);}}}>
 <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name="confirmed" value="yes" required disabled={pending} className="mt-1"/>Disconnect the automatic invitation sender. Existing invitations remain saved.</label><button className="min-h-11 justify-self-start rounded-lg border border-red-500 px-4 py-2 text-red-200" disabled={pending}>Disconnect sender</button>{message?<p role="status" className="text-sm">{message}</p>:null}
 </form>;
}
