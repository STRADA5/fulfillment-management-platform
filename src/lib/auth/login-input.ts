import {safeNext} from './redirect';

export function signInReturnFromForm(form:FormData){
  return safeNext(form.getAll('next').length===1?form.get('next'):undefined);
}
export function parseSignInForm(form:FormData){
  const fields=['email','password','next'];
  if([...form.keys()].some(key=>!fields.includes(key)&&!key.startsWith('$ACTION_'))||
    ['email','password'].some(key=>form.getAll(key).length!==1)||form.getAll('next').length>1)return null;
  const email=form.get('email'),password=form.get('password'),next=form.get('next');
  if(typeof email!=='string'||typeof password!=='string'||(next!==null&&typeof next!=='string'))return null;
  const trimmed=email.trim();
  if(!trimmed||trimmed.length>254||/[\u0000-\u001f\u007f]/.test(trimmed)||!password||password.length>1024)return null;
  return{email:trimmed,password,next:signInReturnFromForm(form)};
}
