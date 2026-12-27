'use strict';
// Vários documentos para um setor pela conversa: juntar, "enviou todos?", varredura e só então começar. Tudo inventado.
const test=require('node:test'),assert=require('node:assert/strict');
const {escritorio}=require('./apoio/telegram-de-mentira'),P=require('../lib/pasta-conversa'),V=require('../lib/varredura');
const CONTRATO=`CÉDULA DE CRÉDITO BANCÁRIO Nº 000123
Emitente: Pessoa Inventada do Teste. Credor: Banco Exemplo S.A. Data de emissão: 10/03/2024
Valor total financiado: R$ 50.000,00  Número de parcelas: 48  Valor da parcela: R$ 1.850,00
Taxa de juros: 2,10% ao mês e 28,32% ao ano. Custo Efetivo Total (CET): 2,65% a.m. / 36,87% a.a.`;
const EXTRATO='EXTRATO BANCÁRIO da conta de Pessoa Inventada do Teste. Saldo anterior 100,00. Lançamentos do mês e débito da parcela.';
const PARCELAMENTO='DEMONSTRATIVO DE CONSOLIDAÇÃO DO PARCELAMENTO\nNúmero da negociação: 1234567\nPrincipal R$ 100.000,00  Multa R$ 20.000,00  Juros R$ 35.500,00  Encargo legal R$ 31.100,00\nValor total consolidado: R$ 186.600,00  Quantidade de parcelas: 60  Valor da parcela básica: R$ 3.110,00';
const pedidoDe=async e=>{const l=(await e.pedidos.listar()).pedidos;return l.length?e.pedidos.ver(l[0].id):null};
const semCredito=async f=>{const a=process.env.LEX_AI_NO_CREDIT;try{process.env.LEX_AI_NO_CREDIT='1';return await f()}finally{if(a===undefined)delete process.env.LEX_AI_NO_CREDIT;else process.env.LEX_AI_NO_CREDIT=a}};

