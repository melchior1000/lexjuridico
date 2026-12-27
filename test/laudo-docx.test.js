'use strict';
// Laudo e parecer em Word: capa azul ou verde, capítulos, tabelas e metadados. Tudo inventado.
const test=require('node:test'),assert=require('node:assert/strict'),JSZip=require('jszip');
const X=require('../lib/laudo-docx');
const abrir=async b=>{const z=await JSZip.loadAsync(b,{checkCRC32:true}),f=n=>z.file(n)?.async('string');return{doc:await f('word/document.xml'),pe:await f('word/footer1.xml'),alto:await f('word/header1.xml'),meta:await f('docProps/core.xml'),nomes:Object.keys(z.files)}};
const TEXTO='RESUMO EXECUTIVO\nA parcela de **R$ 10,00** não confere (D1).\nMEMORIAL DE CÁLCULO\n| Item | Valor |\n|---|---|\n| Parcela | 10,00 |\n| TOTAL | 10,00 |\n1. Primeira conta.\n2. Segunda conta.\nCONCLUSÃO\nVer a conta (1 + i)^-n e 2 * 3 * 4.';
const tarefa=(o={})=>({id:'ab12cd34ab12cd34',tipo:'pericia',status:'aguardando_revisao',resultado:TEXTO,processo_nome:'Perícia bancária · Pessoa Inventada',fontes:[{id:'D1',origem:'contrato.pdf'},{id:'D2',origem:'nao-citado.pdf'}],...o});
const pedido=(o={})=>({tipo:'pericia_bancaria',cliente:'Pessoa Inventada',instrucao:'Confira os juros',docs:[{lido:true,rotulo:'Contrato bancário',nome:'contrato.pdf'}],...o});

test('perícia sai em azul por padrão, com capa de folha inteira, ficha, capítulos, total e rodapé',async()=>{
  const r=X.daTarefa(tarefa(),{pedido:pedido(),escritorio:{nome:'Escritório Modelo'}}),d=await abrir(r.buffer);
  assert.equal(r.nome,'Laudo_Pericial_Contabil_Pessoa_Inventada.docx');
  assert.match(d.doc,/w:fill="0B2545"/);assert.doesNotMatch(d.doc,/0F3D2E/);assert.match(d.doc,/<w:pgMar w:top="0" w:right="0" w:bottom="0" w:left="0"/);assert.match(d.doc,/w:pgSz w:w="11906" w:h="16838"/);
  for(const t of ['Escritório Modelo','Laudo Pericial Contábil','Perícia em contrato bancário','Pessoa Inventada','Contrato bancário','Capítulo I<','Capítulo II<','Capítulo III<','§','contrato.pdf','Responsável técnico'])assert.ok(d.doc.includes(t),t);
  assert.doesNotMatch(d.doc,/Capítulo IV|nao-citado|\*\*|Edição Azul|Confira os juros/,'numerada não vira capítulo, e a ordem interna não vai ao laudo');
  assert.match(d.doc,/2 \* 3 \* 4/);assert.match(d.doc,/superscript"\/><\/w:rPr><w:t xml:space="preserve">-n</);
  assert.match(d.alto,/MINUTA PARA CONFERÊNCIA E ASSINATURA DO RESPONSÁVEL TÉCNICO/);assert.match(d.pe,/Laudo Pericial Contábil — Pessoa Inventada/);assert.match(d.pe,/ PAGE /);
  assert.doesNotMatch(d.meta,/creator|lastModifiedBy/i,'sem nome de quem redigiu nos metadados');
});
test('verde, título próprio e aprovado: muda a cor, sai a faixa de minuta',async()=>{
  const r=X.daTarefa(tarefa({status:'concluida',revisado_em:'2026-12-27T12:00:00Z'}),{pedido:pedido({capa:'verde',capa_titulo:'Parecer & Cálculo'})}),d=await abrir(r.buffer);
  assert.match(d.doc,/w:fill="0F3D2E"/);assert.match(d.doc,/C9A24B/);assert.doesNotMatch(d.doc,/0B2545/);assert.match(d.doc,/Parecer &amp; Cálculo/);assert.match(d.doc,/dezembro de 2026/);assert.doesNotMatch(d.doc,/Minuta,/);assert.equal(d.alto,undefined);assert.equal(r.nome,'Parecer_Calculo_Pessoa_Inventada.docx');
});
test('peça comum e "sem capa" seguem no formato forense; parecer pedido por escrito muda o título',async()=>{
  assert.equal(X.daTarefa(tarefa({tipo:'peticao'}),{}),null);assert.equal(X.daTarefa(tarefa(),{pedido:pedido({capa:'sem'})}),null);
  assert.equal(X.tituloDe('pericia',pedido({instrucao:'Faça um parecer sobre os juros'})),'Parecer Técnico');assert.equal(X.capaDe('tributaria',null),'azul');
  const w=await X.documentoDaTarefa(tarefa({tipo:'peticao'}),{simples:(t,x,k)=>Buffer.from(t+k)});assert.equal(String(w.buffer),'Perícia bancária · Pessoa InventadaMinuta para revisão');assert.match(w.nome,/^LEX_peticao_/);
});
test('títulos: Markdown, romanos, numerados e maiúsculas; lista e frase comum não viram capítulo',()=>{
  const k=t=>X.blocos(t).map(b=>b.k+':'+(b.t||b.linhas?.length)+(b.sub?'/'+b.sub:''));
  assert.deepEqual(k('# Laudo\n## Objeto\n*O que se pergunta*\nTexto.\n### Detalhe\nOutro.'),['titulo:Laudo','capitulo:Objeto/O que se pergunta','texto:Texto.','sub:Detalhe','texto:Outro.']);
  assert.deepEqual(k('# 1. Objeto\nTexto.\n# II - Método\n- item'),['capitulo:Objeto','texto:Texto.','capitulo:Método','item:item']);
  assert.deepEqual(k('LAUDO PERICIAL\nI. OBJETO\nTexto.\nCAPÍTULO II — MÉTODO:\n1. Um.\n2. Dois.\nTOTAL: R$ 10,00'),['titulo:LAUDO PERICIAL','capitulo:OBJETO','texto:Texto.','capitulo:MÉTODO','item:Um.','item:Dois.','texto:TOTAL: R$ 10,00']);
  assert.deepEqual(k('1. Objeto\n\nTexto.\n\n2. Conclusão\n\nFim.'),['capitulo:Objeto','texto:Texto.','capitulo:Conclusão','texto:Fim.']);
  assert.deepEqual(k('### 1. IDENTIFICAÇÃO\nA.\n### 2. QUESITOS\nB.\n## ASSINATURA').filter(x=>/^cap/.test(x)),['capitulo:IDENTIFICAÇÃO','capitulo:QUESITOS','capitulo:ASSINATURA']);
  assert.deepEqual(k('> A pergunta\n> A resposta\n```\na = b\n```'),['caixa:2','caixa:1']);
});
