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
function semEnviados(state,sent){const em=new Date().toISOString();return{...state,events:(state?.events||[]).filter(e=>!sent.has(e.id)),enviados:{...(state?.enviados||{}),...Object.fromEntries([...sent].map(id=>[id,em]))}}}
class NotificationDigest {
  constructor(store, send) {this.store=store;this.send=send;}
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
  async flush(recipient, processes, {force=false, now=new Date()}={}) {
    if(!recipient) return {enviado:false};
    if(!force&&!noHorario(now)) return {enviado:false,fora_horario:true};
    const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(now);
    const key='lex_digest:'+String(recipient)+':'+day;
    let acquired=false;
    const items=digestItems(processes,now);
    const queue=(await this.store.read('lex_notifications'))?.value||{events:[]};
    const events=queue.events.filter(e=>e.recipient===String(recipient));
    // Só ficha parada não vira mensagem: aparece junto quando há prazo ou aviso novo.
    if(!items.some(i=>i.prazo)&&!events.length) return {enviado:false,vazio:true};
    await this.store.change(key,prior=>{
      acquired=false;
      if(prior) return undefined; // inclusive resultado incerto: não repetir após reinício
      acquired=true;
      return {status:'enviando',at:now.toISOString(),ids:events.map(e=>e.id)};
    });
    // O resumo do dia já saiu (ou foi tentado): o que chegou depois vai na próxima janela, só os
    // avisos novos — antes esperava o dia seguinte. Cada aviso é tentado uma vez só.
    if(!acquired) return this.flushNovos(recipient,events,day,key,now);
    let confirmed=false;
    try { confirmed=await this.send(formatDigest(items,events),null,recipient)===true; }
    catch { confirmed=false; }
    await this.store.change(key,prior=>({...prior,status:confirmed?'enviado':'envio_incerto',updated:new Date().toISOString()}));
    if(confirmed) {
      const sent=new Set(events.map(e=>e.id));
      await this.store.change('lex_notifications',state=>semEnviados(state,sent));
    }
    return {enviado:confirmed,incerto:!confirmed};
  }
  async flushNovos(recipient, events, day, dayKey, now=new Date()) {
    const noResumo=new Set(((await this.store.read(dayKey))?.value?.ids)||[]);
    const key='lex_digest_extra:'+String(recipient)+':'+day;
    let lote=[];
    await this.store.change(key,prior=>{
      const tentados=new Set(prior?.ids||[]);
      lote=events.filter(e=>!noResumo.has(e.id)&&!tentados.has(e.id));
      if(!lote.length) return undefined;
      return {ids:[...tentados,...lote.map(e=>e.id)].slice(-2000),at:now.toISOString()};
    });
    if(!lote.length) return {enviado:false,ja_processado:true};
    let confirmed=false;
    try { confirmed=await this.send(formatAvisos(lote),null,recipient)===true; }
    catch { confirmed=false; }
    if(confirmed) {
      const sent=new Set(lote.map(e=>e.id));
      await this.store.change('lex_notifications',state=>semEnviados(state,sent));
    }
    return {enviado:confirmed,incerto:!confirmed,novos:lote.length};
  }
}
function formatAvisos(events, max=3600) {
  return encaixar(events,max-120).join('\n\n');
}
module.exports={arrumar,noHorario,digestItems,formatDigest,formatAvisos,NotificationDigest};
