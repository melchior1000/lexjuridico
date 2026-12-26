'use strict';
// Conta de prazo com a conta à mostra: mesma regra do calendário forense (forensic-calendar.js),
// contada em etapas que o advogado confere uma a uma. Não grava nada e não confirma prazo.
const Calendar=require('./forensic-calendar');

const FMT_SEMANA=['domingo','segunda','terça','quarta','quinta','sexta','sábado'];
const br=d=>d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4);
const semana=d=>FMT_SEMANA[new Date(d+'T12:00:00Z').getUTCDay()];
const seguinte=d=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+1);return x.toISOString().slice(0,10)};
const SUSPENSAO={cpc:'Suspensão de 20/12 a 20/01 (CPC, art. 220)',clt:'Suspensão de 20/12 a 20/01 (CLT, art. 775-A)'};
const CONTAGEM={cpc:'Só dias úteis (CPC, art. 219)',clt:'Só dias úteis (CLT, art. 775)'};

function motivoDe(x,regime){
  if(x.motivo==='fim_de_semana')return'Fim de semana';
  if(/^recesso_20_12/.test(x.motivo))return SUSPENSAO[regime];
  return [x.feriado||'Feriado informado',x.fonte].filter(Boolean).join(' · ');
}
// Dias pulados viram faixas: "20/12/2026 a 20/01/2027: suspensão". Fim de semana dentro da suspensão
// entra na faixa; os demais fins de semana saem numa linha só, com a quantidade.
function pulados(lista,regime){
  const dias=[...new Map(lista.map(x=>[x.data,x])).values()].sort((a,b)=>a.data<b.data?-1:1);
  const faixas=[];let fins=0;
  const naSuspensao=d=>{const m=d.slice(5);return m>='12-20'||m<='01-20'};
  for(const x of dias){
    const motivo=naSuspensao(x.data)?SUSPENSAO[regime]:motivoDe(x,regime);
    if(motivo==='Fim de semana'){fins++;continue}
    const f=faixas[faixas.length-1];
    if(f&&f.motivo===motivo&&seguinte(f.ate)===x.data)f.ate=x.data;else faixas.push({de:x.data,ate:x.data,motivo});
  }
  const out=faixas.map(f=>({quando:f.de===f.ate?br(f.de)+' ('+semana(f.de)+')':br(f.de)+' a '+br(f.ate),motivo:f.motivo}));
  if(fins)out.push({quando:fins+(fins===1?' dia':' dias'),motivo:'Fins de semana'});
  return out;
}
function contaDePrazo(entrada={}){
  const regime=String(entrada.regime||'cpc').toLowerCase();
  if(!['cpc','clt'].includes(regime))throw new Error('O LEX conta aqui prazo em dias úteis (CPC e CLT). Prazo penal, em dias corridos, precisa ser conferido à mão.');
  const p=Calendar.proposeDjenDeadline({regime,dias:Number(entrada.dias),data_disponibilizacao:entrada.data_disponibilizacao,tribunal:entrada.tribunal||null});
  const passo=(titulo,data,base)=>({titulo,data:br(data),semana:semana(data),base});
  const inicio=p.dias_contados[0];
  return{
    dias:p.dias,regime,tribunal:p.tribunal||null,vence:p.due_at_proposto,vence_br:br(p.due_at_proposto),
    segura:p.due_at_seguro!==p.due_at_proposto?p.due_at_seguro:null,segura_br:p.due_at_seguro!==p.due_at_proposto?br(p.due_at_seguro):null,
    contagem:CONTAGEM[regime],
    passos:[
      passo('Disponibilizada no Diário',p.data_disponibilizacao,'Data informada'),
      passo('Publicada',p.data_publicacao,'Primeiro dia útil seguinte (Lei 11.419/2006, art. 4º, § 3º)'),
      passo('Primeiro dia da contagem',inicio,'Primeiro dia útil depois da publicação (Lei 11.419/2006, art. 4º, § 4º)'),
      passo('Último dia, '+p.dias+'º dia útil',p.due_at_proposto,CONTAGEM[regime])
    ],
    pulados:pulados(p.dias_pulados,regime),
    contados:p.dias_contados.map(br),
    // As duas primeiras são avisos internos do cálculo; a tela diz isso com as próprias palavras.
    avisos:p.warnings.slice(2).map(t=>t.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g,'$3/$2/$1').replace(/^Calendário local não marcado como verificado; /,'Confira no site do tribunal: '))
  };
}
module.exports={contaDePrazo};
