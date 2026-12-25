'use strict';
const crypto=require('node:crypto');
const Calendar=require('./forensic-calendar');
// 2 (13/10/2026): o calendário passou a pular os feriados nacionais; sugestões antigas são refeitas.
// 3 (12/12/2026): calendário do tribunal (Justiça Federal, TJDFT, TJMG) e data segura.
// 4 (25/12/2026): publicação de 7 a 20 de janeiro vale na data dela (forensic-calendar.js).
// 5 (25/12/2026): reconhece número por extenso e as redações comuns; avisa prazo em horas e sem número.
const SUGGESTION_VERSION=5;

function cleanText(value){return String(value||'').replace(/\s+/g,' ').trim()}
function sourceHash(communication={}){
  return crypto.createHash('sha256').update([
    cleanText(communication.texto),
    String(communication.data_disponibilizacao||''),
    String(communication.tribunal||''),
    String(communication.tipo||'')
  ].join('|'),'utf8').digest('hex');
}
function excerpt(text,start,end,window=120){const a=Math.max(0,start-window),b=Math.min(text.length,end+window);return cleanText(text.slice(a,b))}
// ── Achar o prazo no texto ────────────────────────────────────────────────────────────────
// Até 25/12/2026 só era visto o número colado em "dias" ("prazo de 15 dias"). A redação comum dos
// atos ("no prazo de 15 (quinze) dias", "em cinco dias", "vista por 10 (dez) dias") passava em
// branco e a intimação ficava sem proposta. Agora: acha todo "N dias", aceita o número por extenso
// e decide pelo que vem ANTES dele, na mesma frase. Na dúvida fica como candidato: quem escolhe é
// a IA e quem confirma é o advogado. Deixar de mostrar um prazo é pior do que mostrar um a mais.
const EXTENSO=Object.freeze({um:1,uma:1,dois:2,duas:2,tres:3,quatro:4,cinco:5,seis:6,sete:7,oito:8,nove:9,dez:10,onze:11,doze:12,treze:13,quatorze:14,catorze:14,quinze:15,
  dezesseis:16,dezessete:17,dezoito:18,dezenove:19,vinte:20,trinta:30,quarenta:40,cinquenta:50,sessenta:60,setenta:70,oitenta:80,noventa:90,cem:100,cento:100});
