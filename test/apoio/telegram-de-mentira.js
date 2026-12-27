'use strict';
// Telegram, banco e IA de mentira. O resto (mesa, registros, processos, tarefas, setores) é o código real.
const {RecordStore}=require('../../lib/record-store');
const {ProcessStore}=require('../../lib/process-store');
const {TaskEngine}=require('../../lib/task-engine');
const {createMesa}=require('../../lib/mesa-telegram');
const {runTaskThroughOffice,assertTaskGate}=require('../../lib/office-routes');
const Documentos=require('../../lib/documentos-processo');
const {criarPedidos}=require('../../lib/pedidos');
const LaudoDocx=require('../../lib/laudo-docx');
const {novos,OABS}=require('./escritorio-inventado');

// PostgREST em memória: só o que RecordStore e ProcessStore usam, com a trava por versão de verdade.
function banco(processos=[]){
  const t={configuracoes:new Map(),processos_cache:new Map([['lex_juridico',{id:'lex_juridico',dados:JSON.stringify(processos),versao:1}]])};
  const ok=body=>({ok:true,status:200,body}),pk={configuracoes:'chave',processos_cache:'id'};
  const casa=(row,q)=>Object.entries(q||{}).every(([k,v])=>['limit','order','select'].includes(k)||(String(v).startsWith('like.')?String(row[k]).startsWith(String(v).slice(5).replace(/\*$/,'')):String(row[k])===String(v).slice(3)));
  const request=async(metodo,tabela,dados,q)=>{
    const m=t[tabela];
    if(metodo==='GET')return ok([...m.values()].filter(r=>casa(r,q)).sort((a,b)=>String(b.atualizado_em||'').localeCompare(String(a.atualizado_em||''))).slice(0,Number(q?.limit)||100).map(r=>structuredClone(r)));
    if(metodo==='POST'){const id=dados[pk[tabela]];if(m.has(id))return{ok:false,status:409,body:[]};m.set(id,structuredClone(dados));return ok([structuredClone(dados)])}
    const out=[];for(const [k,r] of m)if(casa(r,q)){const n={...r,...structuredClone(dados)};m.set(k,n);out.push(structuredClone(n))}return ok(out);
  };
  return{request,t};
}
const EXIGENCIAS={previdenciario:{probatorios:[{id:'cnis',nome:'Extrato CNIS',detalhes:''},{id:'laudos_medicos',nome:'Laudos médicos',detalhes:''},{id:'indeferimento_inss',nome:'Indeferimento administrativo',detalhes:'CRÍTICO: exige requerimento'}]},bancario_cdc:{probatorios:[{id:'contrato_bancario',nome:'Contrato bancário',detalhes:''},{id:'extratos_bancarios',nome:'Extratos bancários',detalhes:''}]}};

