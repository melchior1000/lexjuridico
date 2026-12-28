// Safari de iPhone simulado (WebKit): a tela que está no ar alcança o servidor de verdade; e, com o servidor
// inventado, entra, fica com a tela antiga aberta, sai versão nova e a pessoa continua dentro, sem laço.
import {webkit,devices} from 'playwright';
import {novoServidor} from './dados.mjs';
const b=await webkit.launch();let falhas=0;const nota=(ok,t,x='')=>{if(!ok)falhas++;console.log((ok?'PASSOU ':'FALHOU ')+t+(x?' | '+x:''))};
const LEX='https://lexjuridico.vercel.app/',API='https://lex-juridico.onrender.com';
{const p=await (await b.newContext({...devices['iPhone 14']})).newPage();await p.goto(LEX);await p.waitForTimeout(3000);
 const r=await p.evaluate(async a=>{try{const r=await fetch(a+'/api/auth/refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});return r.status+' '+r.type}catch(e){return 'falhou: '+e.message}},API);
 nota(/^\d+ cors$/.test(r),'Safari: a tela no ar fala com o servidor (mesmo tipo de pedido da entrada)',r);
 nota(await p.locator('#login-senha').isVisible(),'Safari: a tela de entrada aparece',await p.evaluate(()=>lexVersao.minha))}
{const srv=novoServidor(),ctx=await b.newContext({...devices['iPhone 14']}),p=await ctx.newPage(),erros=[];p.on('pageerror',e=>erros.push(e.message));
 const cab={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'*'};let nova=null,cargas=0;p.on('load',()=>cargas++);
 await ctx.route(API+'/**',async r=>{const q=r.request();if(q.method()==='OPTIONS')return r.fulfill({status:204,headers:cab});const [c,d]=await srv.responder(q.method(),q.url(),q.postData());return r.fulfill({status:c,headers:{...cab,'Content-Type':q.url().includes('/api/sse')?'text/event-stream':'application/json'},body:typeof d==='string'?d:JSON.stringify(d)})});
 await ctx.route('**/versao.json*',r=>nova?r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({v:nova})}):r.continue());
 await p.goto(LEX);await p.fill('#login-email','ana@exemplo.invalid');await p.fill('#login-senha','senha-inventada');await p.tap('#btn-login');
 try{await p.waitForFunction(()=>document.getElementById('login-screen').style.display==='none',null,{timeout:15000});nota(true,'Safari: entrou com a conta inventada')}catch{nota(false,'Safari: entrou com a conta inventada',await p.locator('#login-erro').innerText())}
 await p.waitForTimeout(5000);const antes=cargas;nova='20990101a';
 await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await p.waitForTimeout(12000);
 const e=await p.evaluate(()=>({dentro:getComputedStyle(document.getElementById('login-screen')).display==='none',usuario:!!usuarioAtivo}));
 nota(cargas-antes===1,'Safari: saiu versão nova, trocou uma vez só','cargas: '+(cargas-antes));nota(e.dentro&&e.usuario,'Safari: continuou dentro depois da troca',JSON.stringify(e));
 await p.reload();await p.waitForTimeout(3000);nota(await p.locator('#login-senha').isVisible(),'Safari: recarregar por conta própria pede a senha, como sempre');
 await p.fill('#login-email','ana@exemplo.invalid');await p.fill('#login-senha','senha-inventada');await p.tap('#btn-login');
 try{await p.waitForFunction(()=>document.getElementById('login-screen').style.display==='none',null,{timeout:15000});nota(true,'Safari: entra de novo com a senha')}catch{nota(false,'Safari: entra de novo com a senha',await p.locator('#login-erro').innerText())}
 nota(!erros.length,'Safari: nenhum erro na página',erros.slice(0,3).join(' // '))}
await b.close();process.exit(falhas?1:0);
