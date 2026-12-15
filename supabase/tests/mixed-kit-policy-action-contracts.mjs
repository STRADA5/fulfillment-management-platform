import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import {catalogJson as q} from './reviewed-catalog-helper.mjs';
export async function runMixedKitPolicyActionContracts(adapter,f){
 const {owner,account,seller,outsider,state,policyBusinessState,readPolicyBusinessState}=f;
 let checks=0,actor=seller,lose=false,unavailable=false;const calls=[];
 const eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;};
 const parse=out=>JSON.parse(out.split('\n').find(v=>v.startsWith('{'))),identity=()=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
 const context=async()=>parse(await adapter.exec(identity()+`select public.read_fulfillment_mixed_kit_policy_context('${owner}','${account}');`)).context;
 const c=loadProduction('lib/customer-portal/mixed-kit-staff-screen-contracts.ts');
 const actions=loadProduction('app/(reviewed-operations)/fulfillment/buyers/policy/actions.ts',{'./access-approval':{getCustomerApprovalSession:async()=>({user:{id:actor},client:{rpc:async(name,a)=>{
  calls.push({name,a});assert.equal(a.p_owner,owner);assert.equal(a.p_account,account);let sql;
  if(name==='review_fulfillment_mixed_kit_policy')sql=`select public.review_fulfillment_mixed_kit_policy('${owner}','${account}',${q(a.p_context)},${q(a.p_review)},'${a.p_request}');`;
  if(name==='revoke_fulfillment_mixed_kit_policy')sql=`select public.revoke_fulfillment_mixed_kit_policy('${owner}','${account}','${a.p_expected_policy}',${q(a.p_reference)}#>>'{}','${a.p_request}');`;
  if(name==='read_fulfillment_mixed_kit_policy_request'){if(unavailable)throw Error('SYNTHETIC_PROOF_UNAVAILABLE');sql=`select public.read_fulfillment_mixed_kit_policy_request('${owner}','${account}','${a.p_request}');`;}
  assert.ok(sql);const data=parse(await adapter.exec(identity()+sql));if(lose&&name!=='read_fulfillment_mixed_kit_policy_request')throw Error('SYNTHETIC_LOST_COMMIT_RESPONSE');return{data,error:null};
 }}})}});
 const input={owner_tenant_id:owner,account_id:account,actor_user_id:seller,request_id:randomUUID(),decision:'reviewed',context:await context(),review:{reference:'SYNTHETIC-POLICY-ACTION',account_source_checked:true,quantity_rule_checked:true,independent_price_terms_required:true}};
 const form=c.mixedKitPolicySaveForm(input);lose=true;
 const saved=await actions.saveMixedKitPolicyAction({document:{fake:true}},form);eq(saved.document.event.request_id,input.request_id);eq(saved.document.event.decision,'reviewed');eq(saved.document.order_ready,false);
 deep(calls.map(v=>v.name),['review_fulfillment_mixed_kit_policy','read_fulfillment_mixed_kit_policy_request']);eq(await readPolicyBusinessState(),policyBusinessState);
 const savedState=await state();calls.length=0;
 deep(await actions.saveMixedKitPolicyAction({},form),saved);eq(await state(),savedState);eq(calls.length,2);
 const lookup=c.mixedKitPolicyLookupForm(c.mixedKitPolicyOriginalScope(input));calls.length=0;deep(await actions.inspectMixedKitPolicyAction({},lookup),saved);deep(calls.map(v=>v.name),['read_fulfillment_mixed_kit_policy_request']);eq(await state(),savedState);
 const changed=c.mixedKitPolicySaveForm({...input,review:{...input.review,reference:'CHANGED'}});eq((await actions.saveMixedKitPolicyAction({},changed)).uncertain,true);eq(await state(),savedState);
 const beforeInvalid=calls.length;const duplicate=c.mixedKitPolicySaveForm(input);duplicate.append('acknowledged','yes');eq((await actions.saveMixedKitPolicyAction({},duplicate)).uncertain,true);eq(calls.length,beforeInvalid);eq(await state(),savedState);
 const next={...input,context:await context(),request_id:randomUUID()};unavailable=true;
 eq((await actions.saveMixedKitPolicyAction({},c.mixedKitPolicySaveForm(next))).uncertain,true);const uncertainState=await state();unavailable=false;calls.length=0;
 const recovered=await actions.inspectMixedKitPolicyAction({},c.mixedKitPolicyLookupForm(c.mixedKitPolicyOriginalScope(next)));eq(recovered.document.event.request_id,next.request_id);deep(calls.map(v=>v.name),['read_fulfillment_mixed_kit_policy_request']);eq(await state(),uncertainState);
 actor=outsider;calls.length=0;eq((await actions.saveMixedKitPolicyAction({},form)).uncertain,true);eq(calls.length,0);eq((await actions.inspectMixedKitPolicyAction({},lookup)).uncertain,true);eq(calls.length,0);actor=seller;eq(await state(),uncertainState);
 const revoke={owner_tenant_id:owner,account_id:account,actor_user_id:seller,request_id:randomUUID(),decision:'revoked',expected_policy_id:recovered.document.event.id,reference:'SYNTHETIC-ACTION-WITHDRAWAL'};
 const withdrawn=await actions.saveMixedKitPolicyAction({},c.mixedKitPolicySaveForm(revoke));eq(withdrawn.document.event.decision,'revoked');eq(withdrawn.document.event.previous_policy_id,revoke.expected_policy_id);eq(withdrawn.document.event.result.payment_changed,false);
 const withdrawnState=await state();deep(await actions.inspectMixedKitPolicyAction({},lookup),saved);eq(await state(),withdrawnState);deep(await actions.saveMixedKitPolicyAction({},form),saved);eq(await state(),withdrawnState);
 const absent=await actions.inspectMixedKitPolicyAction({},c.mixedKitPolicyLookupForm({...c.mixedKitPolicyOriginalScope(input),request_id:randomUUID()}));eq(absent.uncertain,true);eq(await state(),withdrawnState);
 eq(await readPolicyBusinessState(),policyBusinessState);
 console.log(`Mixed-kit policy actions: ${checks} genuine authenticated save/withdraw/receipt/lost-response/uncertain-recovery/replay/no-rekey/no-extra-stock-or-payment assertions passed. No hosted transport.`);
 return checks;
}
