import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, cp, symlink, rm, mkdir, readFile, writeFile, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve, sep } from "node:path";
import {fileURLToPath} from 'node:url';
import { setTimeout as delay } from "node:timers/promises";
import {runtimeBuildPlan,configureTurbopackCopy,assertOwnedRuntimeDirectory} from './helpers/runtime-build-plan.mjs';
import {createHash,createHmac} from 'node:crypto';
import {checkoutModeRuntime,checkoutModeAccount} from './fixtures/checkout-mode-runtime.mjs';
import {checkoutOriginalRuntime,checkoutOriginalKey} from './fixtures/checkout-original-runtime.mjs';
import {panamaScope,receivingScope,qualityManagerScope} from './fixtures/panama-inspection-runtime.mjs';

// Builds and runs a disposable copy with synthetic public settings. Copying a
// real build would retain inlined public settings from .env.local. No .env files
// or integration secrets enter this directory or these child processes.
const engine = process.env.STRADA_RUNTIME_ENGINE ?? "vinext";
const workspace=fileURLToPath(new URL('../',import.meta.url));
assert.equal(await realpath(resolve('.')),await realpath(workspace),'Run the isolated check from this checkout, not an arbitrary directory.');
const buildPlan=runtimeBuildPlan({engine,nextBundler:process.env.STRADA_NEXT_BUNDLER,workspace,temporaryDirectory:tmpdir()});
const port = engine === "next" ? 3298 : 3296;
const base = `http://127.0.0.1:${port}`;
const ref = "abcdefghijklmnopqrst";
const squareProvider = "12345678-1111-4111-8111-111111111111";
const squareNotification = `https://square.example.invalid/api/payments/square/webhook/${squareProvider}`;
const squareSignatureKey = "synthetic-square-runtime-only";
const user = { id: "00000000-0000-4000-8000-000000000099", aud: "authenticated",
  role: "authenticated", email: "operator@example.invalid", is_anonymous: false,
  created_at: "2026-01-01T00:00:00Z", app_metadata: {}, user_metadata: {} };
const exp = Math.floor(Date.now()/1000) + 3600;
const token = [ { alg: "HS256", typ: "JWT" }, { sub: user.id, role: "authenticated", exp } ]
  .map(part => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".") + ".synthetic";
const session = { access_token: token, refresh_token: "synthetic", expires_at: exp,
  expires_in: 3600, token_type: "bearer", user };
const cookie = `sb-${ref}-auth-token=base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
const inspectionChecks = process.env.STRADA_PANAMA_INSPECTION_CHECKS === "1";
const receivingChecks = process.env.STRADA_PANAMA_RECEIVING_CHECKS === "1";
const privatePilotOfferChecks = process.env.STRADA_PRIVATE_PILOT_OFFER_CHECKS === "1";
const inspectionReleaseSource = process.env.STRADA_PANAMA_PILOT_SOURCE;
const launchReleaseSource = process.env.SOLSEAL_CLIENT_LAUNCH_SOURCE;
const invitationRecoverySource = process.env.SOLSEAL_INVITATION_CONFIRMATION_SOURCE;
assert.ok(!invitationRecoverySource || (process.env.STRADA_LOGIN_LANGUAGE_CHECKS === '1' && !launchReleaseSource && !inspectionReleaseSource), 'An invitation recovery source requires only the focused local sign-in checks.');
if (invitationRecoverySource) assert.ok((await realpath(invitationRecoverySource)).startsWith(join(await realpath(workspace), 'coverage', 'solseal-release') + sep), 'Invitation checks require an owned staged source.');

assert.ok(!launchReleaseSource || ((process.env.STRADA_CLIENT_ONBOARDING_CHECKS === '1'||process.env.STRADA_SIMPLE_CLIENT_CHECKS==='1'||process.env.STRADA_BACKORDER_BROWSER_CHECKS==='1') && !inspectionReleaseSource), 'A launch source requires its focused client checks.');
if (launchReleaseSource) assert.ok((await realpath(launchReleaseSource)).startsWith(join(await realpath(workspace),'coverage','solseal-release') + sep), 'Launch checks must use an owned staged source directory.');
assert.ok(!inspectionReleaseSource || inspectionChecks || receivingChecks || privatePilotOfferChecks, "Use the staged source only for focused pilot checks.");
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  ["path", "pathext", "systemroot", "windir", "temp", "tmp", "userprofile", "appdata",
    "localappdata", "comspec", "number_of_processors", "processor_architecture"].includes(key.toLowerCase())));
Object.assign(env, { NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
  STRADA_INVITATION_FLOW_CHECKS:process.env.STRADA_INVITATION_FLOW_CHECKS==='1'?'1':'0',
  STRADA_REVIEWED_SPEC_CHECKS:process.env.STRADA_REVIEWED_SPEC_CHECKS==='1'?'1':'0',
  STRADA_CORRECTION_CHECKS:process.env.STRADA_CORRECTION_CHECKS==='1'?'1':'0',
  STRADA_ONBOARDING_CHECKS:process.env.STRADA_ONBOARDING_CHECKS==='1'?'1':'0',
  STRADA_APPROVAL_CHECKS:process.env.STRADA_APPROVAL_CHECKS==='1'?'1':'0',
  STRADA_SETUP_CHECKS:process.env.STRADA_SETUP_CHECKS==='1'?'1':'0',
  STRADA_PORTAL_SETTINGS_CHECKS:process.env.STRADA_PORTAL_SETTINGS_CHECKS==='1'?'1':'0',
  STRADA_SOURCE_CHECKS:process.env.STRADA_SOURCE_CHECKS==='1'?'1':'0',
  STRADA_LOCATION_SETUP_CHECKS:process.env.STRADA_LOCATION_SETUP_CHECKS==='1'?'1':'0',
  STRADA_CLIENT_ONBOARDING_CHECKS:process.env.STRADA_CLIENT_ONBOARDING_CHECKS==='1'?'1':'0',
  STRADA_CLIENT_PURCHASING_CHECKS:process.env.STRADA_CLIENT_PURCHASING_CHECKS==='1'?'1':'0',
  STRADA_SIMPLE_CLIENT_CHECKS:process.env.STRADA_SIMPLE_CLIENT_CHECKS==='1'?'1':'0',
  STRADA_BACKORDER_BROWSER_CHECKS:process.env.STRADA_BACKORDER_BROWSER_CHECKS==='1'?'1':'0',
  STRADA_MIXED_CART_SCREEN_CHECKS:process.env.STRADA_MIXED_CART_SCREEN_CHECKS==='1'?'1':'0',
  STRADA_MIXED_POLICY_SCREEN_CHECKS:process.env.STRADA_MIXED_POLICY_SCREEN_CHECKS==='1'?'1':'0',
  SUPABASE_PROJECT_REF: ref, NEXT_PUBLIC_SUPABASE_URL: `https://${ref}.supabase.co`,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_synthetic_fixture", APP_ORIGIN: base,
  CLIENT_ONBOARDING_EMAIL: "onboarding+solseal@example.test",
  SQUARE_MERCHANT_BINDINGS_JSON: JSON.stringify([{ providerId: squareProvider, tenantId: "12345678-2222-4222-8222-222222222222", providerType: "square", environment: "test", accountId: "synthetic_merchant", locationId: "synthetic_location", accessToken: "synthetic-square-token", webhookSignatureKey: squareSignatureKey, webhookNotificationUrl: squareNotification }]),
  ...(process.env.STRADA_CLIENT_ONBOARDING_CHECKS==='1'?{SUPABASE_SECRET_KEY:'sb_secret_synthetic_offline_branding'}:{}),
  NODE_OPTIONS: `--import=${new URL("./fixtures/offline-runtime.mjs", import.meta.url).href}` });
