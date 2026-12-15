import {BarcodeFormat,QRCodeWriter} from "@zxing/library";
import {purchaseScanCode} from "./contracts";

/** Encodes an identifier only: the receiving RPC still checks actor and scope. */
export function incomingBarcode(order:string){
 const text=purchaseScanCode(order),matrix=new QRCodeWriter().encode(text,BarcodeFormat.QR_CODE,160,160,new Map());
 const size=matrix.getWidth();let path="";
 for(let y=0;y<size;y++)for(let x=0;x<size;){if(!matrix.get(x,y)){x++;continue;}const start=x;while(x<size&&matrix.get(x,y))x++;path+=`M${start} ${y}h${x-start}v1H${start}z`;}
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="40mm" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" fill="white"/><path d="${path}" fill="black"/></svg>`;
 return {text,size,path,svg};
}
