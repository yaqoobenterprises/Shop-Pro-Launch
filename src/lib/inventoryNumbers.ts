export function inventoryMinor(value:string):string {
  if(!/^[0-9]{1,9}(\.[0-9]{1,2})?$/.test(value))throw new Error('Use a non-negative price with at most two decimal places.');
  const [whole,fraction='']=value.split('.');return (BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'))).toString();
}
export function inventoryPrice(minor:string):string {const value=BigInt(minor);return `${value/100n}.${(value%100n).toString().padStart(2,'0')}`;}
export function inventoryMoney(minor:string):string {
  const value=BigInt(minor),absolute=value<0n?-value:value;
  return `${value<0n?'-':''}Rs ${(absolute/100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g,',')}.${(absolute%100n).toString().padStart(2,'0')}`;
}
export function inventoryQuantity(value:string):string {return value.includes('.')?value.replace(/0+$/,'').replace(/\.$/,''):value;}
export function inventoryUnits(value:string):bigint {
  if(!/^[0-9]{1,9}(\.[0-9]{1,3})?$/.test(value))throw new Error('Use a non-negative quantity with at most three decimal places.');
  const [whole,fraction='']=value.split('.');return BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
}
