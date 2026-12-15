// Fictional transport for a disposable local build. No production imports.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
export const id=n=>`fade3000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export const owner=id(1),tenant=id(2),order=id(3);
if(process.env.SOLSEAL_WAREHOUSE_PREVIEW_RUNTIME==='1'){
 const metrics={auth:0,reads:0,identityReads:0,writes:0};
 const report=()=>writeFileSync(process.env.WAREHOUSE_PREVIEW_RUNTIME_PROOF,JSON.stringify(metrics));
 globalThis.fetch=async(input,options={})=>{
  const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url),headers=new Headers(options.headers??(input instanceof Request?input.headers:undefined));
  if(url.hostname==='abcdefghijklmnopqrst.supabase.co'&&url.pathname==='/auth/v1/user'){
   const token=headers.get('authorization')?.replace(/^Bearer /,''),claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString());assert.equal(claims.sub,owner);metrics.auth++;report();
   return Response.json({id:owner,aud:'authenticated',role:'authenticated',email:'owner@example.invalid',email_confirmed_at:'2026-01-01T00:00:00Z',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'});
  }
  if(url.hostname==='abcdefghijklmnopqrst.supabase.co'&&url.pathname==='/rest/v1/rpc/read_my_fulfillment_user_code'){
   const token=headers.get('authorization')?.replace(/^Bearer /,''),claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString());assert.equal(claims.sub,owner);metrics.identityReads++;report();return Response.json('SV-000001');
  }
  if(url.hostname==='abcdefghijklmnopqrst.supabase.co'&&url.pathname==='/rest/v1/rpc/read_fulfillment_order_route'){
   const body=JSON.parse(options.body);assert.deepEqual(Object.keys(body).sort(),['p_client','p_order']);assert.equal(body.p_client,tenant);assert.ok([order,...[20,21,22,23,24].map(id)].includes(body.p_order));assert.notEqual(headers.get('authorization'),'Bearer sb_secret_synthetic_fixture');metrics.reads++;report();
   if(body.p_order===id(23))return Response.json({message:'Synthetic unavailable read',code:'08006'},{status:503});
   const route={client_tenant_id:body.p_order===id(24)?id(99):tenant,order_id:body.p_order,order_updated_at:'2026-11-20T12:00:00Z',assignment:body.p_order===id(20)?'fixed':'unassigned',destination:{postal_code:body.p_order===id(21)?'00000':'30046',country_code:'US'},lines:[{variant_id:id(4),quantity:3}],warehouses:[{location_id:id(5),provider_id:id(7),name:'PCB warehouse',postal_code:'32401',country_code:'US',available:[{variant_id:id(4),quantity:5}]},{location_id:id(6),provider_id:id(7),name:'Georgia warehouse',postal_code:'30046',country_code:'US',available:[{variant_id:id(4),quantity:3}]}]};
   if([id(20),id(22)].includes(body.p_order))route.warehouses=[];
   return Response.json(route);
  }
  throw Error('Unrecognized network request in isolated warehouse preview runtime');
 };
}

