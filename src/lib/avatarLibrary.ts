// Original, self-hosted illustrations; only fixed local asset identifiers are persisted.
export const AVATARS=Array.from({length:24},(_,i)=>`/avatars/avatar-${String(i+1).padStart(2,"0")}.svg`);
export function randomAvatar(current:string|null,random=Math.random){
  const options=AVATARS.filter(a=>a!==current);
  return options[Math.min(options.length-1,Math.max(0,Math.floor(random()*options.length)))];
}
export function validAvatarChoice(value:string|null){
  return !value||AVATARS.includes(value)||(/^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)&&value.length<=220000);
}
