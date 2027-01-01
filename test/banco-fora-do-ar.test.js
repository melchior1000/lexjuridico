'use strict';
// Em 01/01/2027 o servidor ligou com o banco recusando tudo (402): a entrada dizia "E-mail ou senha incorretos", cada tentativa
// contava para a trava de 15 minutos, as sessões ficavam com um segredo de passagem e o Telegram ficava mudo. Dados inventados.
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const {setup,source}=require('./runtime'),{createTelegramPoller}=require('../lib/telegram-poller');
const corte=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)));
const fora=()=>Object.assign(new Error('banco indisponivel (402)'),{status:502,databaseStatus:402});

function montar({banco}){
  const linhas=[],app=setup({process:{env:{RENDER:'true'}},console:{log:(...a)=>linhas.push(a.join(' ')),warn(){},error(){}},require:m=>require(m.replace('./lib','../lib')),
    sbReq:async()=>banco.ok?{ok:true,status:200,body:[{valor:banco.valor}]}:{ok:false,status:402,body:null},setInterval:()=>({unref(){}}),clearInterval(){},
    obterSenhaValida:async()=>{if(!banco.ok)throw fora();return'certa'},conferirSenhaLex:(a,b)=>a===b,senhaEhHashLex:()=>true,_codigoSeFaltarLex:async()=>null,
    equipeLex:{autenticar:async()=>null,buscarAtivaPorEmail:async()=>null,perfilDesligado:()=>false}});
  app.context.global._loginAttempts=new Map();delete app.context._checkLoginRate;
  vm.runInContext(corte('function _checkLoginRate(','function gerarToken(')+corte('function _normEmailLex(','async function salvarEmailAdminLex(')+corte('let _segredoTemporario','const AUTH_IDLE_MS'),app.context);
  return{app,linhas,entrar:(corpo,ip='203.0.113.9')=>app.request('/api/login',null,corpo,'POST',{'cf-connecting-ip':ip})};
}
for(const[caso,corpo]of[['e-mail',{email:'dono@ex.com',senha:'certa'}],['perfil',{perfil:'admin',senha:'certa'}]])
  test('banco fora, entrada por '+caso+': diz que é o banco, não culpa a senha e não gasta tentativa',async()=>{
    const banco={ok:false,valor:'dono@ex.com'},{entrar,linhas}=montar({banco});
    for(let i=0;i<8;i++){const r=await entrar(corpo);assert.equal(r.status,503);assert.match(r.body,/banco de dados do LEX está fora do ar/);assert.doesNotMatch(r.body,/incorret|402/)}
    assert.ok(linhas.some(l=>/entrada recusada: banco fora do ar/.test(l)));
    banco.ok=true;
    assert.equal((await entrar(corpo)).status,200,'voltou o banco, entra na hora');
    for(let i=0;i<5;i++)assert.equal((await entrar({...corpo,senha:'errada'})).status,401);
    assert.equal((await entrar(corpo)).status,429,'com o banco no ar, a trava continua valendo');
  });
test('o e-mail já lido continua valendo quando o banco cai depois',async()=>{
  const banco={ok:true,valor:'dono@ex.com'},{app,entrar}=montar({banco});
  assert.equal((await entrar({email:'dono@ex.com',senha:'certa'})).status,200);
  banco.ok=false;app.context.global._emailAdminCache.em=0;app.context.obterSenhaValida=async()=>'certa';
  assert.equal((await entrar({email:'dono@ex.com',senha:'certa'})).status,200);
});
test('segredo das sessões: o de passagem dá lugar ao guardado antes da primeira entrada com o banco de volta',async()=>{
  const guardado='ab'.repeat(32),banco={ok:false,valor:guardado},{app}=montar({banco}),ver=e=>vm.runInContext(e,app.context);
  ver('_relerSegredoDepoisLex()');await ver('_relerSegredoLex()');assert.equal(app.context.AUTH_SECRET,'isolated-test-secret');assert.equal(ver('_segredoTemporario'),true);
  banco.ok=true;await app.request('/api/login',null,{perfil:'admin',senha:'certa'},'POST',{});
  assert.equal(app.context.AUTH_SECRET,guardado);assert.equal(ver('_segredoTemporario'),false);
  assert.match(corte('function _avisarSegredoTemporarioLex(','\n}\n'),/_relerSegredoDepoisLex\(\)/);
});
function telegram(banco){
  const fila=[{update_id:7,message:{message_id:1,date:Math.floor(Date.now()/1000),chat:{id:1},from:{id:1},text:'bom dia'}}],q=[],atendidas=[],avisos=[],pedidos=[];let t=Date.now();
  const m=new Map(),records={read:async k=>{if(!banco.ok)throw fora();return m.has(k)?{value:m.get(k)}:null},change:async(k,f)=>{if(!banco.ok)throw fora();m.set(k,f(m.get(k)))}};
  const p=createTelegramPoller({token:'x',records,logger:{},now:()=>t,setTimer:f=>{q.push(f);return f},clearTimer(){},adapter:async x=>{atendidas.push(x.text)},
    requestJson:async u=>{pedidos.push(u);if(u.includes('getWebhookInfo'))return{ok:true,result:{url:''}};const o=Number(/offset=(\d+)/.exec(u)?.[1])||0;return{ok:true,result:fila.filter(x=>x.update_id>=o)}}});
  return{p,avisos,atendidas,pedidos,volta:()=>{t+=61000;return q.shift()()}};
}
test('Telegram com o banco fora: avisa uma vez, não confirma a mensagem e a atende quando o banco volta',async()=>{
  const banco={ok:false},c=telegram(banco);c.p.semBanco(async l=>{c.avisos.push(l.length);return true});
  await c.p.start();await c.volta();await c.volta();
  assert.deepEqual(c.avisos,[1]);assert.deepEqual(c.atendidas,[]);
  assert.ok(c.pedidos.length&&c.pedidos.every(u=>!/offset=/.test(u)),'sem offset o Telegram guarda a mensagem');
  banco.ok=true;await c.volta();await c.volta();assert.deepEqual(c.atendidas,['bom dia']);
});
test('aviso que não saiu é tentado de novo',async()=>{
  const c=telegram({ok:false});let n=0;c.p.semBanco(async()=>{n++;return n>1});
  await c.p.start();await c.volta();await c.volta();await c.volta();assert.equal(n,2);
});
