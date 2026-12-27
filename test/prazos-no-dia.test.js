'use strict';
// Falhas que ninguém via (27/12/2026): 559 publicações sem prazo confirmado e só as 100 mais antigas analisadas;
// aviso que mostrava 8 e dava 103 como avisadas; leitura parada à tarde sem alarme; publicação achada pelo número
// guardada calada. Tudo aqui com dados inventados.
const test=require('node:test'),assert=require('node:assert/strict');
const DM=require('../lib/djen-monitor'),DS=require('../lib/deadline-suggestion'),T=require('../lib/djen-tratamento');
const {createDjenAlerts,KEY}=require('../lib/djen-alerts'),{createDjenVigia}=require('../lib/djen-vigia');

function registros(){const m=new Map();return{m,read:async k=>m.has(k)?{value:structuredClone(m.get(k))}:null,change:async(k,f)=>{const n=await f(m.has(k)?structuredClone(m.get(k)):null);if(n!==undefined)m.set(k,n);return m.get(k)}}}
const TEXTO='DESPACHO Intime-se a parte autora para se manifestar no prazo de 15 (quinze) dias.';
const linha=(id,dia,x={})=>({djen_id:String(id),status:'casada',processo_id:'p1',prazo_cunhado:false,cnj:'50000011120268130704',tribunal:'TJMG',tipo:'Intimação',data_disponibilizacao:dia,numero_oab:'100001',uf_oab:'MG',texto:TEXTO,prazo_sugestao:null,...x});
// Banco de mentira que entende o que estas rotinas pedem, inclusive o campo de dentro da proposta.
function banco(linhas){
  const req=async(m,t,corpo,q={})=>{
    if(m==='PATCH'){const l=linhas.find(r=>'eq.'+r.djen_id===q.djen_id);Object.assign(l,corpo);return{ok:true,status:200,body:[structuredClone(l)]}}
    let r=linhas.slice();
    if(q.status?.startsWith('eq.'))r=r.filter(x=>x.status===q.status.slice(3));
    if(q.prazo_cunhado==='eq.false')r=r.filter(x=>x.prazo_cunhado===false);
    if(q.djen_id?.startsWith('in.('))r=r.filter(x=>q.djen_id.slice(4,-1).split(',').includes(x.djen_id));
    if(q.data_disponibilizacao?.startsWith('gte.'))r=r.filter(x=>x.data_disponibilizacao>=q.data_disponibilizacao.slice(4));
    const s=/desc/.test(q.order||'')?-1:1;r.sort((a,b)=>s*(a.data_disponibilizacao+a.djen_id).localeCompare(b.data_disponibilizacao+b.djen_id));
    r=r.slice(Number(q.offset||0),Number(q.offset||0)+Number(q.limit||1000));
    return{ok:true,status:200,body:structuredClone(r.map(x=>({...x,versao:x.prazo_sugestao?String(x.prazo_sugestao.suggestion_version):null,estado:x.prazo_sugestao?.status||null,sem_ia:x.prazo_sugestao?.sem_ia==null?null:String(x.prazo_sugestao.sem_ia)})))};
  };
  return{linhas,req};
}
const diaDe=i=>new Date(Date.UTC(2026,9,1)+Math.floor(i/6)*864e5).toISOString().slice(0,10);

