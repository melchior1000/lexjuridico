'use strict';
// Citação conferida na base do próprio tribunal: confere, difere ou não consegui confirmar.
const test=require('node:test'),assert=require('node:assert/strict');
const S=require('../lib/stj-dados-abertos'),F=require('../lib/conferir-na-fonte'),N=require('../scripts/prova/notas');
const D=require('../lib/documentos-processo');

test('CSV do STJ: aspas, vírgula e quebra de linha dentro do campo; controvérsia não vira tema',()=>{
  assert.deepEqual(S.lerCsv('a,b\n"x, ""y""\nz",2\n'),[{a:'x, "y"\nz',b:'2'}]);
  const cab='sequencialPrecedente,tipoPrecedente,numeroPrecedente,teseFirmada\n';
  assert.deepEqual([...S.lerTemas(cab+'1,Controvérsia,24,x\n2,,25,y\n','').keys()],['25']);
  assert.throws(()=>S.lerTemas('outra,coisa\n1,2\n',''),e=>e.code==='FORMATO_MUDOU');
});
test('súmula: todo verbete é lido, com data de um dígito, sem número no parêntese ou sem parêntese',()=>{
  const m=S.lerSumulas('l\nSÚMULA 901\nVEJA MAIS\nTexto inventado (com parêntese) um. (PRIMEIRA SEÇÃO, julgado em 3/8/2023, DJe de 8/8/2023)\nl\nSÚMULA 902\nVEJA MAIS\nTexto inventado dois.\nl\nSÚMULA 903 (SÚMULA CANCELADA)\nVEJA MAIS\nTexto três. (SÚMULA 903, CORTE ESPECIAL, julgado em 01/02/2000, DJ 02/03/2000)');
  assert.deepEqual([...m.values()].map(x=>[x.numero,x.texto,x.orgao,x.data_julgamento,x.cancelada]),[['901','Texto inventado (com parêntese) um.','Primeira Seção','2023-08-03',false],['902','Texto inventado dois. l',null,null,false],['903','Texto três.','Corte Especial','2000-02-01',true]]);
});
test('só lê o site do STJ, por https, e recusa desvio',async()=>{
  for(const u of ['http://www.stj.jus.br/x','https://stj.jus.br.exemplo.com/x','file:///etc/passwd'])await assert.rejects(S.baixar(u,{fetchImpl:async()=>{throw new Error('não devia chamar')}}),e=>e.code==='ENDERECO_RECUSADO');
  await assert.rejects(S.baixar('https://www.stj.jus.br/x',{fetchImpl:async()=>({ok:true,url:'https://outro.com/',headers:{get:()=>null}})}),e=>e.code==='ENDERECO_RECUSADO');
});
test('relatório antes do protocolo: citação que difere aparece como atenção, com as duas versões',async()=>{
  const texto='PETIÇÃO no processo 5000001-51.2024.8.13.0704. Súmula 382 do STJ: "A estipulação de juros remuneratórios superiores a 12% ao ano, por si só, indica abusividade."';
  const fonte=await F.conferirNaFonte(texto,{stj:N.stjDeAmostra(S)});
  const c=D.conferirAntesDoProtocolo({peca:{nome:'p.docx',texto},processo:{numero:'5000001-51.2024.8.13.0704'},fonte}),i=c.itens.find(x=>x.item==='Citações na fonte do tribunal');
  assert.equal(i.situacao,'atencao');assert.match(i.detalhe,/DIFERE.*não.*Texto oficial/s);
  assert.ok(!c.itens.some(x=>x.item==='Fonte das citações'));
  // Sem consulta (desligada ou falhou por inteiro), o relatório segue dizendo que não consultou.
  assert.equal(D.conferirAntesDoProtocolo({peca:{texto},processo:{}}).itens.find(x=>x.item==='Fonte das citações').situacao,'nao_conferido');
});
test('peça enorme não trava a conferência',async()=>{
  const p='Nos termos do art. 422 do CC e da Súmula 297 do STJ, "trecho qualquer de contrato com várias palavras repetidas". ',t0=Date.now();
  const r=await F.conferirNaFonte(p.repeat(1200),{stj:N.stjDeAmostra(S)});
  assert.ok(r.total>=1);assert.ok(Date.now()-t0<8000,'levou '+(Date.now()-t0)+' ms');
});
test('minuta do próprio LEX: citação fora do material e diferente da fonte vai para o aviso',async()=>{
  const {TaskEngine}=require('../lib/task-engine'),m=new Map();
  const store={read:async k=>m.has(k)?{value:m.get(k)}:null,list:async()=>[...m.values()],change:async(k,f)=>{const v=await f(m.get(k)||null);if(v!==undefined)m.set(k,v);return m.get(k)}};
  const e=new TaskEngine({store,processes:async()=>[{id:'1',nome:'Caso inventado',descricao:'Fatos. Súmula 298 do STJ.'}],conferirFonte:t=>F.conferirNaFonte(t,{stj:N.stjDeAmostra(S)}),
    ai:async(_m,s)=>/conferência processual/.test(s)?'{"cabivel":true,"faltantes":[]}':'Peça. Súmula 298 do STJ. (STJ, Corte Especial, REsp 2.080.023/MG, Rel. Min. Moura Ribeiro, julgado em 06/11/2024). REsp 9.444.444/SP.'});
  const r=await e.run((await e.submit({tipo:'peticao',instrucao:'Redija',processo_id:'1'})).id);
  assert.equal(r.status,'aguardando_revisao');
  assert.match(r.pendencia,/NÃO BATE COM O TRIBUNAL: REsp 2080023\/MG \(relator\)/);
  assert.match(r.pendencia,/CONFIRA NA FONTE antes de usar: REsp 9444444\/SP/);
  assert.doesNotMatch(r.pendencia,/Súmula 298/);
});
