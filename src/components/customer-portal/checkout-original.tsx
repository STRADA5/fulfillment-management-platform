'use client';
import {useRef} from 'react';
import {useRouter} from 'next/navigation';
import {checkedCheckoutOriginal,checkoutOriginalMayAdvance,type CheckoutOriginalScope,type KnownCheckoutOriginal} from '@/lib/customer-portal/checkout-original-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
import {CustomerOrderRequest} from './order-request';
import {MixedKitOrderRequest} from './mixed-kit-request';
export function CheckoutOriginalRequest({scope,incoming,unavailable=false}:{scope:CheckoutOriginalScope;incoming:unknown;unavailable?:boolean}){
 const boundary=useRef({...scope}),last=useRef<KnownCheckoutOriginal|null>(null),router=useRouter();
 if(!equalEvidence(scope,boundary.current))return <p role="alert" className="mt-8 rounded-xl border border-amber-500 p-5 text-amber-100">Account or sign-in changed. Return to the exact original request; no order controls are available here.</p>;
 const candidate=checkedCheckoutOriginal(incoming,boundary.current);
 const accepted=!!candidate&&candidate.kind!=='unknown'&&(!last.current||checkoutOriginalMayAdvance(last.current,candidate));
 if(accepted)last.current=candidate;
 const original=last.current,held=unavailable||!accepted;
 if(original)return original.kind==='standard'?
  <CustomerOrderRequest actorId={scope.actor_user_id} accountId={scope.account_id} requestId={scope.request_id} incoming={accepted&&candidate?.kind==='standard'?candidate.document.intent:null} unavailable={held}/>:
  <MixedKitOrderRequest scope={scope} document={accepted&&candidate?.kind==='mixed'?candidate.document:null} unavailable={held}/>;
 return <section aria-label="Unverified original checkout request" className="mt-8 grid min-w-0 gap-3 rounded-xl border border-amber-600 bg-slate-900 p-5">
  <p role="alert" className="text-amber-100">{unavailable||!candidate?'Original checkout request is unavailable. Keep its reference and try this read again.':'No matching registered request is visible. It may still be in flight or predate registration. This is not proof of failure or permission to replace an unknown order.'}</p>
  <p className="break-all text-xs text-slate-300">Account {scope.account_id}<br/>Original request {scope.request_id}</p>
  <a className="min-h-12 py-3 text-cyan-200 underline" href={`/order/requests?account=${scope.account_id}`}>Your saved checkout requests</a>
  <button type="button" className="min-h-12 rounded border border-slate-600 px-4 py-3 text-cyan-100" onClick={()=>router.refresh()}>Refresh original request</button>
 </section>;
}
