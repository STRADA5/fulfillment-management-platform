import assert from 'node:assert/strict';
import {join,resolve,dirname,basename,parse} from 'node:path';

export function runtimeBuildPlan({engine='vinext',nextBundler,workspace,temporaryDirectory}){
 assert.ok(typeof workspace==='string'&&workspace.length>0,'An explicit checkout is required.');
 assert.ok(['next','vinext'].includes(engine),'Only local build engines are supported.');
 assert.ok(engine==='next'||nextBundler===undefined,'Next bundler selection is only valid for the Next engine.');
 const bundler=engine==='next'?(nextBundler??'webpack'):null;
 assert.ok(bundler===null||['webpack','turbopack'].includes(bundler),'Only explicit webpack or turbopack builds are supported.');
 const root=resolve(workspace);assert.notEqual(root,parse(root).root,'A drive/filesystem root cannot be the checkout.');
 const parent=bundler==='turbopack'?join(root,'coverage','runtime-turbopack'):resolve(temporaryDirectory);
 return{engine,bundler,parent,prefix:'strada-offline-runtime-',
  buildArgs:['build',...(bundler==='webpack'?['--webpack']:[])],
  // A temp directory on another tree would require an excessively broad root
  // to resolve its node_modules junction. Keep both trees inside the checkout.
  sharedRoot:bundler==='turbopack'?root:null,
  label:bundler?`${engine}-${bundler}`:engine};
}
export function configureTurbopackCopy(source,workspace){
 const marker='root: dirname(fileURLToPath(import.meta.url))';
 assert.equal(source.split(marker).length,2,'Expected the one reviewed filesystem-root expression in the copied config.');
 return source.replace(marker,`root: ${JSON.stringify(resolve(workspace))}`);
}
export function assertOwnedRuntimeDirectory(root,plan){
 assert.equal(dirname(resolve(root)),resolve(plan.parent),'Runtime directory must remain inside its selected parent.');
 assert.ok(basename(root).startsWith(plan.prefix),'Only the runner-created directory may be removed.');
 assert.notEqual(resolve(root),resolve(plan.parent));
}