test('fila de 559: a publicação de hoje ganha proposta na primeira rodada, e em poucas rodadas não sobra nenhuma',async()=>{
  const b=banco(Array.from({length:559},(_,i)=>linha(1000+i,diaDe(i)))),now=new Date('2027-01-05T12:00:00Z');
  const r=await DM.proporPendentes(b.req,{now,limite:200});
  assert.equal(r.total,559,'o número verdadeiro, não 100');assert.equal(r.sem_proposta,359);assert.equal(r.failures.length,0);
  const nova=b.linhas.at(-1).prazo_sugestao;assert.equal(nova.status,'proposta_calculada');assert.match(nova.due_at_proposto,/^\d{4}-\d{2}-\d{2}$/);assert.equal(nova.legal_truth,false);
  await DM.proporPendentes(b.req,{now,limite:200});const f=await DM.proporPendentes(b.req,{now,limite:200});
  assert.equal(f.sem_proposta,0);assert.ok(b.linhas.every(l=>l.prazo_sugestao?.suggestion_version===DS.SUGGESTION_VERSION));
});
test('a data gravada é a mesma que a tela calcula na hora; matéria penal continua sem data',async()=>{
  const b=banco([linha(1,'2026-12-10'),linha(2,'2026-12-10',{texto:'Ação penal. '+TEXTO})]);
  const naTela=(await T.comProposta(linha(1,'2026-12-10'))).prazo_sugestao;await DM.proporPendentes(b.req,{now:new Date('2026-12-10T15:00:00Z')});
  assert.equal(b.linhas[0].prazo_sugestao.due_at_proposto,naTela.due_at_proposto);assert.ok(naTela.due_at_proposto);
  assert.equal(b.linhas[1].prazo_sugestao.due_at_proposto,null);
});
test('proposta antiga gravada sem data é refeita; a feita sem IA passa pela IA quando ela volta, só nas recentes',async()=>{
  const velha={suggestion_version:5,status:'candidato_sem_ia',due_at_proposto:null,source_hash:DS.sourceHash(linha(1,'2026-11-25'))};
  const b=banco([linha(1,'2026-11-25',{prazo_sugestao:velha}),linha(2,'2026-12-10')]),now=new Date('2026-12-11T12:00:00Z');
  await DM.proporPendentes(b.req,{now});assert.ok(b.linhas[0].prazo_sugestao.due_at_proposto);assert.equal(b.linhas[0].prazo_sugestao.sem_ia,true);
  let n=0;const aiAnalyze=async()=>{n++;return{candidate_index:0,regime:'cpc',confidence:0.9}};
  await DM.proporPendentes(b.req,{now,aiAnalyze,iaDesde:'2026-12-01'});await DM.proporPendentes(b.req,{now,aiAnalyze,iaDesde:'2026-12-01'});
  assert.equal(n,1,'uma vez, e só a de dezembro');assert.equal(b.linhas[1].prazo_sugestao.sem_ia,undefined);
});
test('o tribunal mudou o texto: a proposta é refeita (a antiga travava a confirmação)',async()=>{
  const b=banco([linha(1,'2026-12-10')]),now=new Date('2026-12-10T15:00:00Z');await DM.proporPendentes(b.req,{now});
  b.linhas[0].texto=TEXTO.replace('15 (quinze)','5 (cinco)');await DM.proporPendentes(b.req,{now});
  assert.equal(b.linhas[0].prazo_sugestao.dias,5);assert.equal(b.linhas[0].prazo_sugestao.source_hash,DS.sourceHash(b.linhas[0]));
});

const lojas={read:async()=>({processes:[{id:'p1',nome:'Cliente Modelo x Banco'}]})};
const avisos=(linhas,canais,agora='2026-12-10T15:00:00Z')=>{const r=registros();const rel={t:new Date(agora)};return{r,rel,a:createDjenAlerts({sbReq:banco(linhas).req,records:r,processStore:lojas,canais,now:()=>rel.t})}};
test('aviso do dia traz o prazo estimado e manda conferir o portal do tribunal',async()=>{
  const saiu=[],{r,a}=avisos([linha(1,'2026-12-09')],{telegram:async t=>{saiu.push(t);return true}});r.m.set(KEY,{canais:{telegram:{ids:[]}}});
  await a.tick();assert.match(saiu[0],/Prazo estimado: 15 dias úteis, até \d{2}\/\d{2}\/2027/);assert.match(saiu[0],/portal do tribunal[^\n]*Tema 1180[^\n]*data mais cedo/);
});
test('segunda mensagem não entregue: só o que saiu é dado como avisado, e a rodada seguinte manda o resto',async()=>{
  const ls=Array.from({length:12},(_,i)=>linha(100+i,'2026-12-09')),saiu=[];let cair=true;
  const {r,a}=avisos(ls,{telegram:async t=>{if(cair&&saiu.length===1)return false;saiu.push(t);return true}});r.m.set(KEY,{canais:{telegram:{ids:[]}}});
  assert.equal((await a.tick()).ok,false);assert.equal(r.m.get(KEY).canais.telegram.ids.length,8);
  cair=false;assert.equal((await a.tick()).ok,true);assert.equal(new Set(r.m.get(KEY).canais.telegram.ids).size,12);
});
test('WhatsApp desligado: depois de três recusas descansa seis horas; ao voltar, não despeja o que o Telegram já entregou',async()=>{
  let tent=0,volta=false;const wa=[];const {r,rel,a}=avisos([linha(1,'2026-12-08'),linha(2,'2026-12-10')],{telegram:async()=>true,whatsapp:async t=>{tent++;if(volta)wa.push(t);return volta}},'2026-12-11T12:00:00Z');
  r.m.set(KEY,{canais:{telegram:{ids:['1','2'],avisado_em:'2026-12-11T10:00:00Z'},whatsapp:{ids:[],avisado_em:'2026-12-05T10:00:00Z'}}});
  for(let i=0;i<8;i++)await a.tick();assert.equal(tent,3);
  volta=true;rel.t=new Date('2026-12-11T19:00:00Z');await a.tick();
  assert.equal(wa.length,1);assert.match(wa[0],/1 intimação/);assert.deepEqual(r.m.get(KEY).canais.whatsapp.ids.sort(),['1','2']);
});
test('nenhum canal entregou: fica anotado para o aplicativo mostrar, e some quando volta',async()=>{
  let ok=false;const {r,a}=avisos([linha(1,'2026-12-09')],{telegram:async()=>ok});r.m.set(KEY,{canais:{telegram:{ids:[]}}});
  await a.tick();assert.ok(r.m.get(KEY).sem_entrega.desde);
  const l=await T.lerLeitura({sbReq:async()=>({ok:true,status:200,body:[{last_success_at:'2026-12-10T14:30:00Z'}]}),records:r,oab:{get:()=>[{oab:'100001',uf:'MG'}]}},{now:new Date('2026-12-10T15:00:00Z')});
  assert.ok(l.aviso_sem_entrega_desde);
  ok=true;await a.tick();assert.equal(r.m.get(KEY).sem_entrega,undefined);assert.deepEqual(r.m.get(KEY).canais.telegram.ids,['1']);
});

