'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createTelegramPoller}=require('../lib/telegram-poller');
function store(initial=null){let value=initial;return {async read(){return value?{value}:null;},async change(_key,fn){const next=await fn(value?structuredClone(value):null);if(next!==undefined)value=next;return value;},value:()=>value};}
function timers(){const q=[];return {set(fn,delay){const t={fn,delay,cancelled:false};q.push(t);return t;},clear(t){if(t)t.cancelled=true;},q};}
function deferred(){let resolve,reject;const promise=new Promise((res,rej)=>{resolve=res;reject=rej;});return {promise,resolve,reject};}

test('sem token fica desabilitado e nao chama Telegram',async()=>{let calls=0;const t=timers();const p=createTelegramPoller({token:'',requestJson:async()=>{calls++;},adapter:async()=>{},records:store(),setTimer:t.set,clearTimer:t.clear});assert.deepEqual(await p.start(),{ok:false,disabled:true,reason:'token_ausente'});assert.equal(calls,0);assert.equal(t.q.length,0);});
test('webhook ativo impede getUpdates',async()=>{const urls=[];const t=timers();const p=createTelegramPoller({token:'x',requestJson:async url=>{urls.push(url);return {ok:true,result:{url:'https://example.test/hook'}};},adapter:async()=>{},records:store(),setTimer:t.set,clearTimer:t.clear});assert.deepEqual(await p.start(),{ok:false,webhook:true});assert.equal(urls.length,1);assert.match(urls[0],/getWebhookInfo/);assert.equal(t.q.length,0);});
// Regra mudou em 23/12/2026 (lote de rotinas, item 7): sem cursor, a fila não é mais descartada
// inteira — as antigas (> 24 h) ficam de fora e as recentes são atendidas no primeiro ciclo.
test('primeiro boot descarta só o backlog antigo, persiste o cursor e atende o recente',async()=>{const t=timers();const s=store();const agora=Math.floor(Date.now()/1000);const seen=[];const p=createTelegramPoller({token:'x',requestJson:async url=>url.includes('getWebhookInfo')?{ok:true,result:{url:''}}:{ok:true,result:[{update_id:41,message:{message_id:1,date:agora-2*86400,chat:{id:1}}},{update_id:42,message:{message_id:2,date:agora-30,chat:{id:1}}}]},adapter:async m=>seen.push(m.message_id),records:s,setTimer:t.set,clearTimer:t.clear,logger:{warn(){}}});assert.equal((await p.start()).ok,true);assert.equal(s.value().update_id,41,'a antiga é descartada antes do polling');assert.equal(t.q.length,1);assert.equal(t.q[0].delay,0);await t.q.shift().fn();assert.deepEqual(seen,[2]);assert.equal(s.value().update_id,42);});
// Regra mudou em 23/12/2026 (item 8): o cursor só anda depois de atender (deploy no meio não perde a mensagem).
test('processa update uma vez e avanca cursor depois do adapter',async()=>{const t=timers();const s=store({update_id:10});const seen=[];const requestJson=async url=>url.includes('getWebhookInfo')?{ok:true,result:{url:''}}:{ok:true,result:[{update_id:11,message:{message_id:7,chat:{id:2}}},{update_id:11,message:{message_id:7,chat:{id:2}}}]};const p=createTelegramPoller({token:'x',requestJson,adapter:async msg=>seen.push([msg.message_id,s.value().update_id]),records:s,setTimer:t.set,clearTimer:t.clear,baseDelayMs:5});await p.start();await t.q.shift().fn();assert.deepEqual(seen,[[7,10]]);assert.equal(s.value().update_id,11);});
test('falha de adapter nao bloqueia update seguinte',async()=>{const t=timers();const s=store({update_id:10});const seen=[];const requestJson=async url=>url.includes('getWebhookInfo')?{ok:true,result:{url:''}}:{ok:true,result:[{update_id:11,message:{message_id:1}},{update_id:12,message:{message_id:2}}]};const p=createTelegramPoller({token:'x',requestJson,adapter:async msg=>{seen.push(msg.message_id);if(msg.message_id===1)throw new Error('boom');},records:s,setTimer:t.set,clearTimer:t.clear,logger:{warn(){}},baseDelayMs:5});await p.start();await t.q.shift().fn();assert.deepEqual(seen,[1,2]);assert.equal(s.value().update_id,12);});
test('409 usa backoff e continua tentando',async()=>{const t=timers();const s=store({update_id:3});let n=0;const p=createTelegramPoller({token:'x',requestJson:async url=>{if(url.includes('getWebhookInfo'))return {ok:true,result:{url:''}};n++;const e=new Error('HTTP 409 Conflict');e.status=409;throw e;},adapter:async()=>{},records:s,setTimer:t.set,clearTimer:t.clear,baseDelayMs:100,maxDelayMs:1000,logger:{warn(){}}});await p.start();await t.q.shift().fn();assert.equal(n,1);assert.equal(t.q.length,1);assert.ok(t.q[0].delay>=200);assert.equal(p.state().running,true);});
test('401 403 e 404 sao terminais e nao agendam loop infinito',async()=>{for(const status of [401,403,404]){const t=timers();const s=store({update_id:3});const p=createTelegramPoller({token:'x',requestJson:async url=>{if(url.includes('getWebhookInfo'))return {ok:true,result:{url:''}};const e=new Error('HTTP '+status);e.status=status;throw e;},adapter:async()=>{},records:s,setTimer:t.set,clearTimer:t.clear,logger:{warn(){}}});await p.start();await t.q.shift().fn();assert.equal(p.state().running,false);assert.equal(t.q.length,0);}});
test('cursor e carregado uma unica vez mesmo se webhook falha no start',async()=>{const t=timers();let reads=0;const s=store({update_id:8});const originalRead=s.read;s.read=async()=>{reads++;return originalRead();};let webhookCalls=0;const p=createTelegramPoller({token:'x',requestJson:async url=>{if(url.includes('getWebhookInfo')&&webhookCalls++===0)throw new Error('rede');if(url.includes('getWebhookInfo'))return {ok:true,result:{url:''}};return {ok:true,result:[]};},adapter:async()=>{},records:s,setTimer:t.set,clearTimer:t.clear,logger:{warn(){}},baseDelayMs:1});assert.equal((await p.start()).retrying,true);await t.q.shift().fn();assert.equal(reads,1);assert.equal(p.state().cursorLoaded,true);});
test('stop invalida tick em voo e espera drenagem sem chamar adapter',async()=>{const t=timers();const s=store({update_id:2});const gate=deferred();let adapterCalls=0,webhookCalls=0;const p=createTelegramPoller({token:'x',requestJson:async url=>{if(url.includes('getWebhookInfo')){webhookCalls++;if(webhookCalls===1)return {ok:true,result:{url:''}};return gate.promise;}return {ok:true,result:[{update_id:3,message:{message_id:1}}]};},adapter:async()=>{adapterCalls++;},records:s,setTimer:t.set,clearTimer:t.clear});await p.start();const tickPromise=t.q.shift().fn();while(!p.state().inFlight)await Promise.resolve();const stopPromise=p.stop();gate.resolve({ok:true,result:{url:''}});await stopPromise;await tickPromise;assert.equal(adapterCalls,0);assert.equal(p.state().running,false);assert.equal(p.state().inFlight,false);});
test('start e idempotente e stop cancela timer',async()=>{const t=timers();const s=store({update_id:2});const p=createTelegramPoller({token:'x',requestJson:async()=>({ok:true,result:{url:''}}),adapter:async()=>{},records:s,setTimer:t.set,clearTimer:t.clear});assert.equal((await p.start()).ok,true);assert.deepEqual(await p.start(),{ok:true,already_running:true});const pending=t.q[0];await p.stop();assert.equal(pending.cancelled,true);assert.equal(p.state().running,false);});


