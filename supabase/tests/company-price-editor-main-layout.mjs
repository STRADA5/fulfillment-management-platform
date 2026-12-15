// Rehearse the exact guarded migration against Main's access function definitions,
// with entirely fictional rows in an in-memory database. No hosted writes.
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {seedCompanyPriceEditor,editorId as id} from './helpers/company-price-editor-fixture.mjs';
assert.equal(process.argv.length,2);const db=new PGlite({extensions:{pgcrypto}});
try{
 const p=JSON.parse(readFileSync('tmp/company-price-editor-preflight.json','utf8'));
 const f=await seedCompanyPriceEditor(db,{beforeEditor:async target=>{for(const fn of p.functions)await target.exec(fn.definition.replace(/^CREATE FUNCTION /,'CREATE OR REPLACE FUNCTION '));},editorMigration:readFileSync('tmp/company-price-editor-hosted-migration.sql','utf8')});
 await f.actor(f.manager);const saved=await f.save(f.supplier,f.book,1,id(900),f.change());
 assert.equal(saved.stock_changed,false);assert.equal(saved.invoices_changed,false);assert.equal(saved.payments_changed,false);
 console.log(JSON.stringify({status:'passed',hosted:false,guarded_migration:true,main_access_definitions:true,synthetic_save:true}));
}catch(e){console.error(JSON.stringify({status:'failed',code:e.code,message:e.message,where:e.where}));process.exitCode=1;}finally{await db.close();}
