'use strict';
const Documentos=require('./documentos-processo');
const crypto=require('node:crypto');
const Workflow=require('./workflow');
const Pipeline=require('./office-pipeline');
const Datajud=require('./datajud');
const DjenMonitor=require('./djen-monitor');
const DjenTratamento=require('./djen-tratamento');
const PrazosAbertos=require('./prazos-abertos');
const {hojeBrasil}=require('./data-brasil');
const DeadlineAuthorization=require('./deadline-authorization');
const DeadlineWatch=require('./deadline-watch');
const {normalizePartyProfile}=require('./party-profile');
const {inspectIncoming,applyInspection,decodeBase64}=require('./process-intake');
const {createReceptionStore}=require('./whatsapp-reception-store');
const {sendChannel}=require('./channel-delivery');
const {limparNomeContato}=require('./nome-contato');
const {parseOfficeCommand,commandResponse,norm:commandNorm}=require('./office-command');
const {resolveCase}=require('./task-engine');
const {parseOfficeQuery,executeOfficeQuery,processHint,isLegalQuestion,QUERY_ACTIONS}=require('./office-queries');
const Passagens=require('./passagens');
const receptionStore=createReceptionStore();

function normalizeReceptionRow(row,origem){
  const channel=origem==='telegram'?'telegram':'whatsapp';
  const id=channel==='telegram'?String(row?.id||''):String(row?.numero||row?.number||'').replace(/\D/g,'');
  const fallback=receptionStore.categoryFor(row?.ultima_mensagem||row?.last_text||'');
  const classe=String(row?.classe||row?.category||fallback.classe||'geral');
  return {
    origem:channel,id,numero:channel==='whatsapp'?id:null,
    nome:limparNomeContato(row?.nome||row?.name),
    ultima_mensagem:row?.ultima_mensagem||row?.last_text||'',
    classe,status:row?.status||'aguardando_advogado',
    urgente:!!(row?.urgente??row?.urgent??fallback.urgente),
    contador:Number(row?.contador||row?.count||row?.history?.filter?.(x=>x.direcao==='entrada').length||1),
    criado_em:row?.criado_em||row?.created_at||null,
    atualizado_em:row?.atualizado_em||row?.last_at||row?.criado_em||null,
    arquivado_em:row?.arquivado_em||row?.archived_at||null,
    destino:row?.destino||null
  };
}
function receptionMatches(row,filter){
  if(filter==='arquivado') return row.status==='arquivado';
  if(row.status!=='aguardando_advogado') return false;
  if(filter==='urgente') return row.urgente===true;
  if(filter==='administrativo') return !row.urgente&&row.classe==='administrativo';
  if(filter==='aguardando_advogado') return !row.urgente&&row.classe!=='administrativo';
  return false;
}
// Por onde o Diário é lido hoje: a tela diz só o que está ligado de verdade.
async function comoLeDiario(deps){let numero=false;try{numero=(await deps.records?.read?.('lex_ronda_numero'))?.value?.ligado===true}catch{}return{numero,nome:process.env.LEX_DJEN_SEM_NOME!=='1'}}
// O titular não é cliente: o registro dele na recepção é de antes de o LEX saber quem era. Fica guardado
// e aparece como o começo da conversa dele (lib/conversa-titular.js), não na fila de quem espera resposta.
function foraOTitular(deps){let dono='';try{dono=String(deps.titularTelegram?.()||'')}catch{}return row=>!dono||String(row.id)!==dono}
async function listUnifiedReception(deps,filter){
  if(!['arquivado','urgente','administrativo','aguardando_advogado'].includes(filter)) throw Object.assign(new Error('Filtro de recepção inválido'),{status:400});
  const waStatus=filter==='arquivado'?'arquivado':'aguardando_advogado',semTitular=foraOTitular(deps);
  const [wa,tg]=await Promise.all([
    receptionStore.list({status:waStatus,limit:100}),
    deps.records?.list?deps.records.list('lex_recepcao_telegram_'):[]
  ]);
  return [
    ...wa.map(row=>normalizeReceptionRow(row,'whatsapp')),
    ...(tg||[]).map(row=>normalizeReceptionRow(row,'telegram')).filter(semTitular)
  ].filter(row=>receptionMatches(row,filter))
    .sort((a,b)=>(Number(b.urgente)-Number(a.urgente))||String(b.atualizado_em||'').localeCompare(String(a.atualizado_em||'')))
    .slice(0,200);
}

async function activeUnifiedReception(deps){
  const store=deps.receptionStore||receptionStore;
  const [wa,tg]=await Promise.all([
    store.list({status:'aguardando_advogado',limit:200}),
    deps.records?.list?deps.records.list('lex_recepcao_telegram_'):[]
  ]);
  return [
    ...(wa||[]).map(row=>normalizeReceptionRow(row,'whatsapp')),
    ...(tg||[]).map(row=>normalizeReceptionRow(row,'telegram')).filter(foraOTitular(deps))
  ].filter(row=>row.status==='aguardando_advogado');
}