test('takeover explicito remove webhook, confirma e inicia polling',async()=>{
  const t=timers();const s=store({update_id:5});const calls=[];let active=true;
  const p=createTelegramPoller({token:'x',takeoverWebhook:true,requestJson:async url=>{
    calls.push(url);
    if(url.includes('getWebhookInfo'))return {ok:true,result:{url:active?'https://old.example/hook':''}};
    if(url.includes('deleteWebhook')){active=false;return {ok:true,result:true};}
    return {ok:true,result:[]};
  },adapter:async()=>{},records:s,setTimer:t.set,clearTimer:t.clear,logger:{warn(){}}});
  assert.equal((await p.start()).ok,true);assert.equal(active,false);
  assert.equal(calls.filter(x=>x.includes('deleteWebhook')).length,1);
  assert.equal(calls.filter(x=>x.includes('getWebhookInfo')).length,2);
  assert.equal(t.q.length,1);
});

test('409 por mais de 5 minutos explica a causa uma vez só, com a solução',async()=>{
  const t=timers();const s=store({update_id:3});const erros=[],avisos=[];let agora=1_000_000;const real=Date.now;Date.now=()=>agora;
  try{
    const p=createTelegramPoller({token:'x',requestJson:async url=>{if(url.includes('getWebhookInfo'))return {ok:true,result:{url:''}};const e=new Error('HTTP 409 Conflict');e.status=409;throw e;},
      adapter:async()=>{},records:s,setTimer:t.set,clearTimer:t.clear,baseDelayMs:100,maxDelayMs:1000,logger:{warn:m=>avisos.push(m),error:m=>erros.push(m)}});
    await p.start();
    await t.q.shift().fn();                     // primeiro 409: aviso normal
    agora+=6*60*1000;await t.q.shift().fn();    // passou de 5 min: explica
    agora+=60*1000;await t.q.shift().fn();      // não repete
    assert.equal(erros.length,1);
    assert.match(erros[0],/outro programa está lendo este mesmo bot[\s\S]*TELEGRAM_TOKEN/);
    assert.equal(p.state().running,true,'continua tentando');
  }finally{Date.now=real}
});
test('409 interrompido por outro erro recomeça a contagem; reinício volta a avisar',async()=>{
  const t=timers();const s=store({update_id:3});const erros=[];let agora=1_000_000;const real=Date.now;Date.now=()=>agora;let modo='409';
  try{
    const p=createTelegramPoller({token:'x',requestJson:async url=>{if(url.includes('getWebhookInfo'))return {ok:true,result:{url:''}};const e=new Error(modo==='409'?'HTTP 409 Conflict':'rede fora');if(modo==='409')e.status=409;throw e;},
      adapter:async()=>{},records:s,setTimer:t.set,clearTimer:t.clear,baseDelayMs:100,maxDelayMs:1000,logger:{warn(){},error:m=>erros.push(m)}});
    await p.start();
    await t.q.shift().fn();                               // 409 começa
    modo='rede';agora+=4*60*1000;await t.q.shift().fn(); // outro erro: zera
    modo='409';agora+=2*60*1000;await t.q.shift().fn();   // 409 novo, 6 min do primeiro
    assert.equal(erros.length,0,'não soma os 409 separados por outro erro');
    agora+=6*60*1000;await t.q.shift().fn();
    assert.equal(erros.length,1);
    await p.stop();await p.start();
    await t.q.shift().fn();agora+=6*60*1000;await t.q.shift().fn();
    assert.equal(erros.length,2,'nova sessão de polling avisa de novo');
  }finally{Date.now=real}
});

