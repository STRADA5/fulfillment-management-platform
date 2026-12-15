// Browser protocol fixture only. Actual SQL permissions/counts use disposable PostgreSQL.
export function clientPurchasingRuntime(tenant){
 const id=n=>`fac80000-0000-4000-8000-${String(n).padStart(12,'0')}`;
 const line={id:id(1),link_id:id(2),supplier_id:id(3),supplier_name:'Fictional supplier',order_id:id(4),order_number:'PURCHASE-SYNTHETIC-1',order_status:'shipped',payment_status:'paid',product_name:'Fictional product',sku:'SOURCE-K10',source_variant_id:id(5),source_batch_id:id(6),units_per_pack:10,package_count:2,received_packages:0,receiving_version:0,supplier_lot_number:'SUPPLIER-LOT-A',manufactured_at:'2025-01-01',expires_at:'2099-01-01',shipped:true,tracking_number:'FICTIONAL-TRACK',mappings:[]};
 const requests=new Map();let lost=false;
 return(name,p,reply)=>{
  if(name==='read_client_supplier_setup')return reply({code:'42501'},403);
  if(name==='read_client_purchase_workspace'||name==='read_client_purchase_workspace_v2')return p.p_client===tenant?reply({client_id:tenant,suppliers:[{id:id(2),supplier_id:id(3),supplier_name:'Fictional supplier',account_id:id(10),account_name:'Approved fictional buyer',status:'active',version:2,portal_slug:'fictional-supplier',currency:'USD',shipping_cents:0,tax_basis_points:0}],incoming:p.p_order&&p.p_order!==line.order_id?[]:[line],has_more:false}):reply({code:'42501'},403);
  if(name==='read_fulfillment_receiving_setup'&&p.p_owner===tenant)return reply({owner_tenant_id:tenant,page:p.p_page,page_size:50,total:1,packs:[{variant_id:id(7),product_id:id(8),product_name:'Your fictional product',sku:'TARGET-K10',units_per_pack:10}],sources:[{location_id:id(9),custodian_provider_id:null,name:'Fictional receiving location',code:'TEST-RECEIVING'}]});
  if(name==='map_client_supplier_sku'){
   if(p.p_client!==tenant||p.p_link!==id(2)||p.p_source!==id(5)||p.p_destination!==id(7)||p.p_reviewed!==true)return reply({code:'42501'},403);
   line.mappings=[{id:id(11),destination_variant_id:id(7),product_name:'Your fictional product',sku:'TARGET-K10',units_per_pack:10}];return reply({id:id(11),client_id:tenant});
  }
  if(name==='receive_client_purchase_packages'){
   const previous=requests.get(p.p_request);if(previous)return reply(previous);
   if(p.p_client!==tenant||p.p_line!==id(1)||p.p_mapping!==id(11)||p.p_location!==id(9)||!p.p_labels_checked)return reply({code:'42501'},403);
   if(p.p_expected_version!==line.receiving_version||p.p_total_received<=line.received_packages||p.p_total_received>2)return reply({code:'40001'},409);
   const delta=p.p_total_received-line.received_packages;line.received_packages=p.p_total_received;line.receiving_version++;
   const result={client_id:tenant,source_line_id:id(1),receipt_id:id(20+line.receiving_version),batch_id:id(30+line.receiving_version),package_count:delta,total_received:line.received_packages,version:line.receiving_version,status:'received_into_quarantine',source_stock_changed:false};requests.set(p.p_request,result);
   if(!lost){lost=true;return reply(null);}return reply(result);
  }
 };
}

