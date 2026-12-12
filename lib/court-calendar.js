'use strict';
// =====================================================================
// CALENDÁRIO POR TRIBUNAL — dias sem expediente que não são feriado nacional
// ---------------------------------------------------------------------
// O prazo do CPC conta só dias úteis (art. 219) e dia sem expediente forense é feriado para
// esse fim (art. 216). Além dos feriados nacionais (forensic-calendar.js), cada ramo tem os seus:
//
//  - certeza "lei": dia fixado em lei para todo o ramo. Entra na conta sem ressalva.
//      Justiça Federal e Tribunais Superiores: Lei 5.010/1966, art. 62 (red. Lei 6.741/1979):
//      segunda e terça de Carnaval; quarta-feira da Semana Santa ao Domingo de Páscoa;
//      11/ago, 1º/nov, 2/nov e 8/dez (20/dez a 6/jan já cai na suspensão do CPC, art. 220).
//      TJDFT: Lei 11.697/2008, art. 60, como o próprio TJDFT lista em "Feriados e expedientes
//      suspensos": segunda a quarta de Carnaval; quarta-feira santa ao Domingo de Páscoa;
//      11/ago, 1º/nov, 2/nov e 8/dez.
//  - certeza "publicado": suspensão do ano publicada pelo tribunal (portaria, emenda, ponto
//      facultativo, feriado local da sede). A conta pula o dia (data do tribunal) e também
//      informa a DATA SEGURA, sem pular esses dias — a mais cedo que pode valer. Se as duas
//      diferem, o advogado vê as duas.
//
// Ano sem tabela publicada aqui: nada é pulado além do que é lei (a conta fica mais curta, nunca
// mais longa) e o aviso diz que o calendário do ano do tribunal ainda não foi carregado.
// Fontes conferidas em 12/12/2026:
//   TJMG — informe "Calendário de feriados em 2026: suspensões de expediente" (14/01/2026),
//          Portaria Conjunta 1.764/2026 (DJe 13/01/2026).
//   TJDFT — página "Feriados e expedientes suspensos" (2026), Portarias Conjuntas 105/2025 e 48/2026.
//   Planalto — Lei 5.010/1966, texto compilado, art. 62.
// =====================================================================

function ymd(date){return date.toISOString().slice(0,10)}
function utc(y,m,d){return new Date(Date.UTC(y,m-1,d,12))}
function addDays(date,n){const d=new Date(date.getTime());d.setUTCDate(d.getUTCDate()+n);return d}

// Domingo de Páscoa (algoritmo gregoriano de Meeus/Jones/Butcher).
function pascoa(ano){
  const y=Number(ano);
  if(!Number.isInteger(y)||y<1900||y>2200)throw new Error('Ano inválido para o calendário forense.');
  const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3);
  const h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451);
  const mes=Math.floor((h+l-7*m+114)/31),dia=((h+l-7*m+114)%31)+1;
  return utc(y,mes,dia);
}

// Sigla do DJEN ("TJMG", "TRF1", "TRF-6", "tjdft") → forma única.
function normalizarSigla(sigla){return String(sigla||'').toUpperCase().replace(/[^A-Z0-9]/g,'')}
function ramoDoTribunal(sigla){
  const s=normalizarSigla(sigla);
  if(!s)return null;
  if(/^TRF\d$/.test(s)||s==='STJ'||s==='STF'||s==='CJF')return'federal';
  if(s==='TJDFT')return'tjdft';
  if(s==='TJMG')return'tjmg';
  return null;
}

const LEI_FEDERAL='Lei 5.010/1966, art. 62';
const LEI_TJDFT='Lei 11.697/2008, art. 60';
function diasDeLei(ramo,ano){
  const out=[];
  if(ramo!=='federal'&&ramo!=='tjdft')return out;
  const fonte=ramo==='federal'?LEI_FEDERAL:LEI_TJDFT,p=pascoa(ano);
  out.push({data:ymd(addDays(p,-48)),motivo:'Carnaval (segunda)',fonte});
  out.push({data:ymd(addDays(p,-47)),motivo:'Carnaval (terça)',fonte});
  if(ramo==='tjdft')out.push({data:ymd(addDays(p,-46)),motivo:'Quarta-feira de Cinzas',fonte});
  for(let n=-4;n<=0;n++)out.push({data:ymd(addDays(p,n)),motivo:'Semana Santa',fonte});
  out.push({data:ano+'-08-11',motivo:'Dia da Justiça / instalação dos cursos jurídicos',fonte});
  out.push({data:ano+'-11-01',motivo:'Todos os Santos',fonte});
  out.push({data:ano+'-11-02',motivo:'Finados',fonte});
  out.push({data:ano+'-12-08',motivo:'Dia da Justiça',fonte});
  return out.map(x=>({...x,certeza:'lei'}));
}

// Suspensões publicadas pelo tribunal para o ano. Só entra ano conferido na fonte oficial.
const PUBLICADOS=Object.freeze({
  tjmg:Object.freeze({
    2026:Object.freeze([
      ['2026-02-16','Carnaval'],['2026-02-17','Carnaval'],['2026-02-18','Quarta-feira de Cinzas'],
      ['2026-04-01','Semana Santa'],['2026-04-02','Semana Santa'],['2026-04-03','Semana Santa'],
      ['2026-04-20','Emenda de Tiradentes'],
      ['2026-06-05','Emenda de Corpus Christi (BH e comarcas onde é feriado municipal na sede)'],
      ['2026-10-30','Dia do Funcionário Público'],['2026-12-07','Emenda do Dia da Justiça']
    ].map(([data,motivo])=>Object.freeze({data,motivo,fonte:'TJMG, Portaria Conjunta 1.764/2026'})))
  }),
  tjdft:Object.freeze({
    2026:Object.freeze([
      ['2026-04-20','Ponto facultativo'],['2026-06-04','Corpus Christi'],['2026-06-05','Ponto facultativo'],
      ['2026-06-29','Ponto facultativo'],['2026-08-10','Ponto facultativo'],['2026-10-30','Dia do Servidor Público'],
      ['2026-12-07','Ponto facultativo'],['2026-12-24','Véspera de Natal'],['2026-12-31','Véspera de Ano Novo']
    ].map(([data,motivo])=>Object.freeze({data,motivo,fonte:'TJDFT, Portarias Conjuntas 105/2025 e 48/2026'})))
  })
});

// Dias sem expediente do tribunal nos anos pedidos.
// {ramo, dias:[{data,motivo,fonte,certeza}], anos_sem_tabela:[...]}
function diasDoTribunal(sigla,anos=[]){
  const ramo=ramoDoTribunal(sigla),dias=[],anosSemTabela=[];
  if(!ramo)return{ramo:null,sigla:normalizarSigla(sigla)||null,dias,anos_sem_tabela:[...new Set(anos)]};
  for(const ano of [...new Set(anos.map(Number))]){
    dias.push(...diasDeLei(ramo,ano));
    const pub=PUBLICADOS[ramo]?.[ano];
    if(pub)dias.push(...pub.map(x=>({...x,certeza:'publicado'})));
    else anosSemTabela.push(ano);
  }
  return{ramo,sigla:normalizarSigla(sigla),dias,anos_sem_tabela:anosSemTabela};
}

module.exports={pascoa,normalizarSigla,ramoDoTribunal,diasDeLei,diasDoTribunal,PUBLICADOS,LEI_FEDERAL,LEI_TJDFT};