// Tira o acento letra a letra: o texto comparável tem o mesmo comprimento do original.
const semAcento=s=>[...String(s||'')].map(ch=>{const b=ch.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();return b.length===ch.length?b:ch}).join('');
const PALAVRA=Object.keys(EXTENSO).join('|'),POR_EXTENSO='(?:'+PALAVRA+')(?:\\s+e\\s+(?:'+PALAVRA+'))*';
const NUMERO='(?:(\\d{1,3})(?:\\s*\\(\\s*[a-z\\s]{2,40}\\s*\\))?|('+POR_EXTENSO+')(?:\\s*\\(\\s*\\d{1,3}\\s*\\))?)';
function valorDe(digitos,extenso){
  if(digitos)return Number(digitos);
  return String(extenso||'').split(/\s+e\s+/).reduce((n,p)=>n+(EXTENSO[p.trim()]||0),0);
}
const LIGACAO=/(?:\bprazo\b[^.;]{0,60}|\bem(?:\s+ate)?|\bdentro\s+(?:de|em)|\b(?:por|de)\s+mais|\bpor|\bate|\b(?:tem|tera|terao|dispoem?|dispora|disporao)(?:\s+(?:o\s+prazo\s+)?(?:de|ate))?)\s*:?\s*$/;
const ATO=/\b(?:prazos?|intim\w*|cit[ea]\w*|manifest\w*|dig(?:a|am)\b|apresent\w*|junt\w*|emend\w*|recolh\w*|comprov\w*|compl[ei]\w*|especifi\w*|cumpr\w*|respond\w*|respost\w*|contest\w*|impugn\w*|recorr\w*|recurs\w*|contrarraz\w*|replica\w*|embarg\w*|pag(?:ar|ue|uem|amento)\b|deposit\w*|regulariz\w*|inform\w*|esclare\w*|requeir\w*|requer\w*|provid\w*|promov\w*|indic\w*|vista\b|falar?\b|faculto|concedo|defiro|assino|memoriais|alegacoes|quesitos|purg\w*|desocup\w*|entreg\w*|devolv\w*|a\s+parte\b|as\s+partes\b)/;
// Contagem que não é prazo da parte: tempo passado, limite de multa, pena, suspensão do processo.
const NAO_E_PRAZO=/(?:\bha\s+(?:mais\s+de\s+|cerca\s+de\s+)?|\batrasos?\s+(?:de\s+|superior(?:es)?\s+a\s+|por\s+)?|\bultimos\s+|\bapos\s+|\bpassados\s+|\bdecorridos\s+|\blimitad[ao]s?\s+a\s+|\blimite\s+de\s+|\bmaximo\s+de\s+|\bpenas?\s+de\s+|\bprisao\s+(?:de\s+|por\s+)|\bferias\s+de\s+)$/;
const SUSPENSAO=/\b(?:suspend\w*|suspens\w*|sobrest\w*|arquiv\w*|aguard[ea]\w*)\b(?![^.;]*\b(?:intim\w*|manifest\w*|apresent\w*|dig(?:a|am)|junt\w*|cumpr\w*|comprov\w*)\b)[^.;]*$/;
// Onde a frase começa: ponto final seguido de maiúscula, ou ponto e vírgula. "art. 5" não corta.
function comecoDaFrase(original,ate){
  const antes=original.slice(0,ate);let ini=0;
  for(const m of antes.matchAll(/[.!?]\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ])|;\s*/g)){
    if(/\b(?:art|arts|n|no|fl|fls|inc|dr|dra|exmo|sr|sra|proc|rel|min|des)$/i.test(antes.slice(0,m.index)))continue;
    ini=m.index+m[0].length;
  }
  return Math.max(ini,ate-260);
}
function achados(raw,unidade){
  const plano=semAcento(raw),out=[];
  const re=new RegExp('(?<![\\w.,/-])'+NUMERO+'\\s*'+unidade,'g');
  for(const m of plano.matchAll(re)){
    const valor=valorDe(m[1],m[2]);if(!valor)continue;
    const inicio=comecoDaFrase(raw,m.index),antes=plano.slice(inicio,m.index),depois=plano.slice(m.index+m[0].length,m.index+m[0].length+160).split(/[.;]\s/)[0];
    if(NAO_E_PRAZO.test(antes)||SUSPENSAO.test(antes))continue;
    if(!LIGACAO.test(antes)||!(ATO.test(antes)||ATO.test(depois)))continue;
    out.push({valor,m,inicio,fim:m.index+m[0].length});
  }
  return out;
}
function explicitDeadlineCandidates(text){
  const raw=String(text||''),out=[],seen=new Set();
  for(const {valor:dias,m,inicio,fim} of achados(raw,'dias?(?!\\s*-?\\s*multa)(?:\\s*(uteis|corridos|consecutivos|continuos))?\\b')){
    if(dias<1||dias>365)continue;
    const modo=/corridos|consecutivos|continuos/.test(m[3]||'')?'corridos':m[3]?'uteis':'nao_informado';
    const key=dias+'|'+modo+'|'+cleanText(raw.slice(inicio,fim)).toLowerCase();
    if(seen.has(key))continue;seen.add(key);
    out.push({index:out.length,dias,modo,trecho:excerpt(raw,m.index,fim)});
  }
  return out.slice(0,12);
}
// Prazo que o LEX não calcula, mas não pode calar: em horas, ou "no prazo legal" sem número.
const ALERTAS=Object.freeze({
  prazo_em_horas:'Há prazo em HORAS nesta intimação. O LEX não calcula hora: leia o texto agora.',
  prazo_sem_numero:'A intimação fala em prazo sem dizer quantos dias. Confira o prazo da lei para o ato e informe a data.'
});
function alertaDePrazo(text){
  const raw=String(text||''),h=achados(raw,'horas?\\b')[0];
  if(h)return{alerta:'prazo_em_horas',trecho:excerpt(raw,h.m.index,h.fim)};
  const s=/\b(?:no|em|dentro\s+do)\s+prazo\s+(?:legal|da\s+lei|de\s+lei|cabivel|recursal|de\s+recurso)\b/.exec(semAcento(raw));
  return s?{alerta:'prazo_sem_numero',trecho:excerpt(raw,s.index,s.index+s[0].length)}:null;
}
function defaultRegime(communication={}){
  const tribunal=String(communication.tribunal||'').toUpperCase();
  if(/^TRT|TRABALH/.test(tribunal))return'clt';
  return'unknown';
}
function parseAiJson(raw){
  const text=String(raw||'').trim();
  const match=text.match(/\{[\s\S]*\}/);
  if(!match)throw new Error('IA não devolveu JSON de prazo.');
  const data=JSON.parse(match[0]);
  return data&&typeof data==='object'?data:{};
}
async function chooseCandidateWithAi({text,candidates,communication,aiAnalyze}={}){
  if(!candidates.length)return{status:'sem_prazo_explicito',candidate:null,regime:'unknown',confidence:1};
  if(typeof aiAnalyze!=='function'){
    return{status:'candidato_sem_ia',candidate:candidates.length===1?candidates[0]:null,regime:defaultRegime(communication),confidence:0};
  }
  const payload=await aiAnalyze({
    text:cleanText(text).slice(0,18000),
    candidates:candidates.map(c=>({index:c.index,dias:c.dias,modo:c.modo,trecho:c.trecho})),
    tribunal:communication?.tribunal||null,
    tipo:communication?.tipo||null
  });
  const parsed=typeof payload==='string'?parseAiJson(payload):payload;
  const rawIndex=parsed?.candidate_index;
  if(rawIndex===null||rawIndex===undefined||rawIndex==='')return{status:'ambigua',candidate:null,regime:'unknown',confidence:Number(parsed?.confidence)||0};
  const idx=Number(rawIndex);
  if(!Number.isInteger(idx)||idx<0||idx>=candidates.length)return{status:'ambigua',candidate:null,regime:'unknown',confidence:Number(parsed?.confidence)||0};
  const candidate=candidates[idx];
  const regime=['cpc','clt'].includes(String(parsed?.regime||'').toLowerCase())?String(parsed.regime).toLowerCase():defaultRegime(communication);
  const confidence=Math.max(0,Math.min(1,Number(parsed?.confidence)||0));
  const cited=cleanText(parsed?.trecho||'');
  if(cited&&!cleanText(text).includes(cited))return{status:'ia_sem_ancora',candidate:null,regime:'unknown',confidence};
  return{status:'selecionado',candidate,regime,confidence,justificativa:cleanText(parsed?.justificativa||'').slice(0,800)};
}
async function buildDeadlineSuggestion({communication,aiAnalyze,feriados=[],calendarioVerificado=false}={}){
  const text=cleanText(communication?.texto),source_hash=sourceHash(communication);
  if(!text)return{suggestion_version:SUGGESTION_VERSION,status:'sem_texto',legal_truth:false,source_hash};
  const candidates=explicitDeadlineCandidates(text);
  let chosen,ai_error=null;
  try{
    chosen=await chooseCandidateWithAi({text,candidates,communication,aiAnalyze});
  }catch(error){
    ai_error=cleanText(error?.message||'Falha no provedor de IA').slice(0,500);
    chosen=await chooseCandidateWithAi({text,candidates,communication,aiAnalyze:null});
  }
  // O alerta vale também quando há prazo em dias: a mesma intimação pode trazer uma ordem em horas.
  const alerta=alertaDePrazo(text),aviso=alerta&&(alerta.alerta==='prazo_em_horas'||!candidates.length)?alerta:null;
  if(!chosen.candidate)return{suggestion_version:SUGGESTION_VERSION,...chosen,legal_truth:false,source_hash,ai_error,candidates,
    ...(aviso?{alerta:aviso.alerta,trecho:aviso.trecho,avisos:[ALERTAS[aviso.alerta]]}:{})};
  const c=chosen.candidate;
  let proposta=null,calendarError=null;
  if(c.modo!=='corridos'&&['cpc','clt'].includes(chosen.regime)&&communication?.data_disponibilizacao){
    try{
      proposta=Calendar.proposeDjenDeadline({
        regime:chosen.regime,dias:c.dias,data_disponibilizacao:communication.data_disponibilizacao,
        tribunal:communication?.tribunal||null,feriados,calendario_verificado:calendarioVerificado===true
      });
    }catch(error){calendarError=error.message}
  }
  return{
    suggestion_version:SUGGESTION_VERSION,status:proposta?'proposta_calculada':chosen.status,
    legal_truth:false,source_hash,dias:c.dias,modo:c.modo,regime:chosen.regime,confidence:chosen.confidence,
    trecho:c.trecho,justificativa:chosen.justificativa||null,ai_error,
    due_at_proposto:proposta?.due_at_proposto||null,
    due_at_seguro:proposta?.due_at_seguro||null,
    tribunal:proposta?.tribunal||null,
    data_publicacao_proposta:proposta?.data_publicacao||null,
    termo_inicial_proposto:proposta?.termo_inicial||null,
    calendario_verificado:proposta?.calendario_verificado===true,
    ...(aviso?{alerta:aviso.alerta}:{}),
    avisos:[...(aviso?[ALERTAS[aviso.alerta]]:[]),...(proposta?.warnings||[])],
    calendar_error:calendarError,
    candidates
  };
}
module.exports={SUGGESTION_VERSION,cleanText,sourceHash,explicitDeadlineCandidates,alertaDePrazo,ALERTAS,defaultRegime,parseAiJson,chooseCandidateWithAi,buildDeadlineSuggestion};
