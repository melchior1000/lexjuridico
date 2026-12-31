'use strict';
// A rotina que cabe na franquia grátis (pedido do titular, 31/12/2026): o Diário é lido duas vezes por dia, o Telegram recebe
// um aviso por dia, e o servidor dorme de madrugada. Um lugar só para as horas, todas de Brasília (sem horário de verão).
//  - 6h: o Diário do dia já está publicado (28 a 30/12: tudo entrou até 6h27). 15h: o que o tribunal puser depois;
//  - 9h: o aviso. O que chega na leitura das 15h sai no dia seguinte às 9h, antes de o prazo começar: publicado é o primeiro
//    dia útil depois de sair no Diário, e o prazo corre do dia útil seguinte (CPC, art. 224, §§ 2º e 3º);
//  - 1h às 4h: dorme. O servidor grátis tem 750 horas por mês para TODOS os serviços da conta; ligado direto, o LEX usa 744.
const LEITURAS=Object.freeze([6,15]),AVISO=9,PAUSA=Object.freeze([1,4]);
const FUSO=3*3600e3,H=3600e3,DIA=864e5;
const hora=d=>new Date(new Date(d).getTime()-FUSO).getUTCHours();
const dia=d=>new Date(new Date(d).getTime()-FUSO).toISOString().slice(0,10);
const inicioDoDia=d=>Date.parse(dia(d)+'T00:00:00Z')+FUSO;
// Quando começou a última janela de leitura.
function janela(now){const t=new Date(now).getTime(),zero=inicioDoDia(now),passadas=LEITURAS.map(h=>zero+h*H).filter(x=>x<=t);return passadas.length?passadas.at(-1):zero-DIA+LEITURAS.at(-1)*H}
// Falta ler nesta janela? Leitura que falhou continua devida até dar certo.
const devida=(now,ultima)=>{const u=new Date(ultima||NaN).getTime();return!(u>=janela(now))};
const naPausa=now=>{const h=hora(now);return h>=PAUSA[0]&&h<PAUSA[1]};
// A volta pelos números começa uma vez por dia, depois da pausa.
const voltaNova=(now,comecou)=>!comecou||(dia(comecou)<dia(now)&&hora(now)>=PAUSA[1]);
module.exports={LEITURAS,AVISO,PAUSA,hora,dia,janela,devida,naPausa,voltaNova};
