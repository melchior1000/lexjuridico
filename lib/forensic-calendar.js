'use strict';

const Court=require('./court-calendar');
const REGIMES=new Set(['cpc','clt']);
function parseDate(value,label='data'){
  const text=String(value||'').trim();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(text))throw new Error(label+' deve estar em AAAA-MM-DD.');
  const d=new Date(text+'T12:00:00Z');
  if(Number.isNaN(d.getTime())||d.toISOString().slice(0,10)!==text)throw new Error(label+' inválida.');
  return d;
}
function ymd(date){return date.toISOString().slice(0,10)}
function addDays(date,n){const d=new Date(date.getTime());d.setUTCDate(d.getUTCDate()+n);return d}
function isRecess(date){
  const m=date.getUTCMonth()+1,d=date.getUTCDate();
  return (m===12&&d>=20)||(m===1&&d<=20);
}
// De 7 a 20 de janeiro o PRAZO está suspenso (CPC, art. 220; CLT, art. 775-A), mas há expediente: a
// publicação feita nesses dias vale na data dela, e a contagem começa no primeiro dia útil depois do
// dia 20. Lido na página do próprio tribunal em 25/12/2026: TJDFT, acórdão 1955121 (processo
// 0705258-10.2021.8.07.0012), 6ª Turma Cível, Rel. Arquibaldo Carneiro Portela, j. 04/12/2024: a
// suspensão "não impede a publicação de atos judiciais" e a contagem parte do primeiro dia útil seguinte.
// O STJ decide no mesmo sentido (AgInt nos EDcl no AREsp 1.604.573/SE, 3ª Turma, Rel. Min. Moura
// Ribeiro, j. 31/08/2020), lido só em artigo da Conjur de 26/01/2022: conferir no STJ antes de citar.
// Antes o LEX empurrava a publicação para depois do dia 20 e dava UM DIA ÚTIL A MAIS de prazo.
// Só o recesso de 20/12 a 06/01 não tem expediente (Lei 5.010/1966, art. 62, I; Res. CNJ 244/2016).
function semExpedienteNoRecesso(date){
  const m=date.getUTCMonth()+1,d=date.getUTCDate();
  return (m===12&&d>=20)||(m===1&&d<=6);
}
// Feriados nacionais por lei federal — dias sem expediente em todo o país, então nunca contam
// como dia útil (CPC, art. 216). Lei 662/1949, art. 1º (red. Lei 10.607/2002): 1º/jan, 21/abr,
// 1º/mai, 7/set, 2/nov, 15/nov e 25/dez; Lei 6.802/1980: 12/out; Lei 14.759/2023: 20/nov (desde
// 2024). Feriado estadual, municipal, Carnaval, Semana Santa e suspensão do tribunal variam por
// lugar: entram como "feriado informado" e a proposta avisa que o calendário local é a conferir.
const FERIADOS_NACIONAIS=Object.freeze({'01-01':'Confraternização Universal (Lei 662/1949)','04-21':'Tiradentes (Lei 662/1949)','05-01':'Dia do Trabalho (Lei 662/1949)',
  '09-07':'Independência (Lei 662/1949)','10-12':'Nossa Senhora Aparecida (Lei 6.802/1980)','11-02':'Finados (Lei 662/1949)','11-15':'Proclamação da República (Lei 662/1949)',
  '11-20':'Zumbi e Consciência Negra (Lei 14.759/2023)','12-25':'Natal (Lei 662/1949)'});
