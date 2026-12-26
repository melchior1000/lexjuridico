'use strict';

const https = require('node:https');
const {timingSafeEqual} = require('node:crypto');
const {createReceptionStore} = require('./whatsapp-reception-store');
const {transcribeAudio,audioPayloadFromEvolution} = require('./audio-transcription');
const {createReceptionTurnBuffer} = require('./reception-turn-buffer');
const {normalizeOwnerDeskCommand,normalizeOwnerNamedReply} = require('./owner-desk');

const {intakeDecision} = require('./intake-door');
const {runWithAiPonto} = require('./ai-usage');
const {nivelDeSaida} = require('./whatsapp-optout');
const {limparNomeContato} = require('./nome-contato');
const {textoEspera} = require('./reception-radar');
const {createWhatsappInbound,contactKeysFor,lidDigits,isContactLidDigits,PHONE_DIGITS} = require('./whatsapp-inbound');
const receptionStore = createReceptionStore();
const operatorReplyTargets = new Map();
// Entrada do WhatsApp (repetição, contato só com LID, LID do titular). Sem banco vale a
// memória do processo; o servidor registra a versão persistente com setWhatsappInbound.
let whatsappInbound = createWhatsappInbound();
let operatorLidLoadedAt = 0;
async function _loadOperatorLid(operator){
  let op=null;try{op=brazilMobile(operator);}catch{op=null;}
  if(!op||operatorReplyTargets.has(op)) return;
  operatorLidLoadedAt=Date.now();
  const lid=await whatsappInbound.loadOperatorLid(op);
  if(lid&&!operatorReplyTargets.has(op)) operatorReplyTargets.set(op,lid);
}
async function setWhatsappInbound(inbound,{operator=process.env.LEX_OPERATOR_WHATSAPP||''}={}){
  if(!inbound||typeof inbound.claim!=='function') return;
  whatsappInbound=inbound;
  await _loadOperatorLid(operator);
}
// Se o banco falhou na partida (ou a mensagem chegou antes da leitura terminar), tenta de
// novo antes de tratar um contato só com LID — no máximo a cada 30 s.
async function _ensureOperatorLid(operator){
  if(Date.now()-operatorLidLoadedAt<30000) return;
  try{await _loadOperatorLid(operator);}catch{}
}
function _setOperatorLid(operator,lid){
  if(!operator||!lid||operatorReplyTargets.get(operator)===lid) return;
  operatorReplyTargets.set(operator,lid);
  whatsappInbound.saveOperatorLid(operator,lid).catch(()=>{});
}
// true = primeira entrega desta mensagem; false = repetição já processada.
async function claimWhatsappEvent(body,instance){
  const data=body?.data||body||{};
  return whatsappInbound.claim({contacts:contactKeysFor(whatsappIdentity(data)),instance,messageId:data.key?.id});
}
// Compositor de resposta da recepção (lib/reception-ai.js), registrado pelo servidor
// quando há IA configurada. Sem registro, a recepção usa as frases fixas.
let receptionComposer = null;
function setReceptionComposer(fn){receptionComposer=typeof fn==='function'?fn:null;}
if (process.env.SUPABASE_URL && process.env.SUPABASE_KEY) {
  setTimeout(() => receptionStore.healthcheck().then(result => {
    console.log('[WhatsApp Recepcao] persistencia Supabase:', result.ok ? 'ok' : 'indisponivel');
  }).catch(() => console.warn('[WhatsApp Recepcao] persistencia Supabase: indisponivel')), 500);
}

function brazilMobile(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  if (!/^[+\d\s().-]+$/.test(raw)) throw new Error('Numero do WhatsApp invalido');
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 11) digits = '55' + digits;
  if (!/^55[1-9]\d9\d{8}$/.test(digits)) throw new Error('Informe celular brasileiro com DDD');
  return digits;
}

function sameBrazilWhatsappNumber(ownerDigits, expected) {
  if (typeof ownerDigits !== 'string' || typeof expected !== 'string') return false;
  if (ownerDigits === expected) return true;
  if (!/^55[1-9]\d9\d{8}$/.test(expected)) return false;
  const expectedWithoutNinth = expected.slice(0, 4) + expected.slice(5);
  // Conta antiga do WhatsApp guarda o celular sem o nono dígito, e celular antigo começava
  // com 6, 7, 8 ou 9. Sem essa conferência, um fixo (61 3333-4444) passaria pelo celular
  // 61 9 3333-4444 do titular.
  return /^55[1-9]\d[6-9]\d{7}$/.test(expectedWithoutNinth) && ownerDigits === expectedWithoutNinth;
}

function whatsappDigitsFromJid(jid) {
  const m = String(jid || '').match(/^(\d+)(?::\d+)?@s\.whatsapp\.net$/);
  return m ? m[1] : null;
}

function whatsappLid(jid) {
  const value=String(jid||'');
  return /^\d+@lid$/.test(value)?value:null;
}

