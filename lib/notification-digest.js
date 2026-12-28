'use strict';
const crypto=require('node:crypto');
const flow=require('./workflow');
const {isLegalTruth}=require('./deadline-truth');
const {lexFixText}=require('../lex-text');
// Só fala com o titular entre 7h e 21h de Brasília: reiniciar o servidor de madrugada não acorda ninguém.
const horaSP=d=>Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(d));
const noHorario=d=>{const h=horaSP(d);return h>=7&&h<21};
// Texto inteiro: conserta letra perdida, tira asterisco e desenho e, se passar do tamanho, para no fim de uma linha ou palavra.
const DESENHO=/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{23E9}-\u{23FA}\u{2B00}-\u{2BFF}]|\uFE0F|\u200D/gu;
function arrumar(texto,max=700){
  const t=lexFixText(String(texto||'')).replace(DESENHO,'').replace(/\*+/g,'').replace(/(^|\s)_([^_\n]+)_(?=\s|$|[.,;])/g,'$1$2').replace(/[ \t]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim();
  if(t.length<=max)return t;
  const p=t.slice(0,max),linha=p.lastIndexOf('\n'),espaco=p.lastIndexOf(' ');
  return (linha>max*0.5?p.slice(0,linha):p.slice(0,espaco>0?espaco:max)).replace(/[\s,;:–—-]+$/,'')+'…';
}
function officialProcess(p){return !!(p?.last_court_sync_at||p?.partes_verificadas_em||p?.cadastro_conferido==='tribunal'||p?.numero_verificado_fonte==='pje')}
function safeLabel(p){if(officialProcess(p))return p.nome_oficial||p.nome||p.partes||p.numero||p.id;const m=String(p?.numero||'').match(/\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}/);return m?'Processo '+m[0]+' (dados a conferir)':'Processo '+String(p?.id||'')+' (dados a conferir)'}
const emDias=n=>n+(n===1?' dia':' dias');
function digestItems(processes, now=new Date(), opts={}) {
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(now);
  const integrityKey=opts.integrityKey||process.env.COURT_READING_INTEGRITY_KEY;
  const items=[];
  for(const p of processes) {
    const encerrada=flow.CLOSED.has(String(p.status).toUpperCase());
    if(encerrada&&!require('./prazos-abertos').prazosAbertos(p).length) continue; // com prazo aberto, continua no resumo
    const truth=p?.deadline_truth&&isLegalTruth(p.deadline_truth,{integrityKey})?p.deadline_truth:null;
    const due=flow.date(truth?.due_at);
    const days=due?Math.round((Date.parse(due)-Date.parse(today))/86400000):null;
    const ref=flow.date(String(p.atualizado_em||p.ultima_atualizacao||'').slice(0,10));
    const stale=ref?Math.round((Date.parse(today)-Date.parse(ref))/86400000):null;
    const reasons=[];
    if(days!==null && days<=5) reasons.push(days<0?'prazo vencido há '+emDias(-days):days===0?'prazo hoje':days===1?'prazo amanhã':'prazo em '+emDias(days));
    if(officialProcess(p)&&String(p.status).toUpperCase()==='URGENTE') reasons.push('urgente');
    if(stale!==null && stale>=10) reasons.push('sem atualização há '+emDias(stale));
    if(flow.sector(p)==='autuacao') reasons.push(p.docsFaltantes?'documentos pendentes':'em preparação');
    if(!reasons.length) continue;
    items.push({id:String(p.id),rank:days==null?999:days,prazo:days!==null&&days<=5,parado:stale!==null&&stale>=10,text:safeLabel(p)+': '+reasons.join('; ')+(p.proxacao?'. '+p.proxacao:'')});
  }
  return items.sort((a,b)=>a.rank-b.rank || a.id.localeCompare(b.id));
}
// Prazo de verdade em cima, aviso novo embaixo, e ficha sem andamento só como número: ela não é urgência.
function formatDigest(items, events=[], max=3600) {
  const prazos=items.filter(i=>i.prazo),parados=items.filter(i=>!i.prazo&&i.parado).length;
  const blocos=[prazos.length?(prazos.length===1?'1 prazo pede você.':prazos.length+' prazos pedem você.'):'Resumo do escritório.'];
  if(prazos.length) blocos.push(prazos.slice(0,8).map((i,n)=>(n+1)+'. '+arrumar(i.text,220)).join('\n')+(prazos.length>8?'\nMais '+(prazos.length-8)+' em Prazos, no LEX.':''));
  blocos.push(...encaixar(events,max-blocos.join('\n\n').length-200));
  if(parados) blocos.push(parados+(parados===1?' ficha está':' fichas estão')+' há mais de dez dias sem andamento novo. Isso não é prazo.');
  return blocos.join('\n\n');
}
function encaixar(events,espaco){
  const out=[];let usado=0,fora=0;
  for(const text of new Set(events.map(e=>arrumar(e.text||e.msg)).filter(Boolean))){if(usado+text.length>espaco){fora++;continue}usado+=text.length+2;out.push(text)}
  if(fora)out.push('Mais '+fora+(fora===1?' aviso':' avisos')+' no LEX.');
  return out;
}
// Janelas do resumo e dos avisos agrupados (horário de Brasília): 07:50-08:10, 11:50-12:10 e
// 16:50-17:10. A da manhã é a do "bom dia" (resumo do dia).
const JANELAS=[[470,490],[710,730],[1010,1030]];
const fmtHora=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function minutosBrasilia(now=new Date()){
  const p=Object.fromEntries(fmtHora.formatToParts(now instanceof Date?now:new Date(now)).map(x=>[x.type,x.value]));
  return (Number(p.hour)%24)*60+Number(p.minute);
}
function dentroJanelaNotificacao(now=new Date()){const m=minutosBrasilia(now);return JANELAS.some(([a,b])=>m>=a&&m<=b);}
function dentroJanelaManha(now=new Date()){const m=minutosBrasilia(now);return m>=JANELAS[0][0]&&m<=JANELAS[0][1];}

