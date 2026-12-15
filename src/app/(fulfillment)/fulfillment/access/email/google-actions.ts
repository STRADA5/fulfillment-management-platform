"use server";
import {beginGoogleMailAuthorization} from '@/lib/fulfillment-access/google-mail-authorization';
export async function connectInvitationGmail(input:unknown){return beginGoogleMailAuthorization(input);}