function whatsappIdentity(data) {
  const key=data?.key||data||{};
  const remoteJid=String(key.remoteJid||'');
  const remoteJidAlt=String(key.remoteJidAlt||'');
  const digits=whatsappDigitsFromJid(remoteJid)||whatsappDigitsFromJid(remoteJidAlt);
  const lid=whatsappLid(remoteJid)||whatsappLid(remoteJidAlt);
  return {digits,lid,replyTarget:lid||digits,remoteJid,remoteJidAlt};
}

function whatsappAccessMode(remoteJid, operatorValue, remoteJidAlt = '') {
  if (!operatorValue) return 'public';
  let expected;
  try { expected = brazilMobile(operatorValue); }
  catch { return 'public'; }
  const sender = whatsappDigitsFromJid(remoteJid) || whatsappDigitsFromJid(remoteJidAlt);
  if (!sender) return 'public';
  return sameBrazilWhatsappNumber(sender, expected) ? 'operator' : 'public';
}

// Titular no WhatsApp. O LID (código que o WhatsApp manda no lugar do número) só vale
// como titular depois que o próprio WhatsApp mandou o telefone do titular junto
// (remoteJidAlt) naquele LID. Sem essa prova, o LID é tratado como público.
function isWhatsappOperator(remoteJid,operatorValue,remoteJidAlt=''){
  if(!operatorValue) return false;
  let operator=null;
  try{operator=brazilMobile(operatorValue);}catch{return false;}
  if(whatsappAccessMode(remoteJid,operatorValue,remoteJidAlt)==='operator'){
    const lid=whatsappLid(remoteJid)||whatsappLid(remoteJidAlt);
    if(lid) _setOperatorLid(operator,lid);
    return true;
  }
  if(whatsappDigitsFromJid(remoteJidAlt)) return false; // telefone presente e diferente: não é o titular
  const lid=whatsappLid(remoteJid);
  return !!lid&&operatorReplyTargets.get(operator)===lid;
}

function _rememberOperatorReplyTarget(operator,address){
  if(operator&&address?.lid) _setOperatorLid(operator,address.lid);
}
// Destino de envio de um contato da recepção: telefone brasileiro, ou o LID gravado
// quando o contato chegou sem número. Devolve {numero (chave da fila), envio} ou null.
async function _receptionTarget(raw){
  try{const numero=brazilMobile(raw);if(numero)return {numero,envio:numero};}catch{}
  const digits=String(raw||'').replace(/\D/g,'');
  if(!digits) return null;
  // Número da fila como veio do WhatsApp (contas antigas sem o 9: 12 dígitos).
  if(PHONE_DIGITS.test(digits)) return {numero:digits,envio:digits};
  const lid=await whatsappInbound.lidTargetFor(digits);
  return lid?{numero:digits,envio:lid}:null;
}
// Chave da fila para comandos que só LEEM ou ARQUIVAM (nada é enviado ao contato): aceita o
// código LID válido mesmo se o vínculo com o LID não foi gravado (ex.: banco falhou).
async function _receptionKey(raw){
  const resolved=await _receptionTarget(raw);
  if(resolved) return resolved.numero;
  const digits=String(raw||'').replace(/\D/g,'');
  return isContactLidDigits(digits)?digits:null;
}
function _operatorReplyTarget(operator){return operatorReplyTargets.get(operator)||operator;}

function whatsappMessageText(data) {
  const m = data?.message || {};
  return String(m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || m.documentMessage?.caption || '').trim();
}

function publicWhatsappDecision(text, data = {}, history = []) {
  return intakeDecision(text, data, history);
}

function publicWhatsappReply(text, data) { return publicWhatsappDecision(text, data).reply; }

function requestJson(address, {headers = {}, method = 'GET', data, rawBody, timeoutMs = 15000, transport = https} = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(address);
    if (url.protocol !== 'https:' || url.username || url.password) return reject(new Error('A integracao exige URL HTTPS sem credenciais embutidas'));
    if (rawBody !== undefined && (!Buffer.isBuffer(rawBody) || data !== undefined)) return reject(new Error('Corpo binario invalido ou ambiguo'));
    const body = rawBody !== undefined ? rawBody : data === undefined ? null : JSON.stringify(data);
    const req = transport.request(url, {method, headers:{...headers,...(data===undefined?{}:{'Content-Type':'application/json'}),...(body===null?{}:{'Content-Length':Buffer.byteLength(body)})}}, res => {
      const chunks=[]; let size=0;
      res.on('error',()=>reject(new Error('Resposta interrompida pelo provedor')));
      res.on('aborted',()=>reject(new Error('Resposta interrompida pelo provedor')));
      res.on('data',chunk=>{size+=Buffer.byteLength(chunk);if(size>1024*1024){req.destroy();reject(new Error('Resposta do provedor excedeu o limite'));return;}chunks.push(Buffer.from(chunk));});
      res.on('end',()=>{if(res.statusCode<200||res.statusCode>=300){const error=new Error('Provedor respondeu HTTP '+res.statusCode);error.status=res.statusCode;try{const ra=Number(JSON.parse(Buffer.concat(chunks).toString('utf8'))?.parameters?.retry_after);if(ra>0)error.retryAfter=ra;}catch{}reject(error);return;}try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));}catch{reject(new Error('Resposta JSON invalida do provedor'));}});
    });
    req.on('error',()=>reject(new Error('Falha de rede da integracao')));
    req.setTimeout(timeoutMs,()=>{reject(new Error('Tempo de resposta da integracao excedido'));req.destroy();});
    if(body!==null) req.write(body); req.end();
  });
}

