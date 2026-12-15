import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import ts from 'typescript';
const root=path.resolve('src'),require=createRequire(import.meta.url);
// Load the actual TS application modules. Only explicit I/O boundaries are mocked.
export function loadProduction(relative,mocks={}) {
 const cache=new Map();function read(file) {
  if(cache.has(file))return cache.get(file).exports;
  const mod={exports:{}};cache.set(file,mod);
  if(path.extname(file)==='.json'){mod.exports=JSON.parse(fs.readFileSync(file,'utf8'));return mod.exports;}
  const source=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
  const req=name=>{if(Object.hasOwn(mocks,name))return mocks[name];if(name==='server-only')return {};if(name.startsWith('@/')||name.startsWith('.')){
   const base=name.startsWith('@/')?path.join(root,name.slice(2)):path.resolve(path.dirname(file),name);
   return read(['','.ts','.tsx'].map(ext=>base+ext).find(p=>fs.existsSync(p)&&fs.statSync(p).isFile()));}return require(name);};
  new Function('require','module','exports',source)(req,mod,mod.exports);return mod.exports;
 }return read(path.join(root,relative));
}

