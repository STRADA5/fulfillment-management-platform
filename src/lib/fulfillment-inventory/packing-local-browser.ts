import type {preparePackingLocalStorageSession} from './packing-local-storage-session';
export type PackingLocalBrowser=Parameters<typeof preparePackingLocalStorageSession>[1]&{
 history:{state:unknown;replaceState:(state:unknown,unused:string,url:string)=>void}
};
// Explicit native capabilities from the caller's window, never a global fallback
// or an always-true default. Mounted UI scope/liveness belongs to the caller.
export function packingLocalBrowser(browser:Window&typeof globalThis,isCurrent:()=>boolean):PackingLocalBrowser{
 return {factory:browser.indexedDB,ranges:browser.IDBKeyRange,location:browser.location,history:browser.history,isCurrent};
}
