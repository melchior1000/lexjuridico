'use strict';
// =====================================================================
// VIGIA DO DIÁRIO (DJEN) — leitura ao longo do dia e alarme de atraso
// ---------------------------------------------------------------------
// Antes o LEX lia o Diário uma vez por dia (rotina das 6h). Os sistemas de mercado leem mais de
// uma vez por dia (a AASP entrega em duas levas). Aqui:
//  - lê de hora em hora, das 6h às 22h (Brasília) (era de 2 em 2 horas até 12/12/2026), todas as OABs ligadas, e logo depois manda o
//    aviso do que chegou (lib/djen-alerts.js) e prepara a sugestão de prazo das novas;
//  - confere os avisos a cada 30 minutos (aviso que o canal não confirmou sai de novo);
//  - ALARME: se até as 8h o Diário de hoje não foi lido por completo (todas as OABs), avisa uma
//    vez, com o caminho para conferir à mão; quando volta a ler, avisa que normalizou;
//  - ALARME NO MEIO DO DIA: leu cedo e parou de ler há 3 horas ou mais também avisa, e avisa quando volta
//    (antes, uma leitura boa às 6h calava o alarme até o dia seguinte);
//  - FALHA QUE CONTINUA: leitura (pela OAB ou pelo nome) que falha e não se recupera em 10 minutos, com as novas
//    tentativas no meio, avisa na hora, sem esperar as 3 horas; e avisa uma vez quando normaliza;
//  - alarme que nenhum canal entregou não conta como dado: sai de novo na rodada seguinte;
//  - uma OAB parada já perde prazo: "lido" é a leitura mais atrasada entre as OABs.
// A leitura é a mesma da rotina (djen-monitor.syncDjen): idempotente, não duplica intimação.
// =====================================================================
const {readSyncState}=require('./djen-monitor');

const KEY='lex_djen_vigia';
const FMT_DIA=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'});
const FMT_HORA=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const FMT_QUANDO=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function horaBR(iso){const ms=Date.parse(iso||'');return Number.isFinite(ms)?FMT_HORA.format(new Date(ms)):'—'}
function quandoBR(iso){const ms=Date.parse(iso||'');return Number.isFinite(ms)?FMT_QUANDO.format(new Date(ms)).replace(',',''):'—'}
function horaEm(date){return Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(date))}

// Leitura completa mais atrasada entre as OABs (null se alguma nunca foi lida).
async function ultimaLeituraCompleta(sbReq,oabs){
  let pior=null;
  for(const o of oabs){
    const st=await readSyncState(sbReq,o.oab,o.uf);
    const ms=Date.parse(st?.last_success_at||'');
    if(!Number.isFinite(ms))return null;
    if(pior==null||ms<pior)pior=ms;
  }
  return pior==null?null:new Date(pior).toISOString();
}