function escritorio({processos=novos(),credito=true,agora='2026-12-15T13:00:00Z',ia,db=banco(processos),arquivos=new Map(),leitoresReais=false,transcrever,transcreverAudio,lerIA=null,resumoProcesso=null,explicarPublicacao=null,periodoDoDiario=null,executar=null,escritorio:esc=null,esperaPasta=3600000}={}){
  const e={escritorio:{...(esc||{})},credito,agora:new Date(agora),mensagens:[],enviados:[],chamadasIA:0,arquivos,db,n:1000};
  const records=new RecordStore(db.request),processStore=new ProcessStore(db.request);
  const semCredito=()=>Object.assign(new Error('Your credit balance is too low to access the Anthropic API.'),{status:400});
  const iaFalsa=async(msgs,system)=>{e.chamadasIA++;if(!e.credito)throw semCredito();if(ia)return ia(msgs,system);
    return /conferência processual obrigatória/.test(system)?JSON.stringify({cabivel:true,faltantes:[],motivos:'Cabe a peça.'}):'MINUTA DE TESTE. Fontes usadas conforme o material.'};
  const engine=new TaskEngine({store:records,processes:async()=>(await processStore.read()).processes,ai:iaFalsa,available:()=>e.credito,documentos:p=>Documentos.listar(records,p.id),pedidos:(id,o)=>pedidos.paraTarefa(id,o)});
  const leitores=leitoresReais?{}:{pdfParser:async b=>({text:Buffer.from(b).toString().padEnd(200,'\nFolha 1 de 1. '),numpages:1}),lerDocx:async b=>({texto:Buffer.from(b).toString(),ocultos:0})};
  const pedidos=criarPedidos({records,processos:async()=>(await processStore.read()).processes,engine:()=>engine,iaLigada:()=>e.credito,transcrever:transcrever?async x=>{e.chamadasIA++;return transcrever(x)}:null,...leitores});e.pedidos=pedidos;
  const deps={records,processStore,engine,log(){}};
  const criar=()=>createMesa({records,processStore,engine,now:()=>e.agora,oabs:()=>OABS,exigencias:EXIGENCIAS,iaLigada:()=>e.credito,
    ...leitores,pedidos,esperaPastaMs:esperaPasta,documento:async t=>t.pedido_id?LaudoDocx.documentoDaTarefa(t,{pedidos,escritorio:async()=>e.escritorio,simples:(a,b)=>Buffer.from(a+b)}):null,
    resumoProcesso,explicarPublicacao,periodoDoDiario,executar,escritorio:async()=>e.escritorio,salvarEscritorio:async p=>Object.assign(e.escritorio,p),
    aoErroIA:err=>{if(/credit balance/.test(err?.message||''))e.credito=false},
    enviar:async(ctx,texto,pergunta)=>{const message_id=++e.n;e.mensagens.push({chatId:ctx.chatId,texto,pergunta,message_id});return message_id},
    enviarArquivo:async(ctx,buf,nome)=>{e.enviados.push({nome,bytes:buf.length,buf});return true},
    baixar:async id=>{const f=arquivos.get(id);if(!f)throw new Error('Arquivo inacessível');return f},
    transcrever:transcrever?async x=>{e.chamadasIA++;if(!e.credito)throw semCredito();return transcrever(x)}:null,transcreverAudio,lerIA,
    docx:(titulo,texto)=>Buffer.from(titulo+'\n'+texto),conferirPorta:i=>assertTaskGate(deps,i),
    rodarTarefa:(t,perfil,aviso)=>runTaskThroughOffice({...deps,onTaskResult:aviso},t,perfil)});
  e.mesa=criar();e.records=records;e.processStore=processStore;e.engine=engine;
  e.reiniciar=()=>{e.mesa=criar();return e.mesa};
  e.ctx={canal:'telegram',chatId:'7001',perfil:'admin'};
  e.caso=async id=>(await processStore.read()).processes.find(p=>p.id===id);
  e.casos=async()=>(await processStore.read()).processes;
  e.ultima=()=>e.mensagens.at(-1);
  // O conteúdo do arquivo é o próprio texto; quem abre PDF e Word de verdade tem teste próprio.
  e.documento=async(nome,texto,extra={})=>{const id=++e.n,buffer=Buffer.from(texto);const file_id='f'+id;arquivos.set(file_id,buffer);const r=await e.mesa.receber(e.ctx,{message_id:id,nome,mime:/\.pdf$/.test(nome)?'application/pdf':null,file_id,...extra});await e.mesa.ocioso();return r};
  e.foto=async(conteudo,extra={})=>{const id=++e.n,file_id='f'+id;arquivos.set(file_id,Buffer.from(conteudo));const r=await e.mesa.receber(e.ctx,{message_id:id,nome:'foto.jpg',mime:'image/jpeg',midia:'foto',file_id,...extra});await e.mesa.ocioso();return r};
  e.escreve=async(texto,extra={})=>{const r=await e.mesa.mensagem(e.ctx,texto,extra);await e.mesa.ocioso();return r};
  e.toca=async(rotulo,de=e.ultima())=>{const i=de.pergunta?.opcoes.findIndex(o=>o.r.startsWith(rotulo));if(!(i>=0))throw new Error('Sem o botão "'+rotulo+'" em: '+de.texto+' '+JSON.stringify(de.pergunta?.opcoes));const r=await e.mesa.botao(e.ctx,'lx:'+de.pergunta.id+':'+i,de.message_id);await r.feito;await e.mesa.ocioso();return r};
  return e;
}
module.exports={escritorio,banco,EXIGENCIAS};
