"use client";
import {useEffect,useState} from 'react';
// Controlled fields must not accept edits before their handlers hydrate: the
// first later state change could otherwise replace early DOM text with blanks.
export function useFormReady() {
 const [ready,setReady]=useState(false);useEffect(()=>setReady(true),[]);return ready;
}
