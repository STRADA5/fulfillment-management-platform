export type PackPrices={single:number;six:number;ten:number;twelve:number};
export type WorksheetPrices={tier_2:PackPrices;tier_3:PackPrices;retail:PackPrices};
export const worksheetFormula={tier2Multiplier:2,tier3Multiplier:3,kitFeeCents:5250,singleFeeCents:500,
 wholesaleSixNumerator:41,wholesaleTwelveNumerator:85,wholesaleDenominator:78,retailMultiplier:6} as const;
function ratio(value:number,numerator:number,denominator:number){
 const n=BigInt(value)*BigInt(numerator);return Number((n*BigInt(2)+BigInt(denominator))/(BigInt(denominator)*BigInt(2)));
}
function wholesale(ten:number):PackPrices{return {single:ratio(ten,1,10)+worksheetFormula.singleFeeCents,
 six:ratio(ten,41,78),ten,twelve:ratio(ten,85,78)};}
/** Draft worksheet only. Never an authoritative checkout/price publication API.
 * The raw source package must explicitly contain ten units. Missing/other counts
 * never become ten and never create a zero-price fallback. */
export function calculateWorksheetPrices(actualCostCents:number,sourcePackCount:number|null,retailMultiplier:6|7=6):WorksheetPrices|null{
 if(!Number.isSafeInteger(actualCostCents)||actualCostCents<1||actualCostCents>100000000||sourcePackCount!==10)return null;
 const retailTen=actualCostCents*retailMultiplier;
 return {tier_2:wholesale(actualCostCents*2+5250),tier_3:wholesale(actualCostCents*3+5250),
 retail:{single:ratio(retailTen,1,10),six:ratio(retailTen,6,10),ten:retailTen,twelve:ratio(retailTen,12,10)}};
}
export function parseWorksheetMoney(value:unknown):number|null{
 if(typeof value!=='string'||! /^(0|[1-9]\d{0,6})(\.\d{1,2})?$/.test(value))return null;
 const [whole,fraction='']=value.split('.');const cents=Number(whole)*100+Number(fraction.padEnd(2,'0'));
 return cents>=1&&cents<=100000000?cents:null;
}
