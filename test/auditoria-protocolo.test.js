'use strict';
// Diretriz do titular (25/12/2026): "abrir o processo, importar a petição e solicitar: Audite esta
// peça antes do protocolo". Antes: o anexo da conversa guardava só o nome do arquivo (o texto era
// jogado fora) e a frase, por ter a palavra "protocolo", virava ordem de registrar distribuição.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {parseOfficeCommand}=require('../lib/office-command');
const Documentos=require('../lib/documentos-processo');
const {TaskEngine,TYPES}=require('../lib/task-engine');
const Pipeline=require('../lib/office-pipeline');
const {officeRoutes,executeNaturalOfficeCommand}=require('../lib/office-routes');

const NUMERO='0703506-31.2024.8.07.0001';
const PECA=`EXCELENTÍSSIMO SENHOR JUIZ DA 1ª VARA CÍVEL. Processo ${NUMERO}. Autor Fictício, já qualificado,
vem apresentar RÉPLICA. Nos termos do art. 1.500 do CPC e do art. 422 do Código Civil, a contestação não procede.
O contrato foi assinado em 10/03/2024 por [NOME DA TESTEMUNHA]. Pede o prosseguimento do feito com a produção de provas.
Termos em que pede deferimento. Texto de enchimento para passar do mínimo de leitura do documento, sem dado real algum.`;
const PROC={id:'p1',nome:'Autor Fictício x Banco Modelo',numero:NUMERO,status:'ATIVO',office_stage:'processos',fluxo_setor:'processos',andamentos:[]};
const OUTRO={id:'p2',nome:'Outro Caso',numero:'5001463-03.2025.8.13.0704',status:'ATIVO',andamentos:[]};
function registros(){
  const m=new Map();
  return{m,async read(k){return m.has(k)?{value:m.get(k)}:null},async change(k,f){const v=await f(m.get(k)??null);if(v!==undefined)m.set(k,v);return m.get(k)},
    async list(p){return[...m].filter(([k])=>k.startsWith(p)).map(([,v])=>v)}};
}
function carteira(ps=[structuredClone(PROC),structuredClone(OUTRO)]){
  return{ps,async read(){return{processes:ps,version:'v1'}},async mutate(f){const value=await f(ps);return{value,version:'v2'}}};
}
async function rota(deps,body,url='/api/entrada-processual'){
  let code,data;const res={writeHead(c){code=c},end(x){data=JSON.parse(x)}};
  await officeRoutes({method:'POST',url,headers:{host:'x'}},res,{headers:{},authenticate:()=>'advogado',body:async()=>body,...deps});
  return{code,data};
}
const anexo=(texto,extra={})=>{const b=Buffer.from(texto);return{nome:'replica.txt',mimeType:'text/plain',tamanho:b.length,base64:b.toString('base64'),origem:'lex_chat',...extra}};

test('a frase do titular é auditoria da nossa peça, não registro de distribuição',()=>{
  for(const f of ['Audite esta peça antes do protocolo','audite a petição','Revise esta petição antes do protocolo','Confira a contestação antes de protocolar']){
    const c=parseOfficeCommand(f,{processo_id:'p1'});assert.equal(c?.action,'task',f);assert.equal(c?.tipo,'auditoria_protocolo',f);
  }
  assert.equal(parseOfficeCommand('ache os erros na contestação da parte contrária',{processo_id:'p1'}).tipo,'auditoria_peca','a peça do outro lado continua no roteiro dela');
  assert.equal(parseOfficeCommand('faça a petição inicial',{processo_id:'p1'}).tipo,'peticao');
  assert.equal(parseOfficeCommand('processo protocolado sob o número '+NUMERO,{processo_id:'p1'}).action,'distribute','registrar protocolo continua funcionando');
});