function evolutionEndpoint(base, suffix) {
  const url = new URL(base);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('EVOLUTION_URL deve ser HTTPS sem credenciais ou parametros');
  url.pathname = url.pathname.replace(/\/+$/, '') + '/' + suffix;
  return url.toString();
}

const EVOLUTION_WAKE_DELAYS_MS=[0,3000,7000,12000,18000];
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function waitForEvolutionOpen({url,key,instance,request=requestJson,delaysMs=EVOLUTION_WAKE_DELAYS_MS,sleepFn=sleep,timeoutMs=15000}={}){
  if(!url||!key||!instance)return {ok:false,estado:'nao_configurado',tentativas:0};
  let lastState='indisponivel',lastStatus=null;
  for(let i=0;i<delaysMs.length;i++){
    if(delaysMs[i]>0)await sleepFn(delaysMs[i]);
    try{
      const response=await request(evolutionEndpoint(url,'instance/connectionState/'+encodeURIComponent(instance)),{headers:{apikey:key},timeoutMs});
      if(response?.instance?.instanceName!==instance)return {ok:false,estado:'instancia_nao_confirmada',tentativas:i+1};
      lastState=String(response?.instance?.state||'desconhecido');
      if(lastState==='open')return {ok:true,estado:'open',tentativas:i+1};
      if(!['connecting','close','closed','desconhecido'].includes(lastState))return {ok:false,estado:lastState,tentativas:i+1};
    }catch(error){
      lastStatus=Number.isInteger(error?.status)?error.status:null;
      if([401,403].includes(lastStatus))return {ok:false,estado:'falha_autenticacao',status:lastStatus,tentativas:i+1};
      if(lastStatus===404)return {ok:false,estado:'instancia_ausente',status:lastStatus,tentativas:i+1};
      if(lastStatus&&lastStatus<500&&![408,425,429].includes(lastStatus))return {ok:false,estado:'falha_na_verificacao',status:lastStatus,tentativas:i+1};
      lastState='acordando';
    }
  }
  return {ok:false,estado:lastState,status:lastStatus,tentativas:delaysMs.length};
}

// Mensagem do LEX ao titular (resumo da recepção, resposta a comando): avisa quem precisa saber —
// a prévia de mensagem ao cliente fecha (lib/andamento-conversa.js). Falha aqui não muda o envio.
let operatorOutbound=null;
function setOperatorOutboundHook(fn){operatorOutbound=typeof fn==='function'?fn:null;}
// Destino de envio é o titular? Aceita o número puro (como o LEX envia: "5561…") além do JID/LID.
function isOperatorDestination(number,operatorValue=process.env.LEX_OPERATOR_WHATSAPP||''){
  if(!operatorValue||!number)return false;
  const n=String(number);
  let digitos=n.replace(/\D/g,'');
  if(!/@/.test(n)){try{digitos=brazilMobile(digitos)||digitos;}catch{/* número fora do padrão: compara como veio */}}
  try{return isWhatsappOperator(/@/.test(n)?n:digitos+'@s.whatsapp.net',operatorValue);}catch{return false;}
}
async function _operatorOutboundNotice(number,text){
  if(!operatorOutbound)return;
  try{
    if(!isOperatorDestination(number))return;
    await operatorOutbound(String(text||''),String(number));
  }catch{/* envio já confirmado */}
}

async function _sendEvolutionText(number, text, instance, {url, key, request = requestJson, sleepFn, preflight} = {}) {
  if (!number || !text || !instance || !url || !key) return false;
  // Requests injetados sao usados por testes/adaptadores isolados e podem representar
  // diretamente o provedor; no caminho real (requestJson) o preflight e obrigatorio.
  const shouldPreflight=preflight===undefined?request===requestJson:preflight===true;
  if(shouldPreflight){
    const ready=await waitForEvolutionOpen({url,key,instance,request,sleepFn});
    if(!ready.ok){
      console.warn(`[WhatsApp Evolution] indisponivel antes do envio estado=${ready.estado} tentativas=${ready.tentativas}`);
      return false;
    }
  }
  try {
    // POST e deliberadamente unico: repetir apos timeout ambiguo pode duplicar mensagem.
    const result=await request(evolutionEndpoint(url,'message/sendText/'+encodeURIComponent(instance)),{method:'POST',headers:{apikey:key},timeoutMs:30000,data:{number:String(number),text:String(text).substring(0,4000)}});
    const ok=!!(result?.key?.id && !result.error);
    if(ok) await _operatorOutboundNotice(number,text);
    return ok;
  } catch (error) {
    const status=Number.isInteger(error?.status)?error.status:'rede';
    const destino=String(number).endsWith('@lid')?'lid':'telefone';
    console.warn(`[WhatsApp Evolution] sendText falhou status=${status} destino=${destino}; POST nao sera repetido automaticamente`);
    return false;
  }
}

