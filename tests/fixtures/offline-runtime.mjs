// Test process only. Supabase HTTP calls are handled in memory; real hosts fail.
import {makeHeldWork,applyWorkProtocol,workStamp} from './repack-work.mjs';
import {recoveryPreview,applyRecoveryProtocol} from './repack-recovery.mjs';
import {makePackingVerification,packingResult,packId} from './packing.mjs';
import {packingReviewProtocol} from './packing-reviews.mjs';
import {packingKeyClosureProtocol} from './packing-key-closures.mjs';
import {isDeepStrictEqual} from 'node:util';
import {productPublicationProtocol} from './product-publication.mjs';
import {pricingTenant,pricingSetup,packTierPriceProtocol} from './pack-tier-price-protocol.mjs';
import {catalogConfirmationProtocol} from './catalog-confirmation-protocol.mjs';
import {catalogWithdrawalProtocol} from './catalog-withdrawal-protocol.mjs';
import {catalogRecoveryProtocol} from './catalog-recovery-protocol.mjs';
import {confirmation as fictionalCustomerConfirmation} from './customer-order-confirmation.mjs';
import {customerOrderIntentProtocol} from './customer-order-intent-protocol.mjs';
import {cancellation as fictionalCustomerCancellation} from './customer-cancellation.mjs';
import {specificationProducts} from './reviewed-specifications.mjs';
import {correctionProducts,specificationCorrectionProtocol} from './specification-corrections.mjs';
import {customerAccessProtocol} from './customer-access-protocol.mjs';
import {customerAccessApprovalProtocol} from './customer-access-approval-protocol.mjs';
import {buyerSetupProtocol} from './buyer-setup-protocol.mjs';
import {buyerPortalProtocol} from './buyer-portal-protocol.mjs';
import {buyerSourceProtocol} from './buyer-source-protocol.mjs';
import {mixedKitCartScreenRuntime} from './mixed-kit-cart-screen-runtime.mjs';
import {mixedKitPolicyScreenRuntime} from './mixed-kit-policy-screen-runtime.mjs';
import {checkoutModeRuntime} from './checkout-mode-runtime.mjs';
import {checkoutOriginalRuntime} from './checkout-original-runtime.mjs';
import {panamaInspectionRuntime,panamaScope} from './panama-inspection-runtime.mjs';
import {clientOnboardingRuntime} from './client-onboarding-runtime.mjs';
import {clientPurchasingRuntime} from './client-purchasing-runtime.mjs';
import {backorderRuntime} from './backorder-runtime.mjs';
const panamaInspection = process.env.STRADA_PANAMA_INSPECTION_CHECKS === "1" ? panamaInspectionRuntime() : null;
const accessProtocol=process.env.STRADA_ONBOARDING_CHECKS==='1'?customerAccessProtocol():null;
const packingSnapshots=new Map([2100,2200].map(n=>[packId(n),makePackingVerification(n)])),packingReceipts=new Map();
const packingReviews=packingReviewProtocol({snapshotFor:order=>packingSnapshots.get(order)});
const packingClosures=packingKeyClosureProtocol({sourceFor:order=>packingSnapshots.get(order),findReview:request=>packingReviews.records.find(i=>i.request_id===request),findPacking:request=>packingReceipts.get(request)});
const ref = "abcdefghijklmnopqrst";
const tenant = "00000000-0000-4000-8000-000000000001";
const actualFetch = globalThis.fetch;
const user = { id: "00000000-0000-4000-8000-000000000099", aud: "authenticated",
  role: "authenticated", email: "operator@example.invalid", is_anonymous: false,
  created_at: "2026-01-01T00:00:00Z", app_metadata: {}, user_metadata: {} };
const contexts = { platform_admin: false, platform_capabilities: [], providers: [], clients: [] };
const simpleClientEnabled=process.env.STRADA_SIMPLE_CLIENT_CHECKS==='1';
const backorderProtocol=process.env.STRADA_BACKORDER_BROWSER_CHECKS==='1'?backorderRuntime(user.id):null;
if(simpleClientEnabled)contexts.clients.push({relationship_id:'fac90000-0000-4000-8000-000000000001',provider_id:'fac90000-0000-4000-8000-000000000002',client_tenant_id:tenant,name:'Synthetic warehouse',status:'active',role:'client_owner',membership_version:1,capabilities:['fulfillment.read','client.settings.manage','client.stock.adjust','client.wholesale.purchase','client.catalog.manage','client.pricing.manage']});
const onboardingProvider='fac40000-0000-4000-8000-000000000090';
const onboardingProtocol=process.env.STRADA_CLIENT_ONBOARDING_CHECKS==='1'?clientOnboardingRuntime({provider:onboardingProvider,user}):null;
const purchasingProtocol=process.env.STRADA_CLIENT_PURCHASING_CHECKS==='1'||simpleClientEnabled?clientPurchasingRuntime(tenant):null;
if(onboardingProtocol)contexts.providers.push({id:onboardingProvider,tenant_id:'fac40000-0000-4000-8000-000000000091',name:'Synthetic onboarding provider',account_kind:'external',status:'active',role:'provider_manager',membership_version:1,capabilities:['provider.staff.manage']});
const locationSetupEnabled = process.env.STRADA_LOCATION_SETUP_CHECKS === "1";
const locationSetupProvider = "00000000-0000-4000-8000-000000000096";
const warehouseStaffProvider = "00000000-0000-4000-8000-000000000095";
const locationSetupId = "00000000-0000-4000-8000-000000000097";
const locationSetupMember = "00000000-0000-4000-8000-000000000098";
const locationAssignmentId = "00000000-0000-4000-8000-000000000099";
const setupLocations = [];
if (locationSetupEnabled) {
  contexts.providers.push({
    id: locationSetupProvider, tenant_id: tenant, name: "Synthetic provider",
    account_kind: "internal", status: "active", role: "provider_manager",
    membership_version: 1, capabilities: ["provider.facilities.manage"],
  });
  contexts.providers.push({
    id: warehouseStaffProvider, tenant_id: "00000000-0000-4000-8000-000000000094", name: "Synthetic staff provider",
    account_kind: "internal", status: "active", role: "warehouse_staff",
    membership_version: 1, capabilities: ["fulfillment.read", "fulfillment.work", "fulfillment.ship"],
  });
}
const mixedCartScreen=process.env.STRADA_MIXED_CART_SCREEN_CHECKS==='1'?mixedKitCartScreenRuntime(user.id):null;
const mixedPolicyScreen=process.env.STRADA_MIXED_POLICY_SCREEN_CHECKS==='1'?mixedKitPolicyScreenRuntime(user.id):null;
const catalogProtocol=catalogConfirmationProtocol({tenant,actor:user.id});
const withdrawalProtocol=catalogWithdrawalProtocol({tenant,actor:user.id});
const catalogRecovery=catalogRecoveryProtocol({tenant,actor:user.id,catalog:catalogProtocol,withdrawal:withdrawalProtocol});
const buyerAccount = "00000000-0000-4000-8000-000000000010";
const approvalProtocol=process.env.STRADA_APPROVAL_CHECKS==='1'?customerAccessApprovalProtocol({owner:tenant,actor:user.id,account:buyerAccount}):null;
const setupProtocol=process.env.STRADA_SETUP_CHECKS==='1'?buyerSetupProtocol({owner:tenant,actor:user.id}):null;
const portalProtocol=process.env.STRADA_PORTAL_SETTINGS_CHECKS==='1'?buyerPortalProtocol({owner:tenant,actor:user.id}):null;
const sourceProtocol=process.env.STRADA_SOURCE_CHECKS==='1'?buyerSourceProtocol({owner:tenant,actor:user.id,account:buyerAccount}):null;
const customerPortal = {
  status: "ready", portal: { slug: "synthetic", name: "Synthetic customer portal" },
  account: { id: buyerAccount, name: "Synthetic buyer", currency: "USD", shipping_cents: 500, tax_basis_points: 750 },
  accounts: [{ id: buyerAccount, name: "Synthetic buyer", portal_slug: "synthetic" }],
  catalog: [{ id: "00000000-0000-4000-8000-000000000011", variant_id: "00000000-0000-4000-8000-000000000012",
    batch_id: "00000000-0000-4000-8000-000000000013", product_name: "Synthetic product", variant_name: "Default",
    sku: "SYNTHETIC", unit_price_cents: 1000, minimum_quantity: 1, quantity_increment: 1, maximum_quantity: 20,
    price_tiers: [], individual_cents: null, kit_cents: null, quantity_available: 10, image_url: null }],
  orders: [],
};
const customerRequests = new Map();
let customerCatalogUnavailable=false;
const customerIntentProtocol=customerOrderIntentProtocol({account:buyerAccount,actor:user.id,tenant,catalog:customerPortal.catalog,orders:customerRequests,onAvailable:()=>{customerCatalogUnavailable=false;},onUnavailable:()=>{customerCatalogUnavailable=true;}});
for(let n=1;n<=52;n++)customerIntentProtocol.handle('register_customer_order_intent',{p_account:buyerAccount,p_request:`e0460000-0000-4000-8000-${String(1000+n).padStart(12,'0')}`,p_input:{lines:[{variant_id:customerPortal.catalog[0].variant_id,batch_id:customerPortal.catalog[0].batch_id,quantity:1}],expected_total:1575,notes:'Synthetic paging history only',portal:'synthetic'}});
// UI protocol fixtures only. Real pack transaction/permission evidence is in
// the disposable PostgreSQL suite, not this in-memory transport.
const productSetup = { total: 0, page: 1, page_size: 50, unclassified_product_count: 0, products: [] };
if(process.env.STRADA_REVIEWED_SPEC_CHECKS==='1'){productSetup.products=specificationProducts();productSetup.total=productSetup.products.length;}
if(process.env.STRADA_CORRECTION_CHECKS==='1'){productSetup.products.push(...correctionProducts());productSetup.total=productSetup.products.length;}
const correctionProtocol=specificationCorrectionProtocol({setup:productSetup,tenant,actor:user.id});
const productDraftRequests = new Map();
let productSetupDenyRead=false;
let customerPublishedProduct='00000000-0000-4000-8000-000000000014';
const publicationProtocol=productPublicationProtocol({setup:productSetup,tenant,actor:user.id,onPublished(product,event){
 // Dedicated UI scenario simulates an already-assigned, independently eligible
 // catalog row. Publication itself does not create a catalog or release stock.
 if(process.env.STRADA_REVIEWED_SPEC_CHECKS!=='1'||!product.family_code.startsWith('SPEC-VIEW-')||event.result.specification_visibility!=='customer')return;
 const pack=product.variants[0];Object.assign(customerPortal.catalog[0],{variant_id:pack.variant_id,product_name:product.name,variant_name:pack.name,sku:pack.sku,
  customer_specification:{text:product.specification.text,publication_event_id:event.id}});customerPublishedProduct=product.product_id;
}});
const priceProtocol=packTierPriceProtocol(user.id),tierPublicationProtocol=productPublicationProtocol({setup:pricingSetup,tenant:pricingTenant,actor:user.id});
const receivingLocation="00000000-0000-4000-8000-000000000300";
const receivingPacks=[1,6,10,12].map(size=>({variant_id:`00000000-0000-4000-8000-${String(300+size).padStart(12,'0')}`,
  product_id:"00000000-0000-4000-8000-000000000330",product_name:"Synthetic receiving product",sku:`RECEIVE-${size===1?'S1':`K${size}`}`,units_per_pack:size}));
