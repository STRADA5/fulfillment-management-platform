import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {cp,mkdir,readFile,symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright-core';
import {localJwt,unusedLocalPort} from './mixed-kit-postgrest-http.mjs';
import {acquirePostgrest,assertLocalRoot,localPostgrestArguments,localProcessEnvironment,postgrestProcessEnvironment,stopOwnedProcess,redactLocalPostgrestLog} from './helpers/postgrest-local.mjs';
import {fictionalOrigin,checkedFixturePath,verifiedFixtureActor} from '../../tests/helpers/real-postgrest-transport.mjs';

export async function openSharedStockBrowser({adapter,buyer,account,owner,seller,inspector,root,postgresPort}){
 assertLocalRoot(root);assert.ok(Number.isInteger(postgresPort)&&postgresPort>0);
 const workspace=fileURLToPath(new URL('../../',import.meta.url));
 const appRoot=join(root,'compiled-assembly');
 const {executable}=await acquirePostgrest(root),password=randomBytes(32).toString('hex'),secret=randomBytes(48).toString('hex');
 const pgPort=await unusedLocalPort(),pgBase=`http://127.0.0.1:${pgPort}`;
 const port=await unusedLocalPort(),base=`http://127.0.0.1:${port}`;
 let postgrest,build,server,browser,bridge,context,page,logs='',fault=false,faultCommitted=false;
 const writes=[],external=[],errors=[],invalid=[],requests=[];
 const userFor=id=>({id,aud:'authenticated',role:'authenticated',email:`synthetic-${id}@example.invalid`,is_anonymous:false,created_at:'2026-01-01T00:00:00Z',email_confirmed_at:'2026-01-01T00:00:00Z',app_metadata:{},user_metadata:{}});
 const capture=child=>{for(const stream of [child.stdout,child.stderr])stream.on('data',data=>{logs=(logs+data.toString()).slice(-8000);});return child;};
 const clean=()=>redactLocalPostgrestLog(logs,password,secret);
 const close=async()=>{
  try{await context?.close();}finally{try{await browser?.close();}finally{try{await stopOwnedProcess(server);}finally{
   try{await stopOwnedProcess(build);}finally{try{if(bridge?.listening){bridge.closeAllConnections();await new Promise(done=>bridge.close(done));}}finally{await stopOwnedProcess(postgrest);}}
  }}}
 };
 const ready=async (child,url)=>{for(let i=0;i<210;i++){
  if(child.exitCode!==null)throw Error(`Local service exited: ${clean()}`);
  try{if((await fetch(url,{signal:AbortSignal.timeout(1200)})).ok)return;}catch{}await delay(100);
 }throw Error(`Local service did not become ready: ${clean()}`);};
 try{
  await adapter.exec(`create role strada_assembly_authenticator login noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls password '${password}';grant authenticated,anon to strada_assembly_authenticator;`);
  await adapter.exec(await readFile(new URL('./postgrest-auth-shim.sql',import.meta.url),'utf8'));
  postgrest=capture(spawn(executable,localPostgrestArguments(),{cwd:root,windowsHide:true,env:{...postgrestProcessEnvironment(),
   PGRST_DB_URI:`postgresql://strada_assembly_authenticator:${password}@127.0.0.1:${postgresPort}/postgres`,PGRST_DB_SCHEMAS:'public',PGRST_DB_ANON_ROLE:'anon',
   PGRST_DB_EXTRA_SEARCH_PATH:'',PGRST_DB_CONFIG:'false',PGRST_DB_POOL:'4',PGRST_SERVER_HOST:'127.0.0.1',PGRST_SERVER_PORT:String(pgPort),PGRST_JWT_SECRET:secret,
   PGRST_JWT_AUD:'authenticated',PGRST_JWT_ROLE_CLAIM_KEY:'$.role'},stdio:['ignore','pipe','pipe']}));
  await ready(postgrest,pgBase);
  const signed=localJwt(secret,buyer);
  for(const [name,parameters] of [['read_bulk_buyer_portal',{p_portal_slug:null,p_account:account}],
    ['shared_stock_checkout',{p_account:account,p_request:null,p_operation:'list',p_payload:null}]]){
   const response=await fetch(`${pgBase}/rpc/${name}`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${signed}`},
    body:JSON.stringify(parameters),signal:AbortSignal.timeout(30000)}),data=await response.json();
   assert.equal(response.status,200,`${name}: ${data.code??''} ${data.message??''}`);
   if(name==='read_bulk_buyer_portal')assert.equal(data.status,'ready');else assert.ok(data.offers?.length);
  }
  console.log('Assembly checkout: signed local portal and offer discovery passed.');
  const respond=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
  bridge=createServer(async(req,res)=>{try{
   const path=checkedFixturePath(fictionalOrigin+req.url,req.method),actor=verifiedFixtureActor(req.headers.authorization,secret,[buyer,seller,inspector]);
   if(!actor)return respond(res,401,{message:'Synthetic test authentication failed'});
   if(path==='/auth/v1/user')return respond(res,200,userFor(actor));
   const chunks=[];let length=0;for await(const part of req){length+=part.length;assert.ok(length<=524288);chunks.push(part);}
   const body=Buffer.concat(chunks),args=JSON.parse(body),name=path.split('/').at(-1);
   if(name==='shared_stock_checkout'&&args.p_operation==='read'&&faultCommitted&&fault)return respond(res,502,{message:'Synthetic original read unavailable'});
   const reply=await fetch(`${pgBase}/rpc/${name}`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:req.headers.authorization},body,signal:AbortSignal.timeout(30000)});
   const data=await reply.json();
   requests.push([name,reply.status,data.code??null,data.status??null]);
   if(name==='shared_stock_checkout'&&['hold','confirm','cancel'].includes(args.p_operation)&&reply.ok){
    writes.push([args.p_operation,args.p_request]);
    if(fault&&args.p_operation==='hold'){faultCommitted=true;return respond(res,502,{message:'Synthetic lost response after real hold'});}
   }
   return respond(res,reply.status,data);
  }catch{invalid.push(req.url);if(!res.headersSent)respond(res,400,{message:'Test bridge refused transport'});else res.destroy();}});
  await new Promise((done,reject)=>{bridge.once('error',reject);bridge.listen(0,'127.0.0.1',done);});
  await mkdir(appRoot);
  for(const file of ['src','public','package.json','tsconfig.json','postcss.config.mjs','next.config.ts'])await cp(join(workspace,file),join(appRoot,file),{recursive:true});
  await symlink(join(workspace,'node_modules'),join(appRoot,'node_modules'),'junction');
  const env={...localProcessEnvironment(),NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1',SUPABASE_PROJECT_REF:'abcdefghijklmnopqrst',NEXT_PUBLIC_SUPABASE_URL:fictionalOrigin,
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_synthetic_fixture',APP_ORIGIN:base,STRADA_REAL_POSTGREST_BROWSER:'1',
   STRADA_REAL_POSTGREST_BRIDGE:`http://127.0.0.1:${bridge.address().port}`,NODE_OPTIONS:`--import=${new URL('../../tests/fixtures/real-postgrest-preload.mjs',import.meta.url).href}`};
  const cli=join(workspace,'node_modules/next/dist/bin/next');
  build=capture(spawn(process.execPath,[cli,'build','--webpack'],{cwd:appRoot,env,windowsHide:true,stdio:['ignore','pipe','pipe']}));
  const code=await new Promise((done,reject)=>{build.once('error',reject);build.once('exit',done);});assert.equal(code,0,clean());
  console.log('Assembly checkout: isolated Next production build passed.');
  server=capture(spawn(process.execPath,[cli,'start','--port',String(port),'--hostname','127.0.0.1'],{cwd:appRoot,env,windowsHide:true,stdio:['ignore','pipe','pipe']}));
  await ready(server,base+'/login');
  browser=await chromium.launch({channel:'msedge',headless:true});
  const browserContext=async(actor,mobile=false)=>{
   const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1000,height:840},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});
   const session={access_token:localJwt(secret,actor),refresh_token:'synthetic-no-refresh',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer',user:userFor(actor)};
   await ctx.addCookies([{name:'sb-abcdefghijklmnopqrst-auth-token',value:'base64-'+Buffer.from(JSON.stringify(session)).toString('base64url'),url:base,httpOnly:true,sameSite:'Lax'}]);
   await ctx.route('**/*',route=>{if(new URL(route.request().url()).origin===base)return route.continue();external.push(route.request().url());return route.abort();});
   return ctx;
  };
  context=await browserContext(buyer,true);
  page=await context.newPage();page.setDefaultTimeout(30000);page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`${base}/order?account=${account}`);
  await page.getByRole('link',{name:'Shop kits assembled to order'}).click();
  await page.getByRole('button',{name:'Review selected kits'}).waitFor();
  const request=new URL(page.url()).searchParams.get('request');assert.match(request,/^[a-f0-9-]{36}$/);
  const button=name=>page.getByRole('button',{name,exact:true});
  const heading=name=>page.getByRole('heading',{name,exact:true});
  const expectState=async name=>{
   try{await page.getByRole('status').filter({hasText:name}).waitFor();}
   catch(error){console.error(`Assembly browser state: ${await page.locator('main').innerText({timeout:3000}).catch(()=>'<unavailable>')}; local RPCs ${JSON.stringify(requests)}`);throw error;}
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.deepEqual(invalid,[]);
  };
  const withStaff=async(actor,mode,hold,linkName,run)=>{
   const ctx=await browserContext(actor),staff=await ctx.newPage();staff.setDefaultTimeout(30000);staff.on('pageerror',error=>errors.push(error.message));
   try{
    await staff.goto(`${base}/fulfillment/assembly`);
    await staff.getByRole('link',{name:linkName,exact:true}).click();
    await staff.waitForURL(url=>url.searchParams.get('request')===request);
    const opened=new URL(staff.url()).searchParams;
    for(const [name,value] of Object.entries({owner,account,request,mode,hold}))assert.equal(opened.get(name),value);
    return await run(staff);
   }catch(error){console.error(`Staff browser state: ${await staff.locator('main').innerText({timeout:3000}).catch(()=>'<unavailable>')}; local RPCs ${JSON.stringify(requests)}`);throw error;}
   finally{await ctx.close();}
  };
  const fill=async(staff,name,value)=>staff.locator(`input[name="${name}"]`).fill(String(value));
  const staffAction=async(staff,buttonName,next)=>{
   await staff.getByRole('button',{name:buttonName,exact:true}).click();
   await staff.getByRole('heading',{name:next,exact:true}).waitFor();
   const url=new URL(staff.url());assert.equal(url.searchParams.get('check'),null);const action=url.searchParams.get('action');assert.match(action,/^[a-f0-9-]{36}$/);return action;
  };
  return {request,close,
   async hold(variants){
    for(const variant of variants)await page.locator(`input[name="pack:${variant}"]`).fill('1');
    await button('Review selected kits').click();await heading('Review kit request').waitFor();
    fault=true;await button('Hold stock for assembly').click();
    await page.getByText('The request could not be verified. Check this original reference before starting another order.',{exact:true}).waitFor();
    assert.ok(faultCommitted,`Expected a committed hold before the induced loss; local RPCs ${JSON.stringify(requests)}`);
    await page.reload();await page.getByText('Keep this original reference.',{exact:false}).waitFor();
    fault=false;await button('Check original request').click();await expectState('Stock held — awaiting assembly');
    await page.goto(`${base}/order?account=${account}`);
    await page.getByRole('link',{name:'Resume request',exact:true}).click();
    await expectState('Stock held — awaiting assembly');
    assert.equal(new URL(page.url()).searchParams.get('request'),request);
    console.log('Assembly checkout: browser recovered the original hold after an induced lost response.');
   },
   async assemble(hold,review){return withStaff(seller,'work',hold,'Open assembly',async staff=>{
    await staff.getByRole('heading',{name:'Record physical assembly',exact:true}).waitFor();
    await fill(staff,'reference',review.reference);await fill(staff,'expiry',review.output_expiry);
    for(const [id,value] of Object.entries(review.unopened_packages))await fill(staff,`source:${id}`,value);
    for(const [id,value] of Object.entries(review.outputs_counted))await fill(staff,`output:${id}`,value);
    for(const name of ['assembled','trace','condition'])await staff.locator(`input[name="${name}"]`).check();
    const key=await staffAction(staff,'Save assembly into quarantine','A different reviewer must inspect these lots');
    assert.equal(await staff.getByRole('button',{name:'Record independent inspection'}).count(),0);return key;
   });},
   async inspect(hold,completed,review){return withStaff(inspector,'work',hold,'Open inspection',async staff=>{
    await staff.getByRole('heading',{name:'Independent quality inspection',exact:true}).waitFor();
    await fill(staff,'reference',review.reference);
    for(const out of completed.outputs)await fill(staff,`lot:${out.batch_id}`,out.packages);
    for(const name of ['trace','expiry_checked','condition'])await staff.locator(`input[name="${name}"]`).check();
    return staffAction(staff,'Record independent inspection','Independent inspection recorded');
   });},
   async assign(){await withStaff(seller,'assignment',null,'Assign inspected lots',async staff=>{
    await staff.getByRole('heading',{name:'Review lot assignment',exact:true}).waitFor();
    await fill(staff,'reference','Synthetic reviewed output assignment');await staff.locator('input[name="reviewed"]').check();
    await staffAction(staff,'Assign reviewed lots','Lots assigned to the original request');
   });console.log('Assembly staff: browser verified physical assembly, independent inspection, and seller lot assignment with separate signed identities.');},
   async confirm(){await button('Check original request').click();await button('Confirm unpaid order').click();await expectState('Order confirmed');
    await page.reload();await expectState('Order confirmed');assert.match(await page.locator('main').innerText(),/Payment pending/);},
   async cancel(){await button('Cancel unpaid order').click();await expectState('Order cancelled');
    await page.reload();await expectState('Order cancelled');assert.deepEqual(writes,[['hold',request],['confirm',request],['cancel',request]]);
    console.log('Assembly checkout: compiled Next browser verified review, lost-response recovery, unpaid confirmation, reload and cancellation over signed local HTTP.');},
  };
 }catch(error){
  if(page&&!page.isClosed())console.error(`Assembly browser diagnostic: ${await page.locator('main').innerText({timeout:3000}).catch(()=>'<unavailable>')}; local RPCs ${JSON.stringify(requests)}`);
  await close();throw error;
 }
}