function _listReceptionText(rows) {
  if (!rows.length) return 'Recepção: ninguém aguardando retorno.';
  return 'Recepção — aguardando você:\n'+rows.map((x,i)=>`${i+1}. ${x.urgente?'🔴 ':''}${x.nome} (${x.numero}) — ${x.classe}${x.atualizado_em?' — última mensagem '+textoEspera((Date.now()-Date.parse(x.atualizado_em))/60000):''} — ${String(x.ultima_mensagem||'').substring(0,120)}`).join('\n')+'\n\nUse /historico NUMERO para ver a conversa, /responder NUMERO mensagem ou /arquivar NUMERO.';
}

function _historyText(rows,target) {
  if(!rows.length) return `Histórico ${target}: nenhum evento registrado.`;
  return `Histórico ${target} — mais recentes primeiro:\n`+rows.map(x=>{const when=x.criado_em?new Date(x.criado_em).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'--';const who=x.direcao==='entrada'?'Contato':x.direcao==='saida_operador'?'Você':'LEX';return `${when} · ${who}: ${String(x.texto||'').replace(/[\r\n]+/g,' ').substring(0,240)}`;}).join('\n');
}

async function handleWhatsappOperatorCommand(body, instance, options = {}) {
  const data=body?.data||body||{};
  const rawText=whatsappMessageText(data);
  const naturalCommand=normalizeOwnerDeskCommand(rawText);
  const text=/^\//.test(rawText)?rawText:(naturalCommand||rawText);
  const operatorValue=options.operator||process.env.LEX_OPERATOR_WHATSAPP||''; let operator;
  try{operator=brazilMobile(operatorValue);}catch{operator=null;}
  const address=whatsappIdentity(data);
  // Titular pelo telefone, ou pelo LID já confirmado pelo telefone (chega só com o código).
  if(!operator||!isWhatsappOperator(data.key?.remoteJid,operator,data.key?.remoteJidAlt)||data.key?.fromMe!==false||!text) return false;
  _rememberOperatorReplyTarget(operator,address);
  const operatorTarget=address.lid||_operatorReplyTarget(operator);
  const cfg=options.url&&options.key?{url:options.url,key:options.key}:require('./evolution-config').evolutionConfig();
  const request=options.request||requestJson; const store=options.store||receptionStore;
  const namedReply=normalizeOwnerNamedReply(rawText);
  if(namedReply){
    const norm=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
    const wanted=norm(namedReply.nome);
    const matches=[];
    const pageSize=100;
    let cursor='0';
    let scanComplete=true;
    for(;;){
      const rows=await store.list({status:'aguardando_advogado',limit:pageSize,afterNumero:cursor});
      for(const row of rows){
        const name=norm(row.nome);
        if(name===wanted||name.startsWith(wanted+' ')) matches.push(row);
        if(matches.length>1) break;
      }
      if(matches.length>1||rows.length<pageSize) break;
      const nextCursor=String(rows[rows.length-1]?.numero||'').replace(/\D/g,'');
      if(!nextCursor||nextCursor===cursor){scanComplete=false;break;}
      cursor=nextCursor;
    }
    if(!scanComplete){
      await _sendEvolutionText(operatorTarget,'Não consegui confirmar com segurança se esse nome é único na fila. Use o número para eu não mandar para a pessoa errada.',instance,{url:cfg.url,key:cfg.key,request});
      return true;
    }
    if(matches.length!==1){
      const detail=matches.length===0?'Não encontrei esse contato na fila.':'Encontrei mais de um contato com esse nome.';
      await _sendEvolutionText(operatorTarget,detail+' Use o número para eu não mandar para a pessoa errada.',instance,{url:cfg.url,key:cfg.key,request});
      return true;
    }
    const target=matches[0].numero;
    const resolved=await _receptionTarget(target);
    if(!resolved){
      await _sendEvolutionText(operatorTarget,`Não consegui confirmar o destino de ${matches[0].nome||'Contato'} (${target}). Nada foi enviado.`,instance,{url:cfg.url,key:cfg.key,request});
      return true;
    }
    let replyText=namedReply.instrucao
      .replace(/\bhj\b/gi,'hoje')
      .replace(/\bfalo com ela\b/gi,'falo com você')
      .replace(/\bfalo com ele\b/gi,'falo com você')
      .trim();
    if(replyText.length>4000){
      await _sendEvolutionText(operatorTarget,'Texto acima de 4000 caracteres. Nada foi enviado.',instance,{url:cfg.url,key:cfg.key,request});
      return true;
    }
    const ok=await _sendEvolutionText(resolved.envio,replyText,instance,{url:cfg.url,key:cfg.key,request});
    if(ok&&typeof store.appendEvent==='function') await store.appendEvent({numero:target,nome:matches[0].nome||'Contato',direcao:'saida_operador',texto:replyText,classe:matches[0].classe||'geral',nivel:'atencao'});
    await _sendEvolutionText(operatorTarget,ok?`Resposta enviada para ${matches[0].nome} (${target}): ${replyText}`:`Não consegui confirmar o envio para ${matches[0].nome} (${target}).`,instance,{url:cfg.url,key:cfg.key,request});
    return true;
  }
  if(/^\/ajuda\s*$/i.test(text)){await _sendEvolutionText(operatorTarget,'Comandos privados do LEX:\n/recepcao — contatos aguardando\n/historico NUMERO — últimas mensagens do contato\n/responder NUMERO mensagem — responder pelo WhatsApp do escritório\n/arquivar NUMERO — retirar da fila\n/liberar NUMERO — voltar a mandar mensagens automáticas a quem pediu para parar\n\nVocê também pode escrever: oi, mesa, resumo, responder NUMERO mensagem ou resolver NUMERO.',instance,{url:cfg.url,key:cfg.key,request});return true;}
  if(/^\/recepcao\s*$/i.test(text)){const rows=await store.list({status:'aguardando_advogado',limit:10});await _sendEvolutionText(operatorTarget,_listReceptionText(rows),instance,{url:cfg.url,key:cfg.key,request});return true;}
  const historyMatch=text.match(/^\/historico\s+(\+?[\d\s().-]+)\s*$/i);
  if(historyMatch){const target=await _receptionKey(historyMatch[1]);if(!target){await _sendEvolutionText(operatorTarget,'Número inválido. Use: /historico 5561999999999',instance,{url:cfg.url,key:cfg.key,request});return true;}const rows=typeof store.history==='function'?await store.history(target,{limit:15}):[];await _sendEvolutionText(operatorTarget,_historyText(rows,target),instance,{url:cfg.url,key:cfg.key,request});return true;}
  const replyMatch=text.match(/^\/responder\s+(\+?[\d\s().-]+)\s+([\s\S]+)$/i);
  if(replyMatch){const resolved=await _receptionTarget(replyMatch[1]);const target=resolved?.numero||null;if(!target){await _sendEvolutionText(operatorTarget,'Número inválido. Use: /responder 5561999999999 sua mensagem',instance,{url:cfg.url,key:cfg.key,request});return true;}const replyText=replyMatch[2].trim();if(replyText.length>4000){await _sendEvolutionText(operatorTarget,'Texto acima de 4000 caracteres. Divida a resposta; nada foi enviado.',instance,{url:cfg.url,key:cfg.key,request});return true;}const ok=await _sendEvolutionText(resolved.envio,replyText,instance,{url:cfg.url,key:cfg.key,request});if(ok&&typeof store.appendEvent==='function') await store.appendEvent({numero:target,nome:'Contato',direcao:'saida_operador',texto:replyText,classe:'geral',nivel:'atencao'});await _sendEvolutionText(operatorTarget,ok?`Resposta enviada para ${target}.`:`Não consegui confirmar o envio para ${target}.`,instance,{url:cfg.url,key:cfg.key,request});return true;}
  // /liberar NUMERO — o advogado desfaz o pedido de saída (mensagens automáticas voltam).
  const releaseMatch=text.match(/^\/liberar\s+(\+?[\d\s().-]+)\s*$/i);
  if(releaseMatch){const target=await _receptionKey(releaseMatch[1]);let msg;if(!target)msg='Número inválido. Use: /liberar 5561999999999';else{try{msg=(await whatsappInbound.clearOptOut(target))?`Contato ${target} liberado: as mensagens automáticas voltam a ser enviadas.`:`Contato ${target} não tinha pedido de saída.`;}catch{msg='Não consegui gravar a liberação agora. Nada mudou; tente de novo.';}}await _sendEvolutionText(operatorTarget,msg,instance,{url:cfg.url,key:cfg.key,request});return true;}
  const archiveMatch=text.match(/^\/arquivar\s+(\+?[\d\s().-]+)\s*$/i);
  if(archiveMatch){const target=await _receptionKey(archiveMatch[1]);let falhou=false;const archived=target?await store.archive(target).catch(()=>{falhou=true;return false;}):false;await _sendEvolutionText(operatorTarget,falhou?'Não consegui arquivar agora (o histórico não foi gravado). Nada mudou; tente de novo.':archived?`Contato ${target} arquivado.`:'Contato não encontrado na fila.',instance,{url:cfg.url,key:cfg.key,request});return true;}
  return false;
}