const receivingRequests=new Map(),receivingRecords=[];
const qualityRequests=new Map(),qualityDecisions=new Map();
const outputQualityRecords=new Map(),outputQualityRequests=new Map();
const heldWorks=new Map(),heldRequests=new Map();
const recoveryRequests=new Map(),changedRecoveryPreviews=new Set();
const stageSources=new Map(),stageRequests=new Map();
for(const [index,device] of ['phone','tablet'].entries()) {
  const start=1200+index*100,id=n=>`00000000-0000-4000-8000-${String(start+n).padStart(12,'0')}`;
  const work=makeHeldWork({owner:tenant,location:receivingLocation,actor:user.id,id,sourcePackages:index?2:1,targetSize:index?12:6});
  stageSources.set(work.source_batch_id,work);const p=work.plan_at_stage,s=p.source;
  receivingRecords.push({receipt_id:s.receipt_id,batch_id:s.batch_id,variant_id:s.variant_id,sku:s.sku,units_per_pack:10,package_count:3,item_count:30,
    receiving_reference:`STAGE-${device.toUpperCase()}`,supplier_lot_number:s.supplier_lot_number,manufactured_at:s.manufactured_at,expires_at:s.expires_at,expired_at_receipt:false,condition_notes:'Synthetic unopened source',actor_user_id:user.id,received_at:'2026-10-17T12:00:00Z',current_batch_status:'available',current_quantity_available:3});
}
for(const [deviceIndex,device] of ['phone','tablet'].entries())for(const [operationIndex,operation] of ['complete','cancel','report'].entries()) {
  const start=1000+deviceIndex*100+operationIndex*20,id=n=>`00000000-0000-4000-8000-${String(start+n).padStart(12,'0')}`;
  const work=makeHeldWork({owner:tenant,location:receivingLocation,actor:user.id,id,reference:`WORK-${device.toUpperCase()}-${operation.toUpperCase()}`,
    sourcePackages:deviceIndex?2:1,targetSize:deviceIndex?12:6});heldWorks.set(work.work_id,work);
}
for(const [index,device] of ['phone','tablet'].entries())for(const blocked of [false,true]) {
  const start=900+index*10+(blocked?5:0),id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
  outputQualityRecords.set(id(start),{owner_tenant_id:tenant,custodian_provider_id:null,location_id:receivingLocation,
    review_only:true,inventory_changed:false,quality_release_supported:true,repack_event_id:id(start+1),parent_generation:'9007199254740993',
    blockers:blocked?['parent_safety_changed_since_conversion']:[],
    output:{batch_id:id(start),variant_id:receivingPacks.find(pack=>pack.units_per_pack===6).variant_id,sku:'RECEIVE-K6',units_per_pack:6,
      package_count:1,item_count:6,current_status:'quarantined',current_quantity_available:0,current_updated_at:'2026-10-17T15:00:00.123456Z',manufactured_at:'2025-01-01',expires_at:'2099-12-31'},
    parent:{batch_id:id(start+2),receipt_id:id(start+3),sku:'RECEIVE-K10',supplier_lot_number:`OUTPUT-${device.toUpperCase()}`,current_status:blocked?'recalled':'available',current_quantity_available:2,history_complete_at_conversion:true},
    work:{work_id:id(start+4),status:'completed',version:2},review:null});
}
// Explicit synthetic review candidates. The HTTP fixtures exercise UI protocol
// only; real expiry/permission/atomicity guarantees come from local SQL tests.
for(const [index,device] of ['phone','tablet'].entries()) {
  const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
  receivingRecords.push({receipt_id:id(800+index*2),batch_id:id(801+index*2),owner_tenant_id:tenant,custodian_provider_id:null,location_id:receivingLocation,
    variant_id:receivingPacks.find(pack=>pack.units_per_pack===10).variant_id,sku:'RECEIVE-K10',units_per_pack:10,package_count:3,item_count:30,
    receiving_reference:`QUALITY-${device.toUpperCase()}`,supplier_lot_number:'QUALITY-LOT',manufactured_at:'2025-01-01',expires_at:'2099-12-31',condition_notes:'Synthetic initial quality review',
    actor_user_id:user.id,received_at:'2026-10-17T13:00:00Z',expired_at_receipt:false,current_batch_status:'quarantined',current_quantity_available:0,current_source_quantity:0,quality_updated_at:'2026-10-17T13:00:00.123456Z'});
}
const snapshot = {
  workspace: { id: tenant, name: "Synthetic warehouse", slug: "synthetic", access: "staff", can_ship: false },
  pos_enabled: false, filter: "all", page: 1,
  totals: { orders: 0, inventory: 0, stock: 0, shipments: 0 },
  metrics: { open_orders: 0, awaiting_fulfillment: 0, awaiting_payment: 0, held_orders: 0,
    inventory_review: 0, inventory_expiring: 0, low_stock_products: 0, inventory_batches: 0, shipments_today: 0 },
  orders: [], stock: [], inventory: [], shipments: []
};
const checkoutModes=checkoutModeRuntime(user.id,buyerAccount,customerPortal);
const checkoutOriginals=checkoutOriginalRuntime(user.id,buyerAccount);
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (["localhost", "127.0.0.1", "::1"].includes(url.hostname)) return actualFetch(input, init);
  if (url.origin !== `https://${ref}.supabase.co`) throw new Error("Offline runtime forbids external transport.");
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  // Explicit fictional invitation registration transport. Never enabled in app builds or against hosted services.
  if (process.env.STRADA_INVITATION_FLOW_CHECKS === '1' && url.pathname === '/auth/v1/signup') {
    const body = JSON.parse(init?.body ?? '{}');
    if (body.email !== 'invited@example.invalid' || body.password !== 'Fictional-password-42!') throw Error('Unexpected fictional signup input.');
    return reply({ ...user, email: body.email, email_confirmed_at: null, confirmation_sent_at: '2026-11-30T00:00:00Z', identities: [{ id: user.id, user_id: user.id, provider: 'email', identity_data: { email: body.email } }] });
  }
  const brandingStorage=onboardingProtocol?.storage(url,init,reply);
  if(brandingStorage)return brandingStorage;
  if (url.pathname === "/auth/v1/user") {
    if (panamaInspection) {
      const token = new Headers(init?.headers).get("authorization")?.split(".")[1];
      if (token && JSON.parse(Buffer.from(token, "base64url").toString()).sub === panamaScope.inspectorUserId) {
        return reply({ ...user, id: panamaScope.inspectorUserId, email: "inspector@example.invalid" });
      }
    }
    return reply(user);
  }
  const name = url.pathname.split("/rest/v1/rpc/")[1];
  const payload = typeof init?.body === "string" ? JSON.parse(init.body) : {};
  if (process.env.STRADA_INVITATION_FLOW_CHECKS === '1' && ['client_workspace_invitation_eligible', 'staff_invitation_signup_eligible'].includes(name)) {
    return reply(payload.p_invitation === 'fade0000-0000-4000-8000-000000000001' && payload.p_email === 'invited@example.invalid');
  }
  const backorderReply=backorderProtocol?.(name,payload,reply);if(backorderReply)return backorderReply;
  if(simpleClientEnabled){
    if(name==='list_fulfillment_workspaces')return reply([{...snapshot.workspace,access:'owner'}]);
    if(['read_fulfillment_inventory_configuration','read_fulfillment_stock_workspace','read_fulfillment_linked_orders','read_fulfillment_access_management'].includes(name)){
      if(payload.p_client_tenant!==tenant)return reply({code:'42501'},403);
      if(name==='read_fulfillment_inventory_configuration')return reply({locations:[],mappings:[]});
      if(name==='read_fulfillment_stock_workspace')return reply({balances:[],transfers:[]});
      if(name==='read_fulfillment_linked_orders')return reply([]);
      return reply({scope_kind:'client',scope_id:tenant,scope_name:'Synthetic warehouse',members:[],invitations:[],relationships:[],entitlement:null});
    }
    if(name==='read_fulfillment_workspace_profile')return payload.p_tenant===tenant?reply({name:'Synthetic warehouse',support_email:'desk@example.test',updated_at:'2026-11-19T00:00:00Z',can_manage:true}):reply({code:'42501'},403);
  }
  const purchasingReply=purchasingProtocol?.(name,payload,reply);if(purchasingReply)return purchasingReply;
  const onboardingReply=onboardingProtocol?.(name,payload,reply);
  if(onboardingReply)return onboardingReply;
  const inspection = panamaInspection?.(name, payload, reply);
  if (inspection) return inspection;
  if (locationSetupEnabled && payload.p_provider === warehouseStaffProvider &&
    ["read_fulfillment_inventory_configuration", "read_fulfillment_stock_workspace"].includes(name)) {
    return reply({ code: "42501", message: "Inventory setup must not request data for a staff scope" }, 403);
  }
  if (locationSetupEnabled && payload.p_provider === locationSetupProvider) {
    if (name === "read_fulfillment_access_management") return reply({
      scope_kind: "provider", scope_id: locationSetupProvider, scope_name: "Synthetic provider",
      members: [{ id: locationSetupMember, user_id: user.id, email: "operator@example.invalid",
        role: "provider_manager", status: "active", version: 1 }],
      invitations: [], relationships: [], entitlement: null,
    });
    if (name === "read_fulfillment_inventory_configuration") return reply({ locations: setupLocations, mappings: [] });
    if (name === "read_fulfillment_stock_workspace") return reply({ balances: [], transfers: [] });
    if (name === "create_fulfillment_location") {
      if (payload.p_scope_kind !== "provider" || payload.p_client_tenant !== null || payload.p_kind !== "warehouse" ||
          payload.p_timezone !== "America/Chicago" || payload.p_address?.country_code !== "US") {
        return reply({ code: "22023", message: "fulfillment_location_invalid" }, 400);
      }
      if (setupLocations.length) {
        return reply({ code: "23505", message: "fulfillment_location_code_exists" }, 409);
      }
      setupLocations.push({
        id: locationSetupId, scope_kind: "provider", provider_id: locationSetupProvider, client_tenant_id: null,
        kind: "warehouse", code: payload.p_code, name: payload.p_name, status: "active", timezone: payload.p_timezone,
        version: 1, address_name: payload.p_address.name, city: payload.p_address.city,
        region: payload.p_address.region, country_code: payload.p_address.country_code, assignments: [],
      });
      return reply({ location_id: locationSetupId, status: "active", version: 1 });
    }
  }
  if (locationSetupEnabled && name === "set_fulfillment_location_assignment") {
    const location = setupLocations.find(({ id }) => id === payload.p_location);
    if (!location || payload.p_membership_scope !== "provider" || payload.p_membership !== locationSetupMember) {
      return reply({ code: "42501", message: "Synthetic assignment denied" }, 403);
    }
    const current = location.assignments[0];
    if ((current?.version ?? null) !== payload.p_expected_version) {
      return reply({ code: "40001", message: "Synthetic assignment changed" }, 409);
    }
    const version = (current?.version ?? 0) + 1;
    location.assignments = [{ id: locationAssignmentId, membership_scope: "provider", membership_id: locationSetupMember,
      role: payload.p_role, status: payload.p_status, version }];
    return reply({ assignment_id: locationAssignmentId, status: payload.p_status, version });
  }
  if (process.env.STRADA_PRIVATE_PILOT_OFFER_CHECKS === "1" && name === "private_pilot_offer_approval") {
    const owner = "00000000-0000-4000-8000-000000000071";
    const account = "00000000-0000-4000-8000-000000000072";
    const actor = "00000000-0000-4000-8000-000000000099";
    if (payload.p_owner !== owner || payload.p_account !== account) return reply({ code: "42501" }, 403);
    const snapshot = { owner_id: owner, account_id: account, actor_id: actor, account_name: "Fictional pilot buyer",
      location_id: "00000000-0000-4000-8000-000000000073", shipping_cents: 500, tax_cents: 0,
      policy_context: { binding: { dependencies: { source_context: { name: "Fictional warehouse" } } } },
      six: { sku: "FICTION-K6", size: 6, unit_price_cents: 1006, maximum_quantity: 1 },
      twelve: { sku: "FICTION-K12", size: 12, unit_price_cents: 1012, maximum_quantity: 1 } };
    if (payload.p_request === null && payload.p_snapshot === null) return reply(snapshot);
    if (JSON.stringify(payload.p_snapshot) !== JSON.stringify(snapshot)) return reply({ code: "40001" }, 409);
    return reply({ owner_id: owner, account_id: account, actor_id: actor, request_id: payload.p_request,
      six_offer_id: "00000000-0000-4000-8000-000000000074",
      twelve_offer_id: "00000000-0000-4000-8000-000000000075", replayed: false });
  }
  const original=checkoutOriginals.handle(name,payload);if(original)return reply(original.data,original.status);
  const mixedCart=mixedCartScreen?.handle(name,payload);if(mixedCart)return reply(mixedCart.data,mixedCart.status);
  const mixedPolicy=mixedPolicyScreen?.handle(name,payload);if(mixedPolicy)return reply(mixedPolicy.data,mixedPolicy.status);
  const checkoutMode=checkoutModes.handle(name,payload);if(checkoutMode)return reply(checkoutMode.data,checkoutMode.status);
  const approval=approvalProtocol?.handle(name,payload);if(approval)return reply(approval.data,approval.status);
  const setup=setupProtocol?.handle(name,payload);if(setup)return reply(setup.data,setup.status);
  const portal=portalProtocol?.handle(name,payload);if(portal)return reply(portal.data,portal.status);
  const source=sourceProtocol?.handle(name,payload);if(source)return reply(source.data,source.status);
  const access=accessProtocol?.handle(name,payload);
  if(access)return reply(access.body,access.status??200);
  const customerIntent=customerIntentProtocol.handle(name,payload);
  if(customerIntent)return reply(customerIntent.body,customerIntent.status);
  switch (name) {
    case 'list_fulfillment_buyer_catalog_requests':
    case 'read_fulfillment_buyer_catalog_request': {
      const response=catalogRecovery.handle(name,payload);return reply(response.body,response.status??200);
    }
    case 'read_fulfillment_buyer_catalog_event':
    case 'read_fulfillment_buyer_catalog_withdrawal_event': {
      const e=catalogRecovery.event(payload.p_owner,payload.p_event),status=name==='read_fulfillment_buyer_catalog_event'?'buyer_catalog_saved':'buyer_catalog_withdrawn';
      return e&&e.result.status===status?reply(e):reply({code:'42501',message:'Synthetic history denied'},403);
    }
    case 'list_fulfillment_buyer_catalog_offerings':
    case 'read_fulfillment_buyer_catalog_withdrawal_review':
    case 'withdraw_fulfillment_buyer_catalog':
    {
      const response=withdrawalProtocol.handle(name,payload);return reply(response.body,response.status??200);
    }
    case 'read_fulfillment_buyer_catalog_review':
    case 'confirm_fulfillment_buyer_catalog':
    {
      const response=catalogProtocol.handle(name,payload);return reply(response.body,response.status??200);
    }
    case 'read_fulfillment_packing_key_closure':
    case 'close_unregistered_fulfillment_packing_key': {
      const r=packingClosures.handle(name,payload);return reply(r.body,r.status??200);
    }
    case 'list_fulfillment_packing_intents':
    case 'register_fulfillment_packing_intent':
    case 'abandon_fulfillment_packing_intent':
    case 'read_fulfillment_packing_intent': {
      if(name==='register_fulfillment_packing_intent'&&packingClosures.fences(payload.p_request))return reply({code:'23514',message:'Synthetic original request closed'},400);
      const response=packingReviews.handle(name,payload);return reply(response.body,response.status??200);
    }
    case 'read_fulfillment_packing_order_source': {
      const s=packingSnapshots.get(payload.p_order);if(!s||payload.p_owner!==s.owner_tenant_id)return reply({code:'42501',message:'Synthetic denied'},403);
      return reply({owner_tenant_id:s.owner_tenant_id,order_id:s.order_id,location_id:s.location_id,custodian_provider_id:s.custodian_provider_id});
    }
    case 'read_fulfillment_packing_verification': {
      const s=packingSnapshots.get(payload.p_order);if(!s||payload.p_owner!==s.owner_tenant_id||payload.p_location!==s.location_id||payload.p_custodian!==null)return reply({code:'42501',message:'Synthetic denied'},403);return reply(s);
    }
    case 'confirm_fulfillment_packing_scan': {
      if(packingClosures.fences(payload.p_request))return reply({code:'23514',message:'Synthetic original request closed'},400);
      const s=packingSnapshots.get(payload.p_order),previous=packingReceipts.get(payload.p_request),fingerprint=JSON.stringify(payload);
      if(!s||payload.p_owner!==s.owner_tenant_id||payload.p_location!==s.location_id||payload.p_custodian!==null)return reply({code:'42501',message:'Synthetic denied'},403);
      const review=packingReviews.records.find(i=>i.request_id===payload.p_request);
      if(!review&&!previous)return reply({code:'23514',message:'Synthetic registered review required'},400);
      if(review&&(review.owner_tenant_id!==payload.p_owner||review.order_id!==payload.p_order||!isDeepStrictEqual(review.input,payload.p_data)||review.terminal?.status==='abandoned'))return reply({code:'23514',message:'Synthetic original review mismatch'},400);
      if(previous){if(previous.fingerprint!==fingerprint)return reply({code:'23505',message:'Synthetic conflict'},409);
        if(!previous.denied){previous.denied=true;return reply({code:'42501',message:'Synthetic revoked retry'},403);}return reply({...previous.event.result,replayed:true});}
      if(review?.terminal?.status==='saved')return reply({...review.terminal.result,replayed:true});
      try {const event=packingResult(s,payload.p_data,payload.p_request);packingReceipts.set(payload.p_request,{event,fingerprint});
        if(review){event.recorded_at='2026-10-20T04:00:00.123456+00:00';event.result.recorded_at=event.recorded_at;packingReviews.recordPackingTerminal(event);}
        // Commit followed by unverifiable transport, not a fake SQL proof.
        return reply(null);
      }catch{return reply({code:'40001',message:'Synthetic stale count'},409);}
    }
    case 'list_fulfillment_packing_confirmations': {
      const s=packingSnapshots.get(payload.p_order);if(!s||payload.p_owner!==s.owner_tenant_id)return reply({code:'42501',message:'Synthetic history denied'},403);
      const rows=[...packingReceipts.values()].map(row=>row.event).filter(e=>e.result.order_id===payload.p_order&&e.result.owner_tenant_id===payload.p_owner&&e.actor_user_id===user.id)
        .map(e=>({event_id:e.event_id,request_id:e.request_id,recorded_at:e.recorded_at.replace('+00:00','Z'),sku:e.result.sku,units_per_pack:e.result.units_per_pack,
          lot_number:e.result.lot_number,packed_packages_after:e.result.packed_packages_after,remaining_packages_after:e.result.remaining_packages_after,allocated_packages:e.result.allocated_packages}))
        .sort((a,b)=>a.recorded_at===b.recorded_at?(a.event_id>b.event_id?-1:1):(a.recorded_at>b.recorded_at?-1:1))
        .filter(e=>!payload.p_before_at||e.recorded_at<payload.p_before_at||(e.recorded_at===payload.p_before_at&&e.event_id<payload.p_before_id));
      const items=rows.slice(0,50),last=items.at(-1);
      return reply({owner_tenant_id:s.owner_tenant_id,order_id:s.order_id,actor_user_id:user.id,read_only:true,inventory_changed:false,items,
        next_cursor:rows.length>50?{recorded_at:last.recorded_at,event_id:last.event_id}:null});
    }
    case 'read_fulfillment_packing_confirmation_request': {
      const s=packingSnapshots.get(payload.p_order);
      if(!s||payload.p_owner!==s.owner_tenant_id||Object.keys(payload).some(k=>!['p_owner','p_order','p_request'].includes(k))||
        typeof payload.p_request!=='string'||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i).test(payload.p_request))return reply({code:'42501',message:'Synthetic request read denied'},403);
      const original=packingReviews.records.find(i=>i.request_id===payload.p_request&&i.terminal?.status==='saved');
      const event=packingReceipts.get(payload.p_request)?.event??(original?{event_id:original.terminal.packing_event_id,actor_user_id:original.actor_user_id,request_id:original.request_id,
        recorded_at:original.terminal.result.recorded_at,input:original.input,result:original.terminal.result,historical:true}:null);
      if(event&&(event.actor_user_id!==user.id||event.result.owner_tenant_id!==payload.p_owner||event.result.order_id!==payload.p_order))return reply({code:'42501',message:'Synthetic original scope denied'},403);
      return reply({owner_tenant_id:s.owner_tenant_id,order_id:s.order_id,actor_user_id:user.id,request_id:payload.p_request,read_only:true,inventory_changed:false,event});
    }
    case 'read_fulfillment_packing_confirmation': {
      const original=packingReviews.records.find(i=>i.terminal?.status==='saved'&&i.terminal.packing_event_id===payload.p_event);
      const event=original?{event_id:original.terminal.packing_event_id,actor_user_id:original.actor_user_id,request_id:original.request_id,recorded_at:original.terminal.result.recorded_at,
        input:original.input,result:original.terminal.result,historical:true}:null;
      const entry=[...packingReceipts.values()].find(row=>row.event.event_id===payload.p_event)??(event?{event}:null);if(!entry||entry.event.result.order_id!==payload.p_order||entry.event.result.owner_tenant_id!==payload.p_owner||payload.p_location!==receivingLocation||payload.p_custodian!==null)return reply({code:'42501',message:'Synthetic denied'},403);return reply(entry.event);
    }
    case 'preview_fulfillment_repack_reconciliation': {
      const work=heldWorks.get(payload.p_work);
      if(!work||payload.p_owner!==tenant||payload.p_location!==receivingLocation||payload.p_custodian!==null)return reply({code:'42501',message:'Synthetic denied'},403);
      if(!work.requires_reconciliation||work.status!=='staged'||payload.p_expected_version!==work.version)return reply({code:'40001',message:'Synthetic changed work'},409);
      if(payload.p_counts[1]===30&&!changedRecoveryPreviews.has(work.work_id)) {
        // Protocol-only changed safety snapshot. Native SQL proves real holds.
        changedRecoveryPreviews.add(work.work_id);work.current_batch_updated_at='2026-10-17T18:01:00.765432+00:00';
        if(work.operation_reference.includes('TABLET'))work.current_batch_status='recalled';
      }
      if(Object.entries(payload.p_counts).reduce((sum,[size,count])=>sum+Number(size)*count,0)!==30)return reply({code:'23514',message:'Synthetic count mismatch'},400);
      return reply(recoveryPreview(work,payload.p_counts,n=>`00000000-0000-4000-8000-${String(1800+n).padStart(12,'0')}`));
    }
    case 'reconcile_fulfillment_repack_work': {
      const work=heldWorks.get(payload.p_work),data=payload.p_data;
      if(!work||payload.p_owner!==tenant||payload.p_location!==receivingLocation||payload.p_custodian!==null||data.inspection_reference==='DENIED')return reply({code:'42501',message:'Synthetic denied'},403);
      const fingerprint=JSON.stringify(payload),previous=recoveryRequests.get(payload.p_request);
      if(previous){if(previous.fingerprint!==fingerprint)return reply({code:'23505',message:'Synthetic changed retry'},409);
        if(!previous.deniedOnce){previous.deniedOnce=true;return reply({code:'42501',message:'Synthetic denied retry'},403);}return reply({...previous.result,replayed:true});}
      if(!work.requires_reconciliation||work.status!=='staged'||payload.p_expected_version!==work.version||payload.p_expected_updated_at!==work.current_batch_updated_at||payload.p_expected_balance_version!==work.current_balance_version)return reply({code:'40001',message:'Synthetic stale recovery'},409);
      const p=recoveryPreview(work,data.counts,n=>`00000000-0000-4000-8000-${String(1800+n).padStart(12,'0')}`),result=applyRecoveryProtocol(work,p,data,user.id,()=>crypto.randomUUID());
      recoveryRequests.set(payload.p_request,{fingerprint,result});return reply(data.inspection_reference.startsWith('RECOVER-')?null:result);
    }
    case 'preview_fulfillment_package_repack': {
      const work=stageSources.get(payload.p_batch),p=work?.plan_at_stage;
      if(!p||payload.p_owner!==tenant||payload.p_location!==receivingLocation||payload.p_custodian!==null)return reply({code:'42501',message:'Synthetic denied'},403);
      if(heldWorks.has(work.work_id)||payload.p_package_count!==p.source.package_count||payload.p_target_size!==p.outputs[0].units_per_pack||payload.p_target_count!==p.outputs[0].package_count)return reply({code:'23514',message:'Synthetic ineligible plan'},400);
      return reply(p);
    }
    case 'stage_fulfillment_repack_work': {
      const work=stageSources.get(payload.p_batch),data=payload.p_data;
      if(!work||payload.p_owner!==tenant||payload.p_location!==receivingLocation||payload.p_custodian!==null||data.operation_reference==='DENIED')return reply({code:'42501',message:'Synthetic denied'},403);
      const fingerprint=JSON.stringify(payload),previous=stageRequests.get(payload.p_request);
      if(previous){if(previous.fingerprint!==fingerprint)return reply({code:'23505',message:'Synthetic changed request'},409);
        if(!previous.deniedOnce){previous.deniedOnce=true;return reply({code:'42501',message:'Synthetic retry denied'},403);}return reply({...previous.result,replayed:true});}
      if(data.operation_reference==='STALE')return reply({code:'40001',message:'Synthetic busy source'},409);
      const p=work.plan_at_stage;
      if(heldWorks.has(work.work_id)||payload.p_expected_updated_at!==p.source.batch_updated_at||payload.p_expected_balance_version!==p.source.balance_version||data.package_count!==p.source.package_count||data.target_size!==p.outputs[0].units_per_pack||data.target_count!==p.outputs[0].package_count||!data.identity_checked||!data.physical_work_not_started)return reply({code:'23514',message:'Synthetic rejected stage'},400);
      work.operation_reference=data.operation_reference;const result={...work.events[0].evidence.result,operation_reference:data.operation_reference};
      work.events[0].evidence={input:structuredClone(data),result:structuredClone(result)};heldWorks.set(work.work_id,work);
      receivingRecords.find(r=>r.batch_id===work.source_batch_id).current_batch_status='held';stageRequests.set(payload.p_request,{fingerprint,result});
      return reply(data.operation_reference.startsWith('RECOVER-')?null:result);
    }
    case 'list_fulfillment_repack_work': {
      if(payload.p_owner!==tenant||payload.p_location!==receivingLocation||payload.p_custodian!==null)return reply({code:'42501',message:'Synthetic denied'},403);
      const items=[...heldWorks.values()].filter(w=>w.status==='staged').map(w=>{const {events,current_batch_status,current_batch_quantity,current_batch_updated_at,current_source_quantity,current_balance_version,...row}=w;return {...row,created_at:workStamp};});
      return reply({owner_tenant_id:tenant,custodian_provider_id:null,location_id:receivingLocation,items,has_more:false,next_cursor:null});
    }
    case 'read_fulfillment_repack_work': {
      const work=heldWorks.get(payload.p_work);
      if(!work||payload.p_owner!==tenant||payload.p_location!==receivingLocation||payload.p_custodian!==null)return reply({code:'42501',message:'Synthetic denied'},403);
      return reply(work);
    }
    case 'complete_fulfillment_repack_work':
    case 'cancel_untouched_fulfillment_repack_work':
    case 'report_fulfillment_repack_work_exception': {
      const work=heldWorks.get(payload.p_work),data=payload.p_data,reference=data.inspection_reference??data.incident_reference;
      if(!work||payload.p_owner!==tenant||payload.p_location!==receivingLocation||payload.p_custodian!==null||reference==='DENIED')return reply({code:'42501',message:'Synthetic denied'},403);
      const fingerprint=JSON.stringify({name,...payload}),previous=heldRequests.get(payload.p_request);
      if(previous) {
        if(previous.fingerprint!==fingerprint)return reply({code:'23505',message:'Synthetic changed request'},409);
        if(reference.startsWith('RECOVER-')&&!previous.deniedOnce){previous.deniedOnce=true;return reply({code:'42501',message:'Synthetic denied retry'},403);}
        return reply({...previous.result,replayed:true});
      }
      // A busy/stale response is UI simulation only, not a DB race test.
      if(reference==='STALE')return reply({code:'40001',message:'Synthetic busy'},409);
      if(work.status!=='staged'||work.requires_reconciliation||work.version!==payload.p_expected_version)return reply({code:'40001',message:'Synthetic stale'},409);
      const operation=name.startsWith('complete_')?'complete':name.startsWith('cancel_')?'cancel':'report';
      const result=applyWorkProtocol(work,operation,data,user.id,()=>crypto.randomUUID());
      heldRequests.set(payload.p_request,{fingerprint,result});return reply(reference.startsWith('RECOVER-')?null:result);
    }
    case 'list_fulfillment_repack_output_quality': {
      if(payload.p_owner!==tenant||payload.p_location!==receivingLocation||payload.p_custodian!==null)return reply({code:'42501',message:'Synthetic denied'},403);
      return reply({owner_tenant_id:tenant,custodian_provider_id:null,location_id:receivingLocation,has_more:false,
        items:[...outputQualityRecords.values()].map(record=>({batch_id:record.output.batch_id,repack_event_id:record.repack_event_id,
          created_at:'2026-10-17T15:00:00Z',sku:record.output.sku,units_per_pack:6,package_count:1,status:record.output.current_status,
          review_decision:record.review?.decision??null,operation_reference:record.parent.supplier_lot_number}))});
    }
    case 'read_fulfillment_repack_output_quality_v2': {
      const record=outputQualityRecords.get(payload.p_batch);
      if(payload.p_owner!==tenant||payload.p_location!==receivingLocation||payload.p_custodian!==null||!record)return reply({code:'42501',message:'Synthetic denied'},403);
      // Protocol-only later recall: a historical release must not suppress the
      // staff warning. Native PostgreSQL separately proves live enforcement.
      if(record.review?.decision==='release') {
        record.parent.current_status='recalled';record.parent_generation='9007199254740994';
        record.blockers=['parent_safety_changed_since_conversion','parent_currently_restricted'];
      }
      return reply(record);
    }
    case 'review_fulfillment_repack_output_quality': {
      const record=outputQualityRecords.get(payload.p_batch),data=payload.p_data;
      if(!record||payload.p_owner!==tenant||payload.p_location!==receivingLocation||payload.p_custodian!==null||data.inspection_reference==='DENIED')return reply({code:'42501',message:'Synthetic denied'},403);
      const fingerprint=JSON.stringify(payload),previous=outputQualityRequests.get(payload.p_request);
      if(previous) {
        if(previous.fingerprint!==fingerprint)return reply({code:'23505',message:'Synthetic request conflict'},409);
        if(previous.result.inspection_reference.startsWith('RECOVER-')&&!previous.deniedOnce){previous.deniedOnce=true;return reply({code:'42501',message:'Synthetic denied retry'},403);}
        return reply({...previous.result,replayed:true});
      }
      if(data.inspection_reference==='STALE'){record.output.current_updated_at='2026-10-17T15:01:00.765432Z';return reply({code:'40001',message:'Synthetic stale'},409);}
      if(record.review)return reply({code:'23505',message:'Synthetic already reviewed'},409);
      if(payload.p_expected_updated_at!==record.output.current_updated_at||payload.p_expected_generation!==record.parent_generation)return reply({code:'40001',message:'Synthetic stale'},409);
      if(data.package_count!==1||data.decision==='release'&&record.blockers.length)return reply({code:'23514',message:'Synthetic blocked'},400);
      const result={quality_event_id:crypto.randomUUID(),batch_id:payload.p_batch,repack_event_id:record.repack_event_id,
        owner_tenant_id:tenant,custodian_provider_id:null,location_id:receivingLocation,variant_id:record.output.variant_id,sku:record.output.sku,
        units_per_pack:6,package_count:1,item_count:6,parent_generation:record.parent_generation,decision:data.decision,
        batch_status_at_review:data.decision==='release'?'available':'held',quantity_available_at_review:data.decision==='release'?1:0,source_quantity_at_review:data.decision==='release'?1:0,
        inspection_reference:data.inspection_reference,review_notes:data.review_notes,replayed:false};
      record.output.current_status=result.batch_status_at_review;record.output.current_quantity_available=0;
      record.review={quality_event_id:result.quality_event_id,actor_user_id:user.id,decision:result.decision,reviewed_at:'2026-10-17T15:02:00Z',result};
      outputQualityRequests.set(payload.p_request,{fingerprint,result});
      return reply(data.inspection_reference.startsWith('RECOVER-')?null:result);
    }
    case "read_my_fulfillment_user_code": return reply("SV-SYNTHETIC");
    case "list_fulfillment_message_boards":
      return reply([
        { tenant_id: tenant, tenant_name: "Synthetic fulfillment client", relationship_id: null, provider_name: null },
        { tenant_id: tenant, tenant_name: "Synthetic fulfillment client", relationship_id: "00000000-0000-4000-8000-000000001743", provider_name: "Synthetic fulfillment provider" },
      ]);
    case "read_fulfillment_messages":
      if (payload.p_tenant !== tenant || ![null, "00000000-0000-4000-8000-000000001743"].includes(payload.p_relationship)) {
        return reply({code:'42501',message:'Synthetic denied'},403);
      }
      return reply([{
        id: "3", body: payload.p_relationship ? "Synthetic support reply" : "Synthetic private team note",
        created_at: "2026-10-17T15:02:00+00:00", author_code: "SV-SYNTHETIC",
        author_side: payload.p_relationship ? "provider" : "client", mine: false,
      }]);
    case "list_fulfillment_workspaces": return reply([snapshot.workspace,{id:pricingTenant,name:'Synthetic tier business',slug:'synthetic-tiers',access:'owner',can_ship:false}]);
    case "list_fulfillment_access_contexts": return reply(contexts);
    case "list_fulfillment_pending_invitations":
    case "list_fulfillment_pending_relationships": return reply([]);
    case "read_fulfillment_receiving_setup":
      if(payload.p_owner!==tenant)return reply({code:'42501',message:'Synthetic denied'},403);
      return reply({owner_tenant_id:tenant,page:payload.p_page,page_size:50,total:receivingPacks.length,
        packs:receivingPacks.slice((payload.p_page-1)*50,payload.p_page*50),
        sources:[{location_id:receivingLocation,custodian_provider_id:null,name:'Synthetic receiving store',code:'STORE-1'}]});
    case "receive_fulfillment_product_packages": {
      const data=payload.p_data,pack=receivingPacks.find(item=>item.variant_id===data?.variant_id);
      if(payload.p_owner!==tenant||payload.p_location!==receivingLocation||payload.p_custodian!==null||data?.receiving_reference==='DENIED')return reply({code:'42501',message:'Synthetic denied'},403);
      if(!pack||!Number.isInteger(data.package_count)||data.package_count<1||!data.receiving_reference||!payload.p_request)return reply({code:'22023',message:'Synthetic invalid'},400);
      const fingerprint=JSON.stringify(payload),previous=receivingRequests.get(payload.p_request);
      if(previous){
        if(previous.fingerprint!==fingerprint)return reply({code:'23505',message:'Synthetic changed request'},409);
        if(data.receiving_reference.startsWith('RECOVER-')&&!previous.deniedRetry){previous.deniedRetry=true;return reply({code:'42501',message:'Synthetic denied retry'},403);}
        return reply({...previous.result,replayed:true});
      }
      if(receivingRecords.some(item=>item.receiving_reference===data.receiving_reference))return reply({code:'23505',message:'Synthetic duplicate receipt'},409);
      const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,start=400+receivingRecords.length*2;
      const result={...data,receipt_id:id(start),batch_id:id(start+1),owner_tenant_id:tenant,custodian_provider_id:null,location_id:receivingLocation,
        sku:pack.sku,units_per_pack:pack.units_per_pack,item_count:data.package_count*pack.units_per_pack,status:'received_into_quarantine',
        batch_status_at_receipt:'quarantined',quantity_available_at_receipt:0,expired_at_receipt:false,replayed:false};
      receivingRecords.unshift({...result,actor_user_id:user.id,received_at:'2026-10-17T11:00:00Z',current_batch_status:'quarantined',current_quantity_available:0});
      receivingRequests.set(payload.p_request,{fingerprint,result});
      return reply(data.receiving_reference.startsWith('RECOVER-')?null:result);
    }
    case "read_fulfillment_package_receipts":
      if(payload.p_owner!==tenant||payload.p_location!==receivingLocation||payload.p_custodian!==null)return reply({code:'42501',message:'Synthetic denied'},403);
      return reply({owner_tenant_id:tenant,custodian_provider_id:null,location_id:receivingLocation,page:payload.p_page,page_size:50,
        receipts:receivingRecords.slice((payload.p_page-1)*50,payload.p_page*50)});
    case "read_fulfillment_package_quality": {
      const record=receivingRecords.find(item=>item.receipt_id===payload.p_receipt);
      if(payload.p_owner!==tenant||payload.p_location!==receivingLocation||payload.p_custodian!==null||!record)return reply({code:'42501',message:'Synthetic denied'},403);
      return reply({...record,batch_updated_at:record.quality_updated_at??'2026-10-17T13:00:00.123456Z',current_batch_quantity_available:record.current_quantity_available,
        current_source_quantity:record.current_source_quantity??0,review:qualityDecisions.get(record.receipt_id)??null});
    }
    case "review_fulfillment_package_quality": {
      const record=receivingRecords.find(item=>item.receipt_id===payload.p_receipt),data=payload.p_data;
      if(payload.p_owner!==tenant||payload.p_location!==receivingLocation||payload.p_custodian!==null||!record||data.inspection_reference==='DENIED')return reply({code:'42501',message:'Synthetic denied'},403);
      if(data.inspection_reference==='STALE') {record.quality_updated_at='2026-10-17T13:00:30.765432Z';return reply({code:'40001',message:'Synthetic changed batch'},409);}
      const fingerprint=JSON.stringify(payload),previous=qualityRequests.get(payload.p_request);
      if(previous) {
        if(previous.fingerprint!==fingerprint)return reply({code:'23505',message:'Synthetic changed request'},409);
        // A later denied response must not unlock an already uncertain review.
        // This is protocol simulation, not real permission provisioning.
        if(previous.result.inspection_reference.startsWith('RECOVER-')&&!previous.deniedOnce){previous.deniedOnce=true;return reply({code:'42501',message:'Synthetic retry denied'},403);}
        // Simulate later stock work to ensure historical result counts are not
        // mislabeled as current balances. This is not a real order reservation.
        if(previous.result.decision==='release'){record.current_quantity_available=2;record.current_source_quantity=2;}
        return reply({...previous.result,replayed:true});
      }
      if(qualityDecisions.has(record.receipt_id))return reply({code:'23505',message:'Synthetic already reviewed'},409);
      if(payload.p_expected_updated_at!==(record.quality_updated_at??'2026-10-17T13:00:00.123456Z'))return reply({code:'40001',message:'Synthetic stale preview'},409);
      if(data.package_count!==record.package_count||!['release','hold'].includes(data.decision)||!data.review_notes||!data.inspection_reference||
        (data.decision==='release'&&(!record.expires_at||!data.identity_checked||!data.condition_checked||!data.expiry_checked)))return reply({code:'23514',message:'Synthetic rule rejected'},400);
      const quantity=data.decision==='release'?record.package_count:0;
      const result={quality_event_id:`00000000-0000-4000-8000-${String(900+qualityRequests.size).padStart(12,'0')}`,receipt_id:record.receipt_id,batch_id:record.batch_id,
        owner_tenant_id:tenant,custodian_provider_id:null,location_id:receivingLocation,variant_id:record.variant_id,sku:record.sku,units_per_pack:record.units_per_pack,
        package_count:record.package_count,item_count:record.item_count,decision:data.decision,batch_status_at_review:data.decision==='release'?'available':'held',
        quantity_available_at_review:quantity,source_quantity_at_review:quantity,inspection_reference:data.inspection_reference,review_notes:data.review_notes,replayed:false};
      record.current_batch_status=result.batch_status_at_review;record.current_quantity_available=quantity;record.current_source_quantity=quantity;
      record.quality_updated_at='2026-10-17T13:01:00.654321Z';
      qualityDecisions.set(record.receipt_id,{quality_event_id:result.quality_event_id,decision:data.decision,inspection_reference:data.inspection_reference,review_notes:data.review_notes,actor_user_id:user.id,reviewed_at:'2026-10-17T13:01:00.654321Z'});
      qualityRequests.set(payload.p_request,{fingerprint,result});
      return reply(data.inspection_reference.startsWith('RECOVER-')?null:result);
    }
    case 'read_fulfillment_draft_specification':
    case 'correct_fulfillment_draft_specification':
    case 'read_fulfillment_specification_correction':
    case 'list_fulfillment_specification_corrections': {
      const response=correctionProtocol(name,payload);return reply(response.body,response.status??200);
    }
    case "read_fulfillment_product_publication":
    case "mark_fulfillment_product_catalog_ready":
    case "read_fulfillment_product_publication_event": {
      const response=(payload.p_owner===pricingTenant?tierPublicationProtocol:publicationProtocol)(name,payload);return reply(response.body,response.status??200);
    }
    case "read_fulfillment_pack_tier_price_review":
    case "approve_fulfillment_pack_tier_price":
    case "read_fulfillment_pack_tier_price_event": {
      const response=priceProtocol(name,payload);return reply(response.body,response.status??200);
    }
    case "read_fulfillment_product_setup":
      if(payload.p_tenant===pricingTenant)return reply({...pricingSetup,page:payload.p_page,products:pricingSetup.products.slice((payload.p_page-1)*50,payload.p_page*50)});
      if (payload.p_tenant !== tenant) return reply({code:"42501",message:"Synthetic denied"},403);
      if(productSetupDenyRead)return reply({code:'42501',message:'Synthetic current setup read denied'},403);
      return reply({...productSetup,page:payload.p_page,products:productSetup.products.slice((payload.p_page-1)*50,payload.p_page*50)});
    case "create_fulfillment_product_draft": {
      const data=payload.p_data;
      if(payload.p_tenant!==tenant || data?.family_code==='DENIED') return reply({code:"42501",message:"Synthetic denied"},403);
      if(!payload.p_request || !data?.name || data.classification!=='cosmetic' || typeof data.requires_age_gate!=='boolean'
        || !Array.isArray(data.packs) || data.packs.length<1 || data.packs.length>4
        || new Set(data.packs.map(item=>item.units_per_pack)).size!==data.packs.length
        || data.packs.some(item=>![1,6,10,12].includes(item.units_per_pack)||(item.inventory_only===true?'price_cents' in item:!Number.isInteger(item.price_cents)||item.price_cents<0))) {
        return reply({code:"22023",message:"Synthetic invalid draft"},400);
      }
      const fingerprint=JSON.stringify(payload), previous=productDraftRequests.get(payload.p_request);
      if(previous){
        if(previous.fingerprint!==fingerprint)return reply({code:"23505",message:"Synthetic changed request"},409);
        if(!previous.denied){previous.denied=true;productSetupDenyRead=true;return reply({code:'42501',message:'Synthetic denied retry'},403);}
        productSetupDenyRead=false;return reply({...previous.result,replayed:true});
      }
      if(productSetup.products.some(product=>product.family_code===data.family_code)) return reply({code:"23505",message:"Synthetic duplicate family"},409);
      const fixtureId=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
      const start=1000+productSetup.total*10;
      const variants=data.packs.map((item,index)=>({variant_id:fixtureId(start+index+1),sku:`${data.family_code}-${item.units_per_pack===1?'S1':`K${item.units_per_pack}`}`,
        units_per_pack:item.units_per_pack,name:item.units_per_pack===1?'Single':`Kit of ${item.units_per_pack}`,price_cents:item.inventory_only?0:item.price_cents,currency:'USD',status:'hidden',...(item.inventory_only?{inventory_only:true}:{})}));
      const product={product_id:fixtureId(start),name:data.name,slug:data.slug,classification:data.classification,status:'draft',family_code:data.family_code,
        requires_age_gate:data.requires_age_gate,compliance_summary:data.compliance_summary,variants,...(data.specification?{specification:structuredClone(data.specification)}:{})};
      productSetup.products.unshift(product);productSetup.total++;
      const result={product_id:product.product_id,family_code:data.family_code,status:'draft',replayed:false,variants,...(data.specification?{specification:structuredClone(data.specification)}:{})};
      productDraftRequests.set(payload.p_request,{fingerprint,result});
      // Simulate an untrustworthy response after a write. The UI must retain
      // the original payload/key and confirm through an idempotent retry.
      return reply(data.family_code.startsWith('RECOVER-') ? null : result);
    }
    case "read_fulfillment_operations_v2":
      if (payload.p_tenant !== tenant) return reply({ code: "42501", message: "synthetic denied" }, 403);
      return reply({ ...snapshot, filter: payload.p_filter, page: payload.p_page,
        orders: customerPortal.orders.map(order => ({ ...order, submitted_by_code: "SV-SYNTHETIC", released: false,
          compliance_hold: false, managed: false, source: "bulk", shipping_address: { line1: "Private synthetic address" },
          items: [{ name: "Synthetic product", sku: "SYNTHETIC", quantity: 2 }] })) });
    case "read_bulk_buyer_portal":
      if(customerCatalogUnavailable)return reply({code:'XX000',message:'PRIVATE_CUSTOMER_REFRESH_FAILURE'},500);
      // Fictional filtered-empty versus transport-failure UI cases only.
      if(payload.p_portal_slug==='synthetic-empty')return reply({...customerPortal,portal:{...customerPortal.portal,slug:'synthetic-empty'},catalog:[]});
      // Commerce eligibility may close new ordering without revoking history.
      // This protocol fixture is not evidence of database authorization.
      if(payload.p_portal_slug==='synthetic-held-history')return reply({...customerPortal,portal:{...customerPortal.portal,slug:'synthetic-held-history'},catalog:[],orders:[{
        id:'00000000-0000-4000-8000-000000000988',order_number:'SYN-HELD-HISTORY',status:'awaiting_payment',payment_status:'pending',
        subtotal_cents:2000,shipping_cents:0,tax_cents:0,total_cents:2000,created_at:'2026-10-18T00:00:00Z'
      }]});
      if(payload.p_portal_slug==='synthetic-unavailable')return reply({code:'XX000',message:'PRIVATE_SYNTHETIC_SAFETY'},500);
      return reply(customerPortal);
    case "submit_bulk_buyer_order": {
      const guard=customerIntentProtocol.guardSubmission(payload.p_request,{lines:payload.p_lines,expected_total:payload.p_expected_total,notes:payload.p_notes,portal:'synthetic'});
      if(guard)return reply(guard.body,guard.status);
      const quantity = payload.p_lines?.[0]?.quantity;
      const total = quantity * 1000 + Math.floor((quantity * 1000 * 750 + 5000) / 10000) + 500;
      if (payload.p_account !== buyerAccount || !Number.isInteger(quantity) || quantity < 1 || quantity > 10
        || payload.p_expected_total !== total || payload.p_lines.length !== 1) return reply({ code: "23514", message: "Synthetic order denied" }, 400);
      const existing = customerRequests.get(payload.p_request);
      if(existing){
        if(existing.fingerprint!==JSON.stringify(payload))return reply({code:'23505',message:'Synthetic original payload conflict'},409);
        if(existing.recover&&!existing.retried){existing.retried=true;return reply({code:'42501',message:'Synthetic denied original retry'},403);}
        return reply({status:'submitted',order_id:existing.order.id,order_number:existing.order.order_number,replayed:true});
      }
      if(payload.p_notes?.startsWith('STALE-'))return reply({code:'40001',message:'Synthetic stale review'},409);
      const order = { id: `00000000-0000-4000-8000-${String(100 + customerRequests.size).padStart(12, "0")}`,
        order_number: `SYN-CUSTOMER-${customerRequests.size + 1}`, status: "awaiting_payment", payment_status: "pending",
        subtotal_cents: quantity * 1000, shipping_cents: 500, tax_cents: total - quantity * 1000 - 500,
        total_cents: total, created_at: "2026-10-16T12:00:00Z" };
      customerPortal.orders.unshift(order);
      const proof=fictionalCustomerConfirmation(),line=payload.p_lines[0];Object.assign(proof,{order_id:order.id,tenant_id:tenant,account_id:buyerAccount,actor_user_id:user.id,request_id:payload.p_request});
      Object.assign(proof.snapshot,{order_id:order.id,order_number:order.order_number,subtotal_cents:order.subtotal_cents,shipping_cents:order.shipping_cents,tax_cents:order.tax_cents,total_cents:order.total_cents});
      const item=customerPortal.catalog.find(item=>item.variant_id===line.variant_id&&item.batch_id===line.batch_id);
      Object.assign(proof.payload,{input_lines:payload.p_lines,lines:[{...line,product_id:customerPublishedProduct,product_name:item?.product_name??'Synthetic product',variant_name:item?.variant_name??'Default',sku:item?.sku??'SYNTHETIC',unit_price_cents:1000,total_cents:order.subtotal_cents,...(item?.customer_specification?{customer_specification:structuredClone(item.customer_specification)}:{})}],notes:payload.p_notes,expected_total:order.total_cents});
      const recover=payload.p_notes?.startsWith('RECOVER-'),denyProof=payload.p_notes?.startsWith('PROOF-');
      customerRequests.set(payload.p_request,{order,fingerprint:JSON.stringify(payload),proof,recover,denyProof,reads:0});
      if(recover){customerCatalogUnavailable=true;return reply(null);}
      return reply({ status: "submitted", order_id: order.id, order_number: order.order_number,replayed:false });
    }
    case 'read_customer_order_confirmation': {
      const entry=customerRequests.get(payload.p_request);
      if(payload.p_account!==buyerAccount)return reply({code:'42501',message:'Synthetic wrong account'},403);
      if(entry){entry.reads++;
        if((entry.recover||entry.denyProof)&&entry.reads===1){customerCatalogUnavailable=true;return reply({code:'42501',message:'Synthetic denied proof'},403);}
        customerCatalogUnavailable=false;
      }
      return reply({account_id:buyerAccount,actor_user_id:user.id,request_id:payload.p_request,read_only:true,confirmation:entry?.proof??null});
    }
    case "cancel_bulk_buyer_order": {
      const order = customerPortal.orders.find(order => order.id === payload.p_order);
      if (!order) return reply({ code: "42501", message: "Synthetic order denied" }, 403);
      const entry=[...customerRequests.values()].find(v=>v.order.id===order.id);
      if(!entry)return reply({code:'42501',message:'Synthetic original order missing'},403);
      if(entry.proof.payload.notes?.startsWith('CANCEL-DENY-'))return reply({code:'23514',message:'Synthetic payment/fulfillment review'},400);
      if(entry.cancellation)return reply({status:'cancelled'});
      const proof=fictionalCustomerCancellation(),original=entry.proof;
      Object.assign(proof,{order_id:order.id,tenant_id:tenant,account_id:buyerAccount,actor_user_id:user.id,request_id:payload.p_request,submission_request_id:original.request_id,order_number:order.order_number,linked_order_id:original.snapshot.linked_order_id});
      Object.assign(proof.snapshot,{total_cents:order.total_cents,source_location_id:original.snapshot.source_location_id,provider_id:original.snapshot.provider_id,workflow:original.snapshot.workflow});
      proof.released_lines=original.payload.lines.map(line=>({...proof.released_lines[0],variant_id:line.variant_id,batch_id:line.batch_id,quantity:line.quantity,product_name:line.product_name,variant_name:line.variant_name,sku:line.sku}));
      entry.cancellation=proof;
      order.status = "cancelled";
      if(/^CANCEL-(RECOVER|PROOF)-/.test(original.payload.notes??'')){entry.cancellationDenials=1;customerCatalogUnavailable=true;if(original.payload.notes.startsWith('CANCEL-RECOVER-'))return reply(null);}
      return reply({ status: "cancelled" });
    }
    case 'read_customer_order_cancellation': {
      if(payload.p_account!==buyerAccount)return reply({code:'42501',message:'Synthetic wrong account'},403);
      if(payload.p_order==='00000000-0000-4000-8000-000000000991')return reply({code:'40001',message:'Synthetic busy cancellation'},409);
      const entry=[...customerRequests.values()].find(v=>v.order.id===payload.p_order);
      if(entry?.cancellationDenials){entry.cancellationDenials--;customerCatalogUnavailable=true;return reply({code:'42501',message:'PRIVATE_CANCELLATION_PROOF'},403);}
      if(entry?.cancellation)customerCatalogUnavailable=false;
      return reply({account_id:buyerAccount,order_id:payload.p_order,actor_user_id:user.id,read_only:true,observed_at:'2026-10-18T14:41:00.123456Z',cancellation:entry?.cancellation??null});
    }
    case "read_bulk_buyer_management": return reply({ portal: { tenant_id: tenant, slug: "synthetic", name: "Synthetic portal", enabled: true },
      accounts: [{ id: buyerAccount, name: "Synthetic buyer", active: true, customer_email: "buyer@example.invalid", fulfillment_location_id: null, commercial_version: 1 }],
      locations: [...(setupProtocol?.locations()??[]),...(sourceProtocol?.locations()??[])], products: catalogProtocol.management.products, catalog: [], requests: approvalProtocol?.requests()??[],
      ...catalogProtocol.management, accounts:[{ id: buyerAccount, name: "Synthetic buyer", active: true, customer_email: "buyer@example.invalid", fulfillment_location_id: null, commercial_version: 1 },...catalogProtocol.management.accounts] });
    default: throw new Error("Offline runtime received an unexpected RPC.");
  }
};

