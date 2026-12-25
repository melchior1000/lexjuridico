'use strict';
const crypto=require('node:crypto');
const Calendar=require('./forensic-calendar');
// 2 (13/10/2026): o calendário passou a pular os feriados nacionais; sugestões antigas são refeitas.
// 3 (12/12/2026): calendário do tribunal (Justiça Federal, TJDFT, TJMG) e data segura.
const SUGGESTION_VERSION=4; // 4: publicação de 7 a 20 de janeiro vale na data dela (forensic-calendar.js)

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
function explicitDeadlineCandidates(text){
  const raw=String(text||''),out=[],seen=new Set(),ranges=[];
  const patterns=[
    /\b(?:no\s+)?prazo\s+(?:legal\s+)?(?:de\s+)?(\d{1,3})\s+dias?\s*(uteis|úteis|corridos|consecutivos)?\b/giu,
    /\b(?:manifest(?:e-se|ar-se)?|responda|conteste|recorra|apresente|cumpra|emende|regularize)\b[\s\S]{0,80}?\b(?:em|no\s+prazo\s+de)\s+(\d{1,3})\s+dias?\s*(uteis|úteis|corridos|consecutivos)?\b/giu,
    /\b(?:contestação|contestacao|impugnação|impugnacao|réplica|replica|recurso|embargos?|manifestação|manifestacao)\b[\s\S]{0,40}?\b(?:em|no\s+prazo\s+de)\s+(\d{1,3})\s+dias?\s*(uteis|úteis|corridos|consecutivos)?\b/giu
  ];
  for(const re of patterns){
    let m;
    while((m=re.exec(raw))){
      const dias=Number(m[1]);if(!Number.isInteger(dias)||dias<1||dias>365)continue;
      const qualifier=String(m[2]||'').toLowerCase();
      const modo=/corridos|consecutivos/.test(qualifier)?'corridos':/uteis|úteis/.test(qualifier)?'uteis':'nao_informado';
      const start=m.index,end=m.index+m[0].length;
      if(ranges.some(r=>start<r.end&&end>r.start))continue;
      const key=dias+'|'+modo+'|'+cleanText(m[0]).toLowerCase();
      if(seen.has(key))continue;seen.add(key);ranges.push({start,end});
      out.push({index:out.length,dias,modo,trecho:excerpt(raw,start,end)});
    }
  }
  return out.slice(0,12);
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
  if(!chosen.candidate)return{suggestion_version:SUGGESTION_VERSION,...chosen,legal_truth:false,source_hash,ai_error,candidates};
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
    avisos:proposta?.warnings||[],
    calendar_error:calendarError,
    candidates
  };
}
module.exports={SUGGESTION_VERSION,cleanText,sourceHash,explicitDeadlineCandidates,defaultRegime,parseAiJson,chooseCandidateWithAi,buildDeadlineSuggestion};