// Banco recusando gravação (402 do Supabase): antes a mesma mensagem voltava em todo ciclo e o
// adaptador nunca rodava.
test('banco recusando o cursor nao trava a recepcao: mensagem e atendida e o cursor anda na memoria',async()=>{
  const t=timers();const s=store({update_id:10});s.change=async()=>{throw new Error('402 Payment Required')};
  const seen=[],avisos=[];
  const requestJson=async url=>url.includes('getWebhookInfo')?{ok:true,result:{url:''}}:{ok:true,result:[{update_id:11,message:{message_id:7}},{update_id:12,message:{message_id:8}}]};
  const p=createTelegramPoller({token:'x',requestJson,adapter:async msg=>seen.push(msg.message_id),records:s,setTimer:t.set,clearTimer:t.clear,logger:{warn:m=>avisos.push(m)},baseDelayMs:5});
  await p.start();await t.q.shift().fn();
  assert.deepEqual(seen,[7,8]);assert.equal(p.state().lastUpdateId,12);assert.equal(p.state().failures,0);
  assert.equal(avisos.filter(m=>/cursor nao gravado/.test(m)).length,1,'avisa uma vez, não a cada mensagem');
});

test('stop nao espera a consulta longa inteira',async()=>{
  const t=timers();const s=store({update_id:2});const nunca=new Promise(()=>{});let webhookCalls=0;
  const p=createTelegramPoller({token:'x',stopWaitMs:20,requestJson:async url=>{if(url.includes('getWebhookInfo')&&webhookCalls++===0)return {ok:true,result:{url:''}};return nunca;},adapter:async()=>{},records:s,setTimer:t.set,clearTimer:t.clear});
  await p.start();t.q.shift().fn();while(!p.state().inFlight)await Promise.resolve();
  const inicio=Date.now();await p.stop();assert.ok(Date.now()-inicio<1000);assert.equal(p.state().running,false);
});

