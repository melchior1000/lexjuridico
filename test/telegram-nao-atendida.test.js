'use strict';
// Revisão externa de 27/12/2026, item 14. Dados inventados.
const test=require('node:test'),assert=require('node:assert/strict'),{createTelegramPoller}=require('../lib/telegram-poller');
function banco(inicial={}){const m=new Map(Object.entries(inicial));return{m,read:async k=>m.has(k)?{value:structuredClone(m.get(k))}:null,change:async(k,f)=>{m.set(k,await f(m.has(k)?structuredClone(m.get(k)):null))}}}
const CUR='lex_telegram_poll_cursor_v1',FAL='lex_telegram_nao_atendidas_v1',agora=Math.floor(Date.now()/1000);
function montar({records,fila=[],falha=()=>false,entrega=()=>true}){
  const visto=[],avisos=[],q=[];let primeira=true;
  const p=createTelegramPoller({token:'x',records,logger:{},setTimer:f=>{q.push(f);return f},clearTimer(){},
    requestJson:async u=>{if(u.includes('getWebhookInfo'))return{ok:true,result:{url:''}};const r=primeira?fila:[];primeira=false;return{ok:true,result:r}},
    adapter:async m=>{visto.push(m.message_id);if(falha(m))throw new Error('falha simulada')},notify:async t=>{if(!entrega())return false;avisos.push(t);return true}});
  return{p,visto,avisos,volta:()=>q.shift()()};
}
const msg=(id,x={})=>({update_id:id,message:{message_id:id,date:agora-60,from:{first_name:'Pessoa'},chat:{id:1},text:'texto sigiloso 000',...x}});
test('mensagem que falhou não some: o titular é avisado uma vez, sem o texto, e a ordem não é repetida sozinha',async()=>{
  const records=banco({[CUR]:{update_id:10,atualizado_em:new Date().toISOString()}}),c=montar({records,fila:[msg(11),msg(12,{document:{}}),msg(13)],falha:m=>m.message_id<13});
  await c.p.start();await c.volta();await c.volta();
  assert.deepEqual(c.visto,[11,12,13]);assert.equal(c.avisos.length,1);
  assert.match(c.avisos[0],/2 mensagens[\s\S]*mensagem de Pessoa[\s\S]*documento de Pessoa[\s\S]*Mande de novo/);
  assert.doesNotMatch(c.avisos[0]+JSON.stringify([...records.m]),/sigiloso/);assert.deepEqual(records.m.get(FAL).itens,[]);
});
test('aviso que não saiu fica guardado e sai depois, inclusive após reiniciar o servidor',async()=>{
  const records=banco({[CUR]:{update_id:10,atualizado_em:new Date().toISOString()}}),a=montar({records,fila:[msg(11)],falha:()=>true,entrega:()=>false});
  await a.p.start();await a.volta();assert.equal(a.avisos.length,0);assert.equal(records.m.get(FAL).itens.length,1);await a.p.stop();
  const b=montar({records});await b.p.start();await b.volta();await b.volta();assert.equal(b.avisos.length,1);assert.deepEqual(records.m.get(FAL).itens,[]);
});
test('partida sem o número da última mensagem atende todas as das últimas 24 horas, não só vinte',async()=>{
  const c=montar({records:banco(),fila:[msg(1,{date:agora-3*86400}),...Array.from({length:45},(_,i)=>msg(i+2))]});
  await c.p.start();await c.volta();assert.equal(c.visto.length,45);assert.equal(c.visto[0],2);
});