async function publicWhatsappReception(body, instance, options = {}) {
  const data=body?.data||body||{};
  const address=whatsappIdentity(data);
  // Contato sem telefone visível (só LID): entra na fila pelo próprio código e as
  // respostas saem para o LID. Antes era descartado sem aviso.
  const lidOnly=!address.digits&&!!address.lid;
  const sender=address.digits||lidDigits(address.lid);
  if(lidOnly&&!sender) console.warn('[Recepcao] contato só com LID fora do padrão (14 a 20 dígitos); não registrado');
  const replyTarget=address.replyTarget||sender;
  const operatorValue=options.operator||process.env.LEX_OPERATOR_WHATSAPP||''; let operator;
  try{operator=brazilMobile(operatorValue);}catch{operator=null;}
  if(data.key?.fromMe!==false||!sender||!operator||sameBrazilWhatsappNumber(sender,operator)) return false;
  if(lidOnly&&operator) await _ensureOperatorLid(operator);
  if(lidOnly&&operatorReplyTargets.get(operator)===address.lid){
    console.warn('[Recepcao] mensagem do titular em LID chegou pela porta de clientes; não registrada como cliente');
    return false; // é o titular, não cliente
  }
  const cfg=options.url&&options.key?{url:options.url,key:options.key}:require('./evolution-config').evolutionConfig();
  const request=options.request||requestJson; const store=options.store||receptionStore;
  // Nome que o próprio contato escolheu no WhatsApp: entra sem sinais de código (vira nome de processo).
  const name=limparNomeContato(data.pushName);
  let text=whatsappMessageText(data); let original=text; let decisionData=data; let audioFailure=null;
  const audio=audioPayloadFromEvolution(data);
  if(!text && audio){
    if(!audio.buffer){audioFailure='conteudo_indisponivel';}
    else {
      const transcriber=options.transcribe||transcribeAudio;
      const tr=await transcriber(audio.buffer,{mimeType:audio.mimeType,filename:audio.filename,apiKey:options.openaiKey||process.env.OPENAI_API_KEY});
      if(tr?.ok&&String(tr.texto||'').trim()){
        text=String(tr.texto).trim(); original='[Áudio transcrito] '+text;
        decisionData={...data,message:{...data.message,audioMessage:undefined}};
      } else audioFailure=tr?.erro||'falha_transcricao';
    }
  }
  let decision;
  let optOutNotSaved=false;
  if(audioFailure){
    original='[Áudio não transcrito: '+audioFailure+']';
    decision={kind:'audio_unread',escalate:true,archive:false,reply:'Recebi seu áudio, mas não consegui ouvi-lo com segurança. Pode reenviar o áudio ou escrever a mensagem em texto?'};
  } else {
    if(!original) original='[mídia ou arquivo sem texto]';
    let history=[];
    if(typeof store.history==='function'){try{history=await store.history(sender,{limit:40});}catch{history=[];}}
    decision=publicWhatsappDecision(text,decisionData,history);
    // Pedido para não receber mais mensagens (lib/whatsapp-optout.js): decisão do código,
    // antes da IA. Inequívoco: confirma uma vez e suspende mensagens AUTOMÁTICAS ao contato.
    // Provável: o LEX não responde sozinho e passa ao advogado.
    // Urgência ou tema sensível (ex.: relato de assédio, medida protetiva) nunca vira pedido de saída.
    const saida=text&&!['urgent','sensitive'].includes(decision.kind)?nivelDeSaida(text):null;
    if(saida==='inequivoco'){
      const antes=await whatsappInbound.optOutStatus(sender);
      const marca=await whatsappInbound.markOptOut(sender,{nivel:'inequivoco',texto:text,nome:name});
      optOutNotSaved=!marca.gravado;
      decision={...decision,kind:'optout',escalate:true,archive:false,requiresApproval:false,
        // Confirma uma vez só; se já tinha pedido, não responde de novo.
        // Sem gravação no banco não se promete o que pode não valer depois do reinício.
        reply:antes?.nivel==='inequivoco'?null:(marca.gravado
          ?'Tudo certo: não vamos mais enviar mensagens automáticas por aqui. Se precisar falar com o escritório, é só escrever.'
          :'Recebi seu pedido para não receber mais mensagens automáticas e já avisei o escritório.')};
    } else if(saida==='provavel'){
      const marca=await whatsappInbound.markOptOut(sender,{nivel:'provavel',texto:text,nome:name});
      optOutNotSaved=!marca.gravado;
      decision={...decision,kind:'optout_provavel',escalate:true,archive:false,requiresApproval:true,reply:null};
    }
    // A IA escreve a conversa dentro dos limites da decisão; a decisão (classe, setor,
    // escalonamento, aprovação) continua do código. Sem IA, vale a frase fixa.
    const composer=options.compose||receptionComposer;
    if(composer&&text&&!saida){
      try{const composed=await runWithAiPonto('recepcao',()=>composer({text,decision,history}));if(composed?.reply)decision={...decision,reply:composed.reply,origemResposta:composed.origem};}
      catch(e){console.warn('[Recepcao IA] compositor falhou; resposta fixa: '+(e?.message||e));}
    }
  }
  console.log('[Recepcao] canal=whatsapp entrada='+String(data.key?.id||'').slice(0,100)+' destino='+(decision.destino||'recepcao')+' tipo='+decision.kind+' autorizacao='+!!decision.requiresApproval);
  const contactName=limparNomeContato(decision.name||name);
  if(lidOnly) await whatsappInbound.rememberLidContact(address.lid,contactName);
  const item=await store.upsert(sender,contactName,original);
  const safeOriginal=original.replace(/[\r\n]+/g,' ').substring(0,500);
  const shownSender=lidOnly?sender+', sem número visível':sender;
  const level=audioFailure?'atencao':item.urgente||decision.kind==='urgent'?'urgente':decision.escalate?'atencao':'ciencia';
  if(typeof store.appendEvent==='function') await store.appendEvent({numero:sender,nome:name,direcao:'entrada',texto:original,classe:item.classe||'geral',nivel:level});
  const marker=level==='urgente'?'[URGENTE]':level==='atencao'?'[ATENÇÃO]':'[CIÊNCIA]';
  const reason=decision.kind==='existing_case'?'possível processo existente':decision.kind==='lawyer'?'pediu advogado':decision.kind==='sensitive'?'tema sensível':decision.kind==='administrative'?'administrativo':decision.kind==='new_case'?'caso novo':decision.kind==='media'?'arquivo recebido':decision.kind==='audio_unread'?'áudio não compreendido':decision.kind==='optout'?'pediu para não receber mais mensagens automáticas (suspensas; /liberar NÚMERO desfaz)':decision.kind==='optout_provavel'?'talvez queira parar as mensagens — o LEX não respondeu e suspendeu as automáticas; decida você (/liberar NÚMERO volta as automáticas)':decision.kind;
  const reasonNote=optOutNotSaved?' [NÃO GRAVADO NO BANCO: o bloqueio vale só neste servidor até o próximo reinício; use /responder para confirmar com o contato e repita o registro]':'';
  const summary=`${marker} ${contactName} (${shownSender}) — ${reason}${reasonNote} — setor sugerido: ${decision.destino||'recepcao'}: ${safeOriginal}${decision.requiresApproval?'\n[AGUARDA SUA DECISÃO] Para autorizar uma resposta, use /responder '+sender+' TEXTO EXATO.':''}`;
  const operatorTarget=_operatorReplyTarget(operator);
  if(level==='urgente') await _sendEvolutionText(operatorTarget,summary,instance,{url:cfg.url,key:cfg.key,request});
  // Sem resposta definida (ex.: possível pedido para parar): o LEX não fala sozinho.
  const silent=decision.reply===null;
  const replied=silent?false:await _sendEvolutionText(replyTarget,decision.reply,instance,{url:cfg.url,key:cfg.key,request});
  if(replied && typeof store.appendEvent==='function') await store.appendEvent({numero:sender,nome:contactName,direcao:'saida_lex',texto:decision.reply,classe:item.classe||'geral',nivel:level});
  const outcome=silent?'[LEX] não respondeu ao contato.':replied?'[LEX] respondeu: '+decision.reply:'[FALHA DE ENVIO] A resposta de recepção não foi confirmada.';
  const reported=await _sendEvolutionText(operatorTarget,(level==='urgente'?'Contato '+contactName+' ('+shownSender+')':summary)+'\n'+outcome,instance,{url:cfg.url,key:cfg.key,request});
  if(!reported) console.warn('[Recepcao] resumo ao dono nao confirmado; atendimento permanece na fila');
  return silent?true:replied;
}
// Mensagem AUTOMÁTICA (lembrete, aviso de espera) só sai se o contato não pediu para parar.
// Banco ilegível: na dúvida, não envia. Resposta a quem acabou de escrever não passa aqui.
async function whatsappAutomaticAllowed(contact){
  try{return !(await whatsappInbound.optOutStatus(contact));}catch{return false;}
}

