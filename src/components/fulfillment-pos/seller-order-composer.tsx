"use client";
import type {PosSellerWorkspace} from "@/lib/fulfillment-pos/contracts";
import {WalkUpSaleForm} from "./walk-up-sale-form";
import {SharedSaleForm} from './shared-sale-form';
import type {SharedPosCatalog} from '@/lib/fulfillment-pos/shared-sales';
export function SellerOrderComposer(props:{clientTenantId:string;workspace:PosSellerWorkspace;workspaceName:string;requestId:string;sharedCatalog?:SharedPosCatalog|null;actor?:string}){
 const {sharedCatalog,actor,...legacy}=props;
 return <>{sharedCatalog&&actor?<SharedSaleForm key={props.clientTenantId} catalog={sharedCatalog} actor={actor}/>:<p role="alert" className="mt-6 rounded-xl border border-amber-700 bg-slate-900 p-5 text-amber-200">Shared warehouse sales could not be loaded. This does not mean the warehouse is empty.</p>}<details className="mt-7 rounded-xl border border-slate-700 p-4"><summary className="min-h-11 cursor-pointer py-3 font-semibold">Company-owned register sale</summary><WalkUpSaleForm {...legacy}/></details></>;
}
