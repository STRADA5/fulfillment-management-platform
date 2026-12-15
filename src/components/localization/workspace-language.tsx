"use client";
import type {ComponentProps} from 'react';
import {LanguageSelector,useLanguagePreference} from './language-preference';
import {workspaceText} from '@/lib/localization/workspace-messages';
export const workspaceLocales=['en','es'] as const;
export function WorkspaceLanguageSelector(){const{locale}=useLanguagePreference();return <LanguageSelector label={locale==='es'?'Idioma':'Language'} allowedLocales={workspaceLocales} compact/>;}
export function WorkspaceText({text,values}:{text?:string|null;values?:Record<string,string|number>}){const{locale}=useLanguagePreference();return workspaceText(locale,text??'',values);}
function useAttributes<T extends {'aria-label'?:string;placeholder?:string;title?:string}>(props:T){const{locale}=useLanguagePreference();return {...props,...(props['aria-label']?{'aria-label':workspaceText(locale,props['aria-label'])}:{}),...(props.placeholder?{placeholder:workspaceText(locale,props.placeholder)}:{}),...(props.title?{title:workspaceText(locale,props.title)}:{})};}
export function WorkspaceInput(props:ComponentProps<'input'>){return <input {...useAttributes(props)}/>;}
export function WorkspaceButton(props:ComponentProps<'button'>){return <button {...useAttributes(props)}/>;}
export function WorkspaceSelect(props:ComponentProps<'select'>){return <select {...useAttributes(props)}/>;}
