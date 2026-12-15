import {mixedKitCartFixture} from './mixed-kit-cart.mjs';
export const checkoutModeAccount=n=>`e1300000-0000-4000-8000-${String(n).padStart(12,'0')}`;
// Read protocol only. No registration, confirmation, access, stock or provider
// write can succeed here. Real transaction proof lives in the native runner.
export function checkoutModeRuntime(actor,standardAccount,standardPortal){
 const page=mixedKitCartFixture().page;page.actor_user_id=actor;
 const cases=new Map([[checkoutModeAccount(1),'revoked'],[checkoutModeAccount(2),'review_required'],[checkoutModeAccount(3),'uninstalled'],[checkoutModeAccount(4),'wrong_actor'],[checkoutModeAccount(5),'wrong_account']]);
 return {mixedAccount:page.account_id,handle(name,args){
  if(!['read_mixed_kit_cart','read_bulk_buyer_portal'].includes(name))return null;
  const which=args.p_account,mode=cases.get(which);
  if(name==='read_bulk_buyer_portal'){
   if(which===page.account_id)return {data:{status:'ready',portal:page.portal,account:page.account,accounts:[],catalog:[],orders:[]},status:200};
   if(mode)return {data:{...structuredClone(standardPortal),account:{...standardPortal.account,id:which}},status:200};
   return null;
  }
  if(which===page.account_id)return {data:page,status:200};
  if(which!==standardAccount&&!mode)return null;
  const data={account_id:which,actor_user_id:actor,read_only:true,order_ready:false,after:null,status:'not_scoped'};
  if(mode==='uninstalled')return {data:{code:'PGRST202',message:'Synthetic mode read deliberately uninstalled'},status:404};
  if(mode==='revoked'||mode==='review_required')return {data:{...data,status:'policy_unavailable',reason:mode},status:200};
  if(mode==='wrong_actor')data.actor_user_id=checkoutModeAccount(90);
  if(mode==='wrong_account')data.account_id=checkoutModeAccount(90);
  return {data,status:200};
 }};
}

