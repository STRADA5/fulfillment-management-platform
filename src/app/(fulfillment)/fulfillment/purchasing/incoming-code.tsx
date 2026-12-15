"use client";
import {useMemo,useState} from "react";
import {incomingBarcode} from "@/lib/client-purchasing/incoming-code";
import {purchaseScanCode} from "@/lib/client-purchasing/contracts";
export function IncomingCode({order}:{order:string}){
 const[open,setOpen]=useState(false),barcode=useMemo(()=>open?incomingBarcode(order):null,[open,order]);
 return <details className="mt-3" onToggle={e=>setOpen(e.currentTarget.open)}><summary className="cursor-pointer">Incoming scan code</summary><code className="mt-2 block break-all text-xs">{purchaseScanCode(order)}</code>{barcode?<div className="mt-3"><svg role="img" aria-label="Incoming purchase QR barcode" width="160" height="160" viewBox={`0 0 ${barcode.size} ${barcode.size}`} shapeRendering="crispEdges"><rect width={barcode.size} height={barcode.size} fill="white"/><path d={barcode.path} fill="black"/></svg><a className="mt-3 inline-flex min-h-11 items-center text-cyan-200 underline" href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(barcode.svg)}`} download={`incoming-${order}.svg`}>Download incoming barcode</a><p className="mt-2 text-sm text-slate-300">Print without cropping the white border. A scan opens this purchase; it does not receive stock.</p></div>:null}</details>;
}
