'use strict';
// Lembrete de perícia e audiência ao escritório: 7 dias, véspera e dia. Dados inventados.
const test=require('node:test');
const assert=require('node:assert/strict');
const {createLembreteCompromissos,KEY}=require('../lib/lembrete-compromissos');
const T=require('../lib/djen-tratamento');
const {novoDiario}=require('../navegador/diario-inventado');
const A='20000007220264013400',B='20000033120264013400';
const pub=(id,cnj,texto,data,mais={})=>({djen_id:id,status:'orfa',cnj,tribunal:'TRF1',tipo:'Intimação',data_disponibilizacao:data,classe:'PROCEDIMENTO DO JUIZADO ESPECIAL CÍVEL',orgao:'1ª VARA MODELO',numero_oab:'100001',uf_oab:'MG',advogados:[],destinatarios:[{nome:'MARIA MODELO DA SERRA',polo:'A'}],texto,...mais});
const PER=d=>'Incluo o processo na pauta de PERÍCIA MÉDICA do dia '+d+' às 11h12min, a ser realizada na Sala de Perícias, localizada na Rua Modelo, nº 10, Centro. Não comparecendo, extinção.';
function monta(rows){
  const d=novoDiario({total:1,hoje:'2026-12-27'});d.rows.splice(0,d.rows.length,...rows);const saiu=[];let ok=true,agora=new Date('2026-12-27T15:00:00Z');
  const l=createLembreteCompromissos({...d.deps,sbReq:d.deps.sbReq||d.deps.records.request,notify:async t=>{if(ok)saiu.push(t);return ok},now:()=>agora});
  return{d,l,saiu,em:x=>{agora=new Date(x)},entrega:v=>{ok=v}};
}
test('sete dias antes, véspera e dia: um aviso em cada, com cliente, hora e local, e nada fora do horário',async()=>{
  const m=monta([pub('1',A,PER('07.01.2027'),'2026-12-16')]);
  await m.l.tick();assert.equal(m.saiu.length,0);
  m.em('2026-12-31T10:00:00Z');assert.equal((await m.l.tick()).skipped,'fora_horario');
  m.em('2026-12-31T12:00:00Z');await m.l.tick();await m.l.tick();assert.equal(m.saiu.length,1);
  assert.match(m.saiu[0],/Perícia em 7 dias, 07\/01 às 11:12\nMaria Modelo da Serra, 2000000-72\.2026\.4\.01\.3400, TRF1\nLocal: Sala de Perícias[^]*ainda não consta como avisado/);
  m.em('2027-01-06T12:00:00Z');await m.l.tick();m.em('2027-01-07T11:30:00Z');await m.l.tick();await m.l.tick();
  assert.equal(m.saiu.length,3);assert.match(m.saiu[1],/amanhã/);assert.match(m.saiu[2],/HOJE/);
  m.em('2027-01-08T12:00:00Z');await m.l.tick();assert.equal(m.saiu.length,3);assert.deepEqual((await m.d.deps.records.read(KEY)).value.itens,{});
});
test('publicação resolvida ou que saiu da janela não apaga o compromisso',async()=>{
  const m=monta([pub('1',A,PER('07.01.2027'),'2026-12-16')]);await m.l.tick();m.d.rows.splice(0);
  m.em('2027-01-06T12:00:00Z');await m.l.tick();assert.equal(m.saiu.length,1);
});
test('dia anotado pelo escritório também lembra; mudou o dia, vale o novo; entrega que falha sai de novo',async()=>{
  const m=monta([pub('2',B,'O ato refere-se ao seguinte evento: Evento 9 - 10/12/2026 - Perícia designada','2026-12-11',{tribunal:'TRF6'})]),now=new Date('2026-12-27T15:00:00Z');
  await m.l.tick();assert.equal(m.saiu.length,0);
  await T.anotarDia(m.d.deps,{ids:['2'],data:'2027-01-02',hora:'09:30',local:'Rua Modelo, 10',perfil:'admin',now});
  m.entrega(false);assert.equal((await m.l.tick()).ok,false);m.entrega(true);await m.l.tick();assert.equal(m.saiu.length,1);assert.match(m.saiu[0],/em 6 dias, 02\/01 às 09:30/);
  await T.anotarDia(m.d.deps,{ids:['2'],data:'2027-01-20',hora:'10:00',perfil:'admin',now});m.em('2027-01-01T15:00:00Z');await m.l.tick();assert.equal(m.saiu.length,1);
  m.em('2027-01-19T15:00:00Z');await m.l.tick();assert.equal(m.saiu.length,2);assert.match(m.saiu[1],/amanhã, 20\/01 às 10:00/);
  await T.anotarDia(m.d.deps,{ids:['2'],data:null,perfil:'admin',now});m.em('2027-01-20T12:00:00Z');await m.l.tick();assert.equal(m.saiu.length,2);
});
