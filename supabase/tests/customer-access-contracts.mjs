import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadProduction} from '../../tests/helpers/load-production.mjs';

export async function runCustomerAccessContracts(adapter,here){
  await adapter.exec(readFileSync(join(here,'customer-ordering.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
  // The reused regression deliberately finishes with this fictional business
  // suspended. Restore only this clone's positive-case prerequisite.
  await adapter.exec("update public.tenants set status='active' where id='cb200000-0000-4000-8000-000000000001';");
  const buyer='cb100000-0000-4000-8000-000000000002',outsider='cb100000-0000-4000-8000-000000000003',unverified='cb100000-0000-4000-8000-000000000004';
  const identity=actor=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
  const quote=value=>`'${String(value).replaceAll("'","''")}'`;
  const parse=text=>JSON.parse(text.split('\n').find(line=>line.startsWith('{')));
  let checks=0;const eq=(...args)=>{assert.equal(...args);checks++;},ok=(...args)=>{assert.ok(...args);checks++;};
  const {parseCustomerAccessResult}=loadProduction('lib/customer-portal/access-input.ts');
  const state=async()=>(await adapter.exec(`select jsonb_build_array((select count(*) from public.bulk_buyer_accounts),(select count(*) from public.bulk_buyer_members),
    (select count(*) from public.tenant_members),(select count(*) from public.bulk_warehouse_members),(select count(*) from public.orders),
    (select count(*) from public.order_inventory_reservations),(select count(*) from public.payment_transactions),
    (select sum(quantity_available) from public.batches),(select sum(quantity_on_hand) from public.fulfillment_stock_balances));`)).trim();
  const before=await state(),approved=parse(await adapter.exec(identity(buyer)+`select public.request_bulk_buyer_access('customer-test','Existing Buyer');`));
  eq(parseCustomerAccessResult(approved)?.status,'approved');eq(await state(),before);
  const pending=parse(await adapter.exec(identity(outsider)+`select public.request_bulk_buyer_access('customer-test','New Fictional Buyer');`));
  eq(parseCustomerAccessResult(pending)?.status,'pending');eq(await state(),before);
  const saved=parse(await adapter.exec(`select jsonb_build_object('id',id,'actor',user_id,'status',status) from public.bulk_buyer_access_requests where user_id='${outsider}';`));
  eq(saved.id,pending.request_id);eq(saved.actor,outsider);eq(saved.status,'pending');
  const visible=parse(await adapter.exec(identity(outsider)+`select public.read_bulk_buyer_portal('customer-test');`));eq(visible.status,'pending');eq(visible.catalog,undefined);eq(visible.account,undefined);

  async function action(actor,duplicate=false){
    let calls=0;
    const client={rpc:async(name,args)=>{
      calls++;eq(name,'request_bulk_buyer_access');eq(Object.keys(args).sort().join(','),'p_name,p_portal_slug');
      try{return{data:parse(await adapter.exec(identity(actor)+`select public.request_bulk_buyer_access(${quote(args.p_portal_slug)},${quote(args.p_name)});`)),error:null};}
      catch(error){return{data:null,error:{code:error.code??'42501'}};}
    }};
    const {requestCustomerAccessAction}=loadProduction('app/order/actions.ts',{'@/lib/customer-portal/data':{getCustomerPortalSession:async portalCode=>{eq(portalCode,'customer-test');return{client,user:{id:actor}};}},'next/navigation':{redirect:path=>{throw Error('redirect:'+path);}}});
    const form=new FormData();form.set('portal','customer-test');form.set('name','Native fictional request');if(duplicate)form.append('portal','other');
    try{await requestCustomerAccessAction(form);assert.fail('Expected redirect');}catch(error){assert.match(error.message,/^redirect:/);checks++;return{url:new URL(error.message.slice(9),'https://synthetic.invalid'),calls};}
  }
  const existing=await action(buyer);eq(existing.url.searchParams.get('notice'),'access-observed');eq(existing.calls,1);eq(await state(),before);
  const requested=await action(outsider);eq(requested.url.searchParams.get('notice'),'requested');eq(requested.calls,1);eq(await state(),before);
  eq((await adapter.exec(`select count(*) from public.bulk_buyer_access_requests where user_id='${outsider}';`)).trim(),'1');
  const denied=await action(unverified);eq(denied.url.searchParams.get('error'),'access-unverified');eq(denied.url.searchParams.has('notice'),false);eq(await state(),before);
  const invalid=await action(outsider,true);eq(invalid.calls,0);eq(invalid.url.searchParams.get('error'),'invalid-request');eq(await state(),before);
  ok((await adapter.exec(`select count(*) from public.bulk_buyer_audit where actor_id='${outsider}' and action='access_requested';`)).trim()!=='0');
  console.log(`Native customer access: ${checks} receipt-shape, actor-bound pending/no-grant, existing-membership observation, unverified-email denial and actual action bridge assertions passed.`);
  return checks;
}
