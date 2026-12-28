'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const F=require('../lib/intimacoes-de-fora');
const CNJ='00000011120268130704',OUTRO='00000022220268130704';
const dj=(o={})=>({djen_id:'d1',cnj:CNJ,tribunal:'TJMG',disponibilizada_em:'2026-12-01',publicada_em:'2026-12-02',prazo_proposto:'2027-01-28',prazo_seguro:null,...o});
const ext=(o={})=>({fonte:'email-tjmg',id:'m1',cnj:'0000001-11.2026.8.13.0704',tribunal:'TJMG',avisada_em:'2026-12-01',prazo_final:'2027-01-25',texto:'Intimação',...o});

test('vem desligado e só o valor 1 liga',()=>{
  assert.equal(F.ligado({}),false);assert.equal(F.ligado({LEX_INTIMACOES_DE_FORA:'0'}),false);assert.equal(F.ligado({LEX_INTIMACOES_DE_FORA:'1'}),true);
});
test('a mesma intimação nas duas portas vira uma linha, com a data mais cedo e as duas à vista',()=>{
  const r=F.juntar([dj()],[ext()]);
  assert.equal(r.itens.length,1);const i=r.itens[0];
  assert.equal(i.origem,'diario_e_portal');assert.equal(i.data_que_vale,'2027-01-25');
  assert.equal(i.data_do_diario,'2027-01-28');assert.equal(i.data_do_portal,'2027-01-25');assert.equal(i.datas_diferentes,true);
});
test('a data mais cedo pode ser a do Diário, inclusive a data segura',()=>{
  const i=F.juntar([dj({prazo_seguro:'2027-01-20'})],[ext()]).itens[0];
  assert.equal(i.data_que_vale,'2027-01-20');
});
test('Diário sem prazo recebe a data que veio de fora',()=>{
  const i=F.juntar([dj({prazo_proposto:null})],[ext()]).itens[0];
  assert.equal(i.data_que_vale,'2027-01-25');assert.equal(i.datas_diferentes,false);
});
test('sigilosa que o Diário não trouxe aparece sozinha',()=>{
  const r=F.juntar([],[ext({sigilosa:true})]);
  assert.equal(r.so_no_portal,1);assert.equal(r.itens[0].origem,'portal');assert.equal(r.itens[0].sigilosa,true);assert.deepEqual(r.itens[0].conferir,[]);
});
test('outro processo ou data distante não se juntam',()=>{
  assert.equal(F.juntar([dj({cnj:OUTRO})],[ext()]).itens.length,2);
  assert.equal(F.juntar([dj()],[ext({avisada_em:'2026-12-06'})]).itens.length,1);
  assert.equal(F.juntar([dj()],[ext({avisada_em:'2026-12-07'})]).itens.length,2);
});
test('na dúvida não junta: dois atos próximos do mesmo processo ficam todos à vista',()=>{
  const a=F.juntar([dj(),dj({djen_id:'d2',disponibilizada_em:'2026-12-02'})],[ext()]);
  assert.equal(a.itens.length,3);
  const b=F.juntar([dj()],[ext(),ext({id:'m2',prazo_final:'2027-01-10'})]);
  assert.equal(b.itens.length,3);
  for(const r of [a,b])for(const i of r.itens.filter(x=>x.origem==='portal'))assert.deepEqual(i.conferir,['pode ser a mesma do Diário']);
});
test('o mesmo aviso lido duas vezes não repete',()=>{
  const r=F.juntar([],[ext(),ext()]);assert.equal(r.itens.length,1);assert.equal(r.repetidas,1);
});
test('aviso retificado, com a mesma identificação e outra data, não é tratado como repetição',()=>{
  const r=F.juntar([],[ext(),ext({prazo_final:'2027-01-10'})]);
  assert.equal(r.itens.length,2);assert.equal(r.repetidas,0);
  assert.deepEqual(r.itens.map(i=>i.data_que_vale),['2027-01-10','2027-01-25']);
  assert.equal(r.itens[0].conferir.length,1);
});
test('aviso incompleto não some: vai para conferir e fica no alto',()=>{
  const r=F.juntar([dj()],[{},ext({id:'m3',cnj:'123',prazo_final:'31/02/2027'}),null]);
  assert.equal(r.itens.length,4);
  assert.equal(r.itens.at(-1).djen_id,'d1');
  const i=r.itens.find(x=>x.de_fora?.chave==='email-tjmg:m3');
  assert.deepEqual(i.conferir,['falta número do processo','falta data do prazo legível']);
});
test('data impossível é recusada',()=>{assert.equal(F.normalizar(ext({avisada_em:'2026-02-30'})).avisada_em,null)});
test('CPF não é guardado, e o número do processo continua inteiro',()=>{
  const t=F.normalizar(ext({texto:'Autor CPF 123.456.789-09 e CPF nº 12345678909, processo 0000001-11.2026.8.13.0704'})).texto;
  assert.doesNotMatch(t,/123\.456|12345678909/);assert.match(t,/0000001-11\.2026\.8\.13\.0704/);
});
test('toda intimação do Diário continua na lista',()=>{
  const muitos=Array.from({length:60},(_,k)=>dj({djen_id:'d'+k,disponibilizada_em:k%2?'2026-12-01':null,publicada_em:null}));
  const r=F.juntar(muitos,[ext()]);
  assert.equal(new Set(r.itens.filter(i=>i.djen_id).map(i=>i.djen_id)).size,60);
});
