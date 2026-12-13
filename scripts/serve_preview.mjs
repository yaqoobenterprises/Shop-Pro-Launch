import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, relative, isAbsolute, extname } from 'node:path';
import { previewHeaders } from '../preview/headers.mjs';
const root=resolve('backups/interactive-preview/static');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.wasm':'application/wasm','.data':'application/octet-stream','.woff':'font/woff','.woff2':'font/woff2','.svg':'image/svg+xml'};
createServer(async(req,res)=>{
  for(const [name,value] of Object.entries(previewHeaders)) res.setHeader(name,value);
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405);return res.end();}
  try{
    const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname),file=resolve(root,pathname==='/'?'index.html':pathname.slice(1)),child=relative(root,file);
    if(child.startsWith('..')||isAbsolute(child)){res.writeHead(404);return res.end();}
    const data=await readFile(file);if(pathname.startsWith('/db/'))res.setHeader('Cache-Control','public,max-age=31536000,immutable');res.setHeader('Content-Type',types[extname(file)]||'application/octet-stream');res.writeHead(200);res.end(req.method==='HEAD'?undefined:data);
  }catch{res.writeHead(404);res.end('Not found');}
}).listen(Number(process.env.SHOP_PRO_STAGED_PORT || 3102),'127.0.0.1',()=>console.log('Isolated sample preview: http://127.0.0.1:3102'));