function vigia({entrega=true}={}){
  const r=registros(),saiu=[],e={agora:new Date('2026-12-10T09:00:00Z'),cursor:null,falhar:false,entrega};
  const v=createDjenVigia({records:r,processStore:lojas,oabs:()=>[{oab:'100001',uf:'MG'}],now:()=>e.agora,sbReq:async()=>({ok:true,status:200,body:e.cursor?[{last_success_at:e.cursor}]:[]}),
    syncDjen:async({now})=>{if(e.falhar)throw new Error('passagem recusou (401)');e.cursor=now.toISOString();return{ok:true}},notify:async t=>{if(!e.entrega)return false;saiu.push(t);return true}});
  return{r,saiu,e,passar:async h=>{e.agora=new Date(e.agora.getTime()+h*36e5);return v.tick()}};
}
test('leu às 6h e parou: avisa depois de três horas, uma vez, e avisa quando volta; nova parada no mesmo dia avisa de novo',async()=>{
  const c=vigia();await c.passar(0);c.e.falhar=true;
  await c.passar(0.5);await c.passar(0.5);assert.equal(c.saiu.length,0);
  for(let i=0;i<3;i++)await c.passar(0.5);assert.equal(c.saiu.length,1);assert.match(c.saiu[0],/está incompleta[\s\S]*401[\s\S]*às 06:00/);
  await c.passar(0.5);await c.passar(1);assert.equal(c.saiu.length,2);assert.match(c.saiu[1],/parei de conseguir ler o Diário[\s\S]*às 06:00[\s\S]*401/);
  c.e.falhar=false;await c.passar(0.5);assert.equal(c.saiu.length,3);assert.match(c.saiu[2],/voltei a ler/);
  c.e.falhar=true;await c.passar(3);assert.equal(c.saiu.length,4);
});
test('alarme que nenhum canal entregou volta a sair na rodada seguinte',async()=>{
  const c=vigia({entrega:false});c.e.falhar=true;await c.passar(2);await c.passar(0.5);assert.equal(c.saiu.length,0);
  c.e.entrega=true;await c.passar(0.5);assert.equal(c.saiu.length,1);await c.passar(0.5);assert.equal(c.saiu.length,1);
});

test('resumo da manhã diz quais datas chegam em até 5 dias sem ninguém confirmar, pela data mais cedo',()=>{
  const i=(id,p,ate,x={})=>({djen_id:String(id),processo:'Caso '+id,prazo_proposto:p,dias_ate_prazo_proposto:ate,...x});
  const r={total:4,orfas:0,urgentes:1,pendentes:[i(1,'2027-02-10',0),i(2,'2027-02-16',6,{prazo_seguro:'2027-02-12'}),i(3,'2027-03-10',28),i(4,'2027-02-01',-9)]};
  assert.deepEqual(T.vencendo(r).map(x=>x.djen_id),['1','2']);const t=T.linhaResumo(r);
  assert.match(t,/10\/02\/2027 \(HOJE\): nº 1 · Caso 1/);assert.match(t,/12\/02\/2027: nº 2/);assert.doesNotMatch(t,/Caso 3|Caso 4/);
});
