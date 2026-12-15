export type CropSettings={zoom:number;x:number;y:number};
export function cropRectangle(width:number,height:number,{zoom,x,y}:CropSettings){
  if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)throw Error("Invalid image dimensions.");
  const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));
  const size=Math.min(width,height)/clamp(zoom,1,3);
  return {sx:(width-size)*clamp(x,0,100)/100,sy:(height-size)*clamp(y,0,100)/100,size};
}
export function drawAvatar(canvas:HTMLCanvasElement,image:HTMLImageElement,settings:CropSettings){
  const {sx,sy,size}=cropRectangle(image.naturalWidth,image.naturalHeight,settings);
  canvas.width=384;canvas.height=384;
  const ctx=canvas.getContext("2d");
  if(!ctx)throw Error("Photo preview is unavailable.");
  ctx.drawImage(image,sx,sy,size,size,0,0,384,384);
}
export function encodeAvatar(canvas:HTMLCanvasElement){
  for(const quality of [.82,.7,.55,.4]){
    const photo=canvas.toDataURL("image/webp",quality);
    if(/^data:image\/(webp|png|jpeg);base64,/.test(photo)&&photo.length<=218000)return photo;
  }
  throw Error("Photo is too large after compression. Choose a simpler image.");
}
