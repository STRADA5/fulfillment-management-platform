'use server';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {InvoiceSource,OrderInvoice,type InvoiceResult} from '@/lib/fulfillment-operations/invoice-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
export async function issueOrderInvoice(previous:InvoiceResult,form:FormData):Promise<InvoiceResult>{
 const unknown=()=>({uncertain:true,error:'The save could not be confirmed. Retry this invoice or reopen this order’s invoice; do not create a replacement.'});
 const retain=(v:InvoiceResult)=>previous.uncertain&&!v.saved?{...v,uncertain:true}:v;
 const keys=['tenant','order','request','source'];if(keys.some(k=>form.getAll(k).length!==1))return retain({error:'Reopen the order’s invoice to review it.'});
 let source;try{source=InvoiceSource.parse(JSON.parse(String(form.get('source'))));}catch{return retain({error:'The saved order details could not be verified.'});}
 const tenant=String(form.get('tenant')),order=String(form.get('order')),request=String(form.get('request'));
 if(![tenant,order,request].every(v=>z.uuid().safeParse(v).success)||source.tenant_id!==tenant||source.order_id!==order)return retain({error:'Reopen the order’s invoice to review it.'});
 try{const{client}=await getFulfillmentAccessSession();const r=await client.rpc('issue_fulfillment_order_invoice',{p_tenant:tenant,p_order:order,p_expected:source,p_request:request});
  if(r.error){if(r.error.code==='42501')return retain({error:'Your current account cannot issue invoices for this company.'});if(['40001','23514'].includes(r.error.code))return retain({error:'The order or company details changed or need review. Reopen this invoice before continuing.'});if(['PGRST202','42883'].includes(r.error.code))return retain({error:'Invoice setup is not available yet.'});return unknown();}
  const p=OrderInvoice.safeParse(r.data);if(!p.success||p.data.state!=='issued'||p.data.tenant_id!==tenant||p.data.order_id!==order||!equalEvidence(p.data.source,source))return unknown();
  const follow=await client.rpc('read_fulfillment_order_invoice',{p_tenant:tenant,p_order:order});const verified=OrderInvoice.safeParse(follow.data);
  if(follow.error||!verified.success||verified.data.invoice_id!==p.data.invoice_id||!equalEvidence(verified.data.source,source))return unknown();return{saved:verified.data};
 }catch{return unknown();}
}