function publicCommandJob(job){
  if(!job)return null;
  return {
    id:job.id,origem:job.origem,contato_id:job.contato_id,contato_nome:job.contato_nome,
    comando:job.comando,status:job.status,texto_final:job.texto_final||null,last_error:job.last_error||null,
    provider_id:job.provider_id||null,provider_state:job.provider_state||null,
    criado_em:job.criado_em||null,atualizado_em:job.atualizado_em||null,
    confirmado_em:job.confirmado_em||null,enviado_em:job.enviado_em||null,finalizado_em:job.finalizado_em||null
  };
}
function receptionCandidates(rows,name){
  const wanted=commandNorm(name);if(!wanted)return[];
  const exact=rows.filter(row=>commandNorm(row.nome)===wanted);
  if(exact.length)return exact;
  return rows.filter(row=>commandNorm(row.nome).startsWith(wanted+' ')||commandNorm(row.nome).includes(wanted));
}
async function resolveCommandProcess(deps,command,text){
  if(!command?.requires_process)return{command};
  if(command.processo_id!=null&&String(command.processo_id).trim())return{command};
  const state=await deps.processStore.read();
  const selection=resolveCase(state.processes||[],{instrucao:String(text||'')});
  if(!selection.process){
    const official=p=>!!(p?.last_court_sync_at||p?.partes_verificadas_em||p?.cadastro_conferido==='tribunal'||p?.numero_verificado_fonte==='pje');
    const label=p=>{
      if(official(p))return p.nome_oficial||p.nome||p.partes||'Processo';
      const m=String(p?.numero||'').match(/\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}/);
      return m?'Processo '+m[0]+' — dados a conferir':'Processo — dados a conferir';
    };
    const candidates=(selection.candidates||[]).map(p=>({id:p.id,nome:label(p),numero:p.numero}));
    // No WhatsApp/Telegram não há lista clicável: as opções vão no próprio texto.
    const options=candidates.length?'\n'+candidates.map((c,i)=>(i+1)+') '+c.nome+(c.numero&&!c.nome.includes(c.numero)?' — '+c.numero:'')).join('\n')+'\nResponda com o número da opção (1, 2…) ou o CNJ.':'';
    const semCaso=command.action==='task'&&!candidates.length?'\nSe ainda não tem processo, abra Novo pedido no Início: lá você junta os documentos e diz o que quer.':'';
    return{needs_input:true,choice:'processo',message:(selection.reason||'Informe o processo.')+options+semCaso,candidates};
  }
  return{command:{...command,processo_id:selection.process.id},processo:selection.process};
}
function taskMessage(task,result){
  if(!result)return'Tarefa '+String(task?.id||'').slice(0,8)+' registrada, mas a execução não foi confirmada. Confira a Central de trabalho.';
  if(result.status==='aguardando_revisao')return'Minuta pronta para revisão: '+String(result.processo_nome||result.tipo||task?.tipo)+'. Tarefa '+String(result.id||task?.id||'').slice(0,8)+'. Nenhum protocolo foi realizado.';
  if(['aguardando_dados','aguardando_documento_nitido','aguardando_configuracao','aguardando_ia','falhou'].includes(result.status))return'Tarefa '+String(result.id||task?.id||'').slice(0,8)+': '+String(result.pendencia||'precisa de revisão humana.');
  return'Tarefa '+String(result.id||task?.id||'').slice(0,8)+': '+String(result.pendencia||result.status||'em execução')+'.';
}
const NOME_TAREFA={analise:'Análise processual',decisao_adversa:'Análise de decisão desfavorável',auditoria_peca:'Auditoria da peça contrária',peticao:'Petição',contestacao:'Contestação',recurso:'Recurso',pericia:'Perícia',quesitos:'Quesitos',revisao:'Revisão',tributaria:'Análise tributária'};
async function executeNaturalOfficeCommand(deps,input={}){
  const text=String(input.text||input.mensagem||'').trim();if(!text)return null;
  let command=parseOfficeCommand(text,{processo_id:input.processo_id});
  if(command?.action==='task'&&isLegalQuestion(text))return null;
  const isQuery=!command;
  if(isQuery){command=parseOfficeQuery(text);if(command&&input.processo_id!=null)command.processo_id=input.processo_id;}
  if(!command)return null;
  const profile=String(input.profile||input.perfil||'').trim();
  if(!profile)throw Object.assign(new Error('Perfil não informado para executar a ordem.'),{status:401});
  const permissions={
    task:['admin','advogado'],lex_review:['admin','advogado'],move:['admin','advogado'],
    reply_contact:['admin','advogado','secretaria'],send_previous:['admin','advogado','secretaria'],register_contact:['admin','advogado','secretaria'],work_queue:['admin','advogado','secretaria'],
    datajud:['admin','advogado','secretaria'],court_watch:['admin','advogado','secretaria'],
    confirm_registration:['admin','advogado','secretaria'],distribute:['admin','advogado','secretaria'],
    ...Object.fromEntries(QUERY_ACTIONS.map(action=>[action,['admin','advogado','secretaria']])),
    pje_confirm:['admin','advogado'],cnj_fix:['admin','advogado'],oab_set:['admin','advogado'],carteira_importacao:['admin','advogado'],
    djen_tratar:['admin','advogado'],djen_reabrir:['admin','advogado'],djen_confirmar_prazo:['admin','advogado']
  };
  if(permissions[command.action]&&!permissions[command.action].includes(profile))return{handled:true,command,message:'Seu perfil não tem permissão para executar esta ordem.'};
  const resolved=await resolveCommandProcess(deps,command,command.hint??(isQuery?processHint(text):text));
  if(resolved.needs_input)return{handled:true,command,needs_input:true,choice:resolved.choice||null,message:resolved.message,candidates:resolved.candidates||[]};
  command=resolved.command;
  if(isQuery)return executeOfficeQuery(deps,command,{
    now:input.now,profile,
    workQueue:()=>executeNaturalOfficeCommand(deps,{text:'veja o que precisa de mim',profile})
  });
  if(command.action==='task'||command.action==='lex_review'){
    const tipo=command.action==='lex_review'?'revisao':command.tipo;
    const taskInput={tipo,processo_id:command.processo_id,instrucao:command.instrucao||text,request_id:input.request_id||crypto.randomUUID()};
    await assertTaskGate(deps,taskInput);
    // A auditoria da nossa peça precisa da peça: sem texto anexado, pede o anexo em vez de abrir tarefa à toa.
    if(tipo==='auditoria_protocolo'&&deps.records&&!(await Documentos.nomes(deps.records,command.processo_id)).length)
      return{handled:true,command:{...command,tipo},needs_input:true,precisa_anexo:true,message:'Anexe a peça no ＋ (Word ou PDF com texto) e eu audito. Ainda não li nenhum documento deste processo.'};
    const task=await deps.engine.submit(taskInput,profile);
    // Sem crédito na IA, a ordem não se perde: fica guardada e começa sozinha quando a IA voltar.
    if(process.env.LEX_AI_NO_CREDIT==='1'&&tipo!=='auditoria_protocolo'){
      const result=await runTaskThroughOffice({...deps,onTaskResult:null},task,profile);
      return{handled:true,command:{...command,tipo},task,result,message:result?.status==='aguardando_ia'?'Guardei o pedido. '+(NOME_TAREFA[tipo]||tipo)+(result.processo_nome?', caso '+result.processo_nome:'')+'. '+result.pendencia+' Prazos, publicações, mensagens, cálculo de dívida e a conferência da peça anexada continuam funcionando.':taskMessage(task,result)};
    }
    if(input.defer_task===true){
      runTaskThroughOffice(deps,task,profile).catch(e=>deps.log?.('[LEX Core] '+e.message));
      const queued={...task,status:'na_fila'};
      return{handled:true,command:{...command,tipo},task,result:queued,message:tipo==='auditoria_protocolo'?'Começando a auditoria da peça. O relatório aparece aqui mesmo. Nada será protocolado.':'Ordem registrada para '+tipo+'. Tarefa '+String(task.id||'').slice(0,8)+' enviada ao setor '+String(task.agente||'especializado')+'; a entrega seguirá para Revisão.'};
    }
    const result=await runTaskThroughOffice(deps,task,profile);
    return{handled:true,command:{...command,tipo},task,result,message:taskMessage(task,result)};
  }
  if(command.action==='send_previous'){
    const previous=String(input.previous_text||'').trim();
    if(!command.contato)return{handled:true,command,needs_input:true,message:'Para qual contato devo enviar o texto anterior pelo '+command.canal+'?'};
    if(!previous)return{handled:true,command,needs_input:true,message:'Não encontrei um texto anterior confirmado nesta conversa para enviar. Diga o texto exato.'};
    if(previous.length>3500)return{handled:true,command,needs_input:true,message:'O texto anterior é longo demais para envio automático. Indique o trecho exato que devo mandar.'};
    return executeNaturalOfficeCommand(deps,{...input,text:'Responda a '+command.contato+': '+previous,previous_text:null,force_channel:command.canal});
  }
  if(command.action==='reply_contact'){
    const rows=await activeUnifiedReception(deps);
    const eligible=input.force_channel?rows.filter(row=>row.origem===input.force_channel):rows;
    const matches=receptionCandidates(eligible,command.contato);
    if(matches.length!==1){
      const message=matches.length?'Encontrei mais de um contato com esse nome. Informe o nome completo ou o canal.':'Não encontrei esse contato aguardando na Recepção.';
      return{handled:true,command,needs_input:true,message,candidates:matches.slice(0,8).map(x=>({nome:x.nome,origem:x.origem,id:x.id}))};
    }
    const target=matches[0];
    if(!command.texto)return{handled:true,command,needs_input:true,message:'Encontrei '+target.nome+' no '+target.origem+'. Diga o texto exato que devo enviar.',contact:{nome:target.nome,origem:target.origem,id:target.id}};
    const deliver=deps.channelDelivery||sendChannel;
    const sent=await deliver({origem:target.origem,id:target.id,texto:command.texto});
    if(sent!==true)return{handled:true,command,message:'O provedor não confirmou o envio para '+target.nome+'. Nada foi registrado como enviado.',sent:false};
    const store=deps.receptionStore||receptionStore;
    if(target.origem==='whatsapp')await store.appendEvent({numero:target.id,nome:target.nome,direcao:'saida_operador',texto:command.texto,classe:target.classe||'geral',nivel:'atencao'});
    else if(deps.records?.change)await deps.records.change('lex_recepcao_telegram_'+target.id,row=>({...row,requiresApproval:false,history:[...(row?.history||[]),{direcao:'saida_operador',texto:command.texto,criado_em:new Date().toISOString()}].slice(-50),atualizado_em:new Date().toISOString()}));
    const result={enviado:true,nome:target.nome,origem:target.origem,id:target.id};
    return{handled:true,command,result,message:commandResponse(command,result)};
  }
  if(command.action==='register_contact'){
    const rows=await activeUnifiedReception(deps);
    let matches=[];
    if(input.reception_id){
      matches=rows.filter(row=>String(row.id)===String(input.reception_id)&&(!input.reception_origin||row.origem===input.reception_origin));
    }else if(command.contato){
      matches=receptionCandidates(rows,command.contato);
    }
    if(matches.length!==1){
      const message=matches.length>1?'Encontrei mais de um contato compatível. Informe o nome completo ou o canal.':'Diga qual contato da Recepção devo cadastrar; não vou escolher uma pessoa por suposição.';
      return{handled:true,command,needs_input:true,message,candidates:(matches.length?matches:rows).slice(0,8).map(x=>({nome:x.nome,origem:x.origem,id:x.id}))};
    }
    const target=matches[0],sourceKey=target.origem+':'+target.id;
    const saved=await deps.processStore.mutate(ps=>{
      const existing=ps.find(p=>String(p?.origem_recepcao?.chave||'')===sourceKey);
      if(existing)return existing;
      const pessoa=normalizePartyProfile({nome:target.nome});
      const id='recepcao-'+crypto.createHash('sha256').update(sourceKey).digest('hex').slice(0,16);
      const processo={
        id,nome:target.nome,status:'EM_PREP',setor:'autuacao',office_stage:'cadastro',fluxo_setor:'cadastro',
        descricao:String(target.ultima_mensagem||'').slice(0,4000),cadastro_conferido:false,bloqueio_peca:true,
        tipo_pessoa:pessoa.tipo_pessoa,cpf:pessoa.cpf,cnpj:pessoa.cnpj,documento:pessoa.documento,
        nome_completo:pessoa.nome_completo,razao_social:pessoa.razao_social,nome_fantasia:pessoa.nome_fantasia,
        representante:pessoa.representante,filiais:pessoa.filiais,
        origem_recepcao:{chave:sourceKey,origem:target.origem,id:target.id,nome:target.nome},
        preparacao:{origem:'recepcao',canal:target.origem,contato_id:target.id,ultima_mensagem:target.ultima_mensagem||''}
      };
      ps.push(processo);return processo;
    },profile);
    const result={processo:saved.value,setor:Pipeline.stageOf(saved.value),message:'Cliente '+target.nome+' enviado ao Cadastro. A produção jurídica continua bloqueada até conferência dos dados e documentos.'};
    return{handled:true,command,result,message:result.message};
  }
  if(command.action==='work_queue'){
    const tasks=deps.engine?.list?await deps.engine.list():[];
    const pendingStatuses=new Set(['aguardando_dados','aguardando_documento_nitido','aguardando_configuracao','aguardando_revisao','falhou']);
    const pendentes=(tasks||[]).filter(t=>pendingStatuses.has(t?.status));
    const recepcao=await activeUnifiedReception(deps);
    const urgentes=recepcao.filter(x=>x.urgente).length;
    // Intimação do Diário sem decisão é o que mais custa prazo: entra aqui até ser tratada.
    let intimacoes=null,intimacoesErro=null;
    try{intimacoes=await DjenTratamento.listarPendentes(deps,{now:new Date()})}catch(e){intimacoesErro=e.message}
    const lines=['Precisa de você: '+pendentes.length+' tarefa(s) em revisão/pendência, '+recepcao.length+' contato(s) na Recepção'+(urgentes?' ('+urgentes+' urgente(s))':'')
      +(intimacoes?', '+intimacoes.total+' intimação(ões) do Diário a tratar'+(intimacoes.urgentes?' ('+intimacoes.urgentes+' urgente(s))':''):'')+'.'];
    if(intimacoes?.total)lines.push(DjenTratamento.mensagemPendentes(intimacoes,{max:5}));
    if(intimacoesErro)lines.push('Atenção: Não consegui ler as intimações do Diário a tratar ('+intimacoesErro+'). Isso NÃO significa que não há intimações.');
    return{handled:true,command,result:{tarefas:pendentes,recepcao,urgentes,intimacoes:intimacoes?{total:intimacoes.total,orfas:intimacoes.orfas,urgentes:intimacoes.urgentes}:null},message:lines.join('\n')};
  }
  if(command.action==='datajud'){
    const result=await Datajud.syncProcess(deps.processStore,command.processo_id,{actor:profile,apiKey:deps.datajudApiKey??process.env.DATAJUD_API_KEY,fetchImpl:deps.datajudFetch||globalThis.fetch,integrityKey:deps.courtReadingIntegrityKey??process.env.COURT_READING_INTEGRITY_KEY});
    return{handled:true,command,result,message:commandResponse(command,result)};
  }
  if(command.action==='move'){
    const processo=await Pipeline.moveProcess(deps.processStore,command.processo_id,command.target,{actor:profile,agent:'LEX Coordenador',reason:command.reason||text});
    const result={processo,setor:Pipeline.stageOf(processo)};return{handled:true,command,result,message:commandResponse(command,result)};
  }
  if(command.action==='distribute'){
    if(!command.numero)return{handled:true,command,needs_input:true,message:'Informe o número CNJ ou protocolo já confirmado antes de registrar a distribuição.'};
    const saved=await deps.processStore.mutate(ps=>{const i=ps.findIndex(p=>String(p.id)===String(command.processo_id));if(i<0)throw Object.assign(new Error('Processo não encontrado.'),{status:404});if(Pipeline.stageOf(ps[i])!=='iniciais')throw new Error('A distribuição só pode ser confirmada quando o caso estiver em Iniciais.');const distributed=Workflow.distribute({...ps[i],office_stage:'iniciais',fluxo_setor:'iniciais'},{setor:command.setor||'judicial',numero:command.numero});ps[i]=Pipeline.handoff(distributed,'processos',{actor:profile,agent:'LEX Distribuição',reason:'Distribuição confirmada; protocolo '+String(distributed.numero||command.numero)});return ps[i]},profile);
    const result={processo:saved.value,setor:Pipeline.stageOf(saved.value),numero:saved.value?.numero||command.numero};return{handled:true,command,result,message:commandResponse(command,result)};
  }
  if(command.action==='confirm_registration')return{handled:true,command,needs_input:true,message:'Para liberar o Cadastro, confirme o checklist e os documentos na tela de Cadastro. O LEX não presume documento conferido.'};
  if(command.action==='court_watch'){
    const state=await deps.processStore.read();const integrityKey=deps.courtReadingIntegrityKey??process.env.COURT_READING_INTEGRITY_KEY;
    const items=DeadlineWatch.watchlist(state.processes,new Date(),[],[],{integrityKey});
    const result={items,itens:items};return{handled:true,command,result,message:commandResponse(command,result)};
  }
  return null;
}

