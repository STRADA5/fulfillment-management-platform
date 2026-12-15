import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

let checks=0;const check=(v,m)=>{assert.ok(v,m);checks++;};
const db = new PGlite({ extensions: { pgcrypto } });
const id = (n) => `fa130000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [owner, staff, provider, otherProvider, outsider, viewer] = [1, 2, 3, 4, 5, 6].map(id);
const [client, otherClient, operator, otherOperator, providerId, otherProviderId, relation, otherRelation] =
  [11, 12, 13, 14, 21, 22, 31, 32].map(id);
const claim = (user) => db.query("select set_config('request.jwt.claims', $1, false)",
  [JSON.stringify({ sub: user, role: "authenticated" })]);
const list = async () => (await db.query("select public.list_fulfillment_message_boards() as value")).rows[0].value;
const read = async (tenant, board, before = null) => (await db.query(
  "select public.read_fulfillment_messages($1, $2, $3) as value", [tenant, board, before])).rows[0].value;
const post = async (tenant, board, request, body) => (await db.query(
  "select public.post_fulfillment_message($1, $2, $3, $4) as value", [tenant, board, request, body])).rows[0].value;
const denied = (error) => error.code === "42501";

try {
  for (const file of [
    "./auth-shim.sql",
    "../migrations/20261015002504_standalone_fulfillment_extraction.sql",
    "../proposed-fulfillment-messages.sql",
  ]) {
    await db.exec(readFileSync(new URL(file, import.meta.url), "utf8"));
  }
  await db.exec(readFileSync('supabase/proposed-message-notifications.sql','utf8'));
  for (const [index, user] of [owner, staff, provider, otherProvider, outsider, viewer].entries()) {
    await db.query("insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())",
      [user, `staff-${index}@example.test`]);
  }
  for (const [index, tenant] of [client, otherClient, operator, otherOperator].entries()) {
    await db.query("insert into public.tenants (id, name, slug, support_email) values ($1,$2,$3,$4)",
      [tenant, `Business ${index}`, `test-${index}`, `desk-${index}@example.test`]);
  }
  await db.query(`insert into public.fulfillment_client_entitlements (client_tenant_id, activated_by)
    values ($1,$3), ($2,$3)`, [client, otherClient, owner]);
  await db.query(`insert into public.fulfillment_client_members (client_tenant_id,user_id,role,created_by)
    values ($1,$3,'client_owner',$3), ($1,$4,'salesperson',$3), ($2,$5,'client_owner',$3)`,
  [client, otherClient, owner, staff, outsider]);
  await db.query(`insert into public.fulfillment_provider_accounts (id,operator_tenant_id,account_kind,status)
    values ($1,$3,'external','active'), ($2,$4,'external','active')`, [providerId, otherProviderId, operator, otherOperator]);
  await db.query(`insert into public.fulfillment_provider_members (provider_id,user_id,role,created_by)
    values ($1,$3,'warehouse_staff',$5), ($2,$4,'provider_manager',$5), ($1,$6,'viewer',$5)`,
  [providerId, otherProviderId, provider, otherProvider, owner, viewer]);
  await db.query(`insert into public.fulfillment_provider_services (provider_id,service_key,status)
    values ($1,'fulfillment','enabled'), ($2,'fulfillment','enabled')`, [providerId, otherProviderId]);
  await db.query(`insert into public.fulfillment_client_relationships (id,provider_id,client_tenant_id,status,requested_by,accepted_by,accepted_at)
    values ($1,$3,$5,'active',$6,$6,now()), ($2,$4,$5,'active',$6,$6,now())`,
  [relation, otherRelation, providerId, otherProviderId, client, owner]);
  await db.query(`insert into public.fulfillment_client_services (relationship_id,service_key,status)
    values ($1,'fulfillment','enabled'), ($2,'fulfillment','enabled')`, [relation, otherRelation]);

  await db.exec("set role anon");
  await assert.rejects(list, denied);
  await db.exec("set role authenticated");
  await claim(owner);
  assert.equal((await list()).length, 3);
  const beforeMessages=await db.query('select public.read_fulfillment_message_notifications() value');check(beforeMessages.rows[0].value.total===0,'new company starts at zero without fabricated messages');
  assert.equal(await post(client, null, id(41), " Team-only message "), id(41));
  assert.equal(await post(client, null, id(41), "Team-only message"), id(41));
  await assert.rejects(() => post(client, relation, id(41), "Team-only message"), { code: "23505" });
  await assert.rejects(() => post(client, relation, id(42), "\r\n\t"), { code: "22023" });
  await assert.rejects(() => db.query("select * from app_private.fulfillment_messages"), denied);
  await post(client, relation, id(42), "Support question");
  assert.equal((await read(client, null)).length, 1);

  await claim(staff);
  assert.equal((await read(client, null))[0].body, "Team-only message");
  await post(client, null, id(43), "Client staff reply");
  const firstPage = await read(client, null);
  assert.deepEqual((await read(client, null, firstPage[0].id)).map((m) => m.body), ["Team-only message"]);

  await claim(provider);
  assert.deepEqual((await list()).map((b) => b.relationship_id), [relation]);
  assert.equal((await read(client, relation))[0].body, "Support question");
  await assert.rejects(() => read(client, null), denied);
  await assert.rejects(() => post(client, null, id(44), "Provider team intrusion"), denied);
  await assert.rejects(() => read(client, otherRelation), denied);
  await post(client, relation, id(44), "Provider reply");

  await claim(otherProvider);
  assert.deepEqual(await read(client, otherRelation), []);
  await assert.rejects(() => read(client, relation), denied);
  await claim(outsider);
  assert.deepEqual((await list()).map((b) => b.tenant_id), [otherClient]);
  await assert.rejects(() => read(client, null), denied);
  await assert.rejects(() => post(otherClient, relation, id(45), "Wrong client"), denied);
  await claim(viewer);
  assert.deepEqual(await list(), []);
  await claim(owner);
  const support = await read(client, relation);
  assert.deepEqual(support.map((m) => [m.body, m.author_side, m.mine]), [
    ["Provider reply", "provider", false], ["Support question", "client", true],
  ]);
  assert.equal((await read(client, null)).length, 2);


  const notifications=async()=>(await db.query('select public.read_fulfillment_message_notifications() value')).rows[0].value;
  const mark=async(t,b,m)=>(await db.query('select public.mark_fulfillment_messages_read($1,$2,$3) value',[t,b,m])).rows[0].value;
  let alerts=await notifications();check(alerts.total===2,'only other authors count unread');check(alerts.boards.length===2,'team and support remain separate');
  const team=await read(client,null),reply=(await read(client,relation))[0];
  await assert.rejects(()=>mark(client,null,reply.id),e=>e.code==='22023');checks++;
  let receipt=await mark(client,null,team[0].id);check(receipt.last_read_id===team[0].id,'own board visible position saved');check((await notifications()).total===1,'support unread stays separate');
  await mark(client,relation,reply.id);check((await notifications()).total===0,'reading both boards clears own badges');
  receipt=await mark(client,null,team.at(-1).id);check(receipt.last_read_id===team[0].id,'old page cannot move cursor backwards');
  await claim(provider);check((await notifications()).total===1,'sender never gets own-reply alerts');await assert.rejects(()=>mark(client,null,team[0].id),denied);checks++;await assert.rejects(()=>mark(otherClient,relation,reply.id),denied);checks++;
  await post(client,relation,id(49),'Another fictional reply');await claim(owner);check((await notifications()).total===1,'new reply becomes unread after read');
  check(!JSON.stringify(await notifications()).includes('Another fictional reply'),'notification does not copy private message body');
  await assert.rejects(()=>db.query('select * from app_private.fulfillment_message_read_positions'),denied);checks++;
  await db.exec("reset role");
  await db.query("update public.fulfillment_client_relationships set status='revoked' where id=$1", [relation]);
  await db.exec("set role authenticated");
  await claim(provider);
  await assert.rejects(() => read(client, relation), denied);
  await assert.rejects(() => post(client, relation, id(46), "Revoked reply"), denied);
  await claim(owner);
  assert.equal((await read(client, null)).length, 2);
  await assert.rejects(() => read(client, relation), denied);
  await db.exec("reset role");
  await db.query("update public.fulfillment_client_members set status='disabled' where user_id=$1", [staff]);
  await db.exec("set role authenticated");
  await claim(staff);
  assert.deepEqual(await list(), []);
  await assert.rejects(() => read(client, null), denied);
  check((await notifications()).total===0,'revoked staff see no unread messages');
  console.log(JSON.stringify({status:'passed',checks,hosted:false,real_messages_sent:0}));
} finally {
  await db.close();
}
