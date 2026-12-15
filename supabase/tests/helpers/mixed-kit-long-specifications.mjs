import assert from 'node:assert/strict';
// Generated text only. Deliberate literal markup, Unicode, quotes and line
// breaks exercise complete publication/transport/rendering, not real products.
export function syntheticMixedKitSpecification(index){
 assert.ok(Number.isInteger(index)&&index>=0&&index<=2);
 const start=`SYNTHETIC mixed kit specification ${index}\nLiteral <b data-synthetic-spec="${index}">not HTML</b>; quote " and apostrophe '.\n`,end=`\nEND-SYNTHETIC-${index}`;
 const fill='µΩ漢字 synthetic package contents; '.repeat(200);
 return {text:start+fill.slice(0,4000-start.length-end.length)+end,source_reference:`SYNTHETIC-STAFF-ONLY-SOURCE-${index}`};
}