function createDjenVigia({records,sbReq,processStore,oabs,syncDjen,alertsTick=null,sugerir=null,notify=async()=>{},log=()=>{},now=()=>new Date(),
  intervalMs=30*60*1000,cadenciaMs=60*60*1000,paradaMs=3*60*60*1000,persisteMs=10*60*1000,repetirMs=5*60*1000,horaAlarme=8,devida=null,calado=false,clientOptions={}}={}){
  if(!records?.read||!records?.change||typeof sbReq!=='function'||typeof syncDjen!=='function'||typeof oabs!=='function')throw new Error('Vigia do Diário sem dependências.');
  let running=false,timer=null,first=null;
  async function tick(){
    const current=now(),hora=horaEm(current);
    if(hora<6||hora>22)return{skipped:'fora_horario'};
    if(running)return{skipped:'em_execucao'};
    let lista=[];try{lista=(oabs()||[]).filter(o=>o&&o.oab&&o.uf)}catch{lista=[]}
    if(!lista.length)return{skipped:'sem_oab'}; // a rotina diária já avisa que falta a OAB
    running=true;
    try{
      const hoje=FMT_DIA.format(current);
      const estado=(await records.read(KEY))?.value||{};
      const avisos=estado.date===hoje&&estado.avisos&&typeof estado.avisos==='object'?{...estado.avisos}:{};
      const antes=await ultimaLeituraCompleta(sbReq,lista);
      let leu=false,erro=null,parcial=null,resultado=null;
      // A rodada das 10h03m40 não pode perder a hora porque a leitura das 9h terminou às 9h03m45: cinco minutos de folga.
      // Duas leituras por dia (lib/horarios-diario.js): lê quando falta a desta janela. A que falhou volta em cada rodada; depois de
      // seis tentativas, de duas em duas horas.
      const j=devida?require('./horarios-diario').janela(current):null,tentativas=devida&&estado.janela===j?Number(estado.tentativas||0):0;
      const cansou=tentativas>=6&&current.getTime()-Date.parse(estado.ultima_tentativa||0)<2*60*60*1000;
      const falta=devida?devida(current,antes)||((estado.ultimo_erro||estado.parcial)&&estado.janela===j):estado.ultimo_erro||estado.parcial||!antes||current.getTime()-Date.parse(antes)>=cadenciaMs-Math.min(5*60*1000,cadenciaMs/2);
      if(falta&&!cansou){
        try{
          resultado=await syncDjen({processStore,sbReq,oabs:lista,now:current,clientOptions});
          leu=true;
          parcial=resultado?.parcial||null;
          if(resultado?.ok===false)erro=(resultado.falhas||[]).map(f=>f?.error).filter(Boolean).slice(0,2).join('; ')||'falha na leitura';
        }catch(e){erro=e.message||'falha na leitura'}
        // Sugestão de prazo das novas (a IA só escolhe entre trechos do texto; vale com confirmação).
        if(leu&&typeof sugerir==='function'&&Array.isArray(resultado?.cunhar)&&resultado.cunhar.length){
          try{await sugerir(resultado.cunhar)}catch(e){log('[Diário] sugestão de prazo: '+e.message)}
        }
      }
      // Aviso do que chegou: logo depois da leitura (mesmo com falha parcial: o que foi lido já é
      // intimação) e também nas rodadas sem leitura — aviso que o canal não confirmou, ou que
      // chegou por outra leitura (rotina das 6h, OAB recém-ligada), sai em até 30 minutos.
      if(typeof alertsTick==='function'){try{await alertsTick({leu})}catch(e){log('[Diário] aviso: '+e.message)}}
      const depois=leu?await ultimaLeituraCompleta(sbReq,lista):antes;
      const lidoHoje=!!depois&&FMT_DIA.format(new Date(depois))===hoje;
      // "false" é a resposta de quem tentou e não entregou; aí o aviso fica devendo e volta na próxima rodada.
      const avisar=async texto=>calado||(await notify(texto))!==false;
      const CONFIRA='. Até eu voltar a ler, confira as intimações em comunica.pje.jus.br pelo número da OAB. Tento de novo a cada 30 minutos.';
      if(!lidoHoje&&hora>=horaAlarme&&!avisos.atraso){
        if(await avisar('Atenção: PRAZOS: o Diário (DJEN) de hoje ainda NÃO foi lido por completo pelo LEX'
          +(depois?' (última leitura completa: '+quandoBR(depois)+')':' (nenhuma leitura completa registrada)')+(erro?' — '+erro:'')+CONFIRA))avisos.atraso=current.toISOString();
      }
      if(lidoHoje&&avisos.atraso&&!avisos.normalizou){
        if(await avisar('PRAZOS: o Diário de hoje foi lido às '+horaBR(depois)+'. As intimações novas seguem nos avisos.'))avisos.normalizou=current.toISOString();
      }
      const parada=lidoHoje&&current.getTime()-Date.parse(depois)>=paradaMs;
      if(parada&&!avisos.parada){
        if(await avisar('Atenção: PRAZOS: parei de conseguir ler o Diário (DJEN). A última leitura completa foi hoje às '+horaBR(depois)+(erro?' — '+erro:'')+CONFIRA))avisos.parada=current.toISOString();
      }
      if(lidoHoje&&!parada&&avisos.parada){
        if(await avisar('PRAZOS: voltei a ler o Diário, às '+horaBR(depois)+'. O que saiu nesse intervalo segue nos avisos.')){delete avisos.parada;delete avisos.falha}
      }
      // Falha curta se resolve nas novas tentativas. A que continua é avisada, dizendo o que ficou sem ler.
      const falha=erro||parcial,desde=falha?(estado.falha_desde||current.toISOString()):null;
      if(falha&&lidoHoje&&!avisos.parada&&!avisos.falha&&current.getTime()-Date.parse(desde)>=persisteMs){
        if(await avisar('Atenção: PRAZOS: a leitura do Diário (DJEN) está incompleta: '+falha+'. A última leitura completa pela OAB foi às '+horaBR(depois)+'. Continuo tentando; por segurança, confira em comunica.pje.jus.br.'))avisos.falha=current.toISOString();
      }
      if(!falha&&leu&&avisos.falha){
        if(avisos.parada||await avisar('PRAZOS: a leitura do Diário normalizou às '+horaBR(depois)+'. O que saiu nesse intervalo segue nos avisos.'))delete avisos.falha;
      }
      await records.change(KEY,()=>({date:hoje,...(devida?{janela:j,tentativas:tentativas+(leu||erro?1:0)}:{}),avisos,ultima_leitura_completa:depois||null,parcial,falha_desde:desde,ultima_tentativa:(leu||erro)?current.toISOString():(estado.ultima_tentativa||null),
        ultimo_erro:erro,novas:Number(resultado?.casadas||0)+Number(resultado?.orfas||0)}));
      return{ok:!erro&&!parcial,parcial,leu,lido_hoje:lidoHoje,erro,ultima_leitura_completa:depois||null};
    }catch(e){
      log('[Diário] vigia falhou: '+e.message);
      return{ok:false,error:e.message};
    }finally{running=false}
  }
  // Leitura que falhou não espera a próxima meia hora: tenta de novo em 5 minutos, até três vezes seguidas.
  let logo=null,seguidas=0;
  async function rodada(){
    let r=null;try{r=await tick()}catch(e){log('[Diário] '+e.message);r={ok:false}}
    if(r?.skipped)return r;
    if(r?.ok!==false){seguidas=0;return r}
    if(timer&&!logo&&seguidas<3){seguidas++;logo=setTimeout(()=>{logo=null;rodada()},repetirMs);logo.unref?.()}
    return r;
  }
  function start(){
    if(timer)return;
    first=setTimeout(rodada,3*60*1000);
    timer=setInterval(()=>{seguidas=0;rodada()},intervalMs);
  }
  function stop(){if(first){clearTimeout(first);first=null}if(logo){clearTimeout(logo);logo=null}if(timer){clearInterval(timer);timer=null}}
  return{tick,rodada,start,stop};
}

module.exports={KEY,createDjenVigia,ultimaLeituraCompleta};
