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
 const preflight=JSON.parse(readFileSync('tmp/google-mail-main-preflight.json','utf8'));
 for(const f of preflight.functions)await db.exec(f.definition);
 const migration=readFileSync('tmp/google-mail-hosted-migration.sql','utf8'),manifest=JSON.parse(readFileSync('tmp/google-mail-migration-manifest.json','utf8'));
 assert.equal(createHash('sha256').update(migration).digest('hex'),manifest.migration_sha256);
 const before=(await db.query(`select (select count(*) from public.payment_transactions) payments,(select count(*) from public.fulfillment_client_members) memberships,(select count(*) from app_private.fulfillment_staff_mail_events) events`)).rows[0];
 await db.exec(migration);
 const after=(await db.query(`select (select count(*) from public.payment_transactions) payments,(select count(*) from public.fulfillment_client_members) memberships,(select count(*) from app_private.fulfillment_staff_mail_events) events`)).rows[0];assert.deepEqual(after,before);
 const grants=(await db.query(`select has_function_privilege('anon','public.begin_google_mail_connection(text,integer,text,text,text,uuid)','execute') anon_begin,has_function_privilege('authenticated','public.save_google_mail_connection(uuid,jsonb)','execute') browser_save,has_function_privilege('service_role','public.save_google_mail_connection(uuid,jsonb)','execute') worker_save`)).rows[0];
 assert.deepEqual(grants,{anon_begin:false,browser_save:false,worker_save:true});
 await assert.rejects(()=>db.exec(migration),/already present|already exists|prerequisite changed; stop release/);await db.exec('rollback');
 writeFileSync('tmp/google-mail-main-rehearsal-verification.json',JSON.stringify({status:'passed',source_sha256:manifest.source_sha256,migration_sha256:manifest.migration_sha256,exact_main_definitions:true,hosted:false,real_google_request:false,existing_memberships_preserved:true,payments_unchanged:true,existing_mail_events_preserved:true,grants,duplicate_install_rejected:true},null,2));
 console.log('Exact Main invitation definitions and guarded update passed offline rehearsal.');
}catch(e){console.error(JSON.stringify({status:'failed',code:e.code,message:e.message,where:e.where}));process.exitCode=1;}finally{await db.close();}
