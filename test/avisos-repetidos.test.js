'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {NotificationDigest}=require('../lib/notification-digest');
function banco(){const m=new Map();return{m,read:async k=>m.has(k)?{value:structuredClone(m.get(k))}:null,change:async(k,f)=>{const n=await f(m.has(k)?structuredClone(m.get(k)):null);if(n!==undefined)m.set(k,n);return m.get(k)}}}
test('aviso igual ao que já saiu não volta quando o servidor reinicia; o novo sai',async()=>{
  const b=banco(),saiu=[],d=new NotificationDigest(b,async t=>{saiu.push(t);return true}),now=new Date('2026-12-26T10:55:00Z');
  await d.enqueue('Processo parado há 9 dias','7171');assert.equal((await d.flush('7171',[],{now})).enviado,true);
  await d.enqueue('Processo parado há 9 dias','7171');await d.enqueue('Publicação nova','7171');
  assert.equal((await d.flush('7171',[],{now})).enviado,true);
  assert.match(saiu[1],/Publicação nova/);assert.doesNotMatch(saiu[1],/parado há 9/);assert.equal(b.m.get('lex_notifications').events.length,0);
});
test('aviso que não foi confirmado continua na fila e pode ser pedido de novo',async()=>{
  const b=banco(),d=new NotificationDigest(b,async()=>false);await d.enqueue('Prazo hoje','7171');await d.flush('7171',[],{now:new Date('2026-12-26T14:00:00Z')});await d.enqueue('Prazo hoje','7171');
  assert.equal(b.m.get('lex_notifications').events.length,1);
});
