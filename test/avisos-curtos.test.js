'use strict';
// O aviso de 27/12 às 5h29 chegou com "Execu??ão", cortado no meio, e chamando de urgente ficha só sem andamento.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {NotificationDigest,arrumar,formatDigest,digestItems,noHorario}=require('../lib/notification-digest');
function banco(){const m=new Map();return{m,read:async k=>m.has(k)?{value:structuredClone(m.get(k))}:null,change:async(k,f)=>{const n=await f(m.has(k)?structuredClone(m.get(k)):null);if(n!==undefined)m.set(k,n);return m.get(k)}}}
test('letra quebrada volta ao lugar e texto longo termina inteiro',()=>{
  assert.equal(arrumar('*Monitória + Execu\uFFFD\uFFFDão* 🚨'),'Monitória + Execução');
  const longo=arrumar('palavra comprida '.repeat(100),200);assert.ok(longo.length<=201);assert.match(longo,/(palavra|comprida)…$/);
});
test('reiniciar de madrugada não manda aviso; às 7h ele sai, uma vez',async()=>{
  const b=banco(),saiu=[],d=new NotificationDigest(b,async t=>{saiu.push(t);return true});await d.enqueue('Publicação nova no caso de teste','7171');
  for(const h of ['2026-12-27T08:29:00Z','2026-12-27T09:59:00Z','2026-12-28T00:00:00Z','2026-12-27T03:00:00Z'])assert.equal((await d.flush('7171',[],{now:new Date(h)})).enviado,false,h);
  assert.equal(saiu.length,0);assert.equal(b.m.get('lex_notifications').events.length,1,'nada se perde');
  await d.flush('7171',[],{now:new Date('2026-12-28T10:00:00Z')});await d.flush('7171',[],{now:new Date('2026-12-28T10:05:00Z')});assert.equal(saiu.length,1);
  assert.equal(noHorario(new Date('2026-12-27T23:59:00Z')),true);
});
test('ficha parada é só um número no fim, nunca urgência; aviso não passa do tamanho do Telegram',()=>{
  const now=new Date('2026-12-27T12:00:00Z'),ps=Array.from({length:443},(_,i)=>({id:'t'+i,nome:'Caso '+i,numero:'5006900-xx.2024',status:'URGENTE',setor:'judicial',atualizado_em:'2026-03-20'}));
  const t=formatDigest(digestItems(ps,now),[{text:'Publicação nova no caso Alfa'}]);
  assert.match(t,/443 fichas estão há mais de dez dias[^\n]*Isso não é prazo/);assert.doesNotMatch(t,/URGENTE|281|\bxx\b/i);assert.ok(t.length<300,t);
  assert.ok(formatDigest([],Array.from({length:300},(_,i)=>({text:'Aviso '+i+' '+'x '.repeat(300)}))).length<=4000);
});
test('servidor: a varredura não manda mais a lista de parados nem "sistema ativo" ao titular',()=>{
  const src=fs.readFileSync(path.join(__dirname,'..','bot.js'),'utf8');
  assert.doesNotMatch(src,/envTelegram\w*\([^\n]*(SEM AÇÃO|Sistema ativo)/);
  assert.match(src,/if\(prazosPerto\.length\)/);
});
