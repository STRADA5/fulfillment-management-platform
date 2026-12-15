import {groupPeptideRows} from '@/lib/fulfillment-inventory/peptide-sections';
import {Fragment} from 'react';
import {blendDisplayName} from '@/lib/fulfillment-inventory/blend-display';
import {isActiveCatalogRow} from '@/lib/fulfillment-pricing/catalog-editor';
import {WorkspaceText} from '@/components/localization/workspace-language';
import type {ApprovedPosPrices,SellingPriceMode} from '@/lib/fulfillment-pos/approved-prices';
type Book=Extract<ApprovedPosPrices,{configured:true}>;
const money=(n:number|null|undefined)=>n==null?'—':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n/100);
export function ApprovedPriceTable({book,mode}:{book:Book;mode:SellingPriceMode}){
 const rows: (Book['retail_rows'][number]|Book['wholesale_rows'][number])[]=mode==='retail'?book.retail_rows:book.wholesale_rows;
 const hundred=rows.some(row=>('prices'in row?row.prices:row[mode as 'tier_2'|'tier_3']).hundred!==undefined);
 const columns=['single','six','ten','twelve',...(hundred?['hundred']:[])] as ('single'|'six'|'ten'|'twelve'|'hundred')[];
 const materials=mode==='retail'&&book.retail_rows.some(r=>r.material_prices);
 const showCosts=mode==='retail'&&book.can_view_costs===true;
 return <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{['Product','Single','Kit 6','Kit 10','Kit 12',...(hundred?['Box of 100']:[]),...(materials?['Kit 6 + materials','Kit 12 + materials']:[]),...(showCosts?[rows.some(r=>r.sale_unit_label)?'Actual cost · 10 stock units':'Actual cost · kit 10']:[])].map(h=><th key={h} scope="col" className="whitespace-nowrap p-3"><WorkspaceText text={h}/></th>)}</tr></thead><tbody>{groupPeptideRows(rows, row=>row.name).map(group=><Fragment key={group.id}><tr><th scope="rowgroup" colSpan={5+(hundred?1:0)+(materials?2:0)+(showCosts?1:0)} className="border-t border-cyan-800 bg-slate-950 p-3 text-cyan-200">{group.label}</th></tr>{group.rows.map(({row,index})=>{
  if(!isActiveCatalogRow(row))return null;
  const prices='prices'in row?row.prices:row[mode as 'tier_2'|'tier_3'];const ref=showCosts?book.cost_references[index]:undefined;
  return <tr key={`${row.source_code}:${index}`} className="border-t border-slate-700"><th scope="row" className="min-w-48 p-3 font-normal"><span className="block">{blendDisplayName(row.name,row.source_code)}</span><span className="text-xs text-slate-300">{row.source_code} · {row.specification}</span></th>{columns.map(pack=><td key={pack} className="whitespace-nowrap p-3 tabular-nums">{money(prices[pack])}</td>)}{materials?(['six','twelve'] as const).map(pack=><td key={`materials-${pack}`} className="whitespace-nowrap p-3 tabular-nums">{money(row.material_prices?.[pack])}</td>):null}{showCosts?<td className="whitespace-nowrap p-3 text-slate-300">{money(ref?.actual_cost_ten_cents)}{row.sale_unit_label?<span className="block text-xs">10 × {row.sale_unit_label}</span>:null}<span className="block text-xs"><WorkspaceText text="Reference only"/></span>{ref?.shipping_input_cents!==undefined?<span className="block text-xs"><WorkspaceText text="Shipping input"/>: {money(ref.shipping_input_cents)}</span>:null}{ref?.water_input_cents!==undefined?<span className="block text-xs"><WorkspaceText text="Water input"/>: {money(ref.water_input_cents)}</span>:null}</td>:null}</tr>;
 })}</Fragment>)}</tbody></table></div>;
}
