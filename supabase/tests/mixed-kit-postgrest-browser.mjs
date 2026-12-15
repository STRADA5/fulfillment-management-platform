import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {cp,mkdir,symlink} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright-core';
import {assertLocalRoot,localProcessEnvironment,stopOwnedProcess} from './helpers/postgrest-local.mjs';
import {unusedLocalPort} from './mixed-kit-postgrest-http.mjs';
import {checkedLoopbackBase,checkedFixturePath,fictionalOrigin,verifiedFixtureActor} from '../../tests/helpers/real-postgrest-transport.mjs';
import {selectLargeBrowserKits} from './mixed-kit-large-browser-catalog.mjs';
import {selectBrowserOrderKits,readBrowserRegistration} from './mixed-kit-selected-browser.mjs';
import {selectOriginalBrowserKits} from './mixed-kit-original-browser.mjs';

export async function runMixedKitPostgrestBrowser({adapter,fixture:f,root,postgrestBase,secret,token,engines=['vinext','next'],selectedCount=1}){
 assertLocalRoot(root);checkedLoopbackBase(postgrestBase);assert.ok(engines.length&&engines.every(e=>['vinext','next'].includes(e)));
 assert.ok([1,4,28,50].includes(selectedCount));if(selectedCount===28)assert.ok(f.largeBrowserCatalog&&f.longSpecifications);if(selectedCount===50)assert.ok(f.originalBrowserCatalog&&f.longSpecifications);
 const workspace=fileURLToPath(new URL('../../',import.meta.url)),trace=[],unexpected=[],screens=resolve('coverage/mixed-kit-real-browser/one-kit-minimum-'+selectedCount+'-line');await mkdir(screens,{recursive:true});
 let fault=null,checks=0,authRequests=0;const eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;};
 const scalar=async sql=>(await adapter.exec(sql)).trim(),parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{')));
 const user=actor=>({id:actor,aud:'authenticated',role:'authenticated',email:`synthetic-${actor}@example.invalid`,is_anonymous:false,created_at:'2026-01-01T00:00:00Z',email_confirmed_at:'2026-01-01T00:00:00Z',app_metadata:{},user_metadata:{}});
 const reply=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
 const bridge=createServer(async(req,res)=>{
  try{
   const path=checkedFixturePath(fictionalOrigin+req.url,req.method);
   if(path==='/auth/v1/user'){
    authRequests++;const actor=verifiedFixtureActor(req.headers.authorization,secret,[f.seller,f.buyer,f.outsider]);
    return reply(res,actor?200:401,actor?user(actor):{message:'Explicit synthetic Auth fixture denied this token.'});
   }
   let length=0,parts=[];for await(const part of req){length+=part.length;assert.ok(length<=524288);parts.push(part);}const body=Buffer.concat(parts),args=JSON.parse(body),name=path.split('/').at(-1),entry={name,key:args.p_request??null,status:null,committed:false,blocked:false};trace.push(entry);
   if(fault?.blocked&&name===fault.read&&args.p_request===fault.key){entry.status=502;entry.blocked=true;return reply(res,502,{code:'SYNTHETIC_PROOF_UNAVAILABLE',message:'Deliberately unavailable original proof.'});}
   const r=await fetch(postgrestBase+'/rpc/'+name,{method:'POST',headers:{'Content-Type':'application/json',Authorization:req.headers.authorization??''},body,signal:AbortSignal.timeout(30000)}),data=await r.json();entry.status=r.status;
   if(r.status===200&&fault&&!fault.blocked&&name===fault.write){fault.key=args.p_request;fault.blocked=true;entry.committed=true;entry.status=502;return reply(res,502,{code:'SYNTHETIC_COMMITTED_RESPONSE_LOST',message:'Real commit response deliberately made unavailable.'});}
   return reply(res,r.status,data);
  }catch{unexpected.push(req.url);if(!res.headersSent)reply(res,400,{message:'Test bridge refuses unknown transport.'});else res.destroy();}
 });
 await new Promise((done,reject)=>{bridge.once('error',reject);bridge.listen(0,'127.0.0.1',done);});const bridgeBase=`http://127.0.0.1:${bridge.address().port}`;
 const cookie=(actor,base)=>{const jwt=token(actor),session={access_token:jwt,refresh_token:'synthetic-no-refresh',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer',user:user(actor)};return{name:'sb-abcdefghijklmnopqrst-auth-token',value:'base64-'+Buffer.from(JSON.stringify(session)).toString('base64url'),url:base,httpOnly:true,sameSite:'Lax'};};
 const rpc=async(name,args,actor=f.buyer)=>{const r=await fetch(postgrestBase+'/rpc/'+name,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token(actor)},body:JSON.stringify(args)});eq(r.status,200,`${name} status ${r.status}`);return r.json();};
 const writes=()=>trace.filter(e=>['review_fulfillment_mixed_kit_policy','revoke_fulfillment_mixed_kit_policy','register_mixed_kit_order','confirm_mixed_kit_order'].includes(e.name));
 const results=[];
 try{for(const engine of engines){
  const appRoot=join(root,'compiled-'+engine);eq(dirname(appRoot),root);await mkdir(appRoot);
  for(const file of ['src','public','package.json','tsconfig.json','postcss.config.mjs','vite.config.ts','next.config.ts'])await cp(join(workspace,file),join(appRoot,file),{recursive:true});
  await symlink(join(workspace,'node_modules'),join(appRoot,'node_modules'),'junction');
  const port=await unusedLocalPort(),base=`http://127.0.0.1:${port}`,env={...localProcessEnvironment(),NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1',SUPABASE_PROJECT_REF:'abcdefghijklmnopqrst',NEXT_PUBLIC_SUPABASE_URL:fictionalOrigin,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_synthetic_fixture',APP_ORIGIN:base,STRADA_REAL_POSTGREST_BROWSER:'1',STRADA_REAL_POSTGREST_BRIDGE:bridgeBase,NODE_OPTIONS:`--import=${new URL('../../tests/fixtures/real-postgrest-preload.mjs',import.meta.url).href}`};
  const cli=join(workspace,engine==='next'?'node_modules/next/dist/bin/next':'node_modules/vinext/dist/cli.js');let logs='',server,build,browser;
  const capture=child=>{for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{logs=(logs+b.toString()).slice(-12000);});return child;};
  const beforeChecks=checks,beginTrace=trace.length;
  try{
   build=capture(spawn(process.execPath,[cli,'build',...(engine==='next'?['--webpack']:[])],{cwd:appRoot,env,windowsHide:true,stdio:['ignore','pipe','pipe']}));
   const code=await new Promise((done,reject)=>{build.once('error',reject);build.once('exit',done);});eq(code,0,`Disposable ${engine} build: ${logs}`);await stopOwnedProcess(build);console.log(`Real-database browser: isolated ${engine} production build passes.`);logs='';
   server=capture(spawn(process.execPath,[cli,'start','--port',String(port),'--hostname','127.0.0.1'],{cwd:appRoot,env,windowsHide:true,stdio:['ignore','pipe','pipe']}));
   let ready=false;for(let n=0;n<300;n++){if(server.exitCode!==null)throw Error(logs);try{if((await fetch(base+'/login')).status===200){ready=true;break;}}catch{}await delay(100);}ok(ready,logs);
   browser=await chromium.launch({channel:'msedge',headless:true});
   const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'}),errors=[],external=[],compactPosts=[],registrationPosts=[];let page;
   try{
    await context.route('**/*',route=>{if(new URL(route.request().url()).origin===base)return route.continue();external.push(route.request().url());return route.abort();});
    const open=async(path,actor)=>{await context.clearCookies();await context.addCookies([cookie(actor,base)]);if(page)await page.close();page=await context.newPage();page.setDefaultTimeout(25000);page.on('pageerror',e=>errors.push(e.message));
     page.on('request',r=>{if(r.method()!=='POST')return;const body=r.postData(),captured={body:r.postDataBuffer(),contentType:r.headers()['content-type']};if(body?.includes('selected_packages_v1'))compactPosts.push(captured);if(body?.includes('originalReviewed')&&body.includes('paymentPending'))registrationPosts.push(captured);});
     await page.goto(base+path);return page;};
    const enabled=async(label)=>{await page.waitForFunction(text=>Array.from(document.querySelectorAll('button')).some(b=>b.textContent===text&&!b.disabled),label);};
    const button=label=>page.getByRole('button',{name:label,exact:true});
    const policyPath=`/fulfillment/buyers/policy?client=${f.owner}&account=${f.account}`;
    const beforePolicy=await f.readPolicyBusinessState(),beforeWrites=writes().length;await open(policyPath,f.seller);await enabled('Start current policy review');eq(writes().length,beforeWrites);
    await button('Start current policy review').click();await page.getByRole('textbox',{name:'Review reference',exact:true}).fill('SYNTHETIC-COMPILED-'+engine);for(const box of await page.getByRole('checkbox').all()){eq(await box.isChecked(),false);await box.check();}
    await button('Lock exact policy operation').evaluate(b=>{b.click();b.click();});await enabled('Save original policy operation');const policyKey=new URL(page.url()).searchParams.get('request');ok(/^[a-f0-9-]{36}$/.test(policyKey));eq(writes().length,beforeWrites);
    fault={write:'review_fulfillment_mixed_kit_policy',read:'read_fulfillment_mixed_kit_policy_request',blocked:false};await button('Save original policy operation').evaluate(b=>{b.click();b.click();});await page.getByRole('heading',{name:'Original policy outcome unverified',exact:true}).waitFor();ok(fault.blocked);eq(fault.key,policyKey);eq(writes().length,beforeWrites+1);eq(await f.readPolicyBusinessState(),beforePolicy);
    fault=null;await button('Check original policy operation').click();await page.getByRole('heading',{name:'Original policy operation verified',exact:true}).waitFor();eq(writes().length,beforeWrites+1);eq(await f.readPolicyBusinessState(),beforePolicy);
    await page.screenshot({path:join(screens,engine+'-phone-policy-recovered.png'),fullPage:true});
    await open(policyPath+'&request='+policyKey,f.seller);await page.getByRole('heading',{name:'Own original policy request',exact:true}).waitFor();eq(await button('Save original policy operation').count(),0);eq(writes().length,beforeWrites+1);
    // Genuine catalog paging and review: empty is disabled; one kit enables
    // review immediately, without a four-kit buy-in or a per-product minimum.
    const pages=[];let cursor=null;do{const p=await rpc('read_mixed_kit_cart',{p_account:f.account,p_after:cursor});pages.push(p);cursor=p.next_cursor;}while(cursor);
    const offerings=pages.flatMap(p=>p.catalog),chosen=selectedCount===1?[offerings.find(it=>it.units_per_pack===(engine==='vinext'?6:12))]:selectedCount===50?selectOriginalBrowserKits(offerings):selectedCount===28?selectBrowserOrderKits(offerings):f.largeBrowserCatalog?selectLargeBrowserKits(offerings):[...new Map(offerings.map(it=>[it.variant_id,it])).values()];eq(chosen.length,selectedCount);const expectedBalances=value=>chosen.map(()=>String(value)),balances=()=>Promise.all(chosen.map(it=>scalar(`select quantity_available from public.batches where id='${it.batch_id}';`)));deep(await balances(),expectedBalances(30));
    if(f.largeBrowserCatalog){eq(offerings.length,62);eq(pages.length,7);eq(new Set(chosen.map(it=>it.units_per_pack)).size,3);if(selectedCount===4)eq(chosen[0].id,offerings.at(-1).id);}
    if(selectedCount===50){eq(offerings.length,110);eq(pages.length,11);eq(new Set(chosen.map(it=>it.units_per_pack)).size,3);}
    if(f.longSpecifications)for(const it of pages.flatMap(p=>p.catalog)){deep(it.customer_specification,f.longSpecifications[it.variant_id]);eq(it.customer_specification.text.length,4000);}
    await open(`/order/mixed?account=${f.account}&start=yes`,f.buyer);let loadedPages=1;const pagingStart=performance.now();
    while(loadedPages<pages.length){
     await enabled('Load more approved packages');const oldCount=await page.getByRole('spinbutton').count();await button('Load more approved packages').click();
     await page.waitForFunction(count=>document.querySelectorAll('input[type="number"]').length>count,oldCount);loadedPages++;
    }
    eq(await button('Load more approved packages').count(),0);
    const shownIds=await page.getByRole('spinbutton').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label').replace('Physical kits for ','')));deep(shownIds.slice().sort(),offerings.map(it=>it.id).sort());
    const pagingMs=performance.now()-pagingStart;
    ok(await button('Get current mixed-kit review').isDisabled());
    await page.getByRole('spinbutton',{name:`Physical kits for ${chosen[0].id}`,exact:true}).fill('1');await enabled('Get current mixed-kit review');
    for(const it of chosen.slice(1))await page.getByRole('spinbutton',{name:`Physical kits for ${it.id}`,exact:true}).fill('1');await enabled('Get current mixed-kit review');await button('Get current mixed-kit review').click();await page.locator('[aria-label="Exact mixed-kit review"]').waitFor();
    eq(compactPosts.length,1);ok(compactPosts[0].body.length<(selectedCount>=28?300000:f.longSpecifications?100000:20000));
    const sentForm=await new Response(compactPosts[0].body,{headers:{'content-type':compactPosts[0].contentType}}).formData();
    const sentText=[...sentForm.values()].find(v=>typeof v==='string'&&v.startsWith('{"transport":"selected_packages_v1"'));
    const sent=JSON.parse(sentText);eq(sent.items.length,selectedCount);eq(sent.pages,undefined);eq(sent.context.catalog,undefined);
    const checkDisplayedSpecifications=async()=>{
     if(!f.longSpecifications)return;
     const review=page.locator('[aria-label="Exact mixed-kit review"]');
     const text=await review.locator('details p').allTextContents();deep(text.slice().sort(),chosen.map(it=>f.longSpecifications[it.variant_id].text).sort());
     await review.locator('details').first().evaluate(el=>{el.open=true;});
     eq(await page.locator('[data-synthetic-spec]').count(),0);ok(!(await page.getByRole('main').innerText()).includes('SYNTHETIC-STAFF-ONLY-SOURCE-'));ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    };
    if(f.longSpecifications){for(const it of sent.items)deep(it.customer_specification,f.longSpecifications[it.variant_id]);await checkDisplayedSpecifications();await page.locator('[aria-label="Exact mixed-kit review"]').evaluate(el=>el.scrollIntoView({block:'start'}));await page.screenshot({path:join(screens,engine+'-phone-long-spec-review.png'),fullPage:!f.largeBrowserCatalog&&!f.originalBrowserCatalog});}
    await page.getByLabel('I reviewed these exact packages, lot references, quantities and total.',{exact:true}).check();await page.getByLabel('Saving registers a review only, with no reservation or payment. Order confirmation is separate.',{exact:true}).check();
    const beforeRegistration=writes().length;await button('Lock reviewed request').evaluate(b=>{b.click();b.click();});await enabled('Save original review');const key=new URL(page.url()).searchParams.get('request');ok(/^[a-f0-9-]{36}$/.test(key));eq(writes().length,beforeRegistration);
    fault={write:'register_mixed_kit_order',read:'read_mixed_kit_order_request',blocked:false};await button('Save original review').evaluate(b=>{b.click();b.click();});await page.getByRole('heading',{name:'Original registration unverified',exact:true}).waitFor();ok(fault.blocked);eq(fault.key,key);eq(writes().length,beforeRegistration+1);deep(await balances(),expectedBalances(30));
    eq(registrationPosts.length,1);const postedOriginal=await readBrowserRegistration(registrationPosts[0].body,registrationPosts[0].contentType);eq(postedOriginal.review.items.length,selectedCount);
    if(selectedCount===50){eq(postedOriginal.kind,'text_dictionary_v1');ok(postedOriginal.serialized_review.length>250000);ok(postedOriginal.serialized_transport.length<=250000);}
    fault=null;await button('Check original registration').click();await page.getByRole('heading',{name:'Review saved — not an order',exact:true}).waitFor();eq(writes().length,beforeRegistration+1);
    if(f.longSpecifications){const registered=await rpc('read_mixed_kit_order_request',{p_account:f.account,p_request:key});deep(registered.request.review,postedOriginal.review);for(const it of registered.request.review.items)deep(it.customer_specification,f.longSpecifications[it.variant_id]);for(const it of registered.request.base_intent.labels)deep(it.customer_specification,f.longSpecifications[it.variant_id]);}
    // Close the tab; the neutral saved-history route must resolve the actual
    // original type, not the current policy or shopper-supplied mode.
    await open(`/order/requests?account=${f.account}&request=${key}`,f.buyer);await page.getByRole('heading',{name:'Saved mixed-kit review — not an order',exact:true}).waitFor();eq(await page.getByRole('checkbox').count(),2);for(const box of await page.getByRole('checkbox').all()){eq(await box.isChecked(),false);await box.check();}
    const beforeConfirm=writes().length;await button('Review original order').evaluate(b=>{b.click();b.click();});await enabled('Confirm original order');eq(writes().length,beforeConfirm);
    fault={write:'confirm_mixed_kit_order',read:'read_mixed_kit_order_request',blocked:false};await button('Confirm original order').evaluate(b=>{b.click();b.click();});await page.getByRole('heading',{name:'Original mixed-kit outcome unverified',exact:true}).waitFor();ok(fault.blocked);eq(fault.key,key);eq(writes().length,beforeConfirm+1);deep(await balances(),expectedBalances(29));
    await page.screenshot({path:join(screens,engine+'-phone-order-uncertain.png'),fullPage:true});fault=null;await button('Check original request').click();await page.getByRole('heading',{name:/^Order saved:/}).waitFor();eq(writes().length,beforeConfirm+1);
    const proof=await rpc('read_mixed_kit_order_request',{p_account:f.account,p_request:key}),order=proof.request.confirmation.order_id;deep(proof.request.review,postedOriginal.review);eq(proof.request.confirmation.snapshot.hold_code_at_submission,'payment_review');eq(proof.request.confirmation.snapshot.payment_status_at_submission,'pending');eq(await scalar(`select count(*) from public.bulk_buyer_orders where account_id='${f.account}' and request_id='${key}';`),'1');
    if(f.longSpecifications){for(const it of proof.request.confirmation.payload.lines)deep(it.customer_specification,f.longSpecifications[it.variant_id]);ok(!JSON.stringify(proof).includes('SYNTHETIC-STAFF-ONLY-SOURCE-'));}
    ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:join(screens,engine+'-phone-order-recovered.png'),fullPage:true});
    const committed=await f.state(),recoveryWrites=writes().length;await page.setViewportSize({width:820,height:1180});await page.reload();await page.getByRole('heading',{name:/^Order saved:/}).waitFor();eq(writes().length,recoveryWrites);eq(await f.state(),committed);eq(await button('Confirm original order').count(),0);
    ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:join(screens,engine+'-tablet-original-reload.png'),fullPage:true});
    await rpc('cancel_bulk_buyer_order',{p_order:order,p_request:crypto.randomUUID()});deep(await balances(),expectedBalances(30));eq(await scalar('select count(*) from public.payment_transactions;'),'0');
    // A current staff withdrawal is a separate deliberate operation, not a
    // consequence of viewing/cancelling an order or replaying original proof.
    const preWithdraw=await f.readPolicyBusinessState();await open(policyPath,f.seller);await enabled('Review policy withdrawal');await button('Review policy withdrawal').click();await page.getByRole('textbox',{name:'Review reference',exact:true}).fill('SYNTHETIC-COMPILED-WITHDRAW-'+engine);await page.getByRole('checkbox').check();await button('Lock exact policy operation').click();await enabled('Save original policy operation');const withdrawKey=new URL(page.url()).searchParams.get('request');await button('Save original policy operation').click();await page.getByRole('heading',{name:/^(Original policy operation verified|Own original policy request)$/}).waitFor();
    const withdrawnProof=await rpc('read_fulfillment_mixed_kit_policy_request',{p_owner:f.owner,p_account:f.account,p_request:withdrawKey},f.seller);eq(withdrawnProof.event.decision,'revoked');eq(withdrawnProof.event.request_id,withdrawKey);eq(await f.readPolicyBusinessState(),preWithdraw);
    eq((await rpc('read_mixed_kit_cart',{p_account:f.account,p_after:null})).status,'policy_unavailable');const afterWithdraw=await f.state(),lastWrites=writes().length;
    await open(`/order/requests?account=${f.account}&request=${key}`,f.buyer);await page.getByRole('heading',{name:/^Order saved:/}).waitFor();eq(writes().length,lastWrites);eq(writes().length,beforeWrites+4);eq(await f.state(),afterWithdraw);deep(await balances(),expectedBalances(30));deep(errors,[]);deep(external,[]);deep(unexpected,[]);
    results.push({engine,assertions:checks-beforeChecks,bridge_rpc_calls:trace.length-beginTrace,successful_browser_write_operations:4,auth_fixture:true,catalog_choices:offerings.length,pages_loaded:loadedPages,selected_lines:selectedCount,paging_ms:pagingMs,fresh_multipart_bytes:compactPosts[0].body.length,complete_original_chars:postedOriginal.serialized_review.length,original_wire_chars:postedOriginal.serialized_transport.length,original_wire_kind:postedOriginal.kind,registration_multipart_bytes:registrationPosts[0].body.length});console.log(`${engine}: genuine compiled staff review/withdrawal, cart/paging/${selectedCount}-line review/registration, original confirmation, lost-response read recovery and tablet reload pass; real signed PostgREST, no manufactured write success.`);
   }catch(error){if(page&&!page.isClosed()){console.error(`${engine} browser diagnostic: ${await page.getByRole('main').innerText().catch(()=>'<unavailable>')}`);await page.screenshot({path:join(screens,engine+'-failure.png'),fullPage:true}).catch(()=>{});}throw error;}
   finally{await context.close();}
  }finally{try{await browser?.close();}finally{try{await stopOwnedProcess(server);}finally{await stopOwnedProcess(build);}}}
 }}finally{bridge.closeAllConnections();await new Promise(done=>bridge.close(done));}
 console.log(JSON.stringify({real_compiled_browser:results,assertions:checks,auth_fixture_requests:authRequests}));return{results,assertions:checks,auth_fixture_requests:authRequests};
}