// Iniciativa do LEX: assim que uma tarefa termina (minuta pronta, falha ou pendência de dado),
// o titular é avisado na hora pelo canal (deps.onTaskResult), sem esperar o resumo do dia.
function taskResultNotice(result){
  if(!result||!result.status)return null;
  const id=String(result.id||'').slice(0,8),caso=result.processo_nome?' — '+result.processo_nome:'';
  if(result.status==='aguardando_revisao')return 'Minuta pronta para sua revisão: '+String(result.tipo||'peça')+caso+' (tarefa '+id+'). Nada foi protocolado. Diga "revisar '+id+'" ou abra em Tarefas.';
  if(['aguardando_dados','aguardando_documento_nitido','aguardando_configuracao'].includes(result.status))return 'Parei a tarefa '+id+caso+': '+String(result.pendencia||'preciso de um dado seu.');
  // Só na primeira vez, e só para ordem dada na conversa: a tela do pedido já mostra a fila.
  if(result.status==='aguardando_ia')return !result.pedido_id&&Number(result.tentativas||0)<=1?'Guardei a tarefa '+id+caso+'. '+String(result.pendencia||''):null;
  if(result.status==='falhou')return 'A tarefa '+id+caso+' falhou: '+String(result.pendencia||'sem detalhe')+'. Posso tentar de novo quando você mandar.';
  return null;
}
// O setor seguinte recebe o que este agente entregou ou o que travou (lib/passagens.js).
const SETOR_DO_TIPO={peticao:'pecas',contestacao:'pecas',recurso:'pecas',auditoria_peca:'pecas',pericia:'pericia',quesitos:'pericia',revisao:'revisao',auditoria_protocolo:'revisao'};
async function registrarPassagem(deps,t,profile){
  if(!t?.processo_id||!['aguardando_revisao','aguardando_dados','aguardando_documento_nitido'].includes(t.status))return;
  const pronta=t.status==='aguardando_revisao';
  try{await Passagens.gravar(deps.processStore,t.processo_id,{de:SETOR_DO_TIPO[t.tipo]||'processos',para:pronta?'revisao':'cadastro',agente:t.agente,
    motivo:pronta?'Entrega pronta para revisão: '+t.tipo+'.':'Parou por falta de dado: '+String(t.pendencia||''),achados:Array.isArray(t.triagem?.motivos)?t.triagem.motivos:t.triagem?.motivos?[String(t.triagem.motivos)]:[],
    tarefa_id:t.id,por:profile,chave:'tarefa:'+t.id+':'+t.status+':'+(t.tentativas||0)})}
  catch(e){deps.log?.('[office-pipeline] passagem não registrada: '+e.message)}
}
async function runTaskThroughOffice(deps,task,profile){
  try{
    // Pedido com documentos não muda o caso de setor. Sem crédito na IA também não: a tarefa só espera na fila.
    const parado=process.env.LEX_AI_NO_CREDIT==='1'&&task.tipo!=='auditoria_protocolo',mudaSetor=!task.pedido_id&&!parado;
    if(mudaSetor)await Pipeline.syncTaskStart(deps.processStore,task,profile);
    const result=await deps.engine.run(task.id);
    if(mudaSetor)await Pipeline.syncTaskResult(deps.processStore,result,profile);
    await registrarPassagem(deps,result,profile);
    if(typeof deps.onTaskResult==='function'){const notice=taskResultNotice(result);if(notice){try{await deps.onTaskResult(notice,result)}catch(e){deps.log?.('[office-pipeline] aviso não entregue: '+e.message)}}}
    return result;
  }catch(e){
    deps.log?.('[office-pipeline] '+e.message);
    // Antes: devolvia null e a tarefa ficava "na fila" para sempre, sem aviso (auditoria 01/12/2026).
    let failed=null;
    try{if(typeof deps.engine?.failQueued==='function')failed=await deps.engine.failQueued(task.id,'Não consegui iniciar a tarefa: '+String(e.message||e));}
    catch(e2){deps.log?.('[office-pipeline] falha não registrada: '+e2.message);}
    if(failed?.status==='falhou'&&typeof deps.onTaskResult==='function'){
      const notice=taskResultNotice(failed);
      if(notice){try{await deps.onTaskResult(notice,failed)}catch(e3){deps.log?.('[office-pipeline] aviso não entregue: '+e3.message)}}
    }
    return failed;
  }
}
// Recupera tarefas interrompidas ou esquecidas na fila e as executa. Uma rodada por vez.
let recoveryRunning=null;
async function recoverAndRunTasks(deps,profile='admin'){
  if(recoveryRunning)return recoveryRunning.then(()=>({recuperadas:0,executadas:0,emAndamento:true}));
  recoveryRunning=(async()=>{
    const recovered=typeof deps.engine?.recoverStale==='function'?await deps.engine.recoverStale():[];
    let executadas=0;
    for(const task of recovered){
      try{await runTaskThroughOffice(deps,task,task.ator||profile);executadas++;}
      catch(e){deps.log?.('[recuperação de tarefas] '+e.message);}
    }
    return {recuperadas:recovered.length,executadas};
  })();
  try{return await recoveryRunning;}finally{recoveryRunning=null;}
}
async function assertTaskGate(deps,input){
  if(!input?.processo_id) return;
  const state=await deps.processStore.read();
  const p=state.processes.find(x=>String(x.id)===String(input.processo_id));
  if(!p) throw Object.assign(new Error('Processo selecionado não existe.'),{status:404});
  const stage=Pipeline.stageOf(p),target=Pipeline.taskStartStage(input.tipo,stage);
  if(stage==='recepcao') throw new Error('O caso ainda está na Recepção. Encaminhe ao Cadastro antes da produção jurídica.');
  if(stage==='cadastro') {
    if(!Pipeline.checklistStatus(p).conferido) throw new Error('Produção bloqueada: confira o Cadastro e resolva os documentos pendentes antes de criar a tarefa.');
    return;
  }
  if(target && stage!==target) Pipeline.validateHandoff(p,target);
}

