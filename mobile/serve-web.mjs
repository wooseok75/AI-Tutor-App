import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';

const root=resolve('dist');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.wasm':'application/wasm',
  '.ico':'image/x-icon','.json':'application/json','.png':'image/png'};
const server=createServer((req,res)=>{
  res.setHeader('Cross-Origin-Opener-Policy','same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  try{
    const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    const file=resolve(root,'.'+(path==='/'?'/index.html':path));
    if(!file.startsWith(root+sep) || !statSync(file).isFile()) throw Error();
    res.setHeader('Content-Type',types[extname(file)]??'application/octet-stream');
    createReadStream(file).pipe(res);
  }catch{res.writeHead(404).end();}
});
server.listen(Number(process.env.TUTOR_WEB_PORT??8090),'127.0.0.1',()=>console.log(server.address()));
