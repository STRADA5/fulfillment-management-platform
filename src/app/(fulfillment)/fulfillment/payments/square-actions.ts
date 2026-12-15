'use server';
import {z} from 'zod';
import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {createSupabaseServerClient} from '@/lib/supabase/server';
import {prepareSquareAuthorization} from '@/lib/integrations/square-oauth';

export async function beginSquareAuthorizationAction(form:FormData){
 const uuid=z.uuid(),owner=uuid.safeParse(form.get('owner')),request=uuid.safeParse(form.get('requestId'));
 const allowed=new Set(['owner','requestId']);
 if(!owner.success||!request.success||form.getAll('owner').length!==1||form.getAll('requestId').length!==1||[...form.keys()].some(k=>!allowed.has(k)&&!k.startsWith('$ACTION_')))redirect('/fulfillment/payments?square=unavailable');
 let url:string;
 try{
  const client=await createSupabaseServerClient({cookieWriteMode:'required'}),auth=await client.auth.getUser();
  if(auth.error||!auth.data.user)throw Error('Sign in required');
  const result=await prepareSquareAuthorization(client,owner.data,'live',request.data);
  const{name,...options}=result.cookie;(await cookies()).set(name,result.state,options);url=result.url;
 }catch{redirect(`/fulfillment/payments?client=${owner.data}&square=unavailable`);}
 redirect(url);
}