test('o anexo da conversa é lido e o texto fica guardado fora do cadastro do processo',async()=>{
  const records=registros(),processStore=carteira();
  const r=await rota({records,processStore},anexo(PECA,{processo_id:'p1'}));
  assert.equal(r.code,200);assert.equal(r.data.leitura.ok,true);assert.equal(r.data.leitura.guardado,true);assert.ok(r.data.leitura.caracteres>300);
  const docs=await Documentos.listar(records,'p1');
  assert.equal(docs.length,1);assert.match(docs[0].texto,/RÉPLICA/);
  assert.doesNotMatch(JSON.stringify(processStore.ps),/RÉPLICA/,'o texto não pesa a lista de processos');
  assert.deepEqual(await Documentos.listar(records,'p2'),[],'documento de um processo nunca aparece em outro');
});

test('digitalização, foto e .doc antigo: o LEX diz que não leu, sem inventar',async()=>{
  const semTexto=await Documentos.lerTexto({nome:'a.pdf',buffer:Buffer.from('x'),pdfParser:async()=>({text:'',numpages:3})});
  assert.equal(semTexto.ok,false);assert.match(semTexto.motivo,/digitalizado/);
  assert.match((await Documentos.lerTexto({nome:'foto.jpg',buffer:Buffer.from('x')})).motivo,/não li/);
  assert.match((await Documentos.lerTexto({nome:'velho.doc',buffer:Buffer.from('x')})).motivo,/\.docx/);
  const records=registros(),r=await rota({records,processStore:carteira()},anexo('x',{nome:'foto.jpg',mimeType:'image/jpeg',processo_id:'p1'}));
  assert.equal(r.data.leitura.ok,false);assert.equal(records.m.size,0);
});

test('sem processo escolhido: acha o número dentro da peça, pergunta e não grava nada',async()=>{
  const records=registros(),processStore=carteira(),antes=JSON.stringify(processStore.ps);
  const r=await rota({records,processStore},anexo(PECA));
  assert.equal(r.data.precisa_processo,true);assert.deepEqual(r.data.candidatos.map(c=>c.id),['p1']);
  assert.equal(records.m.size,0);assert.equal(JSON.stringify(processStore.ps),antes);
});

test('peça anexada no processo errado gera aviso',async()=>{
  const r=await rota({records:registros(),processStore:carteira()},anexo(PECA,{processo_id:'p2'}));
  assert.match(r.data.aviso,new RegExp(NUMERO.replace(/\./g,'\\.')));
  const certo=await rota({records:registros(),processStore:carteira()},anexo(PECA,{processo_id:'p1'}));
  assert.equal(certo.data.aviso,null);
});

test('conferência sem IA: número, lacuna, artigo inexistente, texto oculto e o que não foi conferido',()=>{
  const c=Documentos.conferirAntesDoProtocolo({peca:{nome:'replica.docx',texto:PECA,ocultos:2},processo:PROC});
  const de=item=>c.itens.find(i=>i.item===item);
  assert.equal(de('Número do processo').situacao,'ok');
  assert.match(de('Campos por preencher').detalhe,/NOME DA TESTEMUNHA/);
  assert.equal(de('Texto oculto no Word').situacao,'atencao');
  assert.match(de('Citações com erro certo').detalhe,/art\. 1500 CPC/);
  assert.equal(de('Fonte das citações').situacao,'nao_conferido','não finge ter consultado o tribunal');
  assert.equal(de('Prazo').situacao,'nao_conferido');
  const outro=Documentos.conferirAntesDoProtocolo({peca:{texto:PECA},processo:OUTRO});
  assert.equal(outro.itens[0].situacao,'atencao','número de outro processo é apontado');
  assert.match(Documentos.textoDaConferencia(c),/SEM IA/);
});

