import Link from 'next/link';
import {notFound} from 'next/navigation';
import {z} from 'zod';
import {randomUUID} from 'node:crypto';
import {OrderRoutingError} from '@/lib/fulfillment-inventory/order-routing';
import {WarehouseBookingError,prepareNearestWarehouseBooking} from '@/lib/fulfillment-inventory/warehouse-booking';
import {WarehouseBookingForm} from './form';
export const dynamic='force-dynamic';
export default async function OrderWarehousePage({params}:{params:Promise<{tenantId:string;orderId:string}>}){
 const{tenantId,orderId}=await params;if(![tenantId,orderId].every(v=>z.uuid().safeParse(v).success))notFound();
 // Recover only our data-read failure; framework sign-in redirects must propagate.
 const prepared=await prepareNearestWarehouseBooking(tenantId,orderId).catch(error=>{if(error instanceof OrderRoutingError||error instanceof WarehouseBookingError)return null;throw error;});
 const unavailable=!prepared?'Stock review is unavailable. Reload this order to try again.':prepared.reason==='already-assigned'?'This order already has a stock assignment. Keep its current shipping plan.':prepared.reason==='destination-unresolved'?'Check the delivery ZIP code before choosing a warehouse.':'No approved warehouse currently has the full order available. The order needs a stock review.';
 return <main className="mx-auto max-w-3xl p-4 sm:p-6"><Link href={`/fulfillment/${tenantId}/orders`} className="mb-5 inline-flex min-h-11 items-center text-cyan-200 underline">Back to orders</Link><WarehouseBookingForm key={`${tenantId}:${orderId}`} client={tenantId} order={orderId} review={prepared?.review??null} requestId={randomUUID()} unavailable={unavailable}/></main>;
}
