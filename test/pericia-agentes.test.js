'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {blocosDaPericia,TOTAL}=require('../lib/pericia-documentos');
const {contextoAtual,ATUALIZACOES}=require('../lib/atualizacoes-juridicas');
const {playbookFor}=require('../lib/agent-playbooks');

test('perícia: contrato longo vai inteiro; quando não cabe, o corte é dito à IA e na minuta',()=>{
  const longo='a'.repeat(200000)+'CLAUSULA FINAL';
  let r=blocosDaPericia([{nome:'contrato.pdf',texto:longo}]);
  assert.match(r.blocos,/CLAUSULA FINAL/);
  assert.deepEqual(r.parciais,[]);
  r=blocosDaPericia([{nome:'autos.pdf',texto:'b'.repeat(TOTAL)},{nome:'curto.txt',conteudo:'ok'}]);
  assert.deepEqual(r.parciais,['autos.pdf (50% do texto)']);
  assert.match(r.blocos,/LEITURA PARCIAL: foram enviados 50%/);
  assert.match(r.blocos,/=== DOC 2: curto.txt ===\nok$/);
  assert.deepEqual(blocosDaPericia(null),{blocos:'',parciais:[]});
});

test('todo agente recebe a data de hoje em Brasília e as mudanças da lei com fonte',()=>{
  // 01h em UTC ainda é o dia anterior em Brasília
  assert.match(contextoAtual(new Date('2027-01-01T01:00:00Z')),/31\/12\/2026/);
  for(const [tipo,setor] of [['peticao','pecas'],['pericia','pericia'],['analise','processos'],['','recepcao']]){
    const p=playbookFor(tipo,setor);
    assert.match(p,/HOJE: /,tipo); assert.match(p,/14\.905\/2024/,tipo);
  }
  for(const a of ATUALIZACOES)assert.ok(a.fonte.length>8,a.texto);
});
