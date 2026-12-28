// Safari de iPhone simulado (WebKit) com a tela desta versão e o servidor inventado: liga o aparelho e escreve ao LEX pelo app.
import {webkit,devices} from 'playwright';
import fs from 'node:fs';import path from 'node:path';
import {novoServidor} from './dados.mjs';
const b=await webkit.launch();let falhas=0;const nota=(ok,t,x='')=>{if(!ok)falhas++;console.log((ok?'PASSOU ':'FALHOU ')+t+(x?' | '+x:''))};
const SITE='https://lexjuridico.vercel.app',API='https://lex-juridico.onrender.com',raiz=process.cwd();
const TIPO={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.png':'image/png'};
const srv=novoServidor();srv.canais.telegram={conectado:true,bot:'Lex_Modelo_Bot',lendo:true};
const ctx=await b.newContext({...devices['iPhone 14']}),p=await ctx.newPage(),erros=[];p.on('pageerror',e=>erros.push(e.message));p.setDefaultTimeout(15000);
const cab={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'*'};
if(!process.env.NO_AR)await ctx.route(SITE+'/**',r=>{let n=new URL(r.request().url()).pathname;if(n==='/')n='/index.html';const f=path.join(raiz,n);if(!f.startsWith(raiz+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return r.fulfill({status:404,body:''});return r.fulfill({status:200,contentType:TIPO[path.extname(f)]||'application/octet-stream',body:fs.readFileSync(f)})});
await ctx.route(API+'/**',async r=>{const q=r.request();if(q.method()==='OPTIONS')return r.fulfill({status:204,headers:cab});const [c,d]=await srv.responder(q.method(),q.url(),q.postData());return r.fulfill({status:c,headers:{...cab,'Content-Type':q.url().includes('/api/sse')?'text/event-stream':'application/json'},body:typeof d==='string'?d:JSON.stringify(d)})});
if(process.env.NO_AR){
 const v=await (await fetch(SITE+'/versao.json',{cache:'no-store'})).json(),aqui=JSON.parse(fs.readFileSync('versao.json','utf8'));nota(v.v===aqui.v,'no ar: versão da tela',v.v);
 for(const base of [API,SITE+'/servidor'])for(const r of ['aparelho','continuar']){const x=await fetch(base+'/api/escritorio/conversa/'+r,{method:'POST',headers:{'Content-Type':'application/json'},body:'{"acao":"codigo"}'});nota(x.status===401||x.status===403,'no ar: sem entrar no LEX, '+r+' é recusado ('+(base===API?'direto':'segundo caminho')+')',String(x.status))}
}
const passo=async(t,f)=>{try{await f();nota(true,'Safari: '+t)}catch(e){nota(false,'Safari: '+t,String(e.message).split('\n')[0]+' | '+(await p.evaluate(()=>document.body.innerText)).replace(/\s+/g,' ').slice(0,400))}};
const ver=t=>p.getByText(t).first().waitFor(),form='.lex-minha-form';
await passo('entra com a conta inventada',async()=>{await p.goto(SITE+'/');await p.fill('#login-email','ana@exemplo.invalid');await p.fill('#login-senha','senha-inventada');await p.tap('#btn-login');await p.waitForFunction(()=>document.getElementById('login-screen').style.display==='none')});
await passo('abre a conversa com o LEX',async()=>{await p.locator('.lex-dock button',{hasText:'Conversas'}).tap();await p.tap('[data-minha="telegram"]');await p.locator('.lex-minha-pe').waitFor()});
await passo('pede o código, que vai só ao Telegram',async()=>{await p.locator('.lex-minha-pe button',{hasText:'Escrever por aqui'}).tap();await ver(/Mandei um código/);if(await p.evaluate(()=>/123456(?!\d)/.test(document.body.innerText)||[...document.querySelectorAll('.lex-minha-pe *')].some(e=>/123456/.test((e.value||'')+(e.placeholder||'')+e.outerHTML))))throw Error('o código apareceu na tela')});
await passo('código errado é recusado',async()=>{await p.fill(form+' input','000000');await p.locator(form+' button',{hasText:'Ligar'}).tap();await ver(/Código errado ou vencido/)});
await passo('código certo liga o aparelho',async()=>{await p.fill(form+' input','123456');await p.locator(form+' button',{hasText:'Ligar'}).tap();await p.locator(form+' textarea').waitFor()});
await passo('a letra da caixa não faz o iPhone dar zoom',async()=>{const t=await p.locator(form+' textarea').evaluate(e=>parseFloat(getComputedStyle(e).fontSize));if(t<16)throw Error('letra de '+t)});
await passo('autorização continua só no Telegram',async()=>{await p.fill(form+' textarea','pode');await p.locator(form+' button',{hasText:'Enviar'}).tap();await ver(/valem só no Telegram/)});
await passo('escreve e recebe a resposta',async()=>{await p.fill(form+' textarea','Quais prazos tenho amanhã?');await p.locator(form+' button',{hasText:'Enviar'}).tap();await p.waitForFunction(()=>/Quais prazos tenho amanhã/.test(document.querySelector('#lex-minha-mensagens').innerText));await p.locator('#lex-minha-mensagens').getByText(/Nenhum prazo amanhã/).waitFor()});
await passo('a tela não anda para o lado',async()=>{const d=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);if(d>1)throw Error('sobra '+d)});
nota(!erros.length,'Safari: nenhum erro na página',erros.slice(0,3).join(' // '));
await b.close();process.exit(falhas?1:0);
