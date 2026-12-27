'use strict';
// Setor de cada ficha pelo que o Diário mostra, sem IA. Dados inventados.
const test=require('node:test');
const assert=require('node:assert/strict');
const S=require('../lib/setores-auto');
const C=require('../lib/carteira-diario');
const Pipeline=require('../lib/office-pipeline');
const {novoDiario}=require('../navegador/diario-inventado');
const now=new Date('2026-12-27T15:00:00Z'),hoje='2026-12-27';

test('perícia antes do prazo fica em Perícia; prazo com data vai para Prazos; o resto fica em Processos',()=>{
  const per={grupo:'tempo',evento_do_dia:'pericia',data:'2027-01-07'},prazo={grupo:'tempo',data:'2027-01-25',titulo:'Prazo'},semDia={grupo:'abrir',evento_do_dia:'pericia',data:null};
  assert.equal(S.setorDe([per,prazo]).setor,'pericia');assert.equal(S.setorDe([{...per,data:'2027-02-20'},prazo]).setor,'prazos');assert.equal(S.setorDe([semDia]).setor,'pericia');
  assert.equal(S.setorDe([{grupo:'conferir',data:'2026-12-10',passou:true},{grupo:'dinheiro'}]),null);assert.equal(S.setorDe([]),null);
});
test('só roda depois de ligado, respeita quem foi posto à mão, não regrava sem mudança e desliga sem deixar rastro',async()=>{
  const d=novoDiario({total:60,hoje});await C.criarFichas(d.deps,{perfil:'admin',now});
  await d.deps.processStore.mutate(ps=>{ps[0].office_stage='revisao'});
  const antes=JSON.stringify((await d.deps.processStore.read()).processes);let grav=0;const m=d.deps.processStore.mutate;d.deps.processStore.mutate=(...a)=>{grav++;return m(...a)};
  const s=S.createSetoresAuto({...d.deps,now:()=>now});
  assert.equal((await s.tick()).skipped,'desligado');assert.equal(JSON.stringify((await d.deps.processStore.read()).processes),antes);
  await d.deps.records.change(S.CHAVE,()=>({ligado:true}));assert.ok((await s.tick()).mudaram>10);assert.equal(grav,1);
  const ps=(await d.deps.processStore.read()).processes,n=Pipeline.summary(ps);assert.ok(n.prazos>5&&n.pericia>0&&n.processos>5,JSON.stringify(n));assert.equal(n.revisao,1);assert.equal(ps[0].setor_auto,undefined);
  assert.equal((await s.tick()).mudaram,0);assert.equal(grav,1);
  // O setor automático não conta como trabalho na ficha: "Desfazer" continua valendo.
  assert.equal(ps.slice(1).every(p=>C.marca(p)===p.ficha_sha),true);
  assert.equal(Pipeline.handoff(ps.find(p=>Pipeline.stageOf(p)==='prazos'),'pecas',{actor:'admin'}).office_stage,'pecas');
  assert.equal(Pipeline.handoff(ps.find(p=>Pipeline.stageOf(p)==='pericia'),'pecas',{actor:'admin'}).office_stage,'pecas','a regra não prende a ficha');
  await d.deps.records.change(S.CHAVE,()=>({ligado:false}));await s.tick();assert.equal(JSON.stringify((await d.deps.processStore.read()).processes),antes);
});