test('a fala diz o setor, o cliente e o fim; o que não é da pasta segue o caminho de sempre',()=>{
  for(const [f,t] of [['esses arquivos são para a perícia analisar','pericia'],['vou mandar os contratos para o tributário','tributaria'],['manda isso para a perícia','pericia'],['tudo isso é para a perícia bancária da Maria Inventada','pericia_bancaria'],['abre uma pasta de perícia','pericia'],['vou te mandar uns documentos',null]])assert.equal(P.setorDaFala(f)?.tipo,t,f);
  assert.equal(P.setorDaFala('esses arquivos são para a perícia do João Inventado').resto,'João Inventado');
  for(const f of ['faz a perícia do contrato do João','manda os documentos da Maria para iniciais','vou mandar os documentos da Maria','abre uma pasta para Maria Inventada','esses arquivos são para a perícia?'])assert.equal(P.setorDaFala(f),null,f);
  assert.equal(P.setorDaLegenda('contrato do João para a perícia').tipo,'pericia');for(const f of ['RG da Maria','petição inicial do João','faz a perícia desse contrato','recurso do banco'])assert.equal(P.setorDaLegenda(f),null,f);
  for(const f of ['terminei de enviar','Terminei, pode começar','já enviei todos os documentos','é só isso','pronto','pode começar'])assert.ok(P.terminei(f),f);for(const f of ['acabei o recurso do João','faz uma perícia','terminei a audiência'])assert.ok(!P.terminei(f),f);
});
test('perícia pelo Telegram, sem crédito: diz o setor, manda, o LEX pergunta, confere, faz as contas e deixa na fila',async()=>{
  const e=escritorio({credito:false});
  await semCredito(async()=>{
    await e.escreve('vou mandar os contratos para a perícia');assert.match(e.ultima().texto,/Pode mandar os arquivos.*terminei de enviar/s);
    const n=e.mensagens.length;await e.documento('contrato.pdf',CONTRATO);await e.documento('extrato.pdf',EXTRATO);assert.equal(e.mensagens.length,n,'não pergunta a cada arquivo');
    await e.mesa.pasta.enviouTodos(e.ctx);let m=e.ultima();assert.match(m.texto,/^2 documentos para a perícia bancária\. Enviou todos\?/);assert.match(m.texto,/contrato\.pdf: Contrato bancário, 1 página/);assert.match(m.texto,/Ajuda, se tiver: planilha de evolução/i);
    assert.equal((await e.pedidos.listar()).pedidos[0].status,'rascunho','nada começa sem o "terminei"');
    await e.escreve('quero saber se os juros cobrados são os do contrato');assert.match(e.ultima().texto,/^Anotei o que você quer\. Enviou todos/);
    await e.escreve('terminei de enviar');
    const v=await pedidoDe(e);assert.equal(v.pedido.tipo,'pericia_bancaria');assert.match(v.pedido.instrucao,/juros cobrados são os do contrato/);assert.equal(v.tarefa.status,'aguardando_ia');
    const dito=e.mensagens.map(x=>x.texto).join('\n');assert.match(dito,/Conferi os 2 documentos e guardei o pedido\. A IA está sem crédito, então a perícia bancária fica na fila e começa sozinha/);assert.match(dito,/Pela taxa escrita, a parcela seria R\$ 1\.663,44/);
    assert.match(e.enviados[0].nome,/Levantamento.*\.docx$/);assert.equal(e.chamadasIA,0);assert.equal(e.mensagens.filter(x=>/está na fila|Parei/.test(x.texto)).length,0,'não avisa duas vezes');
    assert.equal((await e.casos()).some(p=>(p.entrada_processual||[]).some(x=>x.nome==='contrato.pdf')),false,'nenhuma ficha mexida');
  });
  e.credito=true;const [t]=await e.engine.recoverStale();assert.ok(t,'volta sozinho');
});
test('mandou antes de dizer: o LEX pergunta o caso, a pessoa diz o setor e tudo entra na mesma pasta',async()=>{
  const e=escritorio({credito:false});
  await semCredito(async()=>{
    await e.documento('contrato.pdf',CONTRATO);assert.ok(e.ultima().pergunta.opcoes.some(o=>o.r==='É para um setor analisar'));await e.documento('extrato.pdf',EXTRATO);
    await e.escreve('esses arquivos são para a perícia');assert.match(e.ultima().texto,/^2 documentos para a perícia bancária/);assert.equal((await e.mesa.perguntas.abertas('telegram:7001')).length,1,'as perguntas de caso saem');
    await e.toca('Terminei');assert.equal((await pedidoDe(e)).tarefa.status,'aguardando_ia');
  });
});
test('falta documento essencial: avisa antes, e "não tenho" segue; tributário pela legenda',async()=>{
  const e=escritorio({credito:false});
  await semCredito(async()=>{
    await e.documento('extrato-do-parcelamento.pdf',PARCELAMENTO,{legenda:'para o tributário'});await e.escreve('terminei');
    assert.match(e.ultima().texto,/Antes de começar, falta certidões de dívida ativa/);assert.equal((await pedidoDe(e)).tarefa,null);
    await e.toca('Não tenho');const v=await pedidoDe(e);assert.equal(v.tarefa.agente,'Tributário');assert.deepEqual(v.pedido.dispensados,['divida']);assert.match(v.pedido.instrucao,/débito e o parcelamento/,'sem ordem escrita, vale a do setor');
  });
});
test('foto espera a IA, processo da carteira aparece e a pessoa liga num toque; mudar de setor e cancelar',async()=>{
  const e=escritorio({credito:false}),caso=(await e.casos()).find(p=>/\d{7}-\d{2}/.test(p.numero||''));
  await semCredito(async()=>{
    await e.escreve('esses documentos são para o jurídico');await e.foto('imagem qualquer');await e.documento('decisao.pdf','DECISÃO. Processo '+caso.numero+'. Intime-se a parte para se manifestar no prazo de 15 dias.');
    await e.mesa.pasta.enviouTodos(e.ctx);assert.match(e.ultima().texto,/é imagem, e a leitura espera a IA/);assert.match(e.ultima().texto,/fala em prazo de 15 dias, que não contei/);
    await e.toca('É deste processo');assert.equal((await pedidoDe(e)).pedido.processo_id,String(caso.id));
    await e.toca('Mudar o setor');await e.toca('Petição');assert.match(e.ultima().texto,/para a petição ou recurso/);
    await e.toca('Cancelar');assert.match(e.ultima().texto,/Cancelei/);assert.equal((await e.pedidos.listar()).pedidos.length,0);
    await e.escreve('terminei de enviar');assert.match(e.ultima().texto,/Não há documentos esperando/);
  });
});
test('com crédito: começa, entrega o laudo na conversa com a capa e espera a revisão; secretaria não manda',async()=>{
  const LAUDO='RESUMO EXECUTIVO\nParecer sobre o contrato (D1).\nOBJETO E QUESITOS\nConferir a parcela.\nDOCUMENTOS ANALISADOS\nD1, contrato.\nMETODOLOGIA\nTabela Price.\nANÁLISE TÉCNICA\nA taxa consta do contrato (D1) e do levantamento (C9).\nMEMORIAL DE CÁLCULO\nFontes: documentos D1 e C9. Critérios: taxa do contrato. Metodologia: fórmula Price, ordem das operações no levantamento. Provas de consistência: conferência do saldo final.\nRESPOSTAS AOS QUESITOS\nQuesito 1: respondido.\nCONCLUSÃO\nVer o levantamento.\nANEXOS\nContrato.';
  const e=escritorio({ia:(m,s)=>/conferência processual obrigatória/.test(s)?'{"cabivel":true,"motivos":"","faltantes":[]}':LAUDO}),sec={...e.ctx,perfil:'secretaria'};
  await e.documento('contrato.pdf',CONTRATO,{legenda:'para a perícia bancária'});
  await e.mesa.mensagem(sec,'terminei de enviar');await e.mesa.ocioso();assert.match(e.ultima().texto,/Quem manda começar é o advogado/);assert.equal((await pedidoDe(e)).tarefa,null);
  await e.escreve('terminei de enviar');await e.mesa.ocioso();const v=await pedidoDe(e);assert.equal(v.tarefa.status,'aguardando_revisao',v.tarefa.pendencia);
  assert.ok(e.enviados.some(x=>/^Laudo.*\.docx$/i.test(x.nome)),e.enviados.map(x=>x.nome).join());assert.match(e.ultima().texto,/pronta para sua revisão/);
});
test('reiniciou antes de perguntar: a pasta continua e a pergunta sai',async()=>{
  const e=escritorio({credito:false});
  await semCredito(async()=>{await e.escreve('vou mandar documentos para a perícia');await e.documento('contrato.pdf',CONTRATO);e.reiniciar();await e.mesa.retomar({partida:true});assert.match(e.ultima().texto,/Enviou todos\?/);await e.escreve('sim');assert.equal((await pedidoDe(e)).tarefa.status,'aguardando_ia')});
});
test('varredura: folha faltando, nome que não aparece e outro processo',()=>{
  assert.deepEqual(V.paginasQueFaltam('Página 1 de 5 ... Página 2 de 5 ... Página 3 de 5',3),{ate:3,total:5});assert.equal(V.paginasQueFaltam('Página 1 de 2 Página 2 de 2',2),null);assert.equal(V.paginasQueFaltam('parcela 3 de 48',1),null);
  const v=V.varrer({pedido:{cliente:'Joana Inventada',docs:[{sha:'a',nome:'c.pdf',lido:true,rotulo:'contrato',atende:['contrato']},{sha:'b',nome:'d.pdf',lido:true,rotulo:'contrato',atende:['contrato']}]},textos:new Map([['a','Contrato de Pedro Exemplo'],['b','outro']])});
  assert.match(v.avisos.join(' '),/Joana Inventada não aparece/);assert.match(v.avisos.join(' '),/São 2 contratos/);
});