if (inspectionChecks || receivingChecks) Object.assign(env, {
  STRADA_PANAMA_INSPECTION_CHECKS: "1",
  FULFILLMENT_PANAMA_INSPECTION_SCOPE: JSON.stringify(panamaScope),
});
if (receivingChecks) {
  env.FULFILLMENT_PANAMA_RECEIVING_SCOPE = JSON.stringify(receivingScope);
  env.FULFILLMENT_PANAMA_QUALITY_MANAGER_SCOPE = JSON.stringify(qualityManagerScope);
}
if (privatePilotOfferChecks) env.STRADA_PRIVATE_PILOT_OFFER_CHECKS = "1";
await mkdir(buildPlan.parent,{recursive:true});
if(buildPlan.sharedRoot)assert.equal(await realpath(buildPlan.parent),join(await realpath(workspace),'coverage','runtime-turbopack'),'The generated-copy parent must not escape through a junction.');
const root = await mkdtemp(join(buildPlan.parent,buildPlan.prefix));
assertOwnedRuntimeDirectory(root,buildPlan);
let child;
let logs = "";
function capture(process) {
  process.stdout.on("data", bytes => { logs = (logs + bytes.toString()).slice(-16000); });
  process.stderr.on("data", bytes => { logs = (logs + bytes.toString()).slice(-16000); });
}
try {
  for (const file of ["src", "public", "package.json", "tsconfig.json", "postcss.config.mjs", "vite.config.ts", "next.config.ts"]) {
    await cp(resolve(invitationRecoverySource ?? launchReleaseSource ?? inspectionReleaseSource ?? ".", file), join(root, file), { recursive: true });
  }
  await symlink(resolve("node_modules"), join(root, "node_modules"), "junction");
  if(buildPlan.sharedRoot){
    const copiedConfig=join(root,'next.config.ts');
    await writeFile(copiedConfig,configureTurbopackCopy(await readFile(copiedConfig,'utf8'),buildPlan.sharedRoot));
  }
  const cli = resolve(engine === "next" ? "node_modules/next/dist/bin/next" : "node_modules/vinext/dist/cli.js");
  // Legacy Next checks retain webpack. Opt-in Turbopack uses a checked parent
  // root covering only this checkout and its fictional generated copy.
  const build = spawn(process.execPath, [cli,...buildPlan.buildArgs], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  capture(build);
  const buildExit = await new Promise((done, reject) => { build.once("error", reject); build.once("exit", done); });
  assert.equal(buildExit, 0, `offline ${engine} build succeeds\n${logs}`);
  console.log(`Offline ${buildPlan.label} production build passed.`);
  logs = "";
  child = spawn(process.execPath, [cli, "start", "--port", String(port), "--hostname", "127.0.0.1"],
    { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  capture(child);
  let ready = false;
  let lastResponse = "";
  for (let attempt = 0; attempt < 300; attempt++) {
    if (child.exitCode !== null) throw new Error(`Offline runtime exited before startup.\n${logs}`);
    try {
      const response = await fetch(base + "/login");
      lastResponse = `${response.status} ${(await response.text()).slice(-1000)}`;
      if (response.status === 200) { ready = true; break; }
    } catch (error) { lastResponse = String(error); }
    await delay(100);
  }
  assert.ok(ready, `runtime starts\n${logs}\nlast response: ${lastResponse}`);
  if(process.env.STRADA_SIMPLE_CLIENT_CHECKS==='1'){
    const {runSimpleClientBrowser}=await import('./client-simple-browser.mjs');await runSimpleClientBrowser(base,cookie);
  }
  if(process.env.STRADA_BACKORDER_BROWSER_CHECKS==='1'){
    const {runBackorderBrowser}=await import('./backorder-browser.mjs');await runBackorderBrowser(base,cookie);
  }
  if(process.env.STRADA_CLIENT_PURCHASING_CHECKS==='1'){
    const {runClientPurchasingBrowser}=await import('./client-purchasing-browser.mjs');await runClientPurchasingBrowser(base,cookie);
  }
  if (inspectionChecks) {
    const { runPanamaInspectionChecks } = await import("./browser-panama-inspection.mjs");
    await runPanamaInspectionChecks({ base, ref, cookie, session });
    console.log("Panama City inspection browser checks passed.");
  }
  if (receivingChecks) {
    const { runPanamaReceivingChecks } = await import("./browser-panama-receiving.mjs");
    await runPanamaReceivingChecks({ base, ref, cookie, session });
    console.log("Panama City receiving access browser checks passed.");
  }
  if (privatePilotOfferChecks) {
    const { chromium } = await import("playwright-core");
    const browser = await chromium.launch({ channel: "msedge", headless: true });
    try {
      const context = await browser.newContext({ serviceWorkers: "block" });
      await context.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
      const split = cookie.indexOf("=");
      await context.addCookies([{ name: cookie.slice(0, split), value: cookie.slice(split + 1), url: base, httpOnly: true, sameSite: "Lax" }]);
      const page = await context.newPage();
      const path = base + "/fulfillment/buyers/pilot-offers?client=00000000-0000-4000-8000-000000000071&account=00000000-0000-4000-8000-0000000000";
      await page.goto(path + "73");
      await page.getByRole("alert").filter({ hasText: "Offer review is unavailable" }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Approve both private offers" }).count(), 0);
      await page.goto(path + "72");
      await page.getByRole("heading", { name: "Fictional pilot buyer · Tier 2" }).waitFor();
      await page.getByText("$25.18", { exact: false }).waitFor();
      const confirm = page.getByRole("checkbox");
      assert.equal(await confirm.isChecked(), false);
      await confirm.check();
      await page.getByRole("button", { name: "Approve both private offers" }).click();
      await page.getByRole("status").filter({ hasText: "Both private offers were recorded" }).waitFor();
    } finally {
      await browser.close();
    }
    console.log("Private pilot offer browser checks passed.");
  }
  if (launchReleaseSource) {
    const homepage = await fetch(base + '/', {redirect:'manual'});
    assert.equal(homepage.status,200);assert.match(await homepage.text(),/SolSeal OS/);
    const anonymous=await fetch(base+'/fulfillment',{redirect:'manual'});
    assert.ok([302,303,307,308].includes(anonymous.status));assert.equal(new URL(anonymous.headers.get('location'),base).pathname,'/login');
    const entry=await fetch(base+'/fulfillment',{headers:{Cookie:cookie}});
    assert.equal(entry.status,200);assert.match(entry.headers.get('cache-control')??'',/no-store/);
    const html=await entry.text();assert.match(html,/Synthetic warehouse/);assert.doesNotMatch(html,/href="\/fulfillment\/messages/);
    const forbidden=await fetch(base+'/fulfillment/00000000-0000-4000-8000-000000000002',{headers:{Cookie:cookie}});assert.equal(forbidden.status,404);
    if(process.env.STRADA_CLIENT_ONBOARDING_CHECKS==='1'){const {runClientOnboardingBrowser}=await import('./client-onboarding-browser.mjs');await runClientOnboardingBrowser(base,cookie);}
    console.log(process.env.STRADA_BACKORDER_BROWSER_CHECKS==='1'?`${buildPlan.label} staged backorders: public access, app sign-in, client isolation and backorder browser checks passed with synthetic transport.`:process.env.STRADA_SIMPLE_CLIENT_CHECKS==='1'?`${buildPlan.label} exact staged client UI: public homepage, app sign-in, client isolation and simplified client navigation passed. All backend transport is synthetic.`:`${buildPlan.label} exact staged launch: public homepage, app sign-in, client isolation, onboarding recovery, company logo persistence and explicit owner acceptance passed. All backend transport is synthetic.`);
  }
  if (!inspectionReleaseSource && !launchReleaseSource && process.env.STRADA_CLIENT_PURCHASING_CHECKS!=='1'&&process.env.STRADA_SIMPLE_CLIENT_CHECKS!=='1'&&process.env.STRADA_BACKORDER_BROWSER_CHECKS!=='1') {
  if (process.env.STRADA_LOCATION_SETUP_CHECKS === "1") {
    const { chromium } = await import("playwright-core");
    const browser = await chromium.launch({ channel: "msedge", headless: true });
    try {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
      await context.route("**/*", (route) => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
      const split = cookie.indexOf("=");
      await context.addCookies([{ name: cookie.slice(0, split), value: cookie.slice(split + 1), url: base, httpOnly: true, sameSite: "Lax" }]);
      const page = await context.newPage();
      const staffPath = "/fulfillment/inventory?provider=00000000-0000-4000-8000-000000000095";
      const staffResponse = await page.goto(base + staffPath);
      assert.equal(staffResponse.status(), 200);
      await page.getByText("Warehouse staff access is active.", { exact: false }).waitFor();
      assert.equal(await page.getByRole("link", { name: /Synthetic staff provider/ }).count(), 0);
      assert.equal(await page.getByRole("button", { name: "Create location" }).count(), 0);
      assert.equal(await page.getByRole("button", { name: "Assign staff" }).count(), 0);
      const response = await page.goto(base + "/fulfillment/inventory?provider=00000000-0000-4000-8000-000000000096");
      assert.equal(response.status(), 200);
      assert.ok((await response.text()).includes("Choose a time zone"), "The provider inventory page renders the location form");
      const timezone = page.locator('select[name="timezone"]');
      const country = page.locator('select[name="countryCode"]');
      const submit = page.getByRole("button", { name: "Create location" });
      async function fillLocation() {
        for (const [label, value] of Object.entries({
          "Location name": "Synthetic location", Code: "LOCAL-TEST", "Address line": "10 Example Lane",
          City: "Example City", Region: "FL", "Postal code": "00000",
        })) {
          await page.getByLabel(label, { exact: true }).fill(value);
        }
        assert.equal(await country.inputValue(), "US");
        await timezone.selectOption({ label: "Central (Chicago)" });
        assert.equal(await timezone.inputValue(), "America/Chicago");
      }
      assert.equal(await timezone.inputValue(), "");
      assert.notEqual(await timezone.getAttribute("required"), null);
      await fillLocation();
      await submit.click();
      await page.getByText("Location created.", { exact: true }).waitFor();
      await page.getByText("Warehouse · Example City, FL · America/Chicago", { exact: true }).waitFor();
      await fillLocation();
      await submit.click();
      await page.getByRole("alert").filter({ hasText: "A location already uses that code" }).waitFor();
      const assignments = page.getByRole("region", { name: "Staff location assignments" });
      await assignments.locator("summary").click();
      await assignments.getByLabel("Staff member").selectOption({ label: "operator@example.invalid" });
      await assignments.getByLabel("Location role").selectOption("receiver");
      await assignments.getByRole("button", { name: "Assign staff" }).click();
      await page.getByText("Location assignment saved.", { exact: true }).waitFor();
      if (!await assignments.getByLabel("Location role").isVisible()) await assignments.locator("summary").click();
      assert.equal(await assignments.getByLabel("Location role").inputValue(), "receiver");
      await assignments.getByLabel("Location role").selectOption("operator");
      await assignments.getByRole("button", { name: "Save assignment" }).click();
      await assignments.getByText("operator@example.invalid · Operator · active", { exact: true }).waitFor({ state: "attached" });
      if (!await assignments.getByLabel("Location role").isVisible()) await assignments.locator("summary").click();
      assert.equal(await assignments.getByLabel("Location role").inputValue(), "operator");
      console.log("Warehouse setup browser check passed: staff scope guidance and no setup form; manager location creation and duplicate handling.");
    } finally {
      await browser.close();
    }
  }
  if (process.env.STRADA_LOGIN_LANGUAGE_CHECKS === "1") {
    const { runLoginLocalizationChecks } = await import("./browser-login-localization.mjs");
    await runLoginLocalizationChecks(base, buildPlan.label);
  }
  if (process.env.STRADA_INVITATION_FLOW_CHECKS === '1') {
    const { runInvitationRegistrationScreens } = await import('./browser-invitation-registration.mjs');
    await runInvitationRegistrationScreens(base, buildPlan.label);
  }
  // A production-baseline sign-in candidate excludes unrelated unpublished payment routes.
  if (!invitationRecoverySource) {
  const homepage = await fetch(base + "/", { redirect: "manual" });
  if(process.env.STRADA_CLIENT_ONBOARDING_CHECKS==='1'){
    const {runClientOnboardingBrowser}=await import('./client-onboarding-browser.mjs');
    await runClientOnboardingBrowser(base,cookie);
  }
  assert.equal(homepage.status, 200);
  const squarePath = `/api/payments/square/webhook/${squareProvider}`;
  const unsignedSquare = await fetch(base + squarePath, { method: "POST", body: "{}" });
  assert.equal(unsignedSquare.status, 400, "Square requires a valid signature before external reads");
  const unsupportedSquareBody = JSON.stringify({ type: "oauth.authorization.revoked" });
  const squareSignature = createHmac("sha256", squareSignatureKey).update(squareNotification + unsupportedSquareBody).digest("base64");
  const unsupportedSquare = await fetch(base + squarePath, { method: "POST", body: unsupportedSquareBody, headers: { "x-square-hmacsha256-signature": squareSignature } });
  assert.equal(unsupportedSquare.status, 422, "Square unsupported financial delivery is never falsely acknowledged");
  const homepageHtml = await homepage.text();
  assert.match(homepageHtml, /SolSeal OS/);
  assert.match(homepageHtml, /href="mailto:onboarding%2Bsolseal@example\.test\?subject=SolSeal%20OS%20client%20onboarding/);
  assert.match(homepageHtml, /href="\/fulfillment"/);
  const messagePath = "/fulfillment/messages";
  const signedOutMessages = await fetch(base + messagePath, { redirect: "manual" });
  assert.ok([302, 303, 307, 308].includes(signedOutMessages.status));
  assert.equal(new URL(signedOutMessages.headers.get("location"), base).pathname, "/login");
  const teamMessages = await fetch(base + messagePath, { headers: { Cookie: cookie } });
  assert.equal(teamMessages.status, 200);
  assert.match(teamMessages.headers.get("cache-control") ?? "", /no-store/);
  const teamHtml = await teamMessages.text();
  assert.match(teamHtml, /Synthetic private team note/);
  assert.doesNotMatch(teamHtml, /Synthetic support reply/);
  const supportPath = new URLSearchParams({
    client: "00000000-0000-4000-8000-000000000001", board: "00000000-0000-4000-8000-000000001743",
  });
  const supportMessages = await fetch(base + messagePath + "?" + supportPath, { headers: { Cookie: cookie } });
  assert.equal(supportMessages.status, 200);
  const supportHtml = await supportMessages.text();
  assert.match(supportHtml, /Synthetic support reply/);
  assert.doesNotMatch(supportHtml, /Synthetic private team note/);
  const workspaceMessages = await fetch(base + messagePath + "?client=" + supportPath.get("client"), { headers: { Cookie: cookie } });
  assert.equal(workspaceMessages.status, 200);
  const workspaceMessagesHtml = await workspaceMessages.text();
  assert.match(workspaceMessagesHtml, /Synthetic private team note/);
  assert.match(workspaceMessagesHtml, /href="\/fulfillment\/00000000-0000-4000-8000-000000000001\/orders"/);
  const anonymous = await fetch(base + "/fulfillment", { redirect: "manual" });
  assert.ok([302,303,307,308].includes(anonymous.status), `anonymous access redirects (status ${anonymous.status})\n${logs}`);
  assert.equal(new URL(anonymous.headers.get("location"), base).pathname, "/login");
  const entry = await fetch(base + "/fulfillment", { headers: { Cookie: cookie } });
  assert.equal(entry.status, 200, logs);
  assert.match(await entry.text(), /Synthetic warehouse/);
  assert.match(entry.headers.get("cache-control") ?? "", /no-store/);
  for (const result of ["staff-invitation-created", "staff-invitation-queued"]) {
    const access = await fetch(base + "/fulfillment/access?updated=" + result, { headers: { Cookie: cookie } });
    assert.equal(access.status, 200, logs);
    const html = await access.text();
    assert.match(html, /Invitation saved\. Share the staff sign-in link with the invitee\./);
    assert.doesNotMatch(html, /queued for email delivery/);
  }
  const inviteLogin = await fetch(base + "/login?next=%2Ffulfillment%2Finvitations");
  assert.equal(inviteLogin.status, 200);
  assert.match(await inviteLogin.text(), /name="next"[^>]*value="\/fulfillment\/invitations"/);
  const dashboard = await fetch(base + "/fulfillment/00000000-0000-4000-8000-000000000001", { headers: { Cookie: cookie } });
  assert.equal(dashboard.status, 200, logs);
  assert.match(await dashboard.text(), /Synthetic warehouse/);
  const forbidden = await fetch(base + "/fulfillment/00000000-0000-4000-8000-000000000002", { headers: { Cookie: cookie } });
  const forbiddenHtml = await forbidden.text();
  // Next returns a 404 for a page-level notFound(); Vinext's compatible
  // renderer currently preserves the not-found boundary with a 200 status.
  // In both engines, the unauthorized workspace must render only the boundary.
  assert.ok(forbidden.status === 404 || (forbidden.status === 200 && /Workspace unavailable/.test(forbiddenHtml)));
  const callback = await fetch(base + "/auth/callback?next=//example.invalid", { redirect: "manual" });
  assert.ok([302,303,307,308].includes(callback.status));
  assert.equal(new URL(callback.headers.get("location"), base).origin, base);
  const landing = await fetch(base + "/order?portal=synthetic");
  assert.equal(landing.status, 200);
  assert.match(await landing.text(), /Create customer account/);
  const appLanding = await fetch(base + "/app");
  assert.equal(appLanding.status,200);
  const appLandingHtml=await appLanding.text();
  assert.match(appLandingHtml,/aria-label="Buy products"/);
  assert.match(appLandingHtml,/aria-label="Ship my inventory" aria-disabled="true"/);
  const catalog = await fetch(base + "/order?portal=synthetic", { headers: { Cookie: cookie } });
  assert.equal(catalog.status, 200, logs);
  const catalogHtml = await catalog.text();
  assert.match(catalogHtml, /Synthetic product/);
  assert.match(catalogHtml, /Approved account: /);
  assert.match(catalogHtml, /name="accountId"/);
  assert.match(catalogHtml, /name="expectedTotal"/);
  assert.match(catalogHtml, /Order type: Product purchase/);
  assert.match(catalogHtml, /name="orderIntent" value="product_purchase"/);
  const requestPath='/order/requests?account=00000000-0000-4000-8000-000000000010';
  const anonymousRequest=await fetch(base+requestPath+'&request=00000000-0000-4000-8000-000000000992',{redirect:'manual'});
  assert.ok([302,303,307,308].includes(anonymousRequest.status));const requestLogin=new URL(anonymousRequest.headers.get('location'),base);assert.equal(requestLogin.pathname,'/login');assert.equal(requestLogin.searchParams.get('next'),requestPath+'&request=00000000-0000-4000-8000-000000000992');
  const requestHistory=await fetch(base+requestPath,{headers:{Cookie:cookie}});assert.equal(requestHistory.status,200);const requestHtml=await requestHistory.text();assert.match(requestHtml,/Your saved checkout requests/);assert.match(requestHtml,/Older saved requests/);assert.match(requestHistory.headers.get('cache-control')??'',/no-store/);
  const originalAccount=checkoutOriginalRuntime(user.id,'unused').account,originalBase=`/order/requests?account=${originalAccount}`;
  const originalIndex=await fetch(base+originalBase,{headers:{Cookie:cookie}});assert.equal(originalIndex.status,200);assert.match(originalIndex.headers.get('cache-control')??'',/no-store/);const originalIndexHtml=await originalIndex.text();
  for(const n of [1,2,3])assert.match(originalIndexHtml,new RegExp(`request=${checkoutOriginalKey(n)}`));
  for(const [n,message,forbidden]of [[1,'Saved mixed-kit review — not an order','aria-label="Confirm customer order"'],[2,'Order saved:','Review original mixed-kit order'],[3,'aria-label="Confirm customer order"','Original mixed-kit request'],[4,'No matching registered request is visible','Confirm customer order'],[5,'Original checkout request is unavailable','Confirm customer order']]){
   const path=originalBase+'&request='+checkoutOriginalKey(n),response=await fetch(base+path,{headers:{Cookie:cookie}});assert.equal(response.status,200);assert.match(response.headers.get('cache-control')??'',/no-store/);const html=await response.text();assert.ok(html.includes(message),`${path}: expected ${message}`);if(n===2)assert.match(html,/Order saved:(?:\s|<!-- -->)*SYNTH-ORDER/);assert.ok(!html.includes(forbidden),`${path}: refused wrong original controller`);assert.doesNotMatch(html,/PRIVATE_|name="requestId"|Start another order/);
  }
  const forgedOriginal=await fetch(base+originalBase+'&request='+checkoutOriginalKey(1)+'&kind=standard',{headers:{Cookie:cookie}});const forgedOriginalHtml=await forgedOriginal.text();assert.match(forgedOriginalHtml,/Invalid, duplicated or mixed request/);assert.doesNotMatch(forgedOriginalHtml,/aria-label="Confirm customer order"|aria-label="Original mixed-kit request"/);
  for(const [id,message] of [['991','Original checkout request is unavailable'],['992','No matching registered request is visible']]){
    const response=await fetch(base+requestPath+`&request=00000000-0000-4000-8000-${id.padStart(12,'0')}`,{headers:{Cookie:cookie}});assert.equal(response.status,200);const html=await response.text();assert.match(html,new RegExp(message));assert.doesNotMatch(html,/PRIVATE_|>Confirm order<|>Start a new review</);
  }
  const emptyCatalog=await fetch(base+'/order?portal=synthetic-empty',{headers:{Cookie:cookie}});assert.equal(emptyCatalog.status,200);
  // New mixed-kit resume route: no synthetic success endpoint is added. This
  // intentionally exercises unavailable/uninstalled evidence and safe login.
  const mixedPath='/order/mixed-request?account=00000000-0000-4000-8000-000000000010&request=00000000-0000-4000-8000-000000000992';
  const anonymousMixed=await fetch(base+mixedPath,{redirect:'manual'});assert.ok([302,303,307,308].includes(anonymousMixed.status));
  assert.equal(new URL(anonymousMixed.headers.get('location'),base).searchParams.get('next'),mixedPath);
  for(const [path,message]of [[mixedPath,'No complete matching proof is available'],[mixedPath+'&account=00000000-0000-4000-8000-000000000010','Invalid or duplicate fields']]){
   const response=await fetch(base+path,{headers:{Cookie:cookie}});assert.equal(response.status,200);assert.match(response.headers.get('cache-control')??'',/no-store/);
   const html=await response.text();assert.match(html,new RegExp(message));assert.doesNotMatch(html,/PRIVATE_|>Confirm original order<|>Review original order<|Order saved:/);
  }
  const cancelPath='/order/cancellations?account=00000000-0000-4000-8000-000000000010&order=00000000-0000-4000-8000-000000000992&request=00000000-0000-4000-8000-000000000993';
  const mixedCartPath='/order/mixed?account=00000000-0000-4000-8000-000000000010&start=yes';
  const staffPolicyPath='/fulfillment/buyers/policy?client=00000000-0000-4000-8000-000000000001&account=00000000-0000-4000-8000-000000000010';
  const staffOriginal=staffPolicyPath+'&request=00000000-0000-4000-8000-000000000992';
  for(const path of [staffPolicyPath,staffOriginal]){
   const anonymous=await fetch(base+path,{redirect:'manual'});assert.ok([302,303,307,308].includes(anonymous.status));assert.equal(new URL(anonymous.headers.get('location'),base).searchParams.get('next'),path);
  }
  for(const [path,message]of [[staffPolicyPath,'Policy history is unavailable'],[staffOriginal,'Original policy evidence is unavailable'],[staffPolicyPath+'&client=00000000-0000-4000-8000-000000000001','Invalid, duplicate or mixed fields'],[staffOriginal+'&before=1','Invalid, duplicate or mixed fields']]){
   const response=await fetch(base+path,{headers:{Cookie:cookie}});assert.equal(response.status,200);assert.match(response.headers.get('cache-control')??'',/no-store/);const html=await response.text();assert.match(html,new RegExp(message));assert.doesNotMatch(html,/PRIVATE_|>Activate policy<|>Revoke policy<|No policy history visible/);
  }
  const cartOriginalPath=mixedCartPath.replace('start=yes','request=00000000-0000-4000-8000-000000000992');
  for(const path of [mixedCartPath,cartOriginalPath]){
   const anonymous=await fetch(base+path,{redirect:'manual'});assert.ok([302,303,307,308].includes(anonymous.status));assert.equal(new URL(anonymous.headers.get('location'),base).searchParams.get('next'),path);
  }
  for(const [path,message]of [[mixedCartPath,'This account has no reviewed mixed-kit policy'],[cartOriginalPath,'No complete matching proof is available'],[mixedCartPath+'&request=00000000-0000-4000-8000-000000000992','Invalid or duplicate fields'],[mixedCartPath+'&account=00000000-0000-4000-8000-000000000010','Invalid or duplicate fields']]){
   const response=await fetch(base+path,{headers:{Cookie:cookie}});assert.equal(response.status,200);assert.match(response.headers.get('cache-control')??'',/no-store/);const html=await response.text();assert.match(html,new RegExp(message));assert.doesNotMatch(html,/PRIVATE_|>Save original review<|>Lock reviewed request<|>Confirm original order<|Order saved:/);
  }
  const anonymousCancel=await fetch(base+cancelPath,{redirect:'manual'});assert.ok([302,303,307,308].includes(anonymousCancel.status));assert.equal(new URL(anonymousCancel.headers.get('location'),base).searchParams.get('next'),cancelPath);
  for(const [path,message]of [[cancelPath,'No matching cancellation evidence is visible'],[cancelPath.replace('order=00000000-0000-4000-8000-000000000992','order=00000000-0000-4000-8000-000000000991'),'Original cancellation evidence is unavailable or busy'],[cancelPath+'&account=00000000-0000-4000-8000-000000000010','Invalid or duplicate fields']]){
   const result=await fetch(base+path,{headers:{Cookie:cookie}});assert.equal(result.status,200);assert.match(result.headers.get('cache-control')??'',/no-store/);const html=await result.text();assert.ok(html.includes(message));assert.doesNotMatch(html,/PRIVATE_|>Confirm cancellation<|Verified cancellation confirmation/);
  }
  const forgedCancellation=await fetch(base+'/order?portal=synthetic&notice=cancelled',{headers:{Cookie:cookie}});assert.doesNotMatch(await forgedCancellation.text(),/Your unpaid order was cancelled and its inventory was released|aria-label="Verified cancellation confirmation"/);
  const emptyHtml=await emptyCatalog.text();assert.match(emptyHtml,/No products are currently available to order/);assert.match(emptyHtml,/name="lines" value="\[\]"/);assert.doesNotMatch(emptyHtml,/has not published available inventory/);
  const failedCatalog=await fetch(base+'/order?portal=synthetic-unavailable',{headers:{Cookie:cookie}});assert.equal(failedCatalog.status,200);
  const failedHtml=await failedCatalog.text();assert.match(failedHtml,/Customer ordering is temporarily unavailable/);assert.doesNotMatch(failedHtml,/PRIVATE_SYNTHETIC_SAFETY|name="lines"/);
  const routing=checkoutModeRuntime(user.id,'unused',{}),mixedAccount=routing.mixedAccount;
  const mixedLanding=await fetch(base+`/order?account=${mixedAccount}`,{headers:{Cookie:cookie}});assert.equal(mixedLanding.status,200);assert.match(mixedLanding.headers.get('cache-control')??'',/no-store/);
  const mixedLandingHtml=await mixedLanding.text();assert.match(mixedLandingHtml,/Reviewed mixed-kit ordering/);assert.match(mixedLandingHtml,new RegExp(`/order/mixed\\?account=${mixedAccount}&amp;start=yes`));assert.match(mixedLandingHtml,/Your saved checkout requests/);assert.doesNotMatch(mixedLandingHtml,/name="lines"|>Review order</);
  for(const path of [...[1,2,3,4,5].map(n=>`/order?account=${checkoutModeAccount(n)}`),`/order?account=${mixedAccount}&mode=standard`,`/order?account=${mixedAccount}&account=${mixedAccount}`]){
   const result=await fetch(base+path,{headers:{Cookie:cookie}});assert.equal(result.status,200);assert.match(result.headers.get('cache-control')??'',/no-store/);const html=await result.text();assert.doesNotMatch(html,/name="lines"|>Review order<|Open account mixed-kit cart|PRIVATE_/);assert.match(html,/checkout policy is unavailable|Customer ordering is temporarily unavailable/);
  }
  const scopedAnonymous=await fetch(base+`/order?account=${mixedAccount}`);assert.match(await scopedAnonymous.text(),new RegExp(`next=%2Forder%3Faccount%3D${mixedAccount}`));
  const signup = await fetch(base + "/order/signup?portal=synthetic");
  assert.equal(signup.status, 200);
  assert.match(await signup.text(), /Create a customer account/);
  const management = await fetch(base + "/fulfillment/buyers?client=00000000-0000-4000-8000-000000000001", { headers: { Cookie: cookie } });
  assert.equal(management.status, 200, logs);
  const managementHtml=await management.text();
  assert.match(managementHtml,/Review this account&#x27;s mixed-kit policy and original evidence|Review this account&apos;s mixed-kit policy and original evidence|Review this account's mixed-kit policy and original evidence/);
  assert.match(managementHtml,/\/fulfillment\/buyers\/policy\?client=00000000-0000-4000-8000-000000000001&amp;account=00000000-0000-4000-8000-000000000010/);
  assert.match(managementHtml, /Reviewed account setup and original-draft recovery/);
  assert.match(managementHtml, /Reviewed portal settings and original-draft recovery/);
  assert.doesNotMatch(managementHtml, /name="slug"|name="enabled"|>Save portal settings</);
  assert.doesNotMatch(managementHtml, /aria-label="Create buyer account setup"|name="requestId"/);
  assert.match(managementHtml,/This list is read-only and does not grant access/);
  assert.doesNotMatch(managementHtml,/>Approve access</);
  const unprovedApproval=await fetch(base+'/fulfillment/buyers?client=00000000-0000-4000-8000-000000000001&notice=approved',{headers:{Cookie:cookie}});
  assert.equal(unprovedApproval.status,200);assert.match(unprovedApproval.headers.get('cache-control')??'',/no-store/);
  assert.doesNotMatch(await unprovedApproval.text(),/Changes saved\.|>Approve access</);
  const heldApproval=await fetch(base+'/fulfillment/buyers?client=00000000-0000-4000-8000-000000000001&error=approval-review-required',{headers:{Cookie:cookie}});
  assert.equal(heldApproval.status,200);assert.match(await heldApproval.text(),/No access was granted by this screen/);
  const withdrawalPath='/fulfillment/buyers/catalog/withdrawal?client=00000000-0000-4000-8000-000000000001';
  const anonymousWithdrawal=await fetch(base+withdrawalPath,{redirect:'manual'});assert.ok([302,303,307,308].includes(anonymousWithdrawal.status));
  assert.equal(new URL(anonymousWithdrawal.headers.get('location'),base).pathname,'/login');
  const withdrawal=await fetch(base+withdrawalPath,{headers:{Cookie:cookie}});assert.equal(withdrawal.status,200,logs);
  const withdrawalHtml=await withdrawal.text();assert.match(withdrawalHtml,/Withdraw buyer catalog offering/);assert.match(withdrawalHtml,/Synthetic held offering/);assert.match(withdrawalHtml,/account(?:\s|<!-- -->)*inactive/);
  assert.match(withdrawal.headers.get('cache-control')??'',/no-store/);assert.doesNotMatch(withdrawalHtml,/PRIVATE_FAILURE/);
  const recoveryPath='/fulfillment/buyers/catalog/recovery?client=00000000-0000-4000-8000-000000000001';
  const anonymousRecovery=await fetch(base+recoveryPath,{redirect:'manual'});assert.ok([302,303,307,308].includes(anonymousRecovery.status));
  const recovery=await fetch(base+recoveryPath,{headers:{Cookie:cookie}});assert.equal(recovery.status,200,logs);const recoveryHtml=await recovery.text();
  assert.match(recoveryHtml,/Recover a saved catalog result/);assert.match(recoveryHtml,/Synthetic saved catalog product/);assert.match(recoveryHtml,/method="get"/);assert.match(recovery.headers.get('cache-control')??'',/no-store/);
  const productSetup = await fetch(base + "/fulfillment/products?client=00000000-0000-4000-8000-000000000001", { headers: { Cookie: cookie } });
  assert.equal(productSetup.status, 200, logs);
  const productSetupHtml = await productSetup.text();
  assert.match(productSetupHtml,/Products and SKUs/);
  assert.match(productSetupHtml,/Product setup is not installed|Add product/);
  assert.match(productSetupHtml,/No inventory has been changed|Save hidden draft/);
  assert.match(productSetupHtml,/No inventory has been changed|does not add stock, approve pricing or publish/);
  const receiving=await fetch(base+"/fulfillment/receiving?client=00000000-0000-4000-8000-000000000001",{headers:{Cookie:cookie}});
  assert.equal(receiving.status,200,logs);const receivingHtml=await receiving.text();
  assert.match(receivingHtml,/Receive inventory/);assert.match(receivingHtml,/aria-label="Receive packages"/);
  assert.match(receivingHtml,/Review receipt/);assert.match(receivingHtml,/quarantined receipt, not sellable inventory/);
  const quality=await fetch(base+"/fulfillment/quality?client=00000000-0000-4000-8000-000000000001&location=00000000-0000-4000-8000-000000000300&receipt=00000000-0000-4000-8000-000000000800",{headers:{Cookie:cookie}});
  assert.equal(quality.status,200,logs);const qualityHtml=await quality.text();
  assert.match(qualityHtml,/aria-label="Manager quality review"/);assert.match(qualityHtml,/Review decision/);assert.match(qualityHtml,/not automated laboratory/);
  const outputQuality=await fetch(base+"/fulfillment/output-quality?client=00000000-0000-4000-8000-000000000001&location=00000000-0000-4000-8000-000000000300&batch=00000000-0000-4000-8000-000000000900",{headers:{Cookie:cookie}});
  assert.equal(outputQuality.status,200,logs);const outputHtml=await outputQuality.text();assert.match(outputHtml,/aria-label="Repack output queue"/);
  assert.match(outputHtml,/aria-label="Manager repack output review"/);assert.match(outputHtml,/name="parentGeneration" value="9007199254740993"/);
  const workResponse=await fetch(base+"/fulfillment/repack-work?client=00000000-0000-4000-8000-000000000001&location=00000000-0000-4000-8000-000000000300&work=00000000-0000-4000-8000-000000001001",{headers:{Cookie:cookie}});
  assert.equal(workResponse.status,200,logs);const workHtml=await workResponse.text();assert.match(workHtml,/aria-label="Review held repack work"/);
  assert.match(workHtml,/No checks or counts are assumed/);assert.match(workHtml,/REPACK-K6/);assert.match(workHtml,/name="expectedVersion" value="1"/);
  const stageResponse=await fetch(base+'/fulfillment/repack-stage?client=00000000-0000-4000-8000-000000000001&location=00000000-0000-4000-8000-000000000300&batch=00000000-0000-4000-8000-000000001202&packages=1&target=6&targets=1',{headers:{Cookie:cookie}});
  assert.equal(stageResponse.status,200,logs);const stageHtml=await stageResponse.text();assert.match(stageHtml,/aria-label="Review repack hold"/);assert.match(stageHtml,/Preview — no stock changed/);
  const manifestResponse = await fetch(base + "/manifest.webmanifest");
  assert.equal(manifestResponse.status, 200);
  const manifest = await manifestResponse.json();
  assert.equal(manifest.start_url, "/app");
  const iconAssets=JSON.parse(await readFile(new URL('../src/lib/pwa/icon-assets.json',import.meta.url),'utf8'));
  assert.ok(appLandingHtml.includes(iconAssets.icons['180'].src),'Apple metadata points directly at its static icon');
  for (const icon of manifest.icons) {
    const size=Number(icon.sizes.split('x')[0]);
    assert.equal(icon.src,iconAssets.icons[size].src);
    const response = await fetch(base + icon.src);
    assert.equal(response.status, 200, `icon ${icon.src}\n${logs}`);
    assert.match(response.headers.get('content-type')??'',/^image\/png/i);
    const png = Buffer.from(await response.arrayBuffer());
    assert.equal(png.toString("hex", 0, 8), "89504e470d0a1a0a");
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
    assert.equal(createHash('sha256').update(png).digest('hex'),iconAssets.icons[size].sha256);
  }
  for(const size of ['180','192','512']){
    const old=await fetch(base+'/app-icons/'+size,{redirect:'manual'});assert.equal(old.status,307);assert.equal(old.headers.get('location'),iconAssets.icons[size].src);assert.match(old.headers.get('cache-control')??'',/no-store/);
    const image=await fetch(base+'/app-icons/'+size);assert.equal(image.status,200);assert.equal(createHash('sha256').update(Buffer.from(await image.arrayBuffer())).digest('hex'),iconAssets.icons[size].sha256);
    const head=await fetch(base+iconAssets.icons[size].src,{method:'HEAD'});assert.equal(head.status,200);assert.match(head.headers.get('content-type')??'',/^image\/png/i);assert.equal((await head.arrayBuffer()).byteLength,0);
    const oldHead=await fetch(base+'/app-icons/'+size,{method:'HEAD',redirect:'manual'});assert.equal(oldHead.status,307);assert.equal(oldHead.headers.get('location'),iconAssets.icons[size].src);
  }
  assert.equal((await fetch(base+'/app-icons/193',{redirect:'manual'})).status,404);
  if(process.env.STRADA_PWA_CACHE_CHECKS==='1'){
    const {runPwaCacheChecks}=await import('./browser-pwa-cache.mjs');
    await runPwaCacheChecks(base,cookie,buildPlan.label);
  }
  if(process.env.STRADA_MIXED_POLICY_SCREEN_CHECKS==='1'){
    const {runMixedKitPolicyBrowserChecks}=await import('./browser-mixed-kit-policy.mjs');
    await runMixedKitPolicyBrowserChecks(base,cookie,buildPlan.label);
  }
  if(process.env.STRADA_MIXED_CART_SCREEN_CHECKS==='1'){
    const {runMixedKitCartBrowserChecks}=await import('./browser-mixed-kit-cart.mjs');
    await runMixedKitCartBrowserChecks(base,cookie,buildPlan.label);
  }
  if(process.env.STRADA_ONBOARDING_CHECKS==='1'){
    const {runCustomerOnboardingChecks}=await import('./browser-customer-onboarding.mjs');
    await runCustomerOnboardingChecks(base,cookie,buildPlan.label);
  }
  if(process.env.STRADA_APPROVAL_CHECKS==='1'){
    const {runCustomerApprovalChecks}=await import('./browser-customer-access-approval.mjs');
    await runCustomerApprovalChecks(base,cookie,buildPlan.label);
    const {runBuyerSetupChecks}=await import('./browser-buyer-setup.mjs');
    await runBuyerSetupChecks(base,cookie,buildPlan.label);
  }
  if(process.env.STRADA_SETUP_CHECKS==='1'){
    const {runBuyerSetupWorkflowChecks}=await import('./browser-buyer-setup-workflow.mjs');
    await runBuyerSetupWorkflowChecks(base,cookie,buildPlan.label);
  }
  if(process.env.STRADA_PORTAL_SETTINGS_CHECKS==='1'){
    const {runBuyerPortalChecks}=await import('./browser-buyer-portal.mjs');
    await runBuyerPortalChecks(base,cookie,buildPlan.label);
  }
  if(process.env.STRADA_SOURCE_CHECKS==='1'){
    const {runBuyerSourceChecks}=await import('./browser-buyer-source.mjs');
    await runBuyerSourceChecks(base,cookie,buildPlan.label);
  }
  if(process.env.STRADA_LOCAL_DRAFT_CHECKS==='1'){
    const {runPackingLocalDraftBrowserChecks}=await import('./browser-packing-local-draft.mjs');
    await runPackingLocalDraftBrowserChecks(base,cookie,engine);
  }
  if (process.env.STRADA_BROWSER_CHECKS === "1") {
    const { runCustomerBrowserChecks } = await import("./browser-customer-flow.mjs");
    await runCustomerBrowserChecks(base,cookie,engine);
  }
  if(process.env.STRADA_PACKING_PAINT_CHECKS==='1'){
    const {runPackingPaintChecks}=await import('./browser-packing-paint.mjs');
    await runPackingPaintChecks(base,cookie,buildPlan.label);
  }
  if (process.env.STRADA_CATALOG_BROWSER_CHECKS === "1") {
    const {runBuyerCatalogBrowserChecks}=await import('./browser-buyer-catalog.mjs');
    await runBuyerCatalogBrowserChecks(base,cookie,engine);
    const {runBuyerWithdrawalBrowserChecks}=await import('./browser-buyer-withdrawal.mjs');
    await runBuyerWithdrawalBrowserChecks(base,cookie,engine);
    const {runBuyerRecoveryBrowserChecks}=await import('./browser-buyer-recovery.mjs');
    await runBuyerRecoveryBrowserChecks(base,cookie,engine);
  }
  if(process.env.STRADA_CUSTOMER_INPUT_CHECKS==='1'){
    const browserLabel=buildPlan.bundler==='turbopack'?buildPlan.label:engine;
    const {runCustomerOrderInputChecks}=await import('./browser-customer-order-input.mjs');
    await runCustomerOrderInputChecks(base,cookie,browserLabel);
    const {runCustomerCancellationChecks}=await import('./browser-customer-cancellation.mjs');
    await runCustomerCancellationChecks(base,cookie,browserLabel);
  }
  if(process.env.STRADA_PRODUCT_SPEC_CHECKS==='1'){
    const {runProductSpecificationBrowserChecks}=await import('./browser-product-specifications.mjs');
    await runProductSpecificationBrowserChecks(base,cookie,engine);
  }
  if(process.env.STRADA_REVIEWED_SPEC_CHECKS==='1'){
    const {runReviewedSpecificationBrowserChecks}=await import('./browser-reviewed-specifications.mjs');
    await runReviewedSpecificationBrowserChecks(base,cookie,engine);
  }
  if(process.env.STRADA_CORRECTION_CHECKS==='1'){
    const {runSpecificationCorrectionBrowserChecks}=await import('./browser-specification-corrections.mjs');
    await runSpecificationCorrectionBrowserChecks(base,cookie,engine);
  }
  if(process.env.STRADA_CHECKOUT_MODE_SCREEN_CHECKS==='1'){
    const {runCheckoutModeBrowserChecks}=await import('./browser-checkout-mode.mjs');
    await runCheckoutModeBrowserChecks(base,cookie,engine);
  }
  if(process.env.STRADA_CHECKOUT_ORIGINAL_SCREEN_CHECKS==='1'){
    const {runCheckoutOriginalBrowserChecks}=await import('./browser-checkout-original.mjs');
    await runCheckoutOriginalBrowserChecks(base,cookie,engine);
  }
  console.log(`${buildPlan.label} production runtime: auth, customer catalog/signup, account management, scoped checkout selection, immutable mixed/standard/missing original recovery, isolation and PWA checks passed. All backend transport is synthetic.`);
  }
  } else {
    console.log(`${buildPlan.label}: isolated invitation confirmation recovery checks passed; no commerce probes or hosted services.`);
  }
} finally {
  if (child) {
    child.kill("SIGTERM");
    await Promise.race([new Promise(done => child.once("exit", done)), delay(1500)]);
    if (child.exitCode === null) child.kill("SIGKILL");
  }
  // Only this mkdtemp-created disposable copy is removed.
  assertOwnedRuntimeDirectory(root,buildPlan);
  assert.equal(await realpath(root),join(await realpath(buildPlan.parent),basename(root)),'Only the owned physical directory may be removed.');
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}

