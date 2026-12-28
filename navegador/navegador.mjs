// Chrome pelo protocolo de depuração, sem biblioteca: o mínimo para abrir, tocar, escrever e fotografar.
import {spawn} from 'node:child_process';
import {mkdtempSync,readFileSync,statSync,existsSync} from 'node:fs';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join,extname,normalize} from 'node:path';
const espera=ms=>new Promise(r=>setTimeout(r,ms));
const TIPOS={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml','.json':'application/json'};
// trocas: o que o site passa a responder no meio do teste, como uma versão nova publicada.
export function servir(pasta){return new Promise(ok=>{const trocas=new Map(),s=createServer((q,r)=>{const p=normalize(decodeURIComponent(new URL(q.url,'http://x').pathname)).replace(/^([/\\])+/,'')||'index.html',f=join(pasta,p);
  if(trocas.has(p)){r.writeHead(200,{'Content-Type':TIPOS[extname(p)]||'application/octet-stream','Cache-Control':'no-store'});return r.end(trocas.get(p))}
  if(p.includes('..')||!existsSync(f)||!statSync(f).isFile()){r.writeHead(404);return r.end()}
  r.writeHead(200,{'Content-Type':TIPOS[extname(f)]||'application/octet-stream','Cache-Control':'no-store'});r.end(readFileSync(f))});s.listen(0,'127.0.0.1',()=>ok({url:'http://127.0.0.1:'+s.address().port,trocas,fechar:()=>s.close()}))})}
export async function abrirChrome(){
  const bin=process.env.CHROME||'google-chrome',dir=mkdtempSync(join(tmpdir(),'lex-chrome-'));
  const proc=spawn(bin,['--headless=new','--remote-debugging-port=0','--user-data-dir='+dir,'--no-first-run','--no-default-browser-check','--disable-extensions','--hide-scrollbars','--force-color-profile=srgb','--disable-dev-shm-usage','about:blank'],{stdio:['ignore','ignore','pipe']});
  const ws=await new Promise((ok,no)=>{let t='';proc.stderr.on('data',d=>{t+=d;const m=/ws:\/\/\S+/.exec(t);if(m)ok(m[0])});proc.on('exit',()=>no(new Error('Chrome não abriu: '+t.slice(-600))));setTimeout(()=>no(new Error('Chrome demorou: '+t.slice(-600))),30000)});
  const sock=new WebSocket(ws);await new Promise((ok,no)=>{sock.onopen=ok;sock.onerror=no});
  let n=0;const pend=new Map(),ouvintes=[];
  sock.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){const{ok,no}=pend.get(m.id);pend.delete(m.id);m.error?no(new Error(m.error.message)):ok(m.result)}else for(const o of ouvintes)o(m)};
  const cmd=(method,params={},sessionId)=>new Promise((ok,no)=>{const id=++n;pend.set(id,{ok,no});sock.send(JSON.stringify({id,method,params,sessionId}))});
  return{cmd,ouvir:f=>ouvintes.push(f),fechar(){sock.close();proc.kill()}};
}
export async function novaPagina(chrome,{largura,altura,celular=false,servidor,externos=null,semMovimento=true}){
  const {browserContextId}=await chrome.cmd('Target.createBrowserContext');
  const {targetId}=await chrome.cmd('Target.createTarget',{url:'about:blank',browserContextId});
  const {sessionId}=await chrome.cmd('Target.attachToTarget',{targetId,flatten:true});
  const c=(m,p)=>chrome.cmd(m,p,sessionId),erros=[];
  chrome.ouvir(async m=>{
    if(m.sessionId!==sessionId)return;
    if(m.method==='Runtime.exceptionThrown'){const d=m.params.exceptionDetails;erros.push((d.exception?.description||d.text).split('\n').slice(0,3).join(' | '))}
    if(m.method==='Page.javascriptDialogOpening'){erros.push('janela do navegador: '+m.params.message.slice(0,160));c('Page.handleJavaScriptDialog',{accept:true}).catch(()=>{})}
    if(m.method==='Fetch.requestPaused'){
      const {requestId,request:q}=m.params;
      try{
        if(externos?.test(q.url)||q.url.startsWith('http://127.0.0.1')||q.url.startsWith('data:')||q.url.startsWith('blob:'))return await c('Fetch.continueRequest',{requestId});
        const cab=[['Access-Control-Allow-Origin','*'],['Access-Control-Allow-Headers','*'],['Access-Control-Allow-Methods','*']].map(([name,value])=>({name,value}));
        if(!q.url.startsWith('https://lex-juridico.onrender.com/'))return await c('Fetch.failRequest',{requestId,errorReason:'BlockedByClient'}); // nada sai do teste
        if(q.method==='OPTIONS')return await c('Fetch.fulfillRequest',{requestId,responseCode:204,responseHeaders:cab});
        const [codigo,dado]=await servidor.responder(q.method,q.url,q.postData);
        await espera(25);
        await c('Fetch.fulfillRequest',{requestId,responseCode:codigo,responseHeaders:[...cab,{name:'Content-Type',value:q.url.includes('/api/sse')?'text/event-stream':'application/json'}],body:Buffer.from(q.url.includes('/api/sse')?': teste\n\n':JSON.stringify(dado)).toString('base64')});
      }catch(e){if(!/Invalid InterceptionId|closed/i.test(e.message))erros.push('interceptação: '+e.message)}
    }
  });
  await Promise.all([c('Page.enable'),c('Runtime.enable'),c('DOM.enable'),c('Fetch.enable',{patterns:[{urlPattern:'*'}]})]);
  await c('Emulation.setDeviceMetricsOverride',{width:largura,height:altura,deviceScaleFactor:celular?2:1,mobile:celular});
  if(celular)await c('Emulation.setTouchEmulationEnabled',{enabled:true});
  await c('Emulation.setTimezoneOverride',{timezoneId:'America/Sao_Paulo'});
  if(semMovimento)await c('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  const p={c,erros,largura,altura,celular,
    async js(expr){const r=await c('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw new Error((r.exceptionDetails.exception?.description||r.exceptionDetails.text).split('\n')[0]);return r.result.value},
    async ir(url){await c('Page.navigate',{url});await p.ate('document.readyState==="complete"')},
    async ate(cond,ms=9000,nome=cond){const fim=Date.now()+ms;for(;;){try{if(await p.js('!!('+cond+')'))return}catch{/* página trocando */}if(Date.now()>fim)throw new Error('não aconteceu: '+nome);await espera(60)}},
    texto:()=>p.js('document.body.innerText'),
    ver:(t,ms)=>p.ate('document.body.innerText.replace(/\\s+/g," ").toLowerCase().includes('+JSON.stringify(t.toLowerCase())+')',ms,'ver “'+t+'”'),
    // Toque de verdade, no meio do elemento: falha se algo estiver por cima dele.
    async tocar(sel,texto){
      const alvo='[...document.querySelectorAll('+JSON.stringify(sel)+')].filter(e=>e.offsetParent!==null||getComputedStyle(e).position==="fixed").find(e=>'+(texto?'e.innerText.replace(/\\s+/g," ").trim().startsWith('+JSON.stringify(texto)+')||(e.getAttribute("aria-label")||"")==='+JSON.stringify(texto):'true')+')';
      const nome=sel+(texto?' “'+texto+'”':'');await p.ate(alvo,9000,'achar '+nome);
      const r=JSON.parse(await p.js('(()=>{const e='+alvo+';e.scrollIntoView({block:"center",inline:"center"});const b=e.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2,t=document.elementFromPoint(x,y);return JSON.stringify({x,y,ok:!!t&&(e===t||e.contains(t)||t.contains(e)),por:t?(t.id||t.className||t.tagName)+"":"nada"})})()'));
      if(!r.ok)throw new Error('não dá para tocar em '+nome+': está coberto por '+r.por);
      for(const type of ['mousePressed','mouseReleased'])await c('Input.dispatchMouseEvent',{type,x:r.x,y:r.y,button:'left',clickCount:1});
      await espera(80);
    },
    async escrever(sel,t){await p.ate('document.querySelector('+JSON.stringify(sel)+')');await p.js('(()=>{const e=document.querySelector('+JSON.stringify(sel)+');e.scrollIntoView({block:"center"});e.focus();if(e.select)e.select()})()');await c('Input.insertText',{text:t})},
    async por(sel,v){await p.js('(()=>{const e=document.querySelector('+JSON.stringify(sel)+');e.value='+JSON.stringify(v)+';e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}))})()')},
    async arquivo(sel,caminho){const {root}=await c('DOM.getDocument');const {nodeId}=await c('DOM.querySelector',{nodeId:root.nodeId,selector:sel});await c('DOM.setFileInputFiles',{files:[caminho],nodeId})},
    async foto(){return(await c('Page.captureScreenshot',{format:'png'})).data},
    espera,async fechar(){await chrome.cmd('Target.disposeBrowserContext',{browserContextId}).catch(()=>{})}};
  return p;
}
