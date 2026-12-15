import assert from 'node:assert/strict';
import Stripe from 'npm:stripe@22.6.0';

const entry = Deno.args[0];
assert.ok(entry);
const secret = 'whsec_synthetic_edge_runtime';
const names = {
  SUPABASE_URL: 'https://rbxvghvorigabalaziie.supabase.co',
  SUPABASE_SECRET_KEYS: JSON.stringify({ default: 'sb_secret_synthetic' }),
  SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: 'sb_publishable_synthetic' }),
  SHARED_STOCK_STRIPE_LIVE_API_KEY: 'rk_live_synthetic',
  SHARED_STOCK_STRIPE_LIVE_WEBHOOK_SECRET: secret,
};
for (const [key, value] of Object.entries(names)) Deno.env.set(key, value);

let handler;
Deno.serve = (callback) => { handler = callback; };
await import(entry);
assert.ok(handler);
const url = 'http://localhost/functions/v1/strada-live-stripe-webhook';
const stripe = new Stripe(names.SHARED_STOCK_STRIPE_LIVE_API_KEY);
const event = {
  id: 'evt_synthetic_edge', type: 'checkout.session.completed',
  created: Math.floor(Date.now() / 1000), livemode: true,
  data: { object: { id: 'cs_live_synthetic', object: 'checkout.session', metadata: {} } },
};
const send = (payload, signature) => handler(new Request(url, {
  method: 'POST', body: payload, headers: signature ? { 'stripe-signature': signature } : {},
}));
const sign = (payload) => stripe.webhooks.generateTestHeaderStringAsync({ payload, secret });
const payload = JSON.stringify(event);
assert.equal((await handler(new Request(url))).status, 405);
assert.equal((await handler(new Request(`${url}/extra`, { method: 'POST' }))).status, 404);
assert.equal((await send(payload)).status, 400);
assert.equal((await send(payload, 'invalid')).status, 400);
assert.equal((await send(payload + ' ', await sign(payload))).status, 400);
assert.equal((await send('x'.repeat(262145), 'invalid')).status, 413);
const testPayload = JSON.stringify({ ...event, livemode: false });
assert.equal((await send(testPayload, await sign(testPayload))).status, 503);
const accepted = await send(payload, await sign(payload));
assert.equal(accepted.status, 200);
assert.deepEqual(await accepted.json(), { received: true, ignored: 'unrelated-merchant-event' });
console.log('Stripe callback runtime passed all eight checks with network permission disabled.');
