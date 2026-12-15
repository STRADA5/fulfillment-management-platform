"use client";
import Link from 'next/link';
import {useEffect,useState} from 'react';
import {MessageNotificationSummary,messageBoardHref} from '@/lib/fulfillment-messages/notifications';
import {markMessagesRead} from '@/app/(fulfillment)/fulfillment/messages/read-actions';
export function MessageAlerts(){
 const [total,setTotal]=useState<number|null>(null),[failed,setFailed]=useState(false),[href,setHref]=useState('/fulfillment/messages');
 useEffect(()=>{let alive=true,busy=false;const controller=new AbortController();
  async function refresh(){if(busy||document.hidden)return;busy=true;try{const r=await fetch('/api/fulfillment/message-notifications',{cache:'no-store',credentials:'same-origin',signal:controller.signal});if(!r.ok)throw Error();const p=MessageNotificationSummary.safeParse(await r.json());if(!p.success)throw Error();if(alive){setTotal(p.data.total);setHref(p.data.boards[0]?messageBoardHref(p.data.boards[0].tenant_id,p.data.boards[0].relationship_id):'/fulfillment/messages');setFailed(false);}}catch{if(alive)setFailed(true);}finally{busy=false;}}
  void refresh();const timer=setInterval(refresh,30000);window.addEventListener('solseal-messages-read',refresh);document.addEventListener('visibilitychange',refresh);return()=>{alive=false;controller.abort();clearInterval(timer);window.removeEventListener('solseal-messages-read',refresh);document.removeEventListener('visibilitychange',refresh);};
 },[]);
 return <Link href={href} aria-label={failed?'Message notifications unavailable':total?`Message notifications, ${total} unread`:'Message notifications'} className="inline-flex min-h-11 max-w-full items-center rounded-lg border border-slate-600 px-3 text-sm text-cyan-200" aria-live="polite">{failed?'Messages · alerts unavailable':total?`Messages (${total>99?'99+':total} unread)`:'Messages'}</Link>;
}
export function MarkVisibleMessagesRead({tenant,relationship,message}:{tenant:string;relationship:string|null;message:string}){
 useEffect(()=>{let active=true,started=false;const seen=()=>{if(document.hidden||started)return;started=true;void markMessagesRead({tenant,relationship,message}).then(ok=>{if(active&&ok)window.dispatchEvent(new Event('solseal-messages-read'));});};seen();document.addEventListener('visibilitychange',seen);return()=>{active=false;document.removeEventListener('visibilitychange',seen);};},[tenant,relationship,message]);return null;
}
