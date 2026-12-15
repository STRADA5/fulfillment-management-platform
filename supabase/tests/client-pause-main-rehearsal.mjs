// Rehearse the exact guarded Main update in an isolated fictional database.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {seedCompanyPriceEditor} from './helpers/company-price-editor-fixture.mjs';
assert.equal(process.argv.length,2);const db=new PGlite({extensions:{pgcrypto}});
try{
 await seedCompanyPriceEditor(db);
 for(const p of ['supabase/proposed-staff-mail-delivery.sql','supabase/proposed-strada-relationship-control.sql','supabase/proposed-client-onboarding.sql','supabase/proposed-client-onboarding-prices.sql'])await db.exec(readFileSync(p,'utf8'));
 const preflight=JSON.parse(readFileSync('tmp/client-pause-main-preflight.json','utf8'));
 for(const f of JSON.parse(readFileSync('tmp/google-mail-main-preflight.json','utf8')).functions)await db.exec(f.definition);
 for(const f of preflight.functions)await db.exec(f.definition);
 await db.exec(readFileSync('tmp/google-mail-hosted-migration.sql','utf8'));

 const migration=readFileSync('tmp/client-pause-hosted-migration.sql','utf8'),manifest=JSON.parse(readFileSync('tmp/client-pause-migration-manifest.json','utf8'));
 assert.equal(createHash('sha256').update(migration).digest('hex'),manifest.migration_sha256);
 const before=(await db.query(`select (select count(*) from public.payment_transactions) payments,(select count(*) from public.fulfillment_client_members) memberships,(select count(*) from app_private.fulfillment_staff_mail_events) events`)).rows[0];
 await db.exec(migration);
 const after=(await db.query(`select (select count(*) from public.payment_transactions) payments,(select count(*) from public.fulfillment_client_members) memberships,(select count(*) from app_private.fulfillment_staff_mail_events) events`)).rows[0];assert.deepEqual(after,before);
 const grants=(await db.query(`select has_function_privilege('anon','public.change_strada_client_control(uuid,jsonb,text,text,jsonb,uuid)','execute') anon_change,has_function_privilege('authenticated','app_private.before_workspace_pause_accept_fulfillment_client_relationship(uuid,integer,uuid)','execute') browser_bypass,has_function_privilege('authenticated','public.change_strada_client_control(uuid,jsonb,text,text,jsonb,uuid)','execute') signed_in_change`)).rows[0];
 assert.deepEqual(grants,{anon_change:false,browser_bypass:false,signed_in_change:true});
 await assert.rejects(()=>db.exec(migration),/already present|already exists|prerequisite changed; stop release/);await db.exec('rollback');
 writeFileSync('tmp/client-pause-main-rehearsal-verification.json',JSON.stringify({status:'passed',source_sha256:manifest.source_sha256,migration_sha256:manifest.migration_sha256,exact_main_definitions:true,hosted:false,real_companies_paused:0,existing_memberships_preserved:true,payments_unchanged:true,existing_mail_events_preserved:true,grants,duplicate_install_rejected:true},null,2));
 console.log('Exact Main pause prerequisites and guarded update passed offline rehearsal.');
}catch(e){console.error(JSON.stringify({status:'failed',code:e.code,message:e.message,where:e.where}));process.exitCode=1;}finally{await db.close();}