// Conselho 18/12/2026: o leitor chamava getWebhookInfo a cada ciclo e ignorava o retry_after do
// 429 do Telegram (falhas diárias por volta de 01:14Z).
test('getWebhookInfo só na partida e depois de 409, não a cada ciclo',async()=>{
  const t=timers();const s=store({update_id:3});const calls=[];let conflito=false;
  const p=createTelegramPoller({token:'x',requestJson:async url=>{calls.push(url);
    if(url.includes('getWebhookInfo'))return {ok:true,result:{url:''}};
    if(conflito){conflito=false;const e=new Error('HTTP 409 Conflict');e.status=409;throw e;}
    return {ok:true,result:[]};},adapter:async()=>{},records:s,setTimer:t.set,clearTimer:t.clear,logger:{warn(){},error(){}}});
  await p.start();
  for(let i=0;i<3;i++)await t.q.at(-1).fn();
  assert.equal(calls.filter(x=>x.includes('getWebhookInfo')).length,1,'só a da partida');
  conflito=true;await t.q.at(-1).fn();
  await t.q.at(-1).fn();
  assert.equal(calls.filter(x=>x.includes('getWebhookInfo')).length,2,'confere de novo depois do 409');
  await p.stop();
});

test('429 com retry_after: espera o tempo pedido pelo Telegram',async()=>{
  const t=timers();const s=store({update_id:3});
  const p=createTelegramPoller({token:'x',baseDelayMs:100,maxDelayMs:1000,requestJson:async url=>{
    if(url.includes('getWebhookInfo'))return {ok:true,result:{url:''}};
    const e=new Error('Provedor respondeu HTTP 429');e.status=429;e.retryAfter=120;throw e;},
    adapter:async()=>{},records:s,setTimer:t.set,clearTimer:t.clear,logger:{warn(){},error(){}}});
  await p.start();
  await t.q.at(-1).fn();
  assert.equal(t.q.at(-1).delay,120000);
  await p.stop();
});

test('requestJson anexa o retry_after da resposta de erro',async()=>{
  const {requestJson}=require('../lib/integration-status');
  const {EventEmitter}=require('node:events');
  const transport={request(_url,_opts,cb){const req=new EventEmitter();req.setTimeout=()=>{};req.write=()=>{};req.destroy=()=>{};
    req.end=()=>{const res=new EventEmitter();res.statusCode=429;cb(res);res.emit('data',Buffer.from('{"ok":false,"error_code":429,"parameters":{"retry_after":37}}'));res.emit('end');};return req;}};
  await assert.rejects(requestJson('https://api.telegram.org/botx/getUpdates',{transport}),e=>e.status===429&&e.retryAfter===37);
});

