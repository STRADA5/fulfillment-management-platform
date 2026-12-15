'use client';
import {useEffect} from 'react';

// Best-effort browser warning only. Never flush text, create a key, send a
// request or assume that closing means an in-flight operation failed. Mobile
// termination/crashes may skip beforeunload entirely; original recovery remains
// necessary and physical checks are never restored.
export function PackingLocalLeaveGuard({active}:{active:boolean}){
 useEffect(()=>{
  if(!active)return;
  const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='Unsaved packing changes.';};
  window.addEventListener('beforeunload',warn);
  return()=>window.removeEventListener('beforeunload',warn);
 },[active]);
 return null;
}