function motor({records=registros(),processos=[structuredClone(PROC)],ai,available}={}){
  const pedidos=[];
  const engine=new TaskEngine({store:records,processes:async()=>processos,available,
    ai:async(m,system)=>{pedidos.push({texto:m[0].content,system});return ai?ai(pedidos.length):pedidos.length===1?JSON.stringify({cabivel:false,faltantes:['procuração'],motivos:'falta procuração'}):'VEREDITO: CORRIGIR ANTES.'},
    documentos:p=>Documentos.listar(records,p.id)});
  return{engine,records,pedidos};
}
const guarda=(records,extra={})=>Documentos.guardar(records,{processo_id:'p1',nome:'replica.docx',sha256:'a'.repeat(64),recebido_em:'2026-12-25T10:00:00Z',leitura:{ok:true,texto:PECA,caracteres:PECA.length},...extra});

test('caminho inteiro: a peça anexada chega à IA e o relatório abre com a conferência do programa',async()=>{
  const {engine,records,pedidos}=motor();await guarda(records);
  assert.equal(TYPES.auditoria_protocolo,'Revisão');
  const t=await engine.submit({tipo:'auditoria_protocolo',instrucao:'Audite esta peça antes do protocolo',processo_id:'p1'});
  const r=await engine.run(t.id);
  assert.equal(r.status,'aguardando_revisao','documento faltante vira achado, não trava a auditoria');
  assert.match(r.resultado,/^CONFERÊNCIA DO LEX/);assert.match(r.resultado,/VEREDITO: CORRIGIR ANTES/);
  assert.match(pedidos[1].texto,/"id":"PECA"/);assert.match(pedidos[1].texto,/RÉPLICA/);
  assert.match(pedidos[1].texto,/CONFERÊNCIA JÁ FEITA PELO PROGRAMA/);
  assert.match(pedidos[1].system+require('../lib/agent-playbooks').playbookFor('auditoria_protocolo'),/O QUE EU NAO CONFERI/);
  assert.match(r.pendencia,/Nada foi protocolado/);
});

test('sem peça anexada pede o anexo; sem IA entrega a conferência e diz o que ficou de fora',async()=>{
  const vazio=motor();const t=await vazio.engine.submit({tipo:'auditoria_protocolo',instrucao:'Audite esta peça',processo_id:'p1'});
  const r=await vazio.engine.run(t.id);
  assert.equal(r.status,'aguardando_dados');assert.match(r.pendencia,/Anexe a peça/);assert.equal(vazio.pedidos.length,0,'não gasta IA sem ter o que ler');
  const sem=motor({available:()=>false});await guarda(sem.records);
  const t2=await sem.engine.submit({tipo:'auditoria_protocolo',instrucao:'Audite esta peça',processo_id:'p1'});const r2=await sem.engine.run(t2.id);
  assert.equal(r2.status,'aguardando_configuracao');assert.match(r2.resultado,/CONFERÊNCIA DO LEX/);assert.match(r2.pendencia,/não foi feita/);
});

test('ordem na conversa: sem anexo pede o ＋; com anexo abre a tarefa e devolve o número dela',async()=>{
  const {engine,records}=motor();const deps={records,engine,processStore:carteira([structuredClone(PROC)])};
  const ordem={text:'Audite esta peça antes do protocolo',processo_id:'p1',profile:'advogado',defer_task:true};
  const sem=await executeNaturalOfficeCommand(deps,ordem);
  assert.equal(sem.precisa_anexo,true);assert.match(sem.message,/＋/);
  await guarda(records);
  const com=await executeNaturalOfficeCommand(deps,ordem);
  assert.match(com.task.id,/^[a-f0-9]{32}$/);assert.match(com.message,/Nada será protocolado/);
  const bot=fs.readFileSync(path.join(__dirname,'..','bot.js'),'utf8');
  assert.match(bot,/_pedidoDeAuditoria\(bodyAgv\?\.mensagem\)/);assert.match(bot,/tarefa:exec\?\.task\?/);
});

test('auditar não tira o processo do setor em que ele está',()=>{
  for(const status of ['aguardando_revisao','aguardando_dados'])assert.equal(Pipeline.taskResultStage({tipo:'auditoria_protocolo',status}),null);
  assert.equal(Pipeline.taskResultStage({tipo:'peticao',status:'aguardando_revisao'}),'revisao');
});

