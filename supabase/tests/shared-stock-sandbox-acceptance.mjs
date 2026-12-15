// Explicit Stripe sandbox acceptance. All order state belongs to a disposable
// loopback database. The default synthetic cohort never invokes this module.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { isAbsolute } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import Stripe from 'stripe';
import { chromium } from 'playwright-core';
import { paymentEvidence } from '../../src/lib/integrations/stripe-core.ts';
import { stopOwnedProcess } from './helpers/postgrest-local.mjs';

const exec = promisify(execFile);
const literal = value => `'${String(value).replaceAll("'", "''")}'`;

export async function acceptSharedStockSandbox({ adapter, owner, account, buyer, seller, request, order, store, custodian }) {
  const cli = process.env.STRADA_SANDBOX_STRIPE_CLI;
  const accountId = process.env.STRADA_SANDBOX_STRIPE_ACCOUNT;
  assert.ok(cli && isAbsolute(cli));
  assert.match(accountId ?? '', /^acct_[a-zA-Z0-9]+$/);
  const cliEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^stripe_api_key$/i.test(key)));
  async function stripeCommand(args) {
    const result = await exec(cli, args, { windowsHide: true, env: cliEnv, timeout: 45_000 });
    return JSON.parse(result.stdout);
  }

  const [merchant, balance] = await Promise.all([
    stripeCommand(['get', '/v1/account']), stripeCommand(['get', '/v1/balance']),
  ]);
  assert.equal(merchant.id, accountId, 'CLI is connected to a different account');
  assert.equal(balance.livemode, false, 'The connected account is not in test mode');
  const provider = randomUUID();
  const actorClaims = actor => `set local role authenticated; set local request.jwt.claim.role='authenticated';
    set local request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
  const serviceClaims = `reset role; set local request.jwt.claim.role='service_role';
    set local request.jwt.claims='{"role":"service_role"}';`;

  await adapter.withRolledBackSql('', async query => {
    await query(`insert into public.payment_providers(id,tenant_id,provider_type,status,display_name,environment,
      onboarding_status,health_status,external_account_id,config_public)
      values('${provider}','${owner}','stripe_direct','active','Strada Vitality sandbox','test','connected',
        'healthy','${accountId}','{"testMode":true}');
      insert into app_private.shared_stock_test_payment_accounts values('${account}','${provider}');`);
    await query(actorClaims(buyer));
    const { rows: [{ payment }] } = await query(`select public.begin_shared_stock_test_payment('${account}','${request}','${provider}') as payment`);
    assert.equal(payment.order_id, order);
    assert.ok(Number.isSafeInteger(payment.amount_cents) && payment.amount_cents > 0);
    const tx = payment.payment_transaction_id;
    await query(serviceClaims);

    let listener, browser, secret, session, webhook;
    let paymentReceived, webhookError;
    const bridge = createServer(async (incoming, response) => {
      try {
        if (incoming.method === 'GET' && incoming.url === '/complete') {
          response.writeHead(200, { 'Content-Type': 'text/plain' }).end('Returned from Stripe sandbox checkout.'); return;
        }
        if (incoming.method !== 'POST' || incoming.url !== '/stripe' || !session || !secret) {
          response.writeHead(404).end(); return;
        }
        const chunks = [];
        let size = 0;
        for await (const chunk of incoming) {
          size += chunk.length;
          assert.ok(size <= 512_000);
          chunks.push(chunk);
        }
        const body = Buffer.concat(chunks);
        const event = await new Stripe('rk_test_local_signature_only').webhooks.constructEventAsync(
          body, incoming.headers['stripe-signature'], secret, 300, Stripe.createSubtleCryptoProvider());
        if (event.data.object.id !== session.id) { response.writeHead(200).end(); return; }
        const evidence = paymentEvidence(event, { tenantId: owner, providerId: provider, providerType: 'stripe_direct',
          accountId, environment: 'test' });
        assert.equal(event.type, 'checkout.session.completed');
        assert.equal(evidence.status, 'paid');
        assert.equal(evidence.amountCents, payment.amount_cents);
        assert.equal(evidence.metadata.order_id, order);
        assert.equal(evidence.metadata.payment_transaction_id, tx);
        assert.equal(evidence.metadata.checkout_source, 'shared_stock_test');
        const payloadHash = createHash('sha256').update(body).digest('hex');
        const settle = `select reason from public.process_verified_payment_webhook('stripe_direct',${literal(session.id)},
          ${literal(event.id)},'checkout.session.completed','paid',${literal(JSON.stringify(event.data.object))}::jsonb,
          '${owner}','${order}','${tx}','${provider}','${accountId}',${evidence.amountCents},'USD','${payloadHash}')`;
        assert.ok(['synced', 'already-processed'].includes((await query(settle)).rows[0].reason));
        const release = `select public.release_shared_stock_test_payment('${order}','${tx}',${literal(event.id)}) as released`;
        assert.equal((await query(release)).rows[0].released, true);
        assert.equal((await query(settle)).rows[0].reason, 'already-processed');
        assert.equal((await query(release)).rows[0].released, true);
        paymentReceived = event.id;
        response.writeHead(200).end();
      } catch (error) {
        webhookError = error;
        response.writeHead(500).end();
      }
    });
    try {
      await new Promise((resolve, reject) => { bridge.once('error', reject); bridge.listen(0, '127.0.0.1', resolve); });
      const returnUrl = `http://127.0.0.1:${bridge.address().port}/complete`;
      listener = spawn(cli, ['listen', '--events', 'checkout.session.completed', '--forward-to',
        `http://127.0.0.1:${bridge.address().port}/stripe`, '--color', 'off'],
      { env: cliEnv, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let listenerOutput = '';
      for (const stream of [listener.stdout, listener.stderr]) stream.on('data', chunk => {
        listenerOutput = (listenerOutput + chunk).slice(-8000);
        secret ??= listenerOutput.match(/whsec_[a-zA-Z0-9]+/)?.[0];
      });
      listener.on('error', error => { webhookError = error; });
      for (let i = 0; i < 120 && !secret && !webhookError && listener.exitCode === null; i++) await delay(250);
      assert.ok(secret, 'Stripe CLI did not establish a signed sandbox webhook listener');

      const fields = {
        mode: 'payment', 'payment_method_types[0]': 'card', 'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': String(payment.amount_cents),
        'line_items[0][price_data][product_data][name]': 'Strada Fulfillment sandbox acceptance',
        'metadata[tenant_id]': owner, 'metadata[tenant_payment_provider_id]': provider, 'metadata[order_id]': order,
        'metadata[payment_transaction_id]': tx, 'metadata[checkout_source]': 'shared_stock_test',
        success_url: returnUrl, cancel_url: returnUrl,
      };
      session = await stripeCommand(['post', '/v1/checkout/sessions', '--idempotency', `shared-stock-test:${tx}`,
        ...Object.entries(fields).flatMap(([key, value]) => ['-d', `${key}=${value}`])]);
      assert.equal(session.livemode, false);
      assert.match(session.id, /^cs_test_[a-zA-Z0-9]+$/);
      console.log(JSON.stringify({ sandbox_checkout_created: session.id, amount_cents: payment.amount_cents }));
      const checkout = new URL(session.url);
      assert.equal(checkout.origin, 'https://checkout.stripe.com');
      assert.equal((await query(`select public.attach_shared_stock_test_session('${tx}','${provider}',${literal(session.id)}) as attached`)).rows[0].attached, true);

      browser = await chromium.launch({ channel: 'msedge', headless: true });
      const page = await browser.newPage();
      try {
        await page.goto(checkout.href, { waitUntil: 'domcontentloaded' });
        await page.locator('#email').fill('sandbox-buyer@example.com');
        await page.locator('#cardNumber').fill('4242424242424242');
        await page.locator('#cardExpiry').fill('1234');
        await page.locator('#cardCvc').fill('123');
        await page.locator('#billingName').fill('Sandbox Buyer');
        const postal = page.locator('#billingPostalCode');
        if (await postal.isVisible()) await postal.fill('10001');
        const saveDetails = page.locator('#enableStripePass');
        if (await saveDetails.isVisible() && await saveDetails.isChecked()) await saveDetails.uncheck();
        await page.getByRole('button', { name: /^pay(?:\s*processing)?$/i }).click();
      } catch {
        const latest = await stripeCommand(['get', `/v1/checkout/sessions/${session.id}`]);
        if (latest.payment_status !== 'paid') throw new Error('Stripe Checkout did not complete the browser payment');
      }
      for (let i = 0; i < 180 && !paymentReceived && !webhookError; i++) await delay(250);
      if (webhookError) throw webhookError;
      assert.ok(paymentReceived, 'Matching signed Checkout completion was not received');
      const confirmed = await stripeCommand(['get', `/v1/checkout/sessions/${session.id}`]);
      assert.equal(confirmed.livemode, false);
      assert.equal(confirmed.payment_status, 'paid');
      await query(actorClaims(seller));
      const { rows: [{ snapshot }] } = await query(`select public.read_fulfillment_packing_snapshot('${owner}',
        ${custodian ? literal(custodian) : 'null'},'${store}','${order}') as snapshot`);
      assert.deepEqual(snapshot.lines.map(line => line.units_per_pack).sort((a, b) => a - b), [6, 12]);
      assert.ok(snapshot.lines.every(line => line.supplier_lot_number));
      console.log(JSON.stringify({ sandbox_payment: 'paid', amount_cents: payment.amount_cents,
        stripe_checkout: session.id, signed_delivery: paymentReceived, packing_sizes: [6, 12] }));
    } finally {
      await browser?.close();
      await stopOwnedProcess(listener);
      if (bridge.listening) { bridge.closeAllConnections(); await new Promise(resolve => bridge.close(resolve)); }
    }
  });
}