// 25/12/2026: o cursor do banco parou em 28/09 e o Telegram trocou a numeração (documentação do
// objeto Update: depois de uma semana sem avisos o número seguinte é sorteado). O LEX ficou surdo.
test('cursor parado há mais de seis dias não descarta mensagem nova com número menor',async()=>{
  const t=timers();const agora=Date.parse('2026-12-25T22:00:00Z');
  const s=store({update_id:590044648,atualizado_em:'2026-09-28T15:31:00.000Z'});const vistos=[],urls=[];
  const nova={update_id:120000001,message:{message_id:90,date:agora/1000-60,chat:{id:1},text:'oi'}};
  let entregue=false;
  const p=createTelegramPoller({token:'x',now:()=>agora,requestJson:async url=>{
    if(url.includes('getWebhookInfo'))return {ok:true,result:{url:''}};
    urls.push(url);if(entregue)return {ok:true,result:[]};entregue=true;return {ok:true,result:[nova]};
  },adapter:async m=>vistos.push(m.text),records:s,setTimer:t.set,clearTimer:t.clear,logger:{warn(){}}});
  await p.start();await t.q.shift().fn();
  assert.deepEqual(vistos,['oi']);
  assert.equal(s.value().update_id,120000001,'o número antigo e maior não volta');
  assert.doesNotMatch(urls[0],/offset=590044649/);
  await t.q.shift().fn();
  assert.match(urls.at(-1),/offset=120000002&/,'segue da numeração nova');
});
test('silêncio de uma semana com o servidor ligado também recomeça sem o número antigo',async()=>{
  const t=timers();let agora=Date.parse('2026-12-01T12:00:00Z');
  const s=store({update_id:500,atualizado_em:'2026-12-01T11:00:00.000Z'});const vistos=[];let fila=[];
  const p=createTelegramPoller({token:'x',now:()=>agora,requestJson:async url=>{
    if(url.includes('getWebhookInfo'))return {ok:true,result:{url:''}};
    const offset=Number(new URL(url).searchParams.get('offset'))||0;
    return {ok:true,result:fila.filter(u=>u.update_id>=offset)}; // como o Telegram: só de offset em diante
  },adapter:async m=>vistos.push(m.text),records:s,setTimer:t.set,clearTimer:t.clear,logger:{warn(){}}});
  await p.start();await t.q.shift().fn();assert.deepEqual(vistos,[]);
  agora+=8*24*3600*1000;fila=[{update_id:40,message:{message_id:2,date:agora/1000,text:'voltei'}}];
  await t.q.shift().fn();
  assert.deepEqual(vistos,['voltei']);assert.equal(s.value().update_id,40);
});
test('cursor recente continua barrando repetição',async()=>{
  const t=timers();const agora=Date.parse('2026-12-25T22:00:00Z');const s=store({update_id:50,atualizado_em:'2026-12-25T21:00:00.000Z'});const vistos=[];
  const p=createTelegramPoller({token:'x',now:()=>agora,requestJson:async url=>url.includes('getWebhookInfo')?{ok:true,result:{url:''}}:{ok:true,result:[{update_id:49,message:{text:'velha',date:agora/1000}},{update_id:51,message:{text:'nova',date:agora/1000}}]},
    adapter:async m=>vistos.push(m.text),records:s,setTimer:t.set,clearTimer:t.clear,logger:{warn(){}}});
  await p.start();await t.q.shift().fn();assert.deepEqual(vistos,['nova']);
});
test('toque em botão chega ao adaptador',async()=>{
  const t=timers();const s=store({update_id:50,atualizado_em:new Date().toISOString()});const vistos=[];const urls=[];
  const p=createTelegramPoller({token:'x',requestJson:async url=>{urls.push(url);return url.includes('getWebhookInfo')?{ok:true,result:{url:''}}:{ok:true,result:[{update_id:51,callback_query:{id:'q1',data:'lx:a:1'}}]}},
    adapter:async m=>vistos.push(m.callback_query?.data),records:s,setTimer:t.set,clearTimer:t.clear,logger:{warn(){}}});
  await p.start();await t.q.shift().fn();assert.deepEqual(vistos,['lx:a:1']);assert.match(decodeURIComponent(urls.at(-1)),/callback_query/);
});

test('prova de vida: registra que está ouvindo, a última consulta e a última mensagem, sem conteúdo',async()=>{
  const t=timers(),log=[],antiga='2026-09-28T15:31:40.000Z';let agora=Date.parse('2026-12-27T08:00:00Z'),fila=[];
  const p=createTelegramPoller({token:'x',now:()=>agora,requestJson:async url=>url.includes('getWebhookInfo')?{ok:true,result:{url:''}}:{ok:true,result:fila.splice(0)},adapter:async()=>{},
    records:store({update_id:590,atualizado_em:antiga}),setTimer:t.set,clearTimer:t.clear,logger:{warn(){},log:m=>log.push(m)}});
  await p.start();
  assert.equal(p.state().ultima_mensagem_em,antiga,'largar o número velho não apaga a data da última mensagem');assert.equal(p.state().ultima_leitura_em,'2026-12-27T08:00:00.000Z');
  agora+=60000;fila=[{update_id:7,message:{text:'segredo do cliente',date:agora/1000}}];
  await t.q.at(-1).fn();
  assert.equal(p.state().ultima_mensagem_em,'2026-12-27T08:01:00.000Z');assert.equal(p.state().lastUpdateId,7);
  assert.equal(log.filter(x=>/leitura ligada/.test(x)).length,1);assert.equal(log.filter(x=>/mensagem recebida/.test(x)).length,1);assert.doesNotMatch(log.join(),/segredo/);
  await p.stop();
});
