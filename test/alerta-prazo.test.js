'use strict';
// Prazo que o LEX não calcula (hora, ordem imediata, data marcada) tem de CHEGAR ao advogado:
// no aviso do Diário, na lista do que falta tratar e na ordem de urgência.
const test=require('node:test'),assert=require('node:assert/strict');
const S=require('../lib/deadline-suggestion'),T=require('../lib/djen-tratamento');
const {createDjenAlerts,KEY}=require('../lib/djen-alerts');

const NOW=new Date('2027-02-01T14:00:00Z');
const linha=(djen_id,texto,over={})=>({djen_id,status:'casada',processo_id:'p1',cnj:'50000011120268130704',tribunal:'TJMG',tipo:'Intimação',data_disponibilizacao:'2027-01-29',numero_oab:'123456',uf_oab:'MG',texto,...over});
const records=()=>{const m=new Map();return{m,async read(k){return m.has(k)?{value:m.get(k)}:null},async change(k,f){const v=await f(m.get(k)||null);if(v!==undefined)m.set(k,v);return v}}};
const processStore={async read(){return{processes:[{id:'p1',nome:'Cliente Exemplo'}]}}};

test('aviso do Diário diz na hora que há prazo em horas, e essa intimação vai na frente',async()=>{
  const r=records(),sent=[];r.m.set(KEY,{canais:{telegram:{ids:[]}}});
  const rows=[...Array.from({length:9},(_,i)=>linha('n'+i,'Juntada de documento aos autos.')),linha('h1','Diga a parte em 48 horas.')];
  await createDjenAlerts({sbReq:async()=>({ok:true,status:200,body:rows}),records:r,processStore,canais:{telegram:async t=>{sent.push(t);return true}},now:()=>NOW}).tick();
  const linhas=sent[0].split('\n');
  assert.match(linhas[1],/nº h1 /,'com 10 novas só 8 aparecem: a de horas não pode ficar no "e mais 2"');
  assert.match(linhas[2],/ATENÇÃO: Há prazo em HORAS/);
  assert.equal((sent[0].match(/ATENÇÃO/g)||[]).length,1,'sem alarme nas outras');
});
test('lista do que falta tratar: o aviso aparece, com a data lida, e a urgência respeita hora e data marcada',async()=>{
  const textos={h1:'Diga a parte em 48 horas.',d1:'Apresente a autora os documentos até o dia 03/02/2027.',d2:'Apresente a autora os documentos até o dia 26/02/2027.',s1:'Juntada de documento.'};
  const rows=[];
  for(const [id,t] of Object.entries(textos)){const l=linha(id,t);l.prazo_sugestao=await S.buildDeadlineSuggestion({communication:l});rows.push(l);}
  const r=await T.listarPendentes({sbReq:async()=>({ok:true,status:200,body:rows}),records:records(),processStore},{now:NOW});
  const item=id=>r.pendentes.find(i=>i.djen_id===id);
  assert.equal(item('h1').urgente,true);assert.equal(item('d1').urgente,true,'faltam 2 dias');
  assert.equal(item('d2').urgente,item('s1').urgente,'data distante não vira urgência sozinha');
  assert.equal(item('d2').data_marcada,'2027-02-26');assert.equal(item('s1').alerta_texto,null);
  const msg=T.mensagemPendentes(r);
  assert.match(msg,/nº h1[\s\S]*ATENÇÃO: Há prazo em HORAS/);assert.match(msg,/Data lida: 26\/02\/2027\./);
});
test('em dobro e sucessivo: a data proposta continua a mais cedo, com aviso para conferir',async()=>{
  const out=await S.buildDeadlineSuggestion({communication:linha('x','Manifeste-se o Município no prazo de 15 dias, em dobro.',{data_disponibilizacao:'2026-08-03'}),aiAnalyze:async()=>({candidate_index:0,regime:'cpc',confidence:1})});
  assert.equal(out.due_at_proposto,'2026-08-25');assert.deepEqual(out.alertas,['prazo_em_dobro']);assert.match(out.avisos[0],/mais cedo/);assert.equal(out.legal_truth,false);
});
test('data impossível não vira aviso, e texto enorme é lido sem travar',()=>{
  assert.deepEqual(S.alertasDePrazo('Apresente os documentos até 31/02/2027.'),[]);
  const t=Date.now();S.alertasDePrazo('Vistos. No prazo de lei, até 2 de março, pediu em dobro o valor. '.repeat(4000));assert.ok(Date.now()-t<5000);
});
