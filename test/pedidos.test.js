'use strict';
// Pedido com documentos: juntar, mandar, esperar a IA, voltar sozinho e entregar para revisão. Tudo inventado.
const test=require('node:test'),assert=require('node:assert/strict');
const {memoria}=require('./apoio-memoria'),{TaskEngine}=require('../lib/task-engine'),{criarPedidos}=require('../lib/pedidos'),R=require('../lib/office-routes'),L=require('../lib/levantamento');
const CONTRATO=`CÉDULA DE CRÉDITO BANCÁRIO Nº 000123
Emitente: Pessoa Inventada. Credor: Banco Exemplo S.A. Data de emissão: 10/03/2024
Valor total financiado: R$ 50.000,00  Número de parcelas: 48  Valor da parcela: R$ 1.850,00
Taxa de juros: 2,10% ao mês e 28,32% ao ano. Custo Efetivo Total (CET): 2,65% a.m. / 36,87% a.a.
Tarifa de cadastro R$ 850,00. Em caso de atraso, juros de mora de 1,00% ao mês e multa de 2,00%.`;
const PARCELAMENTO=`DEMONSTRATIVO DE CONSOLIDAÇÃO DO PARCELAMENTO
Número da negociação: 1234567  Data de adesão: 05/02/2023
Principal R$ 100.000,00  Multa R$ 20.000,00  Juros R$ 35.500,00  Encargo legal R$ 31.100,00
Valor total consolidado: R$ 186.600,00  Quantidade de parcelas: 60  Valor da parcela básica: R$ 3.110,00  Parcelas pagas: 14`;
const CDA='CERTIDÃO DE DÍVIDA ATIVA. Número da inscrição: 60 6 23 012345-67. Processo administrativo 10650.123456/2022-11. Data da inscrição: 12/05/2023.';
const LAUDO='RESUMO EXECUTIVO\nParecer sobre o contrato (D1).\nOBJETO E QUESITOS\nConferir a parcela.\nDOCUMENTOS ANALISADOS\nD1, contrato.\nMETODOLOGIA\nTabela Price.\nANÁLISE TÉCNICA\nA taxa consta do contrato (D1) e do levantamento (C9).\nMEMORIAL DE CÁLCULO\nFontes: documentos D1 e C9. Critérios: taxa do contrato. Metodologia: fórmula Price, ordem das operações no levantamento. Provas de consistência: conferência do saldo final.\nRESPOSTAS AOS QUESITOS\nQuesito 1: respondido.\nCONCLUSÃO\nVer o levantamento.\nANEXOS\nContrato.';
const b64=t=>Buffer.from(t).toString('base64');
function monta({processos=[],ligada=false,ai,transcrever}={}){
  const e={ligada,chamadas:[]},records=memoria(),ps=structuredClone(processos);let P;
  const processStore={read:async()=>({processes:structuredClone(ps)}),mutate:async f=>{e.mudou=true;return{value:f(ps),processes:ps}}};
  const engine=new TaskEngine({store:records,processes:async()=>structuredClone(ps),pedidos:(id,o)=>P.paraTarefa(id,o),available:()=>true,
    ai:async(m,s)=>{e.chamadas.push({texto:m[0].content,sistema:s});if(!e.ligada)throw new Error('Your credit balance is too low to access the API');return ai?ai(m,s,e):/conferência processual obrigatória/.test(s)?'{"cabivel":true,"motivos":"","faltantes":[]}':LAUDO}});
  P=criarPedidos({records,processos:async()=>structuredClone(ps),engine:()=>engine,iaLigada:()=>e.ligada,transcrever:transcrever||(async()=>({texto:CONTRATO,cortado:false}))});
  const deps={records,engine,processStore,pedidos:P,headers:{},aiAvailable:()=>true,docx:(t,x)=>Buffer.from(t+x)};
  const rota=async(metodo,url,corpo,perfil='admin')=>{let cod,txt='';await R.officeRoutes({method:metodo,url},{writeHead:c=>{cod=c},end:t=>{txt=String(t||'')}},{...deps,authenticate:()=>perfil,body:async()=>corpo});let j=null;try{j=JSON.parse(txt)}catch{}return{cod,j,txt}};
  const ate=async(id,st)=>{for(let i=0;i<200;i++){const v=await P.ver(id);if(v.tarefa&&[].concat(st).includes(v.tarefa.status))return v;await new Promise(r=>setTimeout(r,5))}throw new Error('não chegou em '+st+': '+JSON.stringify((await P.ver(id)).tarefa))};
  return{e,records,ps,P,engine,deps,rota,ate,posta:(b,perfil)=>rota('POST','/api/escritorio/pedidos',b,perfil)};
}
const semCredito=async(f)=>{const a=process.env.LEX_AI_NO_CREDIT;try{process.env.LEX_AI_NO_CREDIT='1';return await f()}finally{if(a===undefined)delete process.env.LEX_AI_NO_CREDIT;else process.env.LEX_AI_NO_CREDIT=a}};
const juntar=(m,id,nome,texto)=>m.posta({acao:'anexar',id,nome,mimeType:'text/plain',base64:b64(texto)});