const publicReceptionTurnBuffer=createReceptionTurnBuffer({dispatch:(body,instance)=>publicWhatsappReception(body,instance),delayMs:2500});

function webhookAuthStatus(secret,supplied){if(typeof secret!=='string'||!secret)return 503;if(typeof supplied!=='string'||!supplied)return 401;const expected=Buffer.from(secret),actual=Buffer.from(supplied);return expected.length===actual.length&&timingSafeEqual(expected,actual)?200:401;}

function incomingWhatsappMessage(body,instance){
  if(!body||typeof body!=='object'||Array.isArray(body)) return false;
  if(body.instance&&body.instance!==instance) return false;
  if(body.event&&String(body.event).toLowerCase().replace(/_/g,'.')!=='messages.upsert') return false;
  const data=body.data||body;
  if(!data||Array.isArray(data)||data.key?.fromMe!==false) return false;
  const address=whatsappIdentity(data);
  // Aceita telefone OU LID: contato que chega só com o código não pode sumir sem aviso.
  const valid=typeof data.key?.id==='string'&&!!data.key.id&&!!(address.digits||address.lid)&&!!data.message&&typeof data.message==='object';
  if(!valid) return false;
  const operatorValue=process.env.LEX_OPERATOR_WHATSAPP||'';
  if(!isWhatsappOperator(data.key.remoteJid,operatorValue,data.key.remoteJidAlt)){
    // Cliente: a trava de repetição vem ANTES do agrupamento de turnos, senão a mesma
    // mensagem entregue duas vezes vira um turno duplicado.
    queueMicrotask(()=>claimWhatsappEvent(body,instance)
      .then(first=>{if(!first){console.log('[Recepcao] mensagem repetida descartada canal=whatsapp');return;}return publicReceptionTurnBuffer.enqueue(body,instance);})
      .catch(()=>console.warn('[Recepcao] falha ao organizar turno')));
    return false;
  }
  let operator=null;try{operator=brazilMobile(operatorValue);}catch{}
  if(operator) _rememberOperatorReplyTarget(operator,address);
  return true; // titular: o servidor confere repetição em adapterEvolution
}