test('a IA da conversa também lê o anexo (a tabela documentos_indexados não existe no banco)',()=>{
  const core=fs.readFileSync(path.join(__dirname,'..','lex_agente_vivo_core.js'),'utf8');
  assert.match(core,/documentos-processo'\)\.listar\(deps\.records,pid\)/);assert.match(core,/texto_cortado/);
});
test('conferir se há anexo não baixa o texto do banco',async()=>{
  const pedidos=[],records={async listFields(p,campos){pedidos.push(campos);return[{processo_id:'p1',nome:'a.pdf',recebido_em:'2026-12-25',caracteres:'900'},{processo_id:'pX',nome:'b.pdf'}]},async list(){throw new Error('não era para baixar tudo')}};
  assert.deepEqual(await Documentos.nomes(records,'p1'),[{nome:'a.pdf',recebido_em:'2026-12-25',caracteres:900}]);
  assert.ok(!pedidos[0].includes('texto'));
});
test('Word e PDF de verdade: lê o texto, junta palavra partida e acusa trecho excluído no controle de alterações',async()=>{
  const JSZip=require('jszip'),{PDFDocument,StandardFonts}=require('pdf-lib');
  const zip=new JSZip();
  zip.file('word/document.xml','<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Nos termos do art. 4</w:t></w:r><w:r><w:t>22 do Código Civil.</w:t></w:r><w:del w:id="1"><w:r><w:delText>frase que era para sair</w:delText></w:r></w:del></w:p></w:body></w:document>');
  const w=await Documentos.lerTexto({nome:'peca.docx',buffer:await zip.generateAsync({type:'nodebuffer'})});
  assert.equal(w.ok,true,w.motivo||'');assert.match(w.texto,/art\. 422 do Código Civil/);assert.doesNotMatch(w.texto,/era para sair/);assert.equal(w.ocultos,1);
  assert.equal((await Documentos.lerTexto({nome:'quebrado.docx',buffer:Buffer.from('nada')})).ok,false);
  const pdf=await PDFDocument.create(),fonte=await pdf.embedFont(StandardFonts.Helvetica),pg=pdf.addPage();
  for(let i=0;i<8;i++)pg.drawText('Linha '+i+' da replica ficticia, processo '+NUMERO,{x:40,y:760-i*18,size:11,font:fonte});
  const {extractPdfText}=require('../lib/document-reader'),erros=[];
  for(const [nome,o] of [['compacto',{}],['comum',{useObjectStreams:false}]]){const r=await extractPdfText(Buffer.from(await pdf.save(o)));if(!r.ok)erros.push(nome+': '+r.reason+' '+(r.error||''))}
  assert.deepEqual(erros,[]);
  const p=await Documentos.lerTexto({nome:'peca.pdf',buffer:Buffer.from(await pdf.save({useObjectStreams:false}))});
  assert.equal(p.ok,true,p.motivo||'');assert.equal(p.paginas,1);assert.match(p.texto,/replica ficticia/);
});

test('IA sem crédito: a ordem de auditar não é recusada, sai a conferência do programa',async()=>{
  const {engine,records,pedidos}=motor();await guarda(records);
  const antes=process.env.LEX_AI_NO_CREDIT;process.env.LEX_AI_NO_CREDIT='1';
  try{
    const r=await executeNaturalOfficeCommand({records,engine,processStore:carteira([structuredClone(PROC)])},{text:'Audite esta peça antes do protocolo',processo_id:'p1',profile:'advogado'});
    assert.equal(r.result.status,'aguardando_configuracao');assert.match(r.result.resultado,/CONFERÊNCIA DO LEX/);assert.equal(pedidos.length,0);
  }finally{if(antes===undefined)delete process.env.LEX_AI_NO_CREDIT;else process.env.LEX_AI_NO_CREDIT=antes}
});
