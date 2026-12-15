// Browser protocol fixture only. PostgreSQL ownership/transaction checks run separately.
export function clientOnboardingRuntime({provider,user}) {
 const rows=[],requests=new Map(),accepts=new Map(),slugs=new Set(),brands=new Map(),logoIntents=new Map(),objects=new Map();
 let logoBucketReady=false;
 const id=n=>`fac40000-0000-4000-8000-${String(n).padStart(12,'0')}`;
 const protocol=(name,payload,reply)=>{
  if(name==='read_client_branding'){
   const row=rows.find(r=>r.client_tenant_id===payload.p_tenant);if(!row)return reply({code:'42501'},403);
   if(!brands.has(payload.p_tenant))brands.set(payload.p_tenant,{tenant_id:payload.p_tenant,version:0,logo_id:null,last_request_id:null,details:{company_name:row.company_name,contact_email:row.owner_email,phone:'',address:{},accent_color:'#22d3ee'}});
   return reply(brands.get(payload.p_tenant));
  }
  if(name==='save_client_branding'){
   const brand=brands.get(payload.p_tenant);if(!brand||brand.version!==payload.p_expected_version)return reply({code:'40001'},409);
   brand.details=payload.p_details;brand.version++;brand.last_request_id=payload.p_request;return reply({tenant_id:payload.p_tenant,version:brand.version});
  }
  if(name==='prepare_client_logo'){
   const previous=logoIntents.get(payload.p_request);if(previous)return reply(previous.reservation);
   const brand=brands.get(payload.p_tenant);if(!brand||brand.version!==payload.p_expected_version||payload.p_publish!==true)return reply({code:'40001'},409);
   const reservation={tenant_id:payload.p_tenant,request_id:payload.p_request,object_path:`${payload.p_tenant}/${payload.p_request}.png`,sha256:payload.p_sha256,byte_size:payload.p_byte_size};
   logoIntents.set(payload.p_request,{reservation,status:'reserved'});return reply(reservation);
  }
  if(name==='commit_client_logo'){
   const intent=logoIntents.get(payload.p_request),brand=brands.get(payload.p_tenant);
   if(!intent||!brand||intent.reservation.tenant_id!==payload.p_tenant||objects.get(intent.reservation.object_path)?.byteLength!==intent.reservation.byte_size)return reply({code:'23514'},400);
   if(intent.status==='reserved'){intent.status='committed';brand.version++;brand.logo_id=payload.p_request;brand.last_request_id=payload.p_request;intent.version=brand.version;}
   return reply({tenant_id:payload.p_tenant,logo_id:payload.p_request,version:intent.version});
  }
  if(name==='resolve_published_client_logo'){
   const intent=logoIntents.get(payload.p_logo);return reply(intent?.status==='committed'&&intent.reservation.tenant_id===payload.p_tenant?{object_path:intent.reservation.object_path,sha256:intent.reservation.sha256,byte_size:intent.reservation.byte_size}:null);
  }
  if(name==='list_fulfillment_client_onboardings')return payload.p_provider===provider?reply(rows):reply({code:'42501'},403);
  if(name==='create_fulfillment_client_workspace'){
   if(payload.p_provider!==provider)return reply({code:'42501'},403);
   const fingerprint=JSON.stringify(payload),previous=requests.get(payload.p_request);
   if(previous)return previous.fingerprint===fingerprint?reply(previous.receipt):reply({code:'23505'},409);
   if(slugs.has(payload.p_details.slug))return reply({code:'23505'},409);
   const row={id:id(rows.length*2+1),client_tenant_id:id(rows.length*2+2),owner_email:payload.p_details.owner_email,status:'pending',version:1,company_name:payload.p_details.company_name,expires_at:'2099-12-31T12:00:00Z',created_at:'2026-11-18T12:00:00Z'};
   rows.push(row);
   slugs.add(payload.p_details.slug);
   const receipt={invitation_id:row.id,client_tenant_id:row.client_tenant_id,owner_email:row.owner_email,company_name:row.company_name,status:'pending',version:1};
   requests.set(payload.p_request,{fingerprint,receipt});
   return reply(payload.p_details.company_name.startsWith('Recover')?null:receipt);
  }
  if(name==='read_client_workspace_invitation'){
   const row=rows.find(r=>r.id===payload.p_invitation&&r.owner_email===user.email);
   return row?reply({id:row.id,client_tenant_id:row.client_tenant_id,company_name:row.company_name,provider_name:'Synthetic onboarding provider',status:row.status,version:row.version,expires_at:row.expires_at}):reply({code:'42501'},403);
  }
  if(name==='client_workspace_invitation_eligible')return reply(rows.some(r=>r.id===payload.p_invitation&&r.owner_email===payload.p_email&&r.status==='pending'));
  if(name==='accept_client_workspace_invitation'){
   if(accepts.has(payload.p_request))return reply(accepts.get(payload.p_request));
   const row=rows.find(r=>r.id===payload.p_invitation&&r.owner_email===user.email&&r.status==='pending'&&r.version===payload.p_expected_version);
   if(!row)return reply({code:'42501'},403);
   row.status='active';row.version=2;const receipt={client_tenant_id:row.client_tenant_id,status:'active'};accepts.set(payload.p_request,receipt);return reply(receipt);
  }
 };
 protocol.storage=(url,init,reply)=>{
  if(url.pathname==='/storage/v1/bucket/solseal-client-logos')return logoBucketReady?reply({id:'solseal-client-logos',name:'solseal-client-logos',public:false,allowed_mime_types:['image/png'],file_size_limit:2097152}):reply({statusCode:'404',error:'Not found',message:'Synthetic missing bucket'},404);
  if(url.pathname==='/storage/v1/bucket'&&init?.method==='POST'){
   const data=JSON.parse(init.body);if(data.id!=='solseal-client-logos'||data.public!==false||data.file_size_limit!==2097152||JSON.stringify(data.allowed_mime_types)!=='["image/png"]')throw Error('Synthetic logo bucket configuration differs from the reviewed private setup.');
   logoBucketReady=true;return reply({name:'solseal-client-logos'});
  }
  const prefix='/storage/v1/object/solseal-client-logos/';if(!url.pathname.startsWith(prefix))return;
  const path=url.pathname.slice(prefix.length);
  if(init?.method==='POST'){
   if(objects.has(path))return reply({statusCode:'409',error:'Duplicate',message:'Synthetic existing object'},409);
   const body=init.body;if(!(body instanceof Uint8Array))throw Error('Synthetic logo upload requires raw validated bytes.');
   objects.set(path,Uint8Array.from(body));return reply({Key:`solseal-client-logos/${path}`,Id:id(70)});
  }
  const bytes=objects.get(path);return bytes?new Response(bytes,{headers:{'Content-Type':'image/png'}}):reply({error:'Not found'},404);
 };
 return protocol;
}

