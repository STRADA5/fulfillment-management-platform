import 'server-only';
import points from './data/census-zcta-2025.json';
import {rankWarehousesForOrder,type Coordinates} from './warehouse-routing';

const areas:Readonly<Record<string,readonly number[]>>=points;
export type PostalWarehouse={locationId:string;postalCode:string;countryCode:string;available:ReadonlyMap<string,number>};

/** Census representative area points approximate distance. This is neither USPS
 * address validation nor permission to use a warehouse or reserve its stock. */
export function resolveUsZipArea(postalCode:string,countryCode:string):Coordinates|null{
 if(typeof postalCode!=='string'||typeof countryCode!=='string'||countryCode.trim().toUpperCase()!=='US')return null;
 const match=/^(\d{5})(?:-\d{4})?$/.exec(postalCode.trim());
 if(!match||!Object.hasOwn(areas,match[1]))return null;
 const [latitude,longitude]=areas[match[1]];
 if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180)return null;
 return{latitude,longitude};
}

/** Only pass warehouses already authorized by the caller's database view. A
 * result is a recommendation; the reservation transaction must recheck stock. */
export function rankWarehousesForPostalOrder(
 destination:{postalCode:string;countryCode:string},
 lines:readonly {sku:string;quantity:number}[],
 authorizedWarehouses:readonly PostalWarehouse[],
):{reason:'destination-unresolved'|'stock-unavailable'|'ranked';locationIds:string[]}{
 const point=resolveUsZipArea(destination.postalCode,destination.countryCode);
 if(!point)return{reason:'destination-unresolved',locationIds:[]};
 // Repeated location identities could present conflicting addresses or stock.
 if(new Set(authorizedWarehouses.map(w=>w.locationId)).size!==authorizedWarehouses.length)return{reason:'stock-unavailable',locationIds:[]};
 const candidates=authorizedWarehouses.flatMap(w=>{
  const coordinates=resolveUsZipArea(w.postalCode,w.countryCode);
  return coordinates&&w.locationId.trim()?[{locationId:w.locationId,coordinates,available:w.available}]:[];
 });
 const locationIds=rankWarehousesForOrder(point,lines,candidates);
 return{reason:locationIds.length?'ranked':'stock-unavailable',locationIds};
}