// Resultado do envio: true/{ok:true} = entregue; false/{ok:false} = recusa certa (o canal
// respondeu que não entregou); exceção ou {ok:false,incerto:true} = incerto (pode ter chegado).
function resultadoEnvio(r){
  if(r===true||(r&&typeof r==='object'&&r.ok===true))return 'enviado';
  if(r&&typeof r==='object'&&r.incerto===true)return 'envio_incerto';
  return 'falhou';
}
// Pode tentar (de novo) um envio cujo estado anterior é st? Recusa certa: sim, na próxima
// janela. Incerto (timeout, ou servidor caiu no meio do envio): uma nova tentativa no máximo,
// também só na próxima janela, para não duplicar mensagem que talvez já tenha chegado.
function podeTentar(st,now,gapMs){
  if(!st)return true;
  if(st.status==='enviado')return false;
  const ultimo=Date.parse(st.updated||st.at||'')||0;
  if(now.getTime()-ultimo<gapMs)return false;
  if(st.status==='falhou')return true;
  return incertosDe(st)<2;
}
function incertosDe(st){
  if(st?.status==='envio_incerto')return Number(st.incertos)||1;
  if(st?.status==='enviando')return (Number(st.incertos)||0)+1;
  return Number(st?.incertos)||0;
}
function semEnviados(state,sent){const em=new Date().toISOString();return{...state,events:(state?.events||[]).filter(e=>!sent.has(e.id)),enviados:{...(state?.enviados||{}),...Object.fromEntries([...sent].map(id=>[id,em]))}}}
class NotificationDigest {
  // retryGapMs: intervalo mínimo entre tentativas do mesmo envio (as janelas distam horas;
  // o ciclo de 5 min dentro da mesma janela não repete).
  constructor(store, send, {retryGapMs=60*60*1000}={}) {this.store=store;this.send=send;this.retryGapMs=retryGapMs;}
  async enqueue(text, recipient, thread=null) {
    if(!recipient) return {enfileirado:false};
    const key=crypto.createHash('sha256').update(String(recipient)+'|'+String(thread)+'|'+text).digest('hex');
    await this.store.change('lex_notifications',state=>{
      state ||= {events:[]};
      // Aviso igual ao que já saiu nas últimas 20 h não volta (cada partida do servidor refazia os mesmos).
      const corte=Date.now()-20*3600000,enviados=Object.fromEntries(Object.entries(state.enviados||{}).filter(([,em])=>Date.parse(em)>corte));
      state={...state,enviados};
      if(enviados[key]) return state;
      if(!state.events.some(e=>e.id===key)) state.events.push({id:key,text:String(text).slice(0,2500),recipient:String(recipient),thread,at:new Date().toISOString()});
      if(state.events.length>1000) throw new Error('Fila de avisos cheia. Confira a central antes de novos avisos.');
      return state;
    });
    return {enfileirado:true};
  }
  async enviar(texto, recipient) {
    try { return resultadoEnvio(await this.send(texto,null,recipient)); }
    catch { return 'envio_incerto'; }
  }
  // novos=false: só o resumo do dia (usado na partida do servidor); o que chegou depois do
  // resumo fica para o ciclo das janelas.
  async flush(recipient, processes, {force=false, now=new Date(), novos=true}={}) {
    if(!recipient) return {enviado:false};
    if(!force&&!noHorario(now)) return {enviado:false,fora_horario:true};
    const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(now);
    const key='lex_digest:'+String(recipient)+':'+day;
    let acquired=false,anterior=null;
    const items=digestItems(processes,now);
    const queue=(await this.store.read('lex_notifications'))?.value||{events:[]};
    const events=queue.events.filter(e=>e.recipient===String(recipient));
    // Só ficha parada não vira mensagem: aparece junto quando há prazo ou aviso novo.
    if(!items.some(i=>i.prazo)&&!events.length) return {enviado:false,vazio:true};
    await this.store.change(key,prior=>{
      acquired=false;anterior=prior||null;
      if(prior&&!podeTentar(prior,now,this.retryGapMs)) return undefined;
      acquired=true;
      return {status:'enviando',at:now.toISOString(),ids:events.map(e=>e.id),tentativas:(Number(prior?.tentativas)||0)+1,incertos:prior?incertosDe(prior):0};
    });
    if(!acquired) {
      // O resumo do dia já saiu: o que chegou depois vai na próxima janela, só os avisos novos.
      if(anterior?.status==='enviado') return novos?this.flushNovos(recipient,events,day,key,now):{enviado:false,ja_enviado:true};
      // Resumo recusado ou incerto: espera a próxima janela (ou já gastou a nova tentativa).
      return {enviado:false,aguardando:true,status:anterior?.status||null};
    }
    const status=await this.enviar(formatDigest(items,events),recipient);
    await this.store.change(key,prior=>({...prior,status,incertos:(Number(prior?.incertos)||0)+(status==='envio_incerto'?1:0),updated:now.toISOString()}));
    if(status==='enviado') {
      const sent=new Set(events.map(e=>e.id));
      await this.store.change('lex_notifications',state=>semEnviados(state,sent));
    }
    return {enviado:status==='enviado',incerto:status==='envio_incerto',falhou:status==='falhou'};
  }
  async flushNovos(recipient, events, day, dayKey, now=new Date()) {
    const noResumo=new Set(((await this.store.read(dayKey))?.value?.ids)||[]);
    const key='lex_digest_extra:'+String(recipient)+':'+day;
    let lote=[];
    await this.store.change(key,prior=>{
      // Estado por aviso: recusado volta na próxima janela; incerto tem uma nova tentativa.
      const estado={...(prior?.estado||{})};
      for(const id of prior?.ids||[]) if(!estado[id]) estado[id]={status:'enviando',at:prior.at};
      lote=events.filter(e=>!noResumo.has(e.id)&&podeTentar(estado[e.id],now,this.retryGapMs));
      if(!lote.length) return undefined;
      for(const e of lote) estado[e.id]={status:'enviando',at:now.toISOString(),incertos:estado[e.id]?incertosDe(estado[e.id]):0};
      return {estado:Object.fromEntries(Object.entries(estado).slice(-2000)),at:now.toISOString()};
    });
    if(!lote.length) return {enviado:false,ja_processado:true};
    const status=await this.enviar(formatAvisos(lote),recipient);
    const ids=new Set(lote.map(e=>e.id));
    await this.store.change(key,prior=>{
      const estado={...(prior?.estado||{})};
      for(const id of ids) estado[id]={...estado[id],status,incertos:(Number(estado[id]?.incertos)||0)+(status==='envio_incerto'?1:0),updated:now.toISOString()};
      return {...prior,estado};
    });
    if(status==='enviado') {
      await this.store.change('lex_notifications',state=>semEnviados(state,ids));
    }
    return {enviado:status==='enviado',incerto:status==='envio_incerto',falhou:status==='falhou',novos:lote.length};
  }
}
function formatAvisos(events, max=3600) {
  return encaixar(events,max-120).join('\n\n');
}
module.exports={arrumar,noHorario,digestItems,formatDigest,formatAvisos,NotificationDigest,dentroJanelaManha,dentroJanelaNotificacao,minutosBrasilia};