async function whatsappStatus({url,key,instance,number,enabled=true},getJson=requestJson){
  const pending={conectado:false,estado:'nao_configurado'}; if(!enabled)return {...pending,estado:'desativado'}; if(!url||!key||!instance||!number)return pending;
  try{const expected=brazilMobile(number),options={headers:{apikey:key}};const response=await getJson(evolutionEndpoint(url,'instance/connectionState/'+encodeURIComponent(instance)),options);if(response?.instance?.instanceName!==instance)return {...pending,estado:'instancia_nao_confirmada'};if(response.instance.state!=='open')return {...pending,estado:'aguardando_pareamento'};const rows=await getJson(evolutionEndpoint(url,'instance/fetchInstances')+'?instanceName='+encodeURIComponent(instance),options);if(!Array.isArray(rows))return {...pending,estado:'resposta_invalida'};const selected=rows.filter(row=>row.name===instance);if(selected.length!==1)return {...pending,estado:'instancia_nao_confirmada'};const owner=String(selected[0].ownerJid||'').match(/^(\d+)(?::\d+)?@s\.whatsapp\.net$/);if(!owner)return {...pending,estado:'numero_nao_confirmado'};if(!sameBrazilWhatsappNumber(owner[1],expected))return {...pending,estado:'numero_divergente'};return {conectado:true,estado:'conectado',verificado_em:new Date().toISOString()};}catch(error){const estado=[401,403].includes(error.status)?'falha_autenticacao':error.status===404?'instancia_ausente':'falha_na_verificacao';return {...pending,estado};}
}

