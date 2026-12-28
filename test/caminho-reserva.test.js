'use strict';
// A tela fala direto com o servidor; se a ligação é barrada, passa pelo próprio endereço. Só falha de ligação troca o caminho.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ler=n=>fs.readFileSync(path.join(__dirname,'..',n),'utf8'),API='https://lex-juridico.onrender.com';
function montar({direto='ok',repasse='ok'}={}){
  const pedidos=[],estado={direto,repasse},resp=(status,corpo)=>({ok:status<400,status,text:async()=>corpo,json:async()=>JSON.parse(corpo)});
  const fetch=async(u,o={})=>{
    const porRepasse=u.startsWith('/servidor/');pedidos.push([o.method||'GET',u]);
    const modo=porRepasse?estado.repasse:estado.direto;
    if(modo==='barrado')throw new TypeError('Failed to fetch');
    if(modo==='pendurado')await new Promise((_,no)=>o.signal?.addEventListener('abort',()=>no(Object.assign(new Error('x'),{name:'AbortError'}))));
    if(modo==='pagina')return resp(200,'<html>não é o LEX</html>');
    if(typeof modo==='number')return resp(modo,'{"error":"recusado"}');
    return resp(200,u.endsWith('/api/ping')?'Lex OK':'{"ok":true}');
  };
  const window={fetch,location:{}};vm.runInNewContext(ler('lex-servidor.js'),{window,AbortController,setTimeout,clearTimeout,Date,TypeError,Promise,String});
  return{window,pedidos,estado,ir:(u,o)=>window.fetch(API+u,o)};
}
const POST={method:'POST',body:'{}'};
test('com a ligação boa nada muda',async()=>{const t=montar();await t.ir('/api/login',POST);await t.ir('/api/processos');assert.deepEqual(t.pedidos.map(p=>p[1]),[API+'/api/login',API+'/api/processos']);assert.equal(t.window.lexLigacao.reserva,false)});
test('ligação direta barrada: a entrada e as leituras seguem pelo endereço do próprio LEX',async()=>{
  const t=montar({direto:'barrado'});assert.equal((await t.ir('/api/login',POST)).status,200);
  assert.deepEqual(t.pedidos.map(p=>p[1]),[API+'/api/login','/servidor/api/ping','/servidor/api/login']);
  t.pedidos.length=0;await t.ir('/api/processos?x=1');await t.ir('/api/tarefa',POST);assert.deepEqual(t.pedidos.map(p=>p[1]),['/servidor/api/processos?x=1','/servidor/api/tarefa'],'depois da troca, tudo sai uma vez só pelo reserva');
});
test('pedido que grava não é repetido quando a ligação cai no meio',async()=>{
  const t=montar();t.estado.direto='barrado';await assert.rejects(t.ir('/api/pedidos/enviar',POST),/Confira se ele foi feito/);
  assert.equal(t.pedidos.filter(p=>p[1].endsWith('/api/pedidos/enviar')).length,1);
});
test('recusa do servidor não troca de caminho nem repete',async()=>{for(const s of [401,429,500,503]){const t=montar({direto:s});assert.equal((await t.ir('/api/login',POST)).status,s);assert.equal(t.pedidos.length,1);assert.equal(t.window.lexLigacao.reserva,false)}});
test('sem internet, ou com uma página qualquer no lugar do servidor, o erro é o de sempre',async()=>{for(const r of ['barrado','pagina',502]){const t=montar({direto:'barrado',repasse:r});await assert.rejects(t.ir('/api/login',POST),/Failed to fetch/);assert.equal(t.window.lexLigacao.reserva,false)}});
test('ligação que fica pendurada é percebida na conferência ao abrir a tela, antes de a pessoa digitar',async()=>{
  const t=montar({direto:'pendurado'}),c=new AbortController();setTimeout(()=>c.abort(),20);await assert.rejects(t.ir('/api/ping',{signal:c.signal}));
  assert.equal(t.window.lexLigacao.reserva,true);t.pedidos.length=0;assert.equal((await t.ir('/api/login',POST)).status,200);assert.deepEqual(t.pedidos.map(p=>p[1]),['/servidor/api/login']);
});
test('vários pedidos falhando juntos conferem o reserva uma vez',async()=>{const t=montar({direto:'barrado'});await Promise.all(['/api/a','/api/b','/api/c'].map(u=>t.ir(u)));assert.equal(t.pedidos.filter(p=>p[1]==='/servidor/api/ping').length,1)});
test('outros endereços não passam pelo repasse',async()=>{const t=montar({direto:'barrado'});await assert.rejects(t.window.fetch('https://outro.example/api/x'));await assert.rejects(t.window.fetch(API+'.mal.example/api/x'));assert.ok(!t.pedidos.some(p=>p[1].startsWith('/servidor')))});
test('o repasse vai só para as rotas do LEX, no mesmo servidor da tela, e nada fica guardado',()=>{
  const v=JSON.parse(ler('vercel.json'));assert.deepEqual(v.rewrites,[{source:'/servidor/api/:path*',destination:/LEX_API_URL = '([^']+)'/.exec(ler('lex-servidor.js'))[1]+'/api/:path*'}]);
  assert.deepEqual(v.headers.find(h=>h.source==='/servidor/(.*)').headers,[{key:'Cache-Control',value:'no-store'}]);
});
