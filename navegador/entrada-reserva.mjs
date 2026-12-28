// Com o servidor barrado de propósito, a entrada tem que chegar ao LEX pelo próprio endereço. Dados inventados.
import {webkit,chromium,devices} from 'playwright';
const LEX=process.env.LEX_URL,API='https://lex-juridico.onrender.com';let falhas=0;const nota=(ok,t,x='')=>{if(!ok)falhas++;console.log((ok?'PASSOU ':'FALHOU ')+t+(x?' | '+x:''))};
console.log('endereço',LEX);
for(const [nome,tipo,o,barrar] of [['Safari de iPhone',webkit,devices['iPhone 14'],true],['Chrome de celular',chromium,devices['Pixel 7'],true],['Chrome de computador',chromium,{viewport:{width:1366,height:768}},false]]){
  const b=await tipo.launch(),p=await(await b.newContext(o)).newPage();const pediu=[];p.on('request',r=>{if(/\/api\//.test(r.url()))pediu.push(r.method()+' '+r.url().replace(/\?.*/,''))});
  if(barrar)await p.route(API+'/**',r=>r.abort('blockedbyclient'));
  await p.goto(LEX);await p.waitForTimeout(3500);
  if(!await p.locator('#login-email').count()){nota(false,nome+': a tela do LEX abriu',(await p.title())+' '+p.url());await b.close();continue}
  await p.fill('#login-email','teste@exemplo.invalid');await p.fill('#login-senha','senha-inventada-de-teste');await p.click('#btn-login');
  try{await p.waitForFunction(()=>/incorret|conectar|tentativas|demorou/i.test(document.getElementById('login-erro').innerText),null,{timeout:55000})}catch{}
  const t=await p.locator('#login-erro').innerText();nota(/incorret/i.test(t),nome+(barrar?', servidor barrado':', sem barrar'),t+' | reserva: '+await p.evaluate(()=>window.lexLigacao&&lexLigacao.reserva)+' | '+pediu.join(', '));
  if(nome==='Chrome de celular'){
    console.log('cabeçalhos do repasse',JSON.stringify(await p.evaluate(async()=>{const r=await fetch('/servidor/api/processos');return{s:r.status,cache:r.headers.get('cache-control'),vercel:r.headers.get('x-vercel-cache')}})));
    for(const mb of [4,6,20])console.log('documento de',mb,'MB:',await p.evaluate(async mb=>{const t0=Date.now();try{const r=await fetch('/servidor/api/ler-documento',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({a:'x'.repeat(mb*1048576)})});return r.status+' '+(await r.text()).slice(0,90)+' em '+(Date.now()-t0)+' ms'}catch(e){return 'falhou '+e.message}},mb));
    const cd=await p.evaluate(async()=>(await fetch('/servidor/health')).status);nota(cd===404,'o repasse não atende fora de /api',String(cd));
  }
  await b.close();
}
process.exit(falhas?1:0);