async function telegramStatus({token,admin},getJson=requestJson){if(!token||!admin)return {conectado:false,estado:'nao_configurado'};try{const base='https://api.telegram.org/bot'+token+'/';const me=await getJson(base+'getMe');if(!me?.ok||me.result?.is_bot!==true)return {conectado:false,estado:'token_nao_confirmado'};const webhook=await getJson(base+'getWebhookInfo');if(!webhook?.ok||typeof webhook.result?.url!=='string')return {conectado:false,estado:'resposta_invalida'};if(webhook.result.url)return {conectado:false,estado:'webhook_conflita_com_polling'};const chat=await getJson(base+'getChat?chat_id='+encodeURIComponent(admin)).catch(()=>null);const conversa=chat?.ok&&chat.result?{encontrada:true,nome:[chat.result.first_name,chat.result.last_name].filter(Boolean).join(' ')||chat.result.title||null,usuario:chat.result.username||null,privada:chat.result.type==='private',final:String(admin).slice(-4)}:{encontrada:false,final:String(admin).slice(-4)};return {conectado:true,estado:'api_disponivel',bot:me.result.username||null,bot_nome:me.result.first_name||null,conversa,envio_confirmado:false,observacao:'Recebimento e envio ainda exigem teste real.'};}catch{return {conectado:false,estado:'falha_na_verificacao'};}}

module.exports={setOperatorOutboundHook,isOperatorDestination,setReceptionComposer,brazilMobile,sameBrazilWhatsappNumber,whatsappAccessMode,isWhatsappOperator,whatsappIdentity,publicWhatsappReply,publicWhatsappDecision,publicWhatsappReception,handleWhatsappOperatorCommand,requestJson,evolutionEndpoint,waitForEvolutionOpen,whatsappStatus,telegramStatus,webhookAuthStatus,incomingWhatsappMessage,claimWhatsappEvent,setWhatsappInbound,whatsappAutomaticAllowed};
