'use strict';
// Prazo pela conversa: o LEX faz a conta e mostra; quem grava é o advogado, com um sim. Nenhum prazo sai
// de um documento direto para o processo. O que fica gravado aqui é "anotado", nunca "confirmado em fonte
// oficial": essa marca continua só da intimação do Diário (lib/deadline-authorization.js).
const {contaDePrazo}=require('./conta-prazo');
const {processCnjs,primaryCnj}=require('./pje-sync');
const {tribunalFromCnj}=require('./pje-process-sync');
const {hojeBrasil}=require('./data-brasil');
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
const br=d=>d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4);
const somar=(d,n)=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
function civil(v){
  const s=String(v||'').trim();let m=s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);const ymd=m?m[3]+'-'+m[2]+'-'+m[1]:/^\d{4}-\d{2}-\d{2}$/.test(s)?s:null;
  if(!ymd)return null;const d=new Date(ymd+'T12:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===ymd?ymd:null;
}
// "10/12/2026", "10/12", "hoje", "ontem". Data sem ano: a mais próxima que já passou (intimação é passado).
function lerData(texto,{now=new Date(),futuro=false}={}){
  const t=norm(texto),hoje=hojeBrasil(now);
  let m=t.match(/(?<!\d)(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?!\d)/);
  if(m)return civil(m[1].padStart(2,'0')+'/'+m[2].padStart(2,'0')+'/'+(m[3].length===2?'20'+m[3]:m[3]));
  m=t.match(/(?<!\d)(\d{1,2})\/(\d{1,2})(?![\d/])/);
  if(m){
    const ano=Number(hoje.slice(0,4)),de=a=>civil(m[1].padStart(2,'0')+'/'+m[2].padStart(2,'0')+'/'+a);
    if(futuro){const d=de(ano);return d&&d>=hoje?d:de(ano+1)}
    const d=de(ano);return d&&d<=hoje?d:de(ano-1);
  }
  if(/\banteontem\b/.test(t))return somar(hoje,-2);
  if(/\bontem\b/.test(t))return somar(hoje,-1);
  if(/\bhoje\b/.test(t))return hoje;
  return null;
}
function lerMarco(texto){
  const t=norm(texto);
  if(/disponibiliz|\bdiario\b|\bdjen?\b/.test(t))return'diario';
  if(/publica/.test(t))return'publicacao';
  if(/ciencia|ciente|intimad|recebi|abri|li no|juntad|portal/.test(t))return'ciencia';
  return null;
}
const PENAL=/penal|criminal|crime/i;
function motivoParaNaoContar(processo,{modo,tipo}={}){
  if(modo==='corridos')return'O documento fala em dias corridos, e eu só conto dias úteis (CPC e CLT).';
  if(tipo==='auto_infracao'||tipo==='cda')return'Prazo de processo administrativo fiscal corre em dias corridos, e eu só conto dias úteis (CPC e CLT).';
  if(PENAL.test([processo?.area,processo?.classe,processo?.tipo].filter(Boolean).join(' ')))return'Prazo penal corre em dias corridos, e eu só conto dias úteis (CPC e CLT).';
  return null;
}
function calcular({dias,data,marco,processo}={}){
  const dia=civil(data);if(!dia)throw new Error('Data inválida. Escreva assim: 10/12/2026.');
  const n=Number(dias);if(!Number.isInteger(n)||n<1||n>365)throw new Error('Informe a quantidade de dias.');
  const cnj=primaryCnj(processo?.numero),tribunal=cnj?tribunalFromCnj(cnj):(processo?.tribunal||null);
  const regime=cnj&&cnj[13]==='5'?'clt':'cpc';
  // Publicação ou ciência no dia D: a conta do Diário com disponibilização na véspera publica em D (ou no
  // primeiro dia útil depois, quando D não é útil), que é a mesma regra de começo da contagem.
  const conta=contaDePrazo({regime,dias:n,data_disponibilizacao:marco==='diario'?dia:somar(dia,-1),tribunal});
  return{...conta,marco,data_informada:dia,recomendada:conta.segura||conta.vence,recomendada_br:conta.segura_br||conta.vence_br};
}
const NOME_MARCO={diario:'saiu no Diário em',publicacao:'publicação em',ciencia:'ciência em'};
function explicar(c){
  const l=[c.dias+' dias úteis, '+NOME_MARCO[c.marco]+' '+br(c.data_informada)+'.','','- Primeiro dia contado: '+c.passos[2].data+' ('+c.passos[2].semana+').','- Último dia: '+c.vence_br+' ('+c.passos[3].semana+').'];
  if(c.segura_br)l.push('- Data segura: '+c.segura_br+', sem contar a suspensão publicada pelo tribunal.');
  const pulo=c.pulados.filter(x=>x.motivo!=='Fins de semana').slice(0,3).map(x=>x.quando+' ('+x.motivo+')');
  if(pulo.length)l.push('- Pulei: '+pulo.join('; ')+'.');
  l.push('','Feriado local não entra nesta conta. Confira antes de gravar.');
  return l.join('\n');
}
// Prazos anotados no processo. p.prazo (o campo de sempre) espelha o mais próximo que ainda não venceu.
function anotar(p,{data,motivo='',conta=null,por='LEX',now=new Date()}){
  const dia=civil(data);if(!dia)throw new Error('Data inválida.');
  const lista=Array.isArray(p.prazos_anotados)?p.prazos_anotados.slice():[];
  const antigo=civil(p.prazo);
  if(antigo&&!lista.some(x=>x.data===antigo))lista.push({data:antigo,motivo:'já estava no cadastro',em:null,por:null});
  if(!lista.some(x=>x.data===dia&&x.motivo===motivo))lista.push({data:dia,motivo:String(motivo).slice(0,200),em:now.toISOString(),por,...(conta?{conta:{dias:conta.dias,marco:conta.marco,de:conta.data_informada}}:{})});
  lista.sort((a,b)=>a.data<b.data?-1:1);
  const hoje=hojeBrasil(now),proximo=lista.find(x=>x.data>=hoje)||lista.at(-1);
  return{...p,prazos_anotados:lista.slice(-40),prazo:br(proximo.data),prazo_anotado_em:now.toISOString(),prazo_anotado_por:por};
}
module.exports={civil,br,lerData,lerMarco,calcular,explicar,anotar,motivoParaNaoContar,processCnjs};