function enviarWord(deps,res,{buffer,nome}){
  res.writeHead(200,{...deps.headers,'Content-Type':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','Content-Disposition':'attachment; filename="'+nome+'"'});res.end(buffer);
}
async function officeRoutes(req,res,deps) {
  const parsedUrl=new URL(req.url,'http://lex');
  const path=parsedUrl.pathname;
  if(!path.startsWith('/api/escritorio') && !path.startsWith('/api/tarefas') && path!=='/api/trabalho' && path!=='/api/entrada-processual') return false;
  const json=(code,data)=>{res.writeHead(code,deps.headers);res.end(JSON.stringify(data));};
  const profile=deps.authenticate(req);
  if(!profile) {json(401,{error:'Não autenticado'});return true;}
  const conta=typeof deps.conta==='function'?deps.conta(req):null;
  if(path==='/api/entrada-processual') {
    if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Perfil sem permissão para receber documentos processuais'});return true;}
    if(req.method!=='POST') {json(405,{error:'Método não permitido'});return true;}
    try {
      const body=await deps.body(req);
      const state=await deps.processStore.read();
      let inspection=inspectIncoming(body,state.processes);
      const leitura=await Documentos.lerTexto({nome:inspection.nome,mimeType:inspection.mimeType,buffer:decodeBase64(body.base64),lerDocx:deps.lerDocx,pdfParser:deps.pdfParser});
      const resumoLeitura={ok:leitura.ok,caracteres:leitura.caracteres||0,paginas:leitura.paginas||null,motivo:leitura.motivo||null};
      // Anexo da conversa sem processo escolhido: o LEX procura o número dentro do documento e
      // pergunta. Nada é gravado até a pessoa dizer de qual processo é.
      if(!inspection.processo&&inspection.origem==='lex_chat') {
        json(200,{ok:true,precisa_processo:true,leitura:resumoLeitura,candidatos:Documentos.processosCitados(leitura.texto,state.processes).slice(0,3).map(p=>({id:String(p.id),nome:p.nome||p.partes||null,numero:p.numero||null}))});
        return true;
      }
      if(!inspection.processo) {
        const saved=await deps.records.change('lex_process_inbox',old=>{
          const events=Array.isArray(old?.events)?old.events.slice():[];
          events.unshift({id:crypto.randomUUID(),...inspection,base64:undefined});
          return {events:events.slice(0,300),atualizado_em:new Date().toISOString()};
        });
        json(202,{ok:true,resultado:inspection,fila:true,fila_total:saved?.events?.length||1});
        return true;
      }
      const persisted=await deps.processStore.mutate(ps=>{
        const i=ps.findIndex(p=>String(p.id)===String(inspection.processo.id));
        if(i<0) throw new Error('Processo mudou durante a conferência. Atualize a tela.');
        const fresh=inspectIncoming(body,ps);
        if(!fresh.processo || String(fresh.processo.id)!==String(ps[i].id)) throw new Error('Identificação do processo mudou durante a conferência.');
        inspection=fresh;
        ps[i]=applyInspection(ps[i],inspection);
        return ps[i];
      },profile);
      const guardado=await Documentos.guardar(deps.records,{processo_id:inspection.processo.id,nome:inspection.nome,mimeType:inspection.mimeType,sha256:inspection.sha256,recebido_em:inspection.recebido_em,origem:inspection.origem,leitura});
      json(200,{ok:true,resultado:inspection,processo:persisted.value,versao:persisted.version,leitura:{...resumoLeitura,guardado:!!guardado},
        aviso:Documentos.avisoDeOutroProcesso(leitura.texto,persisted.value,state.processes),
        mensagem:inspection.novo_andamento?'Novo andamento incorporado.':inspection.status==='provavel_duplicado'?'Arquivo já conhecido; nenhum andamento duplicado foi criado.':inspection.status==='provavel_antigo'?'Arquivo recebido, mas o evento não é posterior ao último andamento.':'Arquivo recebido e registrado para conferência.'});
    } catch(e){json(e.status||422,{error:e.message});}
    return true;
  }
  // Pedido com documentos (lib/pedidos.js): juntar, dizer o que quer, mandar e acompanhar. Com ou sem processo.
  if(path==='/api/escritorio/pedidos') {
    if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Perfil sem permissão para pedidos.'});return true;}
    const P=deps.pedidos||require('./pedidos').atual();if(!P){json(503,{error:'Os pedidos não estão prontos neste servidor.'});return true;}
    if(!['GET','POST'].includes(req.method)) {json(405,{error:'Método não permitido'});return true;}
    try{
      if(req.method==='GET'&&parsedUrl.searchParams.get('documento')==='levantamento'){const casa=typeof deps.escritorio==='function'?await deps.escritorio().catch(()=>null):null;enviarWord(deps,res,await P.levantamentoEmWord(parsedUrl.searchParams.get('id'),casa));return true;}
      if(req.method==='GET'){const id=parsedUrl.searchParams.get('id');json(200,id?await P.ver(id):await P.listar());return true;}
      const b=await deps.body(req)||{},quem={perfil:profile,conta};
      if(['mandar','continuar','conferi'].includes(b.acao)&&profile==='secretaria'){json(403,{error:'O pedido está guardado. Quem manda é o advogado.'});return true;}
      const f={criar:()=>P.criar(b,quem),salvar:()=>P.salvar(b.id,b),capa:()=>P.capa(b.id,b),anexar:()=>P.anexar(b.id,b),retirar:()=>P.retirar(b.id,b.sha),conferir:()=>P.conferir(b.id),conferi:()=>P.conferi(b.id,b.sha,quem),mandar:()=>P.mandar(b.id,b,quem),continuar:()=>P.continuar(b.id,b),apagar:()=>P.apagar(b.id)}[b.acao];
      if(!f){json(400,{error:'Ação desconhecida.'});return true;}
      const {tarefa_nova,...r}=await f();json(200,r);
      if(tarefa_nova)runTaskThroughOffice(deps,tarefa_nova,profile).catch(e=>deps.log?.(e.message));
    }catch(e){json(e.status||422,{error:e.message});}
    return true;
  }
  // Planilha da carteira pelo app: ler mostra o resumo; gravar só na ordem (o mesmo motor do WhatsApp).
  if(path.startsWith('/api/escritorio/carteira/planilha')) {
    if(!['admin','advogado'].includes(profile)) {json(403,{error:'Só advogado ou administrador importa carteira.'});return true;}
    if(req.method!=='POST') {json(405,{error:'Método não permitido'});return true;}
    const importador=deps.carteiraImport;
    if(!importador) {json(503,{error:'A importação de planilha não está disponível neste servidor.'});return true;}
    try{
      const acao=path.slice('/api/escritorio/carteira/planilha'.length),b=await deps.body(req);
      if(acao&&!String(b?.id||'').trim()) {json(422,{error:'Falta o código da planilha. Mande o arquivo de novo.'});return true;}
      const r=acao===''?await importador.receber({buffer:decodeBase64(b?.base64),nome:String(b?.nome||'planilha.xlsx').slice(0,200),perfil:profile})
        :acao==='/importar'?await importador.importar({id:String(b.id),perfil:profile})
        :acao==='/descartar'?await importador.descartar({id:String(b.id),perfil:profile}):null;
      if(!r) json(404,{error:'Operação não encontrada'});
      else if(r.ok===false) json(422,{error:r.erro||'Não consegui tratar a planilha.'});
      else json(200,r);
    }catch(e){json(e.status||422,{error:e.message});}
    return true;
  }
  if(path==='/api/escritorio/datajud') {
    if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Perfil sem permissão para consultar o Datajud'});return true;}
    if(req.method!=='POST') {json(405,{error:'Método não permitido'});return true;}
    try{
      const b=await deps.body(req);
      const options={actor:profile,apiKey:deps.datajudApiKey??process.env.DATAJUD_API_KEY,fetchImpl:deps.datajudFetch||globalThis.fetch,integrityKey:deps.courtReadingIntegrityKey??process.env.COURT_READING_INTEGRITY_KEY};
      const result=b?.processo_id?await Datajud.syncProcess(deps.processStore,b.processo_id,options):await Datajud.syncRegistered(deps.processStore,options);
      json(200,result);
    }catch(e){json(e.status||422,{error:e.message});}
    return true;
  }
  if(path==='/api/escritorio/pje/avisos') {
    if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Perfil sem permissão para consultar expedientes do PJe'});return true;}
    if(req.method!=='GET') {json(405,{error:'Método não permitido'});return true;}
    const pje=deps.pje;
    if(!pje?.config?.configurado){json(200,{ok:true,configurado:false,faltando:pje?.config?.faltando||[],erro:pje?.config?.erro||null,avisos:[]});return true;}
    try{const listed=await pje.list();json(200,{ok:true,configurado:true,tribunais:pje.config.tribunais.map(t=>t.sigla),...listed});}
    catch(e){json(e.status||502,{error:e.message});}
    return true;
  }
  // Acesso do advogado ao tribunal, ligado por ele (lib/acesso-tribunal.js). O que ele digita nunca volta nem vai para registro.
  if(path==='/api/escritorio/tribunais') {
    const A=deps.acesso||require('./acesso-tribunal').atual();if(!A){json(503,{error:'A ligação com os tribunais não está pronta neste servidor.'});return true;}
    if(!['GET','POST'].includes(req.method)) {json(405,{error:'Método não permitido'});return true;}
    try{
      if(req.method==='GET'){json(200,await A.status({perfil:profile}));return true;}
      const b=await deps.body(req)||{},f={ligar:A.ligar,parar:A.parar,voltar:A.voltar,apagar:A.apagar}[b.acao];
      if(!f){json(400,{error:'Ação desconhecida.'});return true;}
      json(200,await f({sigla:b.sigla,cpf:b.cpf,senha:b.senha,autorizo:b.autorizo,perfil:profile}));
    }catch(e){json(e.status||500,{error:e.status?e.message:'Não consegui concluir agora. Tente de novo.'});}
    return true;
  }
  // Cópias de segurança do cadastro (lib/copia-carteira.js): ver e voltar é só do administrador.
  if(path==='/api/escritorio/copias') {
    if(profile!=='admin') {json(403,{error:'Só o administrador vê as cópias de segurança'});return true;}
    if(!deps.copias) {json(503,{error:'Cópia de segurança indisponível'});return true;}
    try{
      if(req.method==='GET') json(200,{ok:true,copias:await deps.copias.listar(),erro:deps.copias.estado.erro});
      else if(req.method==='POST') {const b=await deps.body(req);if(b?.confirmo!==true)json(400,{error:'Falta confirmar'});else json(200,await deps.copias.voltar({chave:b?.chave,perfil:profile}));}
      else json(405,{error:'Método não permitido'});
    }catch(e){json(e.status||503,{error:e.message});}
    return true;
  }
  if(path==='/api/escritorio/oab') {
    if(req.method==='GET'){const c=deps.pje?.config||null;json(200,{ok:true,oabs:typeof deps.oab?.get==='function'?deps.oab.get():[],diario:await comoLeDiario(deps),pje:{configurado:!!c?.configurado,eproc:[...(c?.eproc||[])],tribunais:(c?.tribunais||[]).map(t=>t.sigla)}});return true;}
    if(!['admin','advogado'].includes(profile)) {json(403,{error:'Só advogado ou administrador liga a OAB'});return true;}
    if(req.method!=='POST') {json(405,{error:'Método não permitido'});return true;}
    if(typeof deps.oab?.set!=='function'){json(503,{error:'Ligação de OAB indisponível nesta instalação'});return true;}
    try{
      const b=await deps.body(req);
      const oabs=require('./djen-monitor').parseOabInput(b?.oab||b?.oabs||'');
      if(!oabs.length){json(400,{error:'OAB inválida. Exemplo: 123456/MG'});return true;}
      const r=await deps.oab.set(oabs,{profile});
      const {oabMessage}=require('./office-queries');
      json(200,{ok:true,...r,mensagem:oabMessage(r)});
    }catch(e){json(e.status||500,{error:e.message});}
    return true;
  }
  // Decisões novas ligadas aos processos (lib/vigia-julgados.js). Aviso ao advogado: não muda processo nem fala com cliente.
  if(path==='/api/escritorio/julgados') {
    if(!['admin','advogado'].includes(profile)) {json(403,{error:'Perfil sem permissão'});return true;}
    const vigia=deps.julgados||require('./vigia-julgados').atual();
    if(!vigia) {json(503,{error:'O acompanhamento de julgados não está ligado neste servidor.'});return true;}
    try{
      if(req.method==='GET') {
        const q=new URL(req.url,'http://localhost').searchParams;
        json(200,{ok:true,avisos:await vigia.listar({processo_id:q.get('processo_id'),status:q.get('status')||'novo'})});return true;
      }
      if(req.method!=='POST') {json(405,{error:'Método não permitido'});return true;}
      const b=await deps.body(req)||{};
      if(b.acao==='registrar') json(200,{ok:true,avisos:await vigia.registrar(b.julgado||{},{perfil:profile})});
      else json(200,{ok:true,aviso:await vigia.decidir(b.id,b.decisao,{perfil:profile,conta:deps.conta?.(req)||null,nota:b.nota})});
    }catch(e){json(e.status||500,{error:e.message});}
    return true;
  }
  if(path==='/api/escritorio/processos/conferencia') {
    if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Perfil sem permissão'});return true;}
    if(req.method!=='GET') {json(405,{error:'Método não permitido'});return true;}
    try{
      const Audit=require('./carteira-audit');
      const state=await deps.processStore.read();
      const dbReq=typeof deps.sbReq==='function'?deps.sbReq:deps.records?.request;
      let orphans=[],aviso=null;
      try{orphans=await Audit.readOrphans(dbReq)}catch(e){aviso='Publicações do DJEN indisponíveis: '+e.message}
      const report=Audit.auditCarteira({processes:state.processes||[],orphans});
      json(200,{ok:true,...report,aviso,mensagem:Audit.auditMessage(report)});
    }catch(e){json(e.status||500,{error:e.message});}
    return true;
  }
  if(path==='/api/escritorio/processos/numero') {
    if(!['admin','advogado'].includes(profile)) {json(403,{error:'Só advogado ou administrador corrige número de processo'});return true;}
    if(req.method!=='POST') {json(405,{error:'Método não permitido'});return true;}
    try{
      const b=await deps.body(req);
      const {correctAndRefresh,correctionMessage}=require('./carteira-audit');
      const dbReq=typeof deps.sbReq==='function'?deps.sbReq:deps.records?.request;
      const out=await correctAndRefresh({processStore:deps.processStore,processId:b?.processo_id,numero:b?.numero,actor:profile,dbReq,pje:deps.pje});
      json(200,{ok:true,...out,mensagem:correctionMessage(out)});
    }catch(e){json(e.status||500,{error:e.message});}
    return true;
  }
  if(path==='/api/escritorio/pje/processos') {
    if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Perfil sem permissão para atualizar processos'});return true;}
    if(req.method!=='POST') {json(405,{error:'Método não permitido'});return true;}
    const pje=deps.pje;
    if(!pje?.config?.configurado){json(503,{error:'PJe (MNI) não configurado',faltando:pje?.config?.faltando||[]});return true;}
    if(!pje.config.lerProcesso){json(409,{error:require('./pje-mni').PROCESSO_FORA});return true;}
    try{
      const b=await deps.body(req);
      const {syncProcessesFromPje,syncReportMessage}=require('./pje-process-sync');
      const report=await syncProcessesFromPje({client:pje.client,processStore:deps.processStore,processId:b?.processo_id??null,oabs:(()=>{try{return require('./djen-monitor').parseOabs()}catch{return[]}})()});
      json(200,{...report,ok:true,sem_falhas:report.ok,mensagem:syncReportMessage(report)});
    }catch(e){json(e.status||502,{error:e.message});}
    return true;
  }
  if(path==='/api/escritorio/pje/sincronizar') {
    if(!['admin','advogado'].includes(profile)) {json(403,{error:'Perfil sem permissão para sincronizar o PJe'});return true;}
    if(req.method!=='POST') {json(405,{error:'Método não permitido'});return true;}
    const pje=deps.pje;
    if(!pje?.config?.configurado){json(503,{error:'PJe (MNI) não configurado',faltando:pje?.config?.faltando||[]});return true;}
    try{
      const {syncPjeAvisos}=require('./pje-monitor');
      const result=await syncPjeAvisos({client:pje.client,records:deps.records,processStore:deps.processStore});
      json(result.ok?200:502,{ok:result.ok,tribunais:result.tribunais.map(t=>({sigla:t.sigla,ok:t.ok,erro:t.erro||null,novos:t.novos.length,pendentes:t.pendentes??null}))});
    }catch(e){json(e.status||502,{error:e.message});}
    return true;
  }
  if(path==='/api/escritorio/prazos/cumprido') {
    if(!['admin','advogado'].includes(profile)) {json(403,{error:'Só advogado ou administrador baixa prazo'});return true;}
    if(req.method!=='POST') {json(405,{error:'Método não permitido'});return true;}
    try{
      const b=await deps.body(req),processoId=String(b?.processo_id||''),acao=String(b?.acao||'marcar');
      if(!processoId) throw Object.assign(new Error('Informe o processo.'),{status:400});
      if(!['marcar','desfazer'].includes(acao)) throw Object.assign(new Error('Ação de prazo inválida.'),{status:400});
      const now=new Date(),iso=now.toISOString(),br=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo'}).format(now);
      // Dia do andamento no fuso do escritório: às 22h30 de Brasília o UTC já é o dia seguinte.
      // Qual prazo foi cumprido (o processo pode ter vários abertos, um por intimação).
      const alvoDjen=b?.djen_id!=null&&String(b.djen_id).trim()?String(b.djen_id).trim():null;
      const alvoData=b?.vencimento?PrazosAbertos.civil(b.vencimento):null;
      const saved=await deps.processStore.mutate(ps=>{
        const i=ps.findIndex(p=>String(p.id)===processoId);
        if(i<0)throw Object.assign(new Error('Processo não encontrado.'),{status:404});
        const p=ps[i],andamentos=Array.isArray(p.andamentos)?p.andamentos.slice():[];
        const abertos=PrazosAbertos.prazosAbertos(p);
        if(acao==='marcar'&&abertos.length){
          const alvo=alvoDjen?abertos.find(x=>String(x.djen_id)===alvoDjen):alvoData?abertos.find(x=>x.due_at===alvoData):abertos.length===1?abertos[0]:null;
          if(!alvo){
            // Clique repetido no mesmo prazo: já foi baixado, nada muda (não baixa o seguinte).
            const cumpridos=Array.isArray(p.prazos_cumpridos)?p.prazos_cumpridos:[];
            if((alvoDjen||alvoData)&&cumpridos.some(c=>!c.desfeito_em&&(alvoDjen?String(c.djen_id)===alvoDjen:c.due_at===alvoData)))return p;
            if(!alvoDjen&&!alvoData)throw Object.assign(new Error('Este processo tem '+abertos.length+' prazos abertos ('+abertos.map(x=>PrazosAbertos.brData(x.due_at)+(x.djen_id?' — intimação nº '+x.djen_id:'')).join('; ')+'). Diga qual foi cumprido.'),{status:409});
            throw Object.assign(new Error('Esse prazo não está aberto neste processo. Atualize a tela e confira.'),{status:409});
          }
          const restantes=abertos.filter(x=>x!==alvo),actionId=crypto.randomUUID();
          const previous={prazo:p.prazo??null,prazoReal:p.prazoReal??null,dataPrazo:p.dataPrazo??null,next_action_due_at:p.next_action_due_at??null,prazos_abertos:abertos};
          andamentos.unshift({data:hojeBrasil(now),txt:'[LEX] Prazo '+alvo.due_at+(alvo.djen_id?' (intimação nº '+alvo.djen_id+')':'')+' marcado como cumprido por '+profile+'.',origem:'lex',lex_action_id:actionId});
          const registro={action_id:actionId,djen_id:alvo.djen_id??null,due_at:alvo.due_at,marcado_em:iso,marcado_por:profile};
          const base={...p,prazos_cumpridos:[registro,...(Array.isArray(p.prazos_cumpridos)?p.prazos_cumpridos:[])].slice(0,50),
            prazo_cumprido:alvo.due_at,prazo_cumprido_em:iso,prazo_cumprido_por:profile,
            prazo_baixa:{ativa:!restantes.length,action_id:actionId,vencimento:alvo.due_at,djen_id:alvo.djen_id??null,marcado_em:iso,marcado_por:profile,anterior:previous,restantes:restantes.length,depois:PrazosAbertos.digital(restantes)},
            andamentos};
          // Ainda há prazo aberto: ele vira o principal. Sem nenhum: limpa como antes.
          ps[i]=restantes.length
            ?{...base,...PrazosAbertos.camposDoPrincipal(restantes)}
            :{...base,prazos_abertos:[],prazo:'',prazoReal:'',dataPrazo:'',next_action_due_at:'',deadline_truth_resolvido_em:iso};
          return ps[i];
        }
        if(acao==='desfazer'&&Array.isArray(p?.prazo_baixa?.anterior?.prazos_abertos)){
          const baixa=p.prazo_baixa,prev=baixa.anterior;
          if(baixa.desfeito_em)throw Object.assign(new Error('Não há baixa ativa deste prazo para desfazer.'),{status:409});
          // Depois da baixa entrou ou saiu prazo: desfazer agora apagaria essa mudança.
          if(baixa.encerrada_em||PrazosAbertos.digital(abertos)!==String(baixa.depois||''))throw Object.assign(new Error('Os prazos deste processo mudaram depois da baixa; desfazer agora apagaria essa mudança. Confira os prazos abertos e, se preciso, confirme de novo pelo Diário.'),{status:409});
          andamentos.unshift({data:hojeBrasil(now),txt:'[LEX] Baixa do prazo '+String(baixa.vencimento||'')+' desfeita por '+profile+'.',origem:'lex',lex_undo_of:baixa.action_id||null});
          const cumpridos=(Array.isArray(p.prazos_cumpridos)?p.prazos_cumpridos:[]).map(c=>c.action_id&&c.action_id===baixa.action_id?{...c,desfeito_em:iso,desfeito_por:profile}:c);
          ps[i]={...p,...PrazosAbertos.camposDoPrincipal(prev.prazos_abertos),
            prazo:prev.prazo??'',dataPrazo:prev.dataPrazo??'',next_action_due_at:prev.next_action_due_at??'',
            prazos_cumpridos:cumpridos,prazo_cumprido:'',prazo_cumprido_em:'',prazo_cumprido_por:'',
            prazo_baixa:{...baixa,ativa:false,desfeito_em:iso,desfeito_por:profile},andamentos};
          return ps[i];
        }
        if(acao==='marcar'){
          if(p?.prazo_baixa?.ativa===true)return p; // idempotente
          const truth=p?.deadline_truth&&typeof p.deadline_truth==='object'&&p.deadline_truth.legal_truth===true?p.deadline_truth:null;
          const due=String(truth?.due_at||p.prazoReal||p.prazo||p.dataPrazo||p.next_action_due_at||'').trim();
          if(!due)throw Object.assign(new Error('Este processo não tem prazo confirmado para baixar.'),{status:409});
          const actionId=crypto.randomUUID();
          const previous={
            prazo:p.prazo??null,prazoReal:p.prazoReal??null,dataPrazo:p.dataPrazo??null,next_action_due_at:p.next_action_due_at??null
          };
          andamentos.unshift({data:hojeBrasil(now),txt:'[LEX] Prazo '+due+' marcado como cumprido por '+profile+'.',origem:'lex',lex_action_id:actionId});
          ps[i]={...p,prazo:'',prazoReal:'',dataPrazo:'',next_action_due_at:'',
            prazo_cumprido:due,prazo_cumprido_em:iso,prazo_cumprido_por:profile,
            deadline_truth_resolvido_em:truth?iso:p.deadline_truth_resolvido_em||null,
            prazo_baixa:{ativa:true,action_id:actionId,vencimento:due,marcado_em:iso,marcado_por:profile,anterior:previous},
            andamentos};
          return ps[i];
        }
        const baixa=p?.prazo_baixa;
        if(!baixa?.ativa)throw Object.assign(new Error('Não há baixa ativa deste prazo para desfazer.'),{status:409});
        const prev=baixa.anterior||{},actionId=baixa.action_id||null;
        andamentos.unshift({data:hojeBrasil(now),txt:'[LEX] Baixa do prazo '+String(baixa.vencimento||'')+' desfeita por '+profile+'.',origem:'lex',lex_undo_of:actionId});
        ps[i]={...p,
          prazo:prev.prazo??'',prazoReal:prev.prazoReal??'',dataPrazo:prev.dataPrazo??'',next_action_due_at:prev.next_action_due_at??'',
          prazo_cumprido:'',prazo_cumprido_em:'',prazo_cumprido_por:'',
          deadline_truth_resolvido_em:'',
          prazo_baixa:{...baixa,ativa:false,desfeito_em:iso,desfeito_por:profile},
          andamentos};
        return ps[i];
      },profile);
      json(200,{ok:true,acao,processo:saved.value,em:iso,data:br});
    }catch(e){json(e.status||422,{error:e.message});}
    return true;
  }
  if(path==='/api/escritorio/prazos/cunhar') {
    const dbReq=typeof deps.sbReq==='function'?deps.sbReq:deps.records?.request;
    if(typeof dbReq!=='function') {json(503,{error:'Persistência de prazos indisponível'});return true;}
    if(req.method==='GET'){
      if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Perfil sem permissão para consultar a fila de prazos'});return true;}
      try{
        const items=await DjenMonitor.listPendingMint(dbReq,Number(parsedUrl.searchParams.get('limit'))||100);
        json(200,{ok:true,total:items.length,items});
      }catch(e){json(e.status||422,{error:e.message});}
      return true;
    }
    if(req.method==='POST'){
      if(!['admin','advogado'].includes(profile)) {json(403,{error:'Perfil sem permissão para confirmar prazo jurídico'});return true;}
      try{
        const b=await deps.body(req);
        const result=await DeadlineAuthorization.confirmDjenDeadline({
          processStore:deps.processStore,sbReq:dbReq,djenId:b?.djen_id,dueAt:b?.due_at,humanId:profile,
          regime:b?.regime||'manual',note:b?.observacao||'',suggestionSourceHash:b?.suggestion_source_hash||null,
          integrityKey:deps.courtReadingIntegrityKey??process.env.COURT_READING_INTEGRITY_KEY,
          maxAgeMs:Number.isFinite(deps.deadlineAuthorizationMaxAgeMs)?deps.deadlineAuthorizationMaxAgeMs:undefined,
          // Leitura com mais de 36 h: relê a intimação no Diário antes de confirmar.
          refreshCommunication:row=>DjenMonitor.refreshCommunication({sbReq:dbReq,row,clientOptions:{base:process.env.DJEN_BASE,gatewayKey:process.env.DJEN_GATEWAY_KEY,...(deps.djenClientOptions||{})}})
        });
        json(200,result);
      }catch(e){json(e.status||422,{error:e.message});}
      return true;
    }
    json(405,{error:'Método não permitido'});return true;
  }
  // Conta de prazo com a conta à mostra: não grava nada nem vira prazo confirmado.
  if(path==='/api/escritorio/prazos/calcular') {
    if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Perfil sem permissão'});return true;}
    if(req.method!=='POST') {json(405,{error:'Método não permitido'});return true;}
    try{
      const b=await deps.body(req);
      json(200,{ok:true,conta:require('./conta-prazo').contaDePrazo(b||{})});
    }catch(e){json(e.status||422,{error:e.message});}
    return true;
  }
  // Intimações do Diário a tratar (lib/djen-tratamento.js): a lista e os atos do titular.
  if(path==='/api/escritorio/intimacoes') {
    if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Perfil sem permissão para ver as intimações'});return true;}
    if(req.method!=='GET') {json(405,{error:'Método não permitido'});return true;}
    try{
      const now=new Date(),recentes=/[?&]ver=recentes\b/.test(String(req.url||''));
      const [lista,leitura]=await Promise.all([recentes?DjenTratamento.listarRecentes(deps,{now}):DjenTratamento.listarPendentes(deps,{now}),DjenTratamento.lerLeitura(deps,{now})]);
      json(200,{...lista,leitura});
    }catch(e){json(e.status||503,{error:e.message});}
    return true;
  }
  // Para a tela Prazos: o que o Diário trouxe com data estimada e ninguém confirmou, e o que saiu sem texto.
  if(path==='/api/escritorio/prazos/estimados') {
    if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Perfil sem permissão para ver os prazos'});return true;}
    if(req.method!=='GET') {json(405,{error:'Método não permitido'});return true;}
    try{json(200,{ok:true,...DjenTratamento.estimados(await DjenTratamento.listarPendentes(deps,{now:new Date()}))})}
    catch(e){json(e.status||503,{error:e.message});}
    return true;
  }
  // O que falta conferir, num lugar só: em sigilo, com atraso, prazo sem confirmar e leitura do Diário com falha.
  if(path==='/api/escritorio/pendencias') {
    if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Perfil sem permissão para ver as pendências'});return true;}
    if(req.method!=='GET') {json(405,{error:'Método não permitido'});return true;}
    try{
      const now=new Date(),[lista,leitura,rel]=await Promise.all([DjenTratamento.listarPendentes(deps,{now}),DjenTratamento.lerLeitura(deps,{now}),deps.records.read('lex_releitura_diario').catch(()=>null)]);
      json(200,{ok:true,...DjenTratamento.pendencias(lista),leitura,semanas_sem_reler:(rel?.value?.falhas||[]).length});
    }catch(e){json(e.status||503,{error:e.message});}
    return true;
  }
  if(path==='/api/escritorio/intimacoes/texto') {
    if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Perfil sem permissão para ver as intimações'});return true;}
    if(req.method!=='GET') {json(405,{error:'Método não permitido'});return true;}
    try{const id=parsedUrl.searchParams.get('id');json(200,{ok:true,...await DjenTratamento.textoInteiro(deps,id)});require('./avisos-publicacao').abrir(deps.records,id,{por:profile,onde:'lex'}).catch(()=>{})}catch(e){json(e.status||503,{error:e.message});}
    return true;
  }
  if(path==='/api/escritorio/intimacoes/tratar'||path==='/api/escritorio/intimacoes/reabrir') {
    if(!['admin','advogado'].includes(profile)) {json(403,{error:'Só o advogado ou o administrador pode tratar intimação'});return true;}
    if(req.method!=='POST') {json(405,{error:'Método não permitido'});return true;}
    try{
      const b=await deps.body(req);
      const out=path.endsWith('/reabrir')
        ?await DjenTratamento.reabrir(deps,{djenId:b?.djen_id,perfil:profile,now:new Date()})
        :await DjenTratamento.tratar(deps,{djenId:b?.djen_id,acao:b?.acao,motivo:b?.motivo||'',perfil:profile,autor:deps.conta?.(req)?.nome,now:new Date()});
      json(out.ok===false?409:200,out.ok===false?{...out,error:out.erro}:out);
    }catch(e){json(e.status||422,{error:e.message});}
    return true;
  }
  // A conversa do titular com o LEX (Telegram e WhatsApp). É particular: só o administrador lê.
  // Continuar pelo app a conversa do Telegram: além do administrador, exige aparelho ligado pelo titular.
  if(path==='/api/escritorio/conversa/aparelho'||path==='/api/escritorio/conversa/continuar'){
    if(profile!=='admin'){json(403,{error:'Só o administrador usa esta conversa'});return true}
    if(req.method!=='POST'){json(405,{error:'Método não permitido'});return true}
    if(!deps.retomada){json(503,{error:'Indisponível agora.'});return true}
    try{
      const b=await deps.body(req)||{},r=deps.retomada;
      if(path.endsWith('/continuar'))json(200,await r.enviar(b));
      else if(b.acao==='conferir')json(200,{ok:true,ligado:await r.ligado(b.chave)});
      else if(b.acao==='codigo')json(200,await r.pedirCodigo());
      else if(b.acao==='ligar')json(200,await r.ligar(b.codigo));
      else if(b.acao==='desligar')json(200,await r.desligar(b.chave));
      else json(400,{error:'Pedido inválido.'});
    }catch(e){json(e.status||503,{error:e.status?e.message:'Não consegui confirmar. Confira no Telegram antes de repetir.'})}
    return true;
  }
  if(path==='/api/escritorio/conversa') {
    if(profile!=='admin') {json(403,{error:'Só o administrador vê esta conversa'});return true;}
    if(req.method!=='GET') {json(405,{error:'Método não permitido'});return true;}
    if(!deps.conversa) {json(503,{error:'Conversa indisponível'});return true;}
    try{
      const g=k=>parsedUrl.searchParams.get(k)||undefined;
      json(200,g('canal')?await deps.conversa.ler({canal:g('canal'),pagina:g('pagina'),versao:g('versao')}):await deps.conversa.resumo());
    }catch(e){json(e.status||503,{error:e.status?e.message:'Não consegui ler a conversa agora. Tente de novo.'});}
    return true;
  }
  // Setores e agentes: quantos casos cada setor tem e a lista dele, em partes (lib/setores-tela.js). Só leitura.
  if(path==='/api/escritorio/setores') {
    if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Perfil sem permissão para ver os setores'});return true;}
    if(req.method!=='GET') {json(405,{error:'Método não permitido'});return true;}
    try{
      const Tela=require('./setores-tela'),g=k=>String(parsedUrl.searchParams.get(k)||'').slice(0,200),{processes}=await deps.processStore.read();
      if(g('setor')) {json(200,Tela.listar(processes,{setor:g('setor'),q:g('q'),filtro:g('filtro'),pagina:g('pagina')}));return true;}
      const [tarefas,contatos]=await Promise.all([Promise.resolve(deps.engine?.list?.()).then(x=>x||[]).catch(()=>[]),listUnifiedReception(deps,'aguardando_advogado').catch(()=>null)]);
      const ia=process.env.LEX_AI_NO_CREDIT==='1'?(process.env.LEX_AI_SEM_IA_MOTIVO==='teto'?'teto_atingido':'sem_credito'):typeof deps.aiAvailable==='function'&&!deps.aiAvailable()?'sem_chave':'disponivel';
      json(200,Tela.visao(processes,{tarefas,conversas:contatos?contatos.length:null,ia,tribunalLigado:deps.pje?.config?.configurado===true}));
    }catch(e){json(e.status||503,{error:e.message});}
    return true;
  }
  // O que fazer com o que saiu no Diário e a ficha por cliente (lib/carteira-diario.js). Ver não grava nada.
  if(path==='/api/escritorio/providencias'||path.startsWith('/api/escritorio/providencias/')||path==='/api/escritorio/carteira/diario') {
    if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Perfil sem permissão para ver as publicações'});return true;}
    try{
      const Carteira=require('./carteira-diario'),now=new Date(),acao=path.slice('/api/escritorio/providencias'.length);
      if(req.method==='GET'&&path==='/api/escritorio/providencias'){
        const [painel,leitura]=await Promise.all([Carteira.montarPainel(deps,{now}),DjenTratamento.lerLeitura(deps,{now})]);
        json(200,{...painel,leitura});return true;
      }
      if(req.method==='GET'&&acao==='/ler'&&path!=='/api/escritorio/carteira/diario') {const id=parsedUrl.searchParams.get('id');json(200,await Carteira.verPublicacao(deps,id,{now}));require('./avisos-publicacao').abrir(deps.records,id,{por:profile,onde:'lex'}).catch(()=>{});return true;}
      if(req.method==='GET'&&acao==='/resumo'&&path!=='/api/escritorio/carteira/diario') {json(200,await Carteira.resumoDoProcesso(deps,{cnj:parsedUrl.searchParams.get('cnj'),id:parsedUrl.searchParams.get('id')},{now}));return true;}
      if(req.method!=='POST') {json(405,{error:'Método não permitido'});return true;}
      const b=await deps.body(req);
      if(path==='/api/escritorio/carteira/diario') json(200,b?.acao==='desfazer'?await Carteira.desfazerFichas(deps,{perfil:profile,now}):b?.acao==='confirmar_nome'?await Carteira.decidirNome(deps,{cnjs:b?.cnjs,decisao:b?.decisao,perfil:profile,now}):b?.acao==='nome'?await Carteira.informarNome(deps,{cnj:b?.cnj,nome:b?.nome,perfil:profile,now}):await Carteira.criarFichas(deps,{cnjs:b?.cnjs||null,perfil:profile,now}));
      else if(acao==='/marcar') json(200,await DjenTratamento.tratarLote(deps,{ids:b?.ids,acao:b?.acao,motivo:b?.motivo||'',perfil:profile,autor:deps.conta?.(req)?.nome,now}));
      else if(acao==='/desfazer') json(200,await DjenTratamento.reabrirLote(deps,{ids:b?.ids,perfil:profile,now}));
      else if(acao==='/dia') json(200,await DjenTratamento.anotarDia(deps,{ids:b?.ids,data:b?.data,hora:b?.hora,local:b?.local,perfil:profile,now}));
      else if(acao==='/avisado') json(200,await DjenTratamento.marcarAvisado(deps,{ids:b?.ids,desfazer:b?.desfazer===true,perfil:profile,now}));
      else json(404,{error:'Rota não encontrada'});
    }catch(e){json(e.status||503,{error:e.message});}
    return true;
  }
  // Procuração e declaração pela tela: o mesmo modelo fixo do Telegram, preenchido com a ficha. Sem IA.
  if(path==='/api/escritorio/cadastro/documento') {
    if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Perfil sem permissão para gerar documento do cliente'});return true;}
    if(req.method!=='POST') {json(405,{error:'Método não permitido'});return true;}
    try{
      const Docs=require('./documentos-cliente'),Q=require('./qualificacao'),b=await deps.body(req),tipo=String(b?.tipo||'');
      if(!Docs.TIPOS[tipo])throw new Error('Escolha a procuração ou a declaração.');
      const dados={},recusados=[];
      for(const [k,v] of Object.entries(b?.dados||{})){if(!Q.NOME_CAMPO[k]||!String(v||'').trim())continue;const x=Q.valorDe(k,v);if(x)Object.assign(dados,x);else recusados.push(Q.NOME_CAMPO[k])}
      if(recusados.length)throw new Error('Confira: '+recusados.join(', ')+'.');
      const escritorio=typeof deps.escritorio==='function'?await deps.escritorio():{};
      let d;const salvo=await deps.processStore.mutate(ps=>{
        const i=ps.findIndex(p=>String(p.id)===String(b?.processo_id));if(i<0)throw new Error('Processo não encontrado na carteira.');
        let p={...ps[i],...dados,...(dados.cpf?{documento:dados.cpf,tipo_pessoa:'PF'}:{})};
        d=Docs.montar(tipo,p,{escritorio});if(!d.ok)throw new Error(d.motivo);
        if(Pipeline.stageOf(ps[i])==='cadastro')p=require('./cadastro-conversa').gerado(p,tipo,deps.exigencias);
        ps[i]=require('./passagens').registrar(p,{de:'cadastro',para:Pipeline.stageOf(ps[i]),agente:'Cadastro',motivo:'Fiz a '+Docs.TIPOS[tipo].nome+', para o cliente assinar.',por:profile,em:new Date().toISOString()});return ps[i];
      },profile);
      json(200,{ok:true,arquivo:d.arquivo,base64:Docs.docx(d).toString('base64'),faltam:d.faltam,falta_escritorio:d.falta_escritorio,avisos:d.avisos,processo:salvo.value});
    }catch(e){json(e.status||422,{error:e.message});}
    return true;
  }
  if(path==='/api/escritorio/cadastro/conferir') {
    if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Perfil sem permissão para conferir cadastro'});return true;}
    if(req.method!=='POST') {json(405,{error:'Método não permitido'});return true;}
    try{
      const b=await deps.body(req);
      if(!b?.processo_id) throw new Error('Informe o processo para conferência.');
      const processo=await Pipeline.confirmAndForwardRegistration(deps.processStore,b.processo_id,b.checklist,profile);
      const check=Pipeline.checklistStatus(processo);
      json(200,{ok:true,processo,conferido:check.conferido,pendentes:check.pendentes,documentos_faltantes:check.faltando||null,bloqueio_peca:!check.conferido,setor:Pipeline.stageOf(processo)});
    }catch(e){json(e.status||422,{error:e.message});}
    return true;
  }
  if(path==='/api/escritorio/distribuir') {
    if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Perfil sem permissão para confirmar distribuição'});return true;}
    if(req.method!=='POST') {json(405,{error:'Método não permitido'});return true;}
    try{
      const b=await deps.body(req),processoId=b?.processo_id;
      if(!processoId) throw new Error('Informe o processo para confirmar a distribuição.');
      const destinoLegado=String(b.setor||'judicial').trim().toLowerCase(),numero=String(b.numero||'').trim();
      const saved=await deps.processStore.mutate(ps=>{
        const i=ps.findIndex(p=>String(p.id)===String(processoId));
        if(i<0) throw Object.assign(new Error('Processo não encontrado.'),{status:404});
        if(Pipeline.stageOf(ps[i])!=='iniciais') throw new Error('A distribuição só pode ser confirmada quando o caso estiver em Iniciais.');
        const current={...ps[i],office_stage:'iniciais',fluxo_setor:'iniciais'};
        const distributed=Workflow.distribute(current,{setor:destinoLegado,numero});
        const destinoOffice=destinoLegado==='entregue'?'concluidos':'processos';
        ps[i]=Pipeline.handoff(distributed,destinoOffice,{actor:profile,agent:'LEX Distribuição',reason:destinoLegado==='entregue'?'Entrega confirmada':'Distribuição confirmada; protocolo '+String(distributed.numero||numero)});
        return ps[i];
      },profile);
      const processo=saved.value;
      json(200,{ok:true,processo,setor:Pipeline.stageOf(processo),numero:processo.numero||null,status:processo.status||null,setores:Pipeline.summary(saved.processes)});
    }catch(e){json(e.status||422,{error:e.message});}
    return true;
  }
  const secretariaPodePreparar=profile==='secretaria'&&path==='/api/escritorio/preparacao'&&req.method==='POST';
  const secretariaPodeRecepcao=profile==='secretaria'&&path.startsWith('/api/escritorio/recepcao');
  const secretariaPodeRecibos=profile==='secretaria'&&path==='/api/escritorio/recibos'&&req.method==='GET';
  if(!['admin','advogado'].includes(profile) && !secretariaPodePreparar && !secretariaPodeRecepcao && !secretariaPodeRecibos) {json(403,{error:'Acesso restrito ao responsável jurídico'});return true;}
  try {
    if(path==='/api/escritorio/recepcao' && req.method==='GET') {
      if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Recepção restrita à equipe autorizada'});return true;}
      const filter=String(parsedUrl.searchParams.get('status')||'aguardando_advogado');
      const rows=await listUnifiedReception(deps,filter);
      json(200,{ok:true,status:filter,contatos:rows,canais:['whatsapp','telegram']});
    } else if(path==='/api/escritorio/recepcao/historico' && req.method==='GET') {
      if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Recepção restrita à equipe autorizada'});return true;}
      const origem=String(parsedUrl.searchParams.get('origem')||'').toLowerCase();
      const id=String(parsedUrl.searchParams.get('id')||'').replace(/\D/g,'');
      if(!['whatsapp','telegram'].includes(origem)||!id) throw new Error('Informe canal e contato.');
      if(origem==='telegram'&&!foraOTitular(deps)({id})){json(403,{error:'Conversa particular.'});return true}
      let historico=[];
      if(origem==='whatsapp') historico=(await receptionStore.history(id,{limit:50})).slice().reverse();
      else {
        const row=(await deps.records.read('lex_recepcao_telegram_'+id))?.value;
        if(!row) throw Object.assign(new Error('Contato não encontrado na recepção.'),{status:404});
        historico=Array.isArray(row.history)?row.history.slice(-50):[];
      }
      json(200,{ok:true,origem,id,historico});
    } else if(path==='/api/escritorio/recepcao/comandos' && req.method==='GET') {
      if(!deps.channelOutbox) {json(503,{error:'Fila de comandos do LEX indisponível'});return true;}
      const origem=String(parsedUrl.searchParams.get('origem')||'').toLowerCase();
      const id=String(parsedUrl.searchParams.get('id')||'').replace(/\D/g,'');
      if(origem==='telegram'&&!foraOTitular(deps)({id})){json(403,{error:'Conversa particular.'});return true}
      const jobs=await deps.channelOutbox.listForContact(origem,id);
      json(200,{ok:true,jobs:jobs.map(publicCommandJob)});
    } else if(path==='/api/escritorio/recepcao/comando' && req.method==='POST') {
      if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Recepção restrita à equipe autorizada'});return true;}
      if(!deps.channelOutbox) {json(503,{error:'Fila de comandos do LEX indisponível'});return true;}
      const body=await deps.body(req),origem=String(body?.origem||'').toLowerCase();
      const id=String(body?.id||body?.numero||'').replace(/\D/g,''),comando=String(body?.comando||'').trim();
      if(!['whatsapp','telegram'].includes(origem)||!id) throw new Error('Informe canal e contato.');
      if(origem==='telegram'&&!foraOTitular(deps)({id})){json(403,{error:'Conversa particular.'});return true}
      if(!comando||comando.length>3500) throw new Error('Dê uma ordem ao LEX de até 3500 caracteres.');
      const rows=await activeUnifiedReception(deps);
      const target=rows.find(row=>row.origem===origem&&String(row.id)===id);
      if(!target) throw Object.assign(new Error('Contato não encontrado na Recepção ativa.'),{status:404});
      let historico=[];
      if(origem==='whatsapp') historico=await (deps.receptionStore||receptionStore).history(id,{limit:20});
      else historico=((await deps.records.read('lex_recepcao_telegram_'+id))?.value?.history||[]).slice(-20);
      const job=await deps.channelOutbox.enqueue({
        origem,id,nome:target.nome,comando,historico,profile,
        request_id:body?.request_id||req.headers?.['x-request-id']||undefined
      });
      json(202,{ok:true,job:publicCommandJob(job)});
    } else if(/^\/api\/escritorio\/recepcao\/comando\/[^/]+$/.test(path) && req.method==='GET') {
      if(!deps.channelOutbox) {json(503,{error:'Fila de comandos do LEX indisponível'});return true;}
      const jobId=decodeURIComponent(path.split('/').pop());
      const job=await deps.channelOutbox.read(jobId);
      if(!job) {json(404,{error:'Ordem não encontrada'});return true;}
      json(200,{ok:true,job:publicCommandJob(job)});
    } else if(/^\/api\/escritorio\/recepcao\/comando\/[^/]+\/confirmar$/.test(path) && req.method==='POST') {
      if(!deps.channelOutbox) {json(503,{error:'Fila de comandos do LEX indisponível'});return true;}
      const parts=path.split('/'),jobId=decodeURIComponent(parts[parts.length-2]),body=await deps.body(req);
      const job=await deps.channelOutbox.confirm(jobId,{texto:body?.texto});
      json(202,{ok:true,job:publicCommandJob(job)});
    } else if(/^\/api\/escritorio\/recepcao\/comando\/[^/]+\/cancelar$/.test(path) && req.method==='POST') {
      if(!deps.channelOutbox) {json(503,{error:'Fila de comandos do LEX indisponível'});return true;}
      const parts=path.split('/'),jobId=decodeURIComponent(parts[parts.length-2]);
      const job=await deps.channelOutbox.cancel(jobId);
      json(200,{ok:true,job:publicCommandJob(job)});
    } else if(path==='/api/escritorio/recepcao/responder' && req.method==='POST') {
      if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Recepção restrita à equipe autorizada'});return true;}
      const body=await deps.body(req),origem=String(body?.origem||'').toLowerCase();
      const id=String(body?.id||body?.numero||'').replace(/\D/g,''),texto=String(body?.texto||'').trim();
      if(!['whatsapp','telegram'].includes(origem)||!id) throw new Error('Informe canal e contato.');
      if(origem==='telegram'&&!foraOTitular(deps)({id})){json(403,{error:'Conversa particular.'});return true}
      if(!texto||texto.length>3500) throw new Error('Informe o texto exato, de até 3500 caracteres.');
      // Só para quem está na Recepção ativa (como /recepcao/comando): nada de mandar
      // mensagem para qualquer número digitado.
      const rowsResp=await activeUnifiedReception(deps);
      if(!rowsResp.some(row=>row.origem===origem&&String(row.id)===id)) {json(404,{error:'Contato não encontrado na Recepção ativa. Nada foi enviado.'});return true;}
      // Quem pediu para não receber mais mensagens (SAIR/PARE) não recebe por aqui.
      if(origem==='whatsapp'){
        const permitido=deps.whatsappAutomaticAllowed||require('./integration-status').whatsappAutomaticAllowed;
        let pode=false;try{pode=await permitido(id)===true}catch{pode=false}
        if(!pode){json(409,{error:'Este contato pediu para não receber mais mensagens (ou não consegui confirmar no banco). Nada foi enviado. Se ele voltou a pedir contato, libere com /liberar '+id+' no WhatsApp do titular e tente de novo.'});return true;}
      }
      const deliver=deps.channelDelivery||sendChannel;
      const sent=await deliver({origem,id,texto});
      if(sent!==true) {json(502,{error:'Envio não confirmado pelo provedor. Nada foi registrado como enviado.'});return true;}
      if(origem==='whatsapp') await receptionStore.appendEvent({numero:id,direcao:'saida_operador',texto});
      else await deps.records.change('lex_recepcao_telegram_'+id,row=>{
        if(!row) throw Object.assign(new Error('Contato não encontrado na recepção.'),{status:404});
        return {...row,requiresApproval:false,history:[...(row.history||[]),{direcao:'saida_operador',texto,criado_em:new Date().toISOString()}].slice(-50),atualizado_em:new Date().toISOString()};
      });
      json(200,{ok:true,origem,id,enviado:true});
    } else if(path==='/api/escritorio/recepcao/arquivar' && req.method==='POST') {
      if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Recepção restrita à equipe autorizada'});return true;}
      const body=await deps.body(req),origem=String(body?.origem||'whatsapp').toLowerCase();
      const id=String(body?.id||body?.numero||'').replace(/\D/g,'');
      if(origem==='whatsapp') {
        // Telefone brasileiro ou código LID (contato que chegou sem número visível).
        if(!/^(55\d{10,11}|\d{14,20})$/.test(id)) {json(422,{error:'Número de WhatsApp inválido'});return true;}
        if(!await receptionStore.archive(id)) {json(404,{error:'Contato não encontrado na fila'});return true;}
      } else if(origem==='telegram') {
        if(!/^\d{1,20}$/.test(id)) throw new Error('ID de Telegram inválido.');
        const row=(await deps.records.read('lex_recepcao_telegram_'+id))?.value;
        if(!row) {json(404,{error:'Contato não encontrado na fila'});return true;}
        await deps.records.change('lex_recepcao_telegram_'+id,old=>({...old,status:'arquivado',arquivado_em:new Date().toISOString(),atualizado_em:new Date().toISOString()}));
      } else throw new Error('Canal de recepção inválido.');
      json(200,{ok:true,origem,id,status:'arquivado'});
    } else if(path==='/api/escritorio' && req.method==='GET') {
      const office=(await deps.records.read('lex_office'))?.value||{};
      json(200,{ok:true,escritorio:office,isolamento:'instancia_dedicada',configurado:!!(office.nome&&office.registro&&office.responsavel)});
    } else if(path==='/api/escritorio' && req.method==='POST') {
      if(profile!=='admin') {json(403,{error:'Somente administrador configura o escritório'});return true;}
      const body=await deps.body(req);const office={};
      for(const k of ['nome','responsavel','registro','endereco','telefone','email']) office[k]=String(body[k]||'').trim().slice(0,300);
      if(!office.nome || !office.responsavel || !office.registro) throw new Error('Informe escritório, advogado responsável e inscrição profissional.');
      const result=await deps.records.change('lex_office',old=>({...office,id:old?.id||crypto.randomUUID(),configurado:true,atualizado_em:new Date().toISOString()}));
      deps.setOffice(result);json(200,{ok:true,escritorio:result});
    } else if(path==='/api/escritorio/preparacao' && req.method==='POST') {
      const b=await deps.body(req);const c=b.caso;
      if(!c?.id || !c.nome) throw new Error('Caso e nome obrigatórios.');
      const pessoa=normalizePartyProfile(c);
      const result=await deps.processStore.mutate(ps=>{
        const i=ps.findIndex(p=>String(p.id)===String(c.id));
        if(i>=0 && Workflow.sector(ps[i])!=='autuacao' && !['cadastro','iniciais'].includes(Pipeline.stageOf(ps[i]))) throw new Error('Este caso já saiu da preparação. Atualize a tela.');
        const prep={...c,...pessoa};
        const old=i>=0?ps[i]:{};
        const p={...old,id:c.id,nome:String(c.nome),setor:'autuacao',status:c.status||'EM_PREP',office_stage:'cadastro',fluxo_setor:'cadastro',
          area:c.area||'',numero:c.numero||'',partes:c.partes||'',tribunal:c.tribunal||'',descricao:c.obs||c.descricao||'',
          docsFaltantes:c.faltando||'',tipo_pessoa:pessoa.tipo_pessoa,cpf:pessoa.cpf,cnpj:pessoa.cnpj,documento:pessoa.documento,
          nome_completo:pessoa.nome_completo,razao_social:pessoa.razao_social,nome_fantasia:pessoa.nome_fantasia,
          representante:pessoa.representante,filiais:pessoa.filiais,preparacao:prep,cadastro_conferido:false,bloqueio_peca:true,checklist_cadastro:old.checklist_cadastro||{},atualizado_em:new Date().toISOString()};
        if(Array.isArray(b.documentos))p.arquivos=b.documentos;
        if(i<0)ps.push(p);else ps[i]=p;
        return p;
      },profile);
      json(200,{ok:true,processo:result.value,processos:result.processes,versao:result.version,setores:Pipeline.summary(result.processes)});
    } else if(path==='/api/escritorio/mover' && req.method==='POST') {
      const b=await deps.body(req);
      if(!b?.processo_id || !b?.destino) throw new Error('Informe processo e setor de destino.');
      const motivo=String(b.motivo||'').trim();
      if(!motivo) throw new Error('Informe o motivo da transferência.');
      const processo=await Pipeline.moveProcess(deps.processStore,b.processo_id,b.destino,{actor:profile,agent:'LEX Coordenador',reason:motivo,allowReopen:b.reabrir===true});
      const state=await deps.processStore.read();
      json(200,{ok:true,processo,setor:Pipeline.stageOf(processo),setores:Pipeline.summary(state.processes)});
    } else if(path==='/api/escritorio/recibos' && req.method==='GET') {
      if(!['admin','advogado','secretaria'].includes(profile)) {json(403,{error:'Recibos restritos à equipe autorizada'});return true;}
      // Recibos do dia: só registros gravados (outbox, recepção, andamentos, prazos, tarefas).
      const receptionStore=deps.reception||deps.receptionStore||(()=>{try{return require('./whatsapp-reception-store').createReceptionStore()}catch{return null}})();
      const r=await executeOfficeQuery({...deps,reception:receptionStore},{action:'daily_receipts'},{now:new Date(),profile});
      json(200,{ok:true,...r.result,mensagem:r.message});
    } else if(path==='/api/trabalho' && req.method==='GET') {
      recoverAndRunTasks(deps,profile).catch(e=>deps.log?.(e.message));
      const state=await deps.processStore.read();
      const tasks=await deps.engine.list();
      const notices=(await deps.records.read('lex_notifications'))?.value?.events||[];
      const dbReq=typeof deps.sbReq==='function'?deps.sbReq:deps.records?.request;
      let cunhar=[],deadlineError=null,intimacoes=null;
      if(typeof dbReq==='function'){
        try{cunhar=await DjenMonitor.listPendingMint(dbReq,100)}catch(e){deadlineError=e.message}
        // O que falta tratar do Diário (casadas sem prazo confirmado + processos não cadastrados).
        try{const r=await DjenTratamento.listarPendentes(deps,{now:new Date()});intimacoes={total:r.total,orfas:r.orfas,urgentes:r.urgentes}}
        catch(e){intimacoes={erro:e.message}}
      }
      const integrityKey=deps.courtReadingIntegrityKey??process.env.COURT_READING_INTEGRITY_KEY;
      const deadlineWatch=DeadlineWatch.watchlist(state.processes,new Date(),[],[],{integrityKey});
      const todosPrazos=deadlineWatch.filter(x=>x.deadline_legal_truth&&x.days_to_due!=null);
      const correndo=todosPrazos.filter(x=>x.days_to_due<=5);
      const vigia=(await deps.records.read('lex_deadline_daily_job'))?.value||null;
      const iaConfigurada=deps.aiAvailable();
      const iaEstado=process.env.LEX_AI_NO_CREDIT==='1'?(process.env.LEX_AI_SEM_IA_MOTIVO==='teto'?'teto_atingido':'sem_credito'):iaConfigurada?'disponivel':'sem_chave';
      json(200,{ok:true,contagens:{...Workflow.summary(state.processes),setores:Pipeline.summary(state.processes)},versao:state.version,
        tarefas:tasks.map(({resultado,...task})=>({...task,tem_documento:!!resultado})),avisos:notices.length,
        prazos:{cunhar,correndo,todos:todosPrazos,vigia,erro:deadlineError,intimacoes},
        atualizacao:'banco',ia_configurada:iaConfigurada,ia_estado:iaEstado,
        capacidades_operacionais:['recepcao','cadastro','processos','prazos','movimentacao','comunicacao'],
        capacidades_ia:['analise','redacao','jurisprudencia','pericia_analitica'],
        versao_aplicacao:'2026.09.24-concierge'});
    } else if(path==='/api/tarefas' && req.method==='POST') {
      const {pedido_id:_,...input}=await deps.body(req)||{}; // pedido com documentos nasce só em /api/escritorio/pedidos
      await assertTaskGate(deps,input);
      const task=await deps.engine.submit(input,profile,{conta});
      json(202,{ok:true,tarefa:task});
      runTaskThroughOffice(deps,task,profile).catch(e=>deps.log?.(e.message));
    } else if(path==='/api/tarefas' && req.method==='GET') {
      const id=parsedUrl.searchParams.get('id');
      const task=await deps.engine.get(id);
      if(!task) json(404,{error:'Tarefa não encontrada'});else json(200,{ok:true,tarefa:task});
    } else if(path==='/api/tarefas/retomar' && req.method==='POST') {
      const b=await deps.body(req);
      const existing=await deps.engine.get(b.id);
      if(!existing) throw Object.assign(new Error('Tarefa não encontrada.'),{status:404});
      if(!existing.pedido_id)await assertTaskGate(deps,existing);
      const task=await deps.engine.retry(b.id);json(202,{ok:true});
      runTaskThroughOffice(deps,task,profile).catch(e=>deps.log?.(e.message));
    } else if(path==='/api/tarefas/devolver' && req.method==='POST') {
      const b=await deps.body(req);const motivo=String(b.motivo||'').trim();
      const current=await deps.engine.get(b.id);
      if(!current) throw Object.assign(new Error('Tarefa não encontrada.'),{status:404});
      const destino=['pericia','quesitos'].includes(current.tipo)?'pericia':'pecas',comPedido=!!current.pedido_id;
      const task=await deps.engine.returnForCorrection(b.id,motivo,profile,{conta});
      const processo=comPedido?null:await Pipeline.moveProcess(deps.processStore,task.processo_id,destino,{actor:profile,agent:'LEX Revisão',taskId:task.id,reason:'Revisão devolveu para correção: '+motivo});
      json(202,{ok:true,tarefa:task,processo,setor:processo?Pipeline.stageOf(processo):null});
      runTaskThroughOffice(deps,task,profile).catch(e=>deps.log?.(e.message));
    } else if(path==='/api/tarefas/revisar' && req.method==='POST') {
      const b=await deps.body(req);const task=await deps.engine.review(b.id,b.sha256,profile,{conta});
      const processo=task.pedido_id?null:await Pipeline.syncTaskReview(deps.processStore,task,profile);
      json(200,{ok:true,tarefa:task,processo,setor:processo?Pipeline.stageOf(processo):null});
    } else if(path==='/api/tarefas/documento' && req.method==='GET') {
      const task=await deps.engine.get(parsedUrl.searchParams.get('id'));
      if(!task?.resultado) throw new Error('A tarefa ainda não produziu documento.');
      enviarWord(deps,res,await require('./laudo-docx').documentoDaTarefa(task,{pedidos:deps.pedidos||require('./pedidos').atual(),escritorio:deps.escritorio,simples:deps.docx}));
    } else json(404,{error:'Operação não encontrada'});
  }catch(e){json(e.status||422,{error:e.message});}
  return true;
}
module.exports={officeRoutes,runTaskThroughOffice,recoverAndRunTasks,taskResultNotice,assertTaskGate,executeNaturalOfficeCommand,activeUnifiedReception};
