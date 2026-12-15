// Explicit UI-only protocol. It never calls a provider, reserves stock or proves
// payment. Native SQL and signed-webhook checks supply those separate proofs.
export function backorderRuntime(actor){
 const id=n=>`facb0000-0000-4000-8000-${String(n).padStart(12,'0')}`;
 const account='00000000-0000-4000-8000-000000000010',owner='00000000-0000-4000-8000-000000000001';
 const line={variant_id:id(1),product_id:id(2),name:'Fictional backorder product',sku:'EXAMPLE-K6',size:6,quantity:1,unit_price_cents:1000,maximum_quantity:25};
 const records=new Map();let lost=false;
 const review=selection=>({account_id:account,selection,lines:[{...line,quantity:selection[id(1)]}],currency:'USD',subtotal_cents:selection[id(1)]*1000,shipping_cents:500,tax_cents:0,total_cents:selection[id(1)]*1000+500,payment_terms:'full_payment_upfront',fulfillment:'backordered',stock_reserved:false,delivery_date:null,shipping_address:{name:'Fictional customer',line1:'1 Example Way',line2:null,city:'Reno',region:'NV',postal_code:'89501',country:'US'}});
 return (name,p,reply)=>{
  if(name==='supplier_backorder_checkout'){
   if(p.p_account!==account)return reply({code:'42501'},403);
   const result={account_id:account,actor_id:actor,payment_ready:true,offers:[{...line,availability:'backordered'}],orders:[],review:null,document:null};
   if(p.p_operation==='review'){if(p.p_payload?.[id(1)]<1)return reply({code:'22023'},400);result.review=review(p.p_payload);}
   if(p.p_operation==='confirm'){
    if(!records.has(p.p_request))records.set(p.p_request,{request_id:p.p_request,order_id:id(3),order_number:'BO-FICTIONAL-1',review:p.p_payload,payment_status:'pending',status:'awaiting_payment',payment_provider:id(4),payment_started:false});
    if(!lost){lost=true;return reply({code:'synthetic_lost_response'},503);}
   }
   if(p.p_operation==='read'||p.p_operation==='confirm')result.document=records.get(p.p_request)??null;
   // Separately seeded sample for rendering the paid/awaiting-stock wording;
   // no payment operation can reach or change this fixture.
   if(p.p_request===id(90))result.document={request_id:id(90),order_id:id(91),order_number:'BO-FICTIONAL-PAID',review:review({[id(1)]:1}),payment_status:'paid',status:'paid_awaiting_stock',payment_provider:id(4),payment_started:true};
   return reply(result);
  }
  if(name==='read_supplier_backorders')return p.p_owner===owner?reply({owner_id:owner,orders:[{order_id:id(3),order_number:'BO-FICTIONAL-1',account_name:'Fictional buyer',payment_status:'paid',total_cents:1500,allocated:false,lines:[{id:id(5),product_name:line.name,sku:line.sku,quantity:1,batches:[]}]}]}):reply({code:'42501'},403);
 };
}

