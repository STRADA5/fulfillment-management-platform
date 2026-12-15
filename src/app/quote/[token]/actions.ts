'use server';
import {acceptEmailedQuote} from '@/lib/fulfillment-quotes/acceptance';
import {revalidatePath} from 'next/cache';
export async function acceptQuoteOffer(token:unknown){const result=await acceptEmailedQuote(token);if(result.state==='accepted'){revalidatePath('/fulfillment/quotes');revalidatePath('/fulfillment','layout');}return result;}
