'use strict';
// Julgado novo ligado ao processo: aviso ao advogado, sem mudar processo e sem palpite de efeito.
const test=require('node:test'),assert=require('node:assert/strict');
const V=require('../lib/vigia-julgados'),S=require('../lib/stj-dados-abertos'),N=require('../scripts/prova/notas'),Tools=require('../lib/lex-tools');
function cenario({processos,agora='2024-12-10T15:00:00Z',ia=null,foraDoAr=false}={}){
  const m=new Map(),avisos=[],lista=processos||[{id:'7',nome:'Família Exemplo x Banco',status:'ATIVO',descricao:'Penhora da pequena propriedade rural; tese de impenhorabilidade.'},{id:'8',nome:'Outro',status:'ATIVO',descricao:'Alimentos.'}];
  const records={read:async k=>m.has(k)?{value:m.get(k)}:null,list:async p=>[...m].filter(([k])=>k.startsWith(p)).map(([,v])=>v),change:async(k,f)=>{const v=await f(m.has(k)?structuredClone(m.get(k)):null);if(v!==undefined)m.set(k,v);return m.get(k)}};
  const v=V.criarVigia({records,processStore:{read:async()=>({processes:lista})},stj:N.stjDeAmostra(S,{foraDoAr}),avisar:async t=>{avisos.push(t);return true},ia,agora:()=>new Date(agora)});
  return{v,m,avisos,lista};
}
test('tema novo do STJ chega ao processo certo, uma vez só, com fonte e efeito a conferir',async()=>{
  const c=cenario(),antes=structuredClone(c.lista),r=await c.v.rodar();
  assert.equal(r.novos.length,1);const a=r.novos[0];
  assert.equal(a.processo_id,'7');assert.equal(a.efeito,'a_conferir');assert.equal(a.julgado.relator,'NANCY ANDRIGHI');assert.match(a.julgado.url,/^https:\/\/processo\.stj\.jus\.br\//);
  assert.match(c.avisos[0],/Tema 1\.234 do STJ, STJ, REsp 2080023\/MG, Corte Especial, Rel\. .*06\/11\/2024.*Efeito a conferir/s);
  assert.match(c.avisos[0],/Nada mudou nos processos/);
  assert.deepEqual(c.lista,antes,'o processo não muda');
  assert.equal((await c.v.rodar()).novos.length,0);assert.equal(c.avisos.length,1);
});
test('site do STJ fora do ar: não avisa nada, registra a falha e tenta tudo de novo depois',async()=>{
  const c=cenario({foraDoAr:true}),r=await c.v.rodar();
  assert.equal(r.ok,false);assert.ok(r.falhas.length);assert.equal(c.avisos.length,0);
  assert.deepEqual(c.m.get(V.ESTADO).temas,{});
});
test('efeito só vale com trecho literal da decisão e do processo',async()=>{
  const julgado={tese:'É ônus do executado provar que a pequena propriedade rural é explorada pela família.',ementa:''},processo={descricao:'Defendemos o executado, que sustenta caber ao banco provar a exploração.'};
  const com=r=>V.classificarEfeito({julgado,processo,ia:async()=>JSON.stringify(r)});
  assert.equal((await com({efeito:'ameaca',trecho_decisao:'ônus do executado provar que a pequena propriedade',trecho_processo:'sustenta caber ao banco provar',porque:'x'})).efeito,'ameaca');
  assert.equal((await com({efeito:'fortalece',trecho_decisao:'texto que a decisão não traz em lugar nenhum',trecho_processo:'sustenta caber ao banco provar'})).efeito,'a_conferir');
  assert.equal((await V.classificarEfeito({julgado,processo,ia:null})).efeito,'a_conferir');
});
test('decisão é do advogado; julgado informado à mão exige dados completos e página oficial',async()=>{
  const c=cenario(),[a]=(await c.v.rodar()).novos;
  await assert.rejects(c.v.decidir(a.id,'usar',{perfil:'secretaria'}),/advogado/);
  assert.equal((await c.v.decidir(a.id,'ameaca_a_tratar',{perfil:'advogado'})).status,'ameaca_a_tratar');
  assert.equal((await c.v.listar()).length,0);
  await assert.rejects(c.v.registrar({tribunal:'STF',numero:'1',ementa:'x',url:'https://www.jusbrasil.com.br/x'},{perfil:'admin'}),/relator, data do julgamento, página oficial/);
  const t=await Tools.executar('julgados',{acao:'registrar',julgado:{tribunal:'TJMG',classe:'Apelação',numero:'1.0000.99.999999-9/001',relator:'Fulano de Exemplo',data_julgamento:'2024-12-01',ementa:'Impenhorabilidade. Pequena propriedade rural.',url:'https://www5.tjmg.jus.br/x'}},{julgados:c.v},{profile:'advogado'});
  assert.equal(t.ok,true);assert.equal(t.ligado_a.length,1);
});
test('assunto escolhido pelo escritório também liga, e só com todos os termos juntos',async()=>{
  const c=cenario({processos:[{id:'9',nome:'X',descricao:'Posse de trator em comodato.'}]});
  await c.v.acompanharAssunto({nome:'Comodato de máquina',termos:['comodato','trator']},{perfil:'admin'});
  const j={tribunal:'TJSP',numero:'10',relator:'Fulano',data_julgamento:'2024-12-01',url:'https://esaj.tjsp.jus.br/x'};
  assert.equal((await c.v.registrar({...j,ementa:'Comodato de imóvel.'},{perfil:'admin'})).length,0);
  assert.equal((await c.v.registrar({...j,ementa:'Comodato de trator. Restituição.'},{perfil:'admin'})).length,1);
});
