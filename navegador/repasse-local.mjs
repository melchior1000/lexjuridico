// Serve a versão a publicar e faz o mesmo repasse do vercel.json até o servidor de verdade.
import {createServer} from 'node:http';import {readFileSync,existsSync,statSync} from 'node:fs';import {join,normalize,extname} from 'node:path';
const raiz=process.argv[2],dest=JSON.parse(readFileSync(join(raiz,'vercel.json'))).rewrites[0].destination.replace('/api/:path*','');
const T={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'};
createServer(async(q,r)=>{const u=new URL(q.url,'http://x');
  if(u.pathname.startsWith('/servidor/api/')){const c=[];for await(const x of q)c.push(x);const h={};for(const k of ['content-type','authorization','origin'])if(q.headers[k])h[k]=q.headers[k];
    try{const z=await fetch(dest+q.url.slice('/servidor'.length),{method:q.method,headers:h,body:c.length?Buffer.concat(c):undefined});r.writeHead(z.status,{'content-type':z.headers.get('content-type')||'text/plain','cache-control':'no-store'});return r.end(Buffer.from(await z.arrayBuffer()))}catch(e){r.writeHead(502);return r.end(String(e))}}
  const f=join(raiz,normalize(u.pathname==='/'?'/index.html':u.pathname));if(!existsSync(f)||!statSync(f).isFile()){r.writeHead(404);return r.end()}
  r.writeHead(200,{'content-type':T[extname(f)]||'application/octet-stream','cache-control':'no-store'});r.end(readFileSync(f))}).listen(4173,()=>console.log('pronto'));
