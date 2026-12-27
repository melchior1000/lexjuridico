'use strict';
const {conferirContas}=require('./conferencia-contas');

function norm(v){return String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();}
function sectionChecks(text){
  const t=norm(text);
  return {
    resumo_executivo:/resumo executivo/.test(t),
    objeto_quesitos:/objeto/.test(t)&&/quesit/.test(t),
    documentos_analisados:/documentos analisad/.test(t)||/documentacao analisad/.test(t),
    metodologia:/metodolog/.test(t),
    analise_tecnica:/analise tecnica/.test(t)||/desenvolvimento tecnico/.test(t),
    memorial_calculo:/memorial de calculo/.test(t)||/memoria de calculo/.test(t),
    respostas_quesitos:/respostas? aos quesitos/.test(t)||/quesito\s*1/.test(t),
    conclusao:/conclusao/.test(t),
    anexos:/anexos?/.test(t)
  };
}
function memorialSection(text){
  const normalized=norm(text);
  const startMatch=/(memorial|memoria) de calculo/.exec(normalized);
  if(!startMatch) return '';
  const tail=normalized.slice(startMatch.index+startMatch[0].length);
  const next=/\b(respostas? aos quesitos|conclusao|anexos?)\b/.exec(tail);
  return (next?tail.slice(0,next.index):tail).trim();
}
function memorialChecks(text){
  const t=memorialSection(text);
  return {
    fontes:/fontes?\b|documentos?\b|folhas?\b|\bids?\b/.test(t),
    criterios:/(criterio|criterios|indice|indices|taxa|taxas|marco temporal|base de correcao)/.test(t),
    metodologia:/(formula|formulas|ordem das operacoes|passo a passo|metodologia)/.test(t),
    consistencia:/(prova de consistencia|provas de consistencia|conferencia|batimento|teste de fechamento)/.test(t)
  };
}
function sourceIds(text){return [...new Set((String(text||'').match(/\b[DAC]\d+\b/g)||[]))];}
function monetaryClaims(text){return (String(text||'').match(/R\$\s*[\d.]+,\d{2}/g)||[]);}
// Só o VALOR estimado barra o laudo. "Lucro presumido" é regime de tributação e "suposta quitação" é a
// alegação da parte: barrar por essas palavras devolvia laudo certo.
function valorEstimado(text){
  const t=norm(text);
  return /(?<!lucro )\b(?:estimad[oa]s?|estimativa|aproximad\w*|presumid[oa]s?|cerca de|valor suposto|suposto valor)\b[^.;]{0,60}?r\$/.test(t)
    ||/r\$\s*[\d.,]+\s*[(,]?\s*(?:estimad|aproximad|presumid|por estimativa)/.test(t);
}
function validatePericialDeliverable(text,{requireSources=true}={}){
  const body=String(text||'').trim();
  if(body.length<300) return {ok:false,problems:['entrega_muito_curta'],sections:sectionChecks(body),memorial:memorialChecks(body),source_ids:sourceIds(body),monetary_claims:monetaryClaims(body)};
  const sections=sectionChecks(body), memorial=memorialChecks(body), ids=sourceIds(body), money=monetaryClaims(body), problems=[];
  for(const [k,v] of Object.entries(sections)) if(!v) problems.push('secao_'+k+'_ausente');
  for(const [k,v] of Object.entries(memorial)) if(!v) problems.push('memorial_'+k+'_ausente');
  if(requireSources&&ids.length===0) problems.push('fonte_rastreavel_ausente');
  if(money.length&&ids.length===0) problems.push('numero_sem_fonte');
  if(valorEstimado(body)) problems.push('valor_estimado_ou_presumido');
  const contas=conferirContas(body);
  if(!contas.ok) problems.push('conta_nao_fecha');
  return {ok:problems.length===0,problems,sections,memorial,source_ids:ids,monetary_claims:money,contas};
}
function pericialSystemRules(){
  return [
    'PADRÃO PERICIAL INSTITUCIONAL OBRIGATÓRIO:',
    '1) Nunca invente número, critério, norma ou conclusão. Todo dado deve ser rastreável à fonte do caso por ID.',
    '2) Toda entrega com cálculo deve conter MEMORIAL DE CÁLCULO com: fontes; critérios; metodologia passo a passo e fórmulas; provas de consistência, conferência, batimento ou teste de fechamento.',
    '3) Estruture a entrega com: Resumo Executivo; Objeto e Quesitos; Documentos Analisados; Metodologia; Análise Técnica; Memorial de Cálculo; Respostas aos Quesitos; Conclusão; Anexos.',
    '4) Responda cada quesito objetivamente e de modo verificável por terceiro.',
    '5) Não misture esferas técnicas ou jurídicas e não trate prova a produzir como prova emprestada.',
    '6) Quando houver número sem fonte documental confirmada, escreva [NÃO LIDO] e não calcule.',
    '7) Cada item da estrutura acima é um capítulo, aberto por "# Título". A capa e a formatação são feitas pelo programa.'
  ].join('\n');
}
function auditPericialLabel(v){return v?.ok?'[CIÊNCIA] Laudo passou no padrão pericial institucional.':'[ATENÇÃO] Laudo reprovado na validação pericial: '+(v?.problems||[]).join(', ')+(v?.contas?.erros?.length?'. Contas que não fecham: '+v.contas.erros.slice(0,5).map(e=>e.conta+' (o certo é '+e.certo+')').join('; '):'');}
module.exports={norm,sectionChecks,memorialSection,memorialChecks,sourceIds,monetaryClaims,validatePericialDeliverable,pericialSystemRules,auditPericialLabel};