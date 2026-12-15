export type AccountPasswordState={status:'idle'|'invalid'|'signed-out'|'current-password'|'same-password'|'reauthenticate'|'uncertain'|'saved'};
export function parseAccountPasswordForm(form:FormData){
 const keys=['currentPassword','newPassword','confirmPassword'];
 if([...form.keys()].some(k=>!keys.includes(k)&&!k.startsWith('$ACTION_'))||keys.some(k=>form.getAll(k).length!==1))return null;
 const current=form.get('currentPassword'),next=form.get('newPassword'),confirm=form.get('confirmPassword');
 if(typeof current!=='string'||typeof next!=='string'||typeof confirm!=='string'||!current||current.length>1024||next.length<12||next.length>128||/[\u0000-\u001f\u007f]/.test(next)||next!==confirm)return null;
 return {current,next};
}