test('perícia bancária sem processo e sem crédito: o levantamento sai, o pedido espera e começa sozinho quando a IA volta',async()=>{
  const m=monta();
  const id=await semCredito(async()=>{
    const id=(await m.posta({acao:'criar',tipo:'pericia_bancaria',cliente:'Pessoa Inventada'})).j.pedido.id;
    await Promise.all([juntar(m,id,'contrato.txt',CONTRATO),juntar(m,id,'extrato.txt','EXTRATO BANCÁRIO da conta. Saldo anterior 100,00. Lançamentos do mês e débitos da parcela.')]);
    const v=(await m.posta({acao:'mandar',id,instrucao:'Confira se a parcela é a do contrato'})).j;assert.equal(v.pedido.docs.length,2);
    const contas=v.levantamento.documentos.find(d=>d.nome==='contrato.txt').contas,c=t=>contas.find(x=>x.titulo===t);
    assert.match(c('Parcela pela taxa do contrato').resultado,/seria R\$ 1\.663,44.*cobra R\$ 1\.850,00/s);assert.match(c('Taxa que a parcela embute').resultado,/2,6415% ao mês/);assert.ok(contas.every(x=>x.memorial.fontes.length&&x.memorial.criterios&&x.memorial.metodologia&&x.memorial.consistencia));
    const w=await m.ate(id,'aguardando_ia');assert.match(w.tarefa.pendencia,/sem crédito.*começa sozinho/);assert.equal(m.e.chamadas.length,0,'não gasta nem tenta a IA');return id});
  await semCredito(()=>R.recoverAndRunTasks(m.deps));assert.equal((await m.P.ver(id)).tarefa.status,'aguardando_ia');
  m.e.ligada=true;await R.recoverAndRunTasks(m.deps);const f=await m.P.ver(id);assert.equal(f.tarefa.status,'aguardando_revisao',f.tarefa.pendencia);
  assert.match(m.e.chamadas[0].sistema,/ainda não tem processo judicial/);assert.match(m.e.chamadas[1].texto,/LEVANTAMENTO DO LEX/);assert.match(m.e.chamadas[1].texto,/Confira se a parcela é a do contrato/);
  const w=await m.rota('GET','/api/tarefas/documento?id='+f.tarefa.id);assert.equal(w.cod,200);
  const ok=await m.rota('POST','/api/tarefas/revisar',{id:f.tarefa.id,sha256:f.tarefa.sha256});assert.equal(ok.cod,200,ok.txt);assert.equal((await m.P.listar()).pedidos[0].status,'concluida');assert.equal(m.e.mudou,undefined,'nenhuma ficha mexida');
});
test('o crédito acaba no meio: o pedido volta para a fila, não vira falha',async()=>{
  const m=monta();const id=(await m.posta({acao:'criar',tipo:'pericia_bancaria',instrucao:'Confira os juros'})).j.pedido.id;await juntar(m,id,'contrato.txt',CONTRATO);await m.posta({acao:'mandar',id});
  const v=await m.ate(id,['aguardando_ia','falhou']);assert.equal(v.tarefa.status,'aguardando_ia');
});
test('análise tributária: sem os documentos essenciais não manda; "não tenho" libera e a IA fica sabendo',async()=>{
  const m=monta({ligada:true,ai:(x,s)=>/conferência processual/.test(s)?'{"cabivel":true,"faltantes":[]}':'ANÁLISE. '+'Texto inventado com base em D1 e C9. '.repeat(20)});
  const id=(await m.posta({acao:'criar',tipo:'tributaria',instrucao:'Veja se foi calculado certo'})).j.pedido.id;let v=(await juntar(m,id,'extrato-parcelamento.txt',PARCELAMENTO)).j;
  assert.match(v.levantamento.documentos[0].contas[0].resultado,/fecham com o consolidado/);assert.equal(v.levantamento.lista.find(d=>d.id==='parcelamento').tem,true);
  v=(await m.posta({acao:'mandar',id})).j;assert.equal(v.falta_documento,true);assert.deepEqual(v.levantamento.travam.map(d=>d.id),['divida']);assert.equal(v.tarefa,null);
  const outro=(await m.posta({acao:'salvar',id,dispensados:['divida']})).j;assert.equal(outro.levantamento.travam.length,0);await m.posta({acao:'mandar',id});const f=await m.ate(id,'aguardando_revisao');
  assert.equal(f.tarefa.agente,'Tributário');assert.match(m.e.chamadas[0].sistema,/informou que não tem: Certidões de dívida ativa/);assert.match(m.e.chamadas[1].sistema,/ANALISE TRIBUTARIA/);
  const rep=await m.posta({acao:'mandar',id});assert.equal(rep.j.ja_mandado,true);assert.equal((await m.engine.list()).length,1,'mandar duas vezes não duplica');
});
test('com a certidão junto, o trabalho segue; número de inscrição e processo administrativo aparecem',async()=>{
  const m=monta();const id=(await m.posta({acao:'criar',tipo:'tributaria',instrucao:'Analise'})).j.pedido.id;await juntar(m,id,'a.txt',PARCELAMENTO);const v=(await juntar(m,id,'cda.txt',CDA)).j;
  assert.equal(v.levantamento.travam.length,0);const a=v.levantamento.documentos[1].achados.map(x=>x.valor).join('|');assert.match(a,/60 6 23 012345-67/);assert.match(a,/10650\.123456\/2022-11/);
});
test('a IA pede um dado: a pessoa responde, junta documento ou manda seguir com o que há',async()=>{
  let pede=true;const m=monta({ligada:true,ai:(x,s)=>/conferência processual/.test(s)?JSON.stringify(pede?{cabivel:false,motivos:'Falta a data do último pagamento.',faltantes:['Data do último pagamento']}:{cabivel:true,faltantes:[]}):'Análise inventada. '.repeat(30)});
  const id=(await m.posta({acao:'criar',tipo:'outro',instrucao:'Analise estes documentos'})).j.pedido.id;await juntar(m,id,'a.txt','Documento inventado com texto suficiente para o teste do pedido.');await m.posta({acao:'mandar',id});
  let v=await m.ate(id,'aguardando_dados');assert.deepEqual(v.tarefa.faltantes,['Data do último pagamento']);
  await juntar(m,id,'b.txt','Segundo documento inventado, com outro texto para o teste.');await m.posta({acao:'continuar',id,complemento:'Foi em 10/10/2025'});v=await m.ate(id,'aguardando_dados');assert.match(m.e.chamadas.at(-1).texto,/Foi em 10\/10\/2025/);assert.match(m.e.chamadas.at(-1).texto,/Segundo documento/);
  await m.posta({acao:'continuar',id,seguir:true});v=await m.ate(id,'aguardando_revisao');assert.equal(v.pedido.seguir,true);
  const d=await m.rota('POST','/api/tarefas/devolver',{id:v.tarefa.id,motivo:'Trocar a ordem'});assert.equal(d.cod,202,d.txt);await m.ate(id,'aguardando_revisao');assert.match(m.e.chamadas.at(-1).texto,/CORREÇÃO SOLICITADA NA REVISÃO: Trocar a ordem/);
});
test('imagem espera a IA; lida, só entra em cálculo depois que a pessoa confere os números',async()=>{
  const m=monta(),id=(await m.posta({acao:'criar',tipo:'pericia_bancaria',instrucao:'Confira a parcela'})).j.pedido.id;
  let v=(await m.posta({acao:'anexar',id,nome:'foto.jpg',mimeType:'image/jpeg',base64:b64('imagem inventada')})).j;assert.equal(v.pedido.docs[0].espera_ia,true);assert.equal(v.levantamento.travam[0].id,'contrato');
  await m.posta({acao:'salvar',id,dispensados:['contrato']});await m.posta({acao:'mandar',id});await m.ate(id,'aguardando_ia');
  m.e.ligada=true;await R.recoverAndRunTasks(m.deps);v=await m.P.ver(id);assert.equal(v.tarefa.status,'aguardando_documento_nitido');assert.match(v.tarefa.pendencia,/Li de imagem: foto\.jpg/);assert.equal(v.pedido.docs[0].lido,true);assert.ok(v.levantamento.contas>0);
  assert.equal([...m.records.mapa].find(([k])=>k.startsWith('lex_original:'))[1].base64,null,'a imagem sai depois de lida');
  await m.posta({acao:'conferi',id,sha:v.pedido.docs[0].sha});await m.posta({acao:'continuar',id});v=await m.ate(id,['aguardando_revisao','aguardando_documento_nitido']);assert.equal(v.tarefa.status,'aguardando_revisao',v.tarefa.pendencia);
});
test('com processo: os documentos entram na pasta dele, o material do caso vai junto e o setor não muda',async()=>{
  const p={id:'p1',nome:'Caso Modelo',cliente:'Cliente Modelo',numero:'5001234-56.2026.8.13.0704',status:'ATIVO',office_stage:'cadastro',setor:'judicial',andamentos:[{data:'2026-12-01',txt:'Decisão inventada publicada.',origem:'djen'}]};
  const m=monta({processos:[p],ligada:true,ai:(x,s)=>/conferência processual/.test(s)?'{"cabivel":true,"faltantes":[]}':'Análise inventada. '.repeat(30)});
  const id=(await m.posta({acao:'criar',tipo:'outro',instrucao:'Compare com o processo',processo_id:'p1'})).j.pedido.id;await juntar(m,id,'a.txt','Documento inventado com texto suficiente para o teste do pedido.');await m.posta({acao:'mandar',id});const v=await m.ate(id,'aguardando_revisao');
  assert.equal((await m.engine.get(v.tarefa.id)).processo_id,'p1');assert.match(m.e.chamadas[1].texto,/Decisão inventada publicada/);assert.equal((await require('../lib/documentos-processo').listar(m.records,'p1')).length,1);
  assert.equal(m.ps[0].office_stage,'cadastro');assert.equal((m.e.chamadas[1].texto.match(/Documento inventado com texto suficiente/g)||[]).length,1,'o mesmo documento não vai duas vezes');
});
test('rascunho: tirar, repetir, trocar o trabalho e descartar',async()=>{
  const m=monta(),id=(await m.posta({acao:'criar',tipo:'pericia_bancaria'})).j.pedido.id;let v=(await juntar(m,id,'a.txt',PARCELAMENTO)).j;assert.equal((await juntar(m,id,'copia.txt',PARCELAMENTO)).j.repetido,'copia.txt');
  assert.equal(v.levantamento.lista.find(d=>d.id==='contrato').tem,false);v=(await m.posta({acao:'salvar',id,tipo:'tributaria'})).j;assert.equal(v.levantamento.lista.find(d=>d.id==='parcelamento').tem,true,'relê para o novo trabalho');
  v=(await m.posta({acao:'retirar',id,sha:v.pedido.docs[0].sha})).j;assert.equal(v.pedido.docs.length,0);assert.equal([...m.records.mapa].find(([k])=>k.startsWith('lex_documento:'))[1].texto,'');
  assert.equal((await m.posta({acao:'mandar',id,instrucao:'Analise'})).cod,422);assert.equal((await m.posta({acao:'apagar',id})).j.apagado,true);assert.equal((await m.posta({acao:'salvar',id})).cod,404);assert.equal((await m.P.listar()).pedidos.length,0);
});
test('o que não entra é dito na hora, e quem manda é o advogado',async()=>{
  const m=monta(),id=(await m.posta({acao:'criar'},'secretaria')).j.pedido.id,an=(nome,t='x')=>m.posta({acao:'anexar',id,nome,base64:b64(t)});
  assert.match((await an('a.zip')).j.error,/compactado/);assert.match((await an('a.doc')).j.error,/\.docx/);assert.match((await m.posta({acao:'anexar',id,nome:'v.pdf',base64:''})).j.error,/vazio/);
  const grande=await m.posta({acao:'anexar',id,nome:'g.txt',base64:Buffer.alloc(18*1024*1024+1).toString('base64')});assert.equal(grande.cod,413);
  assert.equal((await m.posta({acao:'mandar',id},'secretaria')).cod,403);assert.equal((await m.posta({acao:'criar'},'cliente')).cod,403);assert.equal((await m.posta({acao:'voar',id})).cod,400);assert.equal((await m.rota('GET','/api/escritorio/pedidos?id=nada')).cod,400);
  await m.rota('POST','/api/tarefas',{tipo:'analise',instrucao:'Analise',pedido_id:id});assert.ok((await m.engine.list()).every(t=>!t.pedido_id),'pedido só nasce na tela dele');
});
test('levantamento: valor repetido com números diferentes não vira conta, e juros de mora não é taxa do contrato',()=>{
  const d=L.lerDocumento({texto:CONTRATO+'\nValor da parcela: R$ 1.900,00',tipo:'pericia_bancaria'}),m=L.montar({tipo:'pericia_bancaria',docs:[{nome:'c',lido:true,...d}]});
  assert.deepEqual(d.dados.juros_mes.map(x=>x.v),[2.1]);assert.ok(!m.documentos[0].contas.some(c=>/parcela/i.test(c.titulo)));assert.match(m.documentos[0].avisos.join(' '),/mais de um valor para valor da parcela \(R\$ 1\.850,00, R\$ 1\.900,00\)/);
  assert.ok(Math.abs(L.taxaImplicita(1000,L.price(1000,.03,24),24)-.03)<1e-9);assert.equal(L.taxaImplicita(1000,10,24),null);
  assert.equal(L.plano('ÇÃO É').length,'ÇÃO É'.length);
});
test('muitos documentos: cada um tem a sua parte do espaço e o corte é avisado',()=>{
  const {fontes}=require('../lib/pedidos'),docs=[{nome:'curto',texto:'a'.repeat(1000)},...Array.from({length:4},(_,i)=>({nome:'g'+i,texto:'b'.repeat(200000)}))],f=fontes({documentos:docs,levantamento_texto:'x'});
  assert.deepEqual(f.map(x=>x.id),['D1','D2','D3','D4','D5','C9']);assert.equal(f[0].cortado,false);assert.ok(f.slice(1,5).every(x=>x.cortado&&x.texto.length>50000));assert.ok(f.reduce((n,x)=>n+x.texto.length,0)<=240001);
});
test('capa: escolhida no pedido ou depois de pronto; o levantamento sai em Word sem IA',async()=>{
  const JSZip=require('jszip'),xml=async b=>(await JSZip.loadAsync(b)).file('word/document.xml').async('string');
  const m=monta({ligada:true}),bruta=async url=>{let cab,b;await R.officeRoutes({method:'GET',url},{writeHead:(c,h)=>{cab={c,...h}},end:x=>{b=x}},{...m.deps,authenticate:()=>'admin',escritorio:async()=>({nome:'Escritório Modelo'})});return{cab,b}};
  let v=(await m.posta({acao:'criar',tipo:'outro'})).j;assert.equal(v.pedido.capa.cor,'sem');const id=v.pedido.id;
  assert.equal((await bruta('/api/escritorio/pedidos?documento=levantamento&id='+id)).cab.c,422);
  v=(await m.posta({acao:'salvar',id,tipo:'pericia_bancaria',cliente:'Pessoa Inventada'})).j;assert.equal(v.pedido.capa.cor,'azul');v=(await m.posta({acao:'salvar',id,capa:'verde'})).j;assert.equal(v.pedido.capa.escolhida,'verde');
  await juntar(m,id,'contrato.txt',CONTRATO);const l=await bruta('/api/escritorio/pedidos?documento=levantamento&id='+id),lx=await xml(l.b);assert.match(l.cab['Content-Disposition'],/Levantamento_Pessoa_Inventada\.docx/);assert.match(lx,/0F3D2E/);assert.match(lx,/1\.663,44/);assert.match(lx,/Não é o laudo/);
  await m.posta({acao:'mandar',id,instrucao:'Confira a parcela'});const f=await m.ate(id,'aguardando_revisao'),w=await bruta('/api/tarefas/documento?id='+f.tarefa.id);assert.match(w.cab['Content-Disposition'],/Laudo_Pericial_Contabil_Pessoa_Inventada\.docx/);assert.match(await xml(w.b),/0F3D2E/);
  v=(await m.posta({acao:'capa',id,capa:'azul',capa_titulo:'Parecer Técnico'})).j;assert.deepEqual([v.pedido.capa.cor,v.pedido.capa.titulo,v.pedido.capa.arquivo,v.tarefa.status],['azul','Parecer Técnico','Parecer_Tecnico_Pessoa_Inventada.docx','aguardando_revisao']);assert.match(await xml((await bruta('/api/tarefas/documento?id='+f.tarefa.id)).b),/0B2545/);
  v=(await m.posta({acao:'capa',id,capa:'roxa',capa_titulo:''})).j;assert.deepEqual([v.pedido.capa.cor,v.pedido.capa.titulo],['azul','Laudo Pericial Contábil']);
});