function feriadoNacional(date){
  const md=ymd(date).slice(5);
  if(md==='11-20'&&date.getUTCFullYear()<2024)return null;
  return FERIADOS_NACIONAIS[md]||null;
}
function holidaySet(values=[]){
  const set=new Set();
  for(const value of Array.isArray(values)?values:[]){
    const d=parseDate(value,'feriado');set.add(ymd(d));
  }
  return set;
}
// holidays: Set de datas informadas (feriado local, suspensão) ou, na conta por tribunal, um
// objeto {informados:Set, lei:Map, publicados:Map} (court-calendar.js).
// ato:'publicacao' = o dia serve para publicar? Sem isso = o dia conta no prazo?
function nonBusinessReason(date,holidays,{ato=null}={}){
  const day=date.getUTCDay();
  if(day===0||day===6)return'fim_de_semana';
  if(ato==='publicacao'?semExpedienteNoRecesso(date):isRecess(date))return ato==='publicacao'?'recesso_20_12_a_06_01':'recesso_20_12_a_20_01';
  if(feriadoNacional(date))return'feriado_nacional';
  const key=ymd(date);
  if(holidays instanceof Set)return holidays.has(key)?'feriado_informado':null;
  if(holidays?.lei?.has(key))return'feriado_do_tribunal';
  if(holidays?.publicados?.has(key))return'suspensao_do_tribunal';
  if(holidays?.informados?.has(key))return'feriado_informado';
  return null;
}
function detalheDoDia(d,reason,holidays){
  const key=ymd(d);
  if(reason==='feriado_nacional')return{feriado:feriadoNacional(d)};
  if(reason==='feriado_do_tribunal'){const x=holidays.lei.get(key);return{feriado:x.motivo,fonte:x.fonte}}
  if(reason==='suspensao_do_tribunal'){const x=holidays.publicados.get(key);return{feriado:x.motivo,fonte:x.fonte}}
  return{};
}
function nextBusinessDay(after,holidays,skipped,opcoes){
  let d=addDays(after,1);
  for(let guard=0;guard<500;guard++){
    const reason=nonBusinessReason(d,holidays,opcoes);
    if(!reason)return d;
    if(skipped)skipped.push({data:ymd(d),motivo:reason,...detalheDoDia(d,reason,holidays)});
    d=addDays(d,1);
  }
  throw new Error('Calendário não encontrou próximo dia útil.');
}
function contar(disponibilidade,dias,holidays){
  const skipped=[];
  const publicacao=nextBusinessDay(disponibilidade,holidays,skipped,{ato:'publicacao'});
  const inicio=nextBusinessDay(publicacao,holidays,skipped);
  const contados=[ymd(inicio)];
  let cursor=inicio;
  while(contados.length<dias){
    cursor=nextBusinessDay(cursor,holidays,skipped);
    contados.push(ymd(cursor));
  }
  return{publicacao,inicio,contados,skipped};
}
function proposeDjenDeadline(input={}){
  const regime=String(input.regime||'').toLowerCase();
  if(!REGIMES.has(regime))throw new Error('Regime suportado nesta proposta: cpc ou clt.');
  const dias=Number(input.dias);
  if(!Number.isInteger(dias)||dias<1||dias>365)throw new Error('dias deve ser inteiro entre 1 e 365.');
  const disponibilidade=parseDate(input.data_disponibilizacao,'data_disponibilizacao');
  const informados=holidaySet(input.feriados);
  // Calendário do tribunal (Lei 5.010/1966 art. 62, Lei 11.697/2008 art. 60 e suspensões publicadas).
  const ano=disponibilidade.getUTCFullYear();
  const tribunal=input.tribunal?Court.diasDoTribunal(input.tribunal,[ano,ano+1,ano+2]):null;
  let calendario=informados,calendarioSeguro=informados;
  if(tribunal?.ramo){
    const lei=new Map(),publicados=new Map();
    for(const x of tribunal.dias)(x.certeza==='lei'?lei:publicados).set(x.data,x);
    calendario={informados,lei,publicados};
    calendarioSeguro={informados,lei,publicados:new Map()};
  }
  const conta=contar(disponibilidade,dias,calendario);
  const segura=calendario===calendarioSeguro?conta:contar(disponibilidade,dias,calendarioSeguro);
  const due=conta.contados[conta.contados.length-1],dueSeguro=segura.contados[segura.contados.length-1];
  const warnings=[
    'PROPOSTA: não é prazo jurídico confirmado e não pode ser gravada como legal_truth sem autorização humana.',
    'A classificação do ato e a quantidade de dias devem ser conferidas pelo responsável.'
  ];
  if(input.calendario_verificado!==true)warnings.push('Calendário local não marcado como verificado; feriados locais, suspensões extraordinárias ou expediente do tribunal podem alterar a data.');
  if(input.tribunal&&!tribunal?.ramo)warnings.push('Calendário do tribunal '+Court.normalizarSigla(input.tribunal)+' ainda não está no LEX: só feriados nacionais e a suspensão de 20/12 a 20/01 foram pulados.');
  if(tribunal?.ramo&&tribunal.anos_sem_tabela.length){
    const anosNaConta=new Set([...conta.contados,ymd(conta.publicacao)].map(d=>Number(d.slice(0,4))));
    const faltam=tribunal.anos_sem_tabela.filter(a=>anosNaConta.has(a));
    if(faltam.length)warnings.push('Suspensões publicadas pelo '+tribunal.sigla+' para '+faltam.join(', ')+' ainda não estão no LEX: só os feriados de lei foram pulados (a data pode ficar mais cedo que a real, nunca mais tarde).');
  }
  if(isRecess(conta.publicacao)&&conta.contados[0])warnings.push('Publicação durante a suspensão de 20/12 a 20/01: o primeiro dia contado é '+conta.contados[0]+' (CPC, art. 220; TJDFT, acórdão 1955121, 6ª Turma Cível, j. 04/12/2024). Há quem defenda um dia a mais; o LEX usa a data mais cedo, que é a segura.');
  if(due!==dueSeguro)warnings.push('Data pelo calendário do tribunal: '+due+'. Data segura, sem contar as suspensões publicadas pelo tribunal: '+dueSeguro+'. Na dúvida, protocole até a data segura.');
  return Object.freeze({
    source:'djen',regime,status:'proposta',legal_truth:false,
    data_disponibilizacao:ymd(disponibilidade),
    data_publicacao:ymd(conta.publicacao),
    termo_inicial:ymd(conta.inicio),
    dias,
    due_at_proposto:due,
    due_at_seguro:dueSeguro,
    dias_contados:Object.freeze(conta.contados),
    dias_pulados:Object.freeze(conta.skipped),
    recesso_aplicado:conta.skipped.some(x=>/^recesso_20_12/.test(x.motivo)),
    tribunal:tribunal?.sigla||null,
    calendario_tribunal:tribunal?.ramo?Object.freeze({ramo:tribunal.ramo,anos_sem_tabela:Object.freeze(tribunal.anos_sem_tabela)}):null,
    calendario_verificado:input.calendario_verificado===true,
    warnings:Object.freeze(warnings)
  });
}
// Curatela, tutela, alimentos: o CPC, art. 215, II, diz que não param nas férias forenses, e há dúvida se a
// suspensão de 20/12 a 20/01 (art. 220) vale para eles. Esta é a data se o prazo NÃO parar: só pula fim de
// semana e feriado nacional, então é a mais cedo possível. Não troca a proposta; serve para avisar.
function dataSemRecesso(dataDisponibilizacao,dias){
  const n=Number(dias);if(!Number.isInteger(n)||n<1||n>365)return null;
  let d=parseDate(dataDisponibilizacao,'data_disponibilizacao');
  const seguinte=x=>{do x=addDays(x,1);while([0,6].includes(x.getUTCDay())||feriadoNacional(x));return x};
  d=seguinte(d);for(let i=0;i<n;i++)d=seguinte(d);
  return ymd(d);
}
// Data de publicação no DJEN: o primeiro dia útil seguinte ao da disponibilização (CPC, art. 224, §2º).
function publicacaoDjen(dataDisponibilizacao,feriados=[],tribunal=null){
  const d=parseDate(dataDisponibilizacao,'data_disponibilizacao'),informados=holidaySet(feriados);
  const t=tribunal?Court.diasDoTribunal(tribunal,[d.getUTCFullYear(),d.getUTCFullYear()+1]):null;
  if(!t?.ramo)return ymd(nextBusinessDay(d,informados,null,{ato:'publicacao'}));
  const lei=new Map(),publicados=new Map();
  for(const x of t.dias)(x.certeza==='lei'?lei:publicados).set(x.data,x);
  return ymd(nextBusinessDay(d,{informados,lei,publicados},null,{ato:'publicacao'}));
}
module.exports={REGIMES,FERIADOS_NACIONAIS,feriadoNacional,parseDate,isRecess,holidaySet,nonBusinessReason,nextBusinessDay,proposeDjenDeadline,publicacaoDjen,dataSemRecesso};
