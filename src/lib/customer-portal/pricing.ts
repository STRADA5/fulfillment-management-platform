type PricedItem = {
  unit_price_cents: number;
  minimum_quantity: number;
  maximum_quantity: number;
  quantity_increment: number;
  quantity_available: number;
  price_tiers: { minimum_quantity: number; unit_price_cents: number }[];
  individual_cents: number | null;
  kit_cents: number | null;
};

export function customerLineTotal(item: PricedItem, quantity: number) {
  if (item.individual_cents !== null && item.kit_cents !== null) {
    return Math.floor(quantity / 10) * item.kit_cents + (quantity % 10) * item.individual_cents;
  }
  const tier = item.price_tiers.filter(tier => tier.minimum_quantity <= quantity)
    .sort((a, b) => b.minimum_quantity - a.minimum_quantity)[0];
  return quantity * (tier?.unit_price_cents ?? item.unit_price_cents);
}

export function customerQuantityValid(item: PricedItem, quantity: number) {
  return Number.isSafeInteger(quantity) && quantity >= item.minimum_quantity
    && quantity <= Math.min(item.maximum_quantity, item.quantity_available)
    && (quantity - item.minimum_quantity) % item.quantity_increment === 0;
}

export function customerTotals(subtotal: number, shipping: number, taxBasisPoints: number) {
  const tax = Math.floor((subtotal * taxBasisPoints + 5000) / 10000);
  return { subtotal, shipping, tax, total: subtotal + shipping + tax };
}

export function customerCartTotals(items:ReadonlyArray<PricedItem&{id:string;tax_basis_points?:number|null}>,cart:Record<string,number>,shipping:number,fallbackRate:number){
 const selected=items.filter(item=>(cart[item.id]??0)>0);
 const subtotal=selected.reduce((sum,item)=>sum+customerLineTotal(item,cart[item.id]),0);
 if(selected.every(item=>item.tax_basis_points==null))return customerTotals(subtotal,shipping,fallbackRate);
 const tax=selected.reduce((sum,item)=>sum+Math.floor((customerLineTotal(item,cart[item.id])*(item.tax_basis_points??fallbackRate)+5000)/10000),0);
 return{subtotal,shipping,tax,total:subtotal+shipping+tax};
}
