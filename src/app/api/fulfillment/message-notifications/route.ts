import {NextResponse} from 'next/server';
import {createSupabaseServerClient} from '@/lib/supabase/server';
import {MessageNotificationSummary} from '@/lib/fulfillment-messages/notifications';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store','Vary':'Cookie'};
export async function GET(){
 try{const client=await createSupabaseServerClient(),identity=await client.auth.getUser();if(identity.error||!identity.data.user)return NextResponse.json({error:'Sign in required'},{status:401,headers});const r=await client.rpc('read_fulfillment_message_notifications'),parsed=MessageNotificationSummary.safeParse(r.data);if(r.error||!parsed.success)return NextResponse.json({error:'Message alerts are unavailable'},{status:503,headers});return NextResponse.json(parsed.data,{headers});}
 catch{return NextResponse.json({error:'Message alerts are unavailable'},{status:503,headers});}
}
