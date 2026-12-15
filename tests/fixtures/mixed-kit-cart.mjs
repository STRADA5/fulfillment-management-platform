import {mixedKitOrderFixture} from './mixed-kit-order.mjs';
import {mixedKitId as id} from './mixed-kit-minimum.mjs';
import {loadProduction} from '../helpers/load-production.mjs';
export function mixedKitCartFixture(){
 const f=mixedKitOrderFixture();
 const page={account_id:f.identity.account_id,actor_user_id:f.identity.actor_user_id,read_only:true,order_ready:false,after:null,
  status:'mixed_cart_context',package_scope:'reviewed_mixed_kits_only',portal:{slug:f.review.input.portal,name:'Synthetic portal'},
  account:{id:f.identity.account_id,name:'Synthetic buyer',currency:'USD',shipping_cents:0,tax_basis_points:0},record:f.review.policy_context.record,
  catalog:f.review.items.map(it=>({id:it.catalog_id,variant_id:it.variant_id,batch_id:it.batch_id,product_id:it.product_id,units_per_pack:it.units_per_pack,
   pack_price_event_id:it.pack_price_event_id,catalog_version:it.catalog_version,product_name:it.product_name,variant_name:it.variant_name,sku:it.sku,
   unit_price_cents:it.unit_price_cents,minimum_quantity:1,quantity_increment:1,maximum_quantity:it.maximum_quantity,quantity_available:30,image_url:null})),next_cursor:null};
 return {...f,page,draft:{pages:[page],selection:f.review.items.map(it=>({catalog_id:it.catalog_id,quantity:it.quantity})),notes:''}};
}
// Shape-only browser display evidence, not real source data or a stock/import
// fixture. Selected terms stay complete, including long public specifications.
export function largeMixedKitCartFixture(){
 const f=mixedKitCartFixture(),text='SYNTHETIC public package specification '.padEnd(4000,'x');
 for(const [n,item] of f.page.catalog.entries()){
  item.id=id(10000+n*200);item.customer_specification={text,publication_event_id:id(9000+n)};
  f.review.items[n].catalog_id=item.id;f.review.items[n].customer_specification=structuredClone(item.customer_specification);
 }
 const offerings=[...f.page.catalog,...Array.from({length:400},(_,n)=>({...structuredClone(f.page.catalog[0]),id:id(10001+n),variant_id:id(20000+n),batch_id:id(30000+n)}))]
  .filter((it,n,all)=>all.findIndex(other=>other.id===it.id)===n).sort((a,b)=>a.id.localeCompare(b.id));
 const pages=[];for(let offset=0;offset<offerings.length;offset+=10){const catalog=offerings.slice(offset,offset+10);
  pages.push({...structuredClone(f.page),after:offset?offerings[offset-1].id:null,catalog,next_cursor:offset+10<offerings.length?catalog.at(-1).id:null});
 }
 return {...f,draft:{pages,selection:f.page.catalog.map((it,n)=>({catalog_id:it.id,quantity:f.review.items[n].quantity})),notes:''}};
}
// Valid shape-only reviewed50-line evidence. Full original metadata can exceed
// the save cap even while selected-only fresh review transport still fits.
export function upperSelectedMixedKitFixture(specificationLength=4000){
 const f=mixedKitCartFixture(),base=f.review.items[0],registered=f.review.policy_context.current_context.catalog[0];
 const items=Array.from({length:50},(_,n)=>({...structuredClone(base),variant_id:id(1000+n),batch_id:id(2000+n),product_id:id(3000+n),pack_price_event_id:id(4000+n),catalog_id:id(5000+n),quantity:1,
  customer_specification:{text:'x'.repeat(specificationLength),publication_event_id:id(6000+n)}}));
 const lines=items.map(({variant_id,batch_id,quantity})=>({variant_id,batch_id,quantity})),current=f.review.policy_context.current_context;
 current.lines=lines;current.catalog=items.map(it=>({...structuredClone(registered),variant_id:it.variant_id,batch_id:it.batch_id,product_id:it.product_id,pack_price_event_id:it.pack_price_event_id,units_per_pack:it.units_per_pack}));
 f.review.items=items;f.review.input={...f.review.input,lines,expected_total:5000};f.review.totals={subtotal_cents:5000,shipping_cents:0,tax_cents:0,total_cents:5000};
 f.review.policy_context.evaluation=loadProduction('lib/customer-portal/mixed-kit-policy-binding.ts').evaluateBoundMixedKitPolicy(f.review.policy_context.record,current);
 const catalog=items.map(({catalog_id,quantity,...it})=>({id:catalog_id,variant_id:it.variant_id,batch_id:it.batch_id,product_id:it.product_id,units_per_pack:it.units_per_pack,pack_price_event_id:it.pack_price_event_id,
  catalog_version:it.catalog_version,product_name:it.product_name,variant_name:it.variant_name,sku:it.sku,unit_price_cents:it.unit_price_cents,minimum_quantity:1,quantity_increment:1,maximum_quantity:it.maximum_quantity,quantity_available:30,image_url:null,customer_specification:it.customer_specification}));
 const pages=[];for(let n=0;n<catalog.length;n+=10){const group=catalog.slice(n,n+10);pages.push({...structuredClone(f.page),after:n?catalog[n-1].id:null,catalog:group,next_cursor:n+10<catalog.length?group.at(-1).id:null});}
 f.page=pages[0];f.draft={pages,selection:items.map(it=>({catalog_id:it.catalog_id,quantity:1})),notes:''};
 f.read.request.base_intent.payload=f.review.input;f.read.request.base_intent.labels=items.map(({variant_id,batch_id,quantity,product_name,variant_name,sku,customer_specification})=>({variant_id,batch_id,quantity,product_name,variant_name,sku,customer_specification}));
 return f;
}
// Deliberately no repeated text: neither the legacy nor dictionary transport
// can fit. Complete selected evidence stays coherent; no source text is cut.
export function unrepresentableMixedKitFixture(){
 const f=upperSelectedMixedKitFixture();
 for(const [n,it]of f.review.items.entries()){
  const text=`SYNTHETIC distinct public text ${n}`.padEnd(4000,'x');it.customer_specification.text=text;
  for(const page of f.draft.pages){const item=page.catalog.find(v=>v.id===it.catalog_id);if(item)item.customer_specification.text=text;}
 }
 return f;
}

