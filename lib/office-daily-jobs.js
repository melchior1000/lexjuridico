'use strict';
const {syncRegistered}=require('./datajud');
const {watchlist}=require('./deadline-watch');
const {mintCourtSyncEvidence}=require('./court-sync-evidence');
const DjenMonitor=require('./djen-monitor');
const DeadlineAlerts=require('./deadline-alerts');

// pularDatajud: nova tentativa no mesmo dia (o Diário falhou ou ainda não tem OAB). A carteira
// já foi lida no Datajud hoje; ler tudo de novo a cada 30 minutos só gastaria consulta e
// empurraria o histórico de leituras para fora.
async function runDailyOfficeJobs({processStore,sbReq,records=null,now=new Date(),datajudOptions={},djenOptions={},pularDatajud=false}={}){
  if(!processStore?.read)throw new Error('processStore obrigatório.');
  const integrityKey=datajudOptions.integrityKey||djenOptions.integrityKey||process.env.COURT_READING_INTEGRITY_KEY;

  let djen={enabled:false,ok:true,reason:'DJEN_OABS_NOT_CONFIGURED',cunhar:[]};
  if(typeof sbReq==='function'){
    let oabs=[];
    try{oabs=Array.isArray(djenOptions.oabs)?djenOptions.oabs:DjenMonitor.parseOabs(djenOptions.oabsEnv??process.env.DJEN_OABS??'')}
    catch(error){djen={enabled:true,ok:false,error:error.message,cunhar:[]}}
    if(oabs.length){
      try{
        const result=await DjenMonitor.syncDjen({processStore,sbReq,oabs,now,clientOptions:djenOptions.clientOptions||{}});
        djen={enabled:true,...result};
      }catch(error){
        djen={enabled:true,ok:false,error:error.message,cunhar:[]};
      }
    }else if(djen.ok){
      try{djen.cunhar=await DjenMonitor.listPendingMint(sbReq)}
      catch(error){djen={enabled:true,ok:false,reason:'DJEN_QUEUE_UNAVAILABLE',error:error.message,cunhar:[]}}
    }
  }

  const datajudEnabled=!!String(datajudOptions.apiKey||'').trim();
  if(Array.isArray(djen.cunhar)&&djen.cunhar.length&&typeof sbReq==='function'){
    // Todas as que esperam proposta, não só as 100 que vieram na lista. Falha aqui não derruba a rotina.
    const suggested=await DjenMonitor.proporPendentes(sbReq,{now,
      iaDesde:new Date(now.getTime()-10*864e5).toISOString().slice(0,10),aiAnalyze:djenOptions.aiAnalyze,feriados:djenOptions.feriados||[],calendarioVerificado:djenOptions.calendarioVerificado===true
    }).catch(error=>({rows:djen.cunhar,failures:[{djen_id:null,error:error.message}],total:djen.cunhar.length}));
    djen.cunhar=suggested.rows;djen.cunhar_total=suggested.total;
    djen.sugestao_falhas=suggested.failures;
  }

  const sync=!datajudEnabled
    ? {ok:true,total:0,resultados:[],skipped:true,reason:'DATAJUD_API_KEY_NOT_CONFIGURED'}
    : pularDatajud
      ? {ok:true,total:0,resultados:[],skipped:true,reason:'DATAJUD_JA_LIDO_HOJE'}
      : await syncRegistered(processStore,{...datajudOptions,integrityKey});
  const evidences=[],evidenceFailures=[];
  for(const row of sync.resultados||[]){
    if(row.ok===false||!row.reading)continue;
    try{
      evidences.push(mintCourtSyncEvidence(
        {readingId:row.reading.reading_id},
        {readingLog:new Map([[row.reading.reading_id,row.reading]]),integrityKey,now:Math.max(now.getTime(),Date.parse(row.reading.observed_at)||0)}
      ));
    }catch(error){
      evidenceFailures.push({processo_id:row.processo_id,error:error.message});
    }
  }

  // O que falta tratar do Diário (casadas sem prazo confirmado + processos não cadastrados, menos o
  // que o titular já deu por tratado): é este número que o aviso diário leva (lib/djen-tratamento.js).
  let pendentes=null;
  if(typeof sbReq==='function'&&records?.read){
    try{const r=await require('./djen-tratamento').listarPendentes({sbReq,records,processStore},{now});pendentes={total:r.total,orfas:r.orfas,urgentes:r.urgentes}}
    catch(error){pendentes={erro:error.message}}
  }

  const state=await processStore.read();
  const truths=(state.processes||[]).map(p=>p?.deadline_truth).filter(Boolean);
  const watch=watchlist(state.processes||[],now,evidences,truths,{integrityKey});
  // Processo que o Datajud não achou (segredo de justiça, número a conferir) não é falha de
  // leitura: fica registrado à parte e não faz a rotina recomeçar o dia inteiro.
  const failed=(sync.resultados||[]).filter(r=>r.ok===false&&!r.nao_encontrado);
  const notFound=(sync.resultados||[]).filter(r=>r.nao_encontrado);
  const attention=watch.filter(w=>w.freshness!=='fresh'||(w.fatal_unconfirmed&&w.days_to_due!=null&&w.days_to_due<=1));
  let alerts={candidatos:0,novos:0,alertas:[]};
  if(typeof sbReq==='function'){
    try{alerts=await DeadlineAlerts.persistDeadlineAlerts(sbReq,watch)}
    catch(error){alerts={candidatos:0,novos:0,alertas:[],error:error.message}}
  }
  // Lembretes do dia: cada marco novo (5 dias antes, 2, 1, no dia, vencido) com o processo e a data.
  // O banco guarda um marco por processo+data (não repete); o lembrete cita TODAS as intimações do
  // processo que vencem nessa data (duas intimações podem ter o mesmo prazo).
  const lembretes=(Array.isArray(alerts.alertas)?alerts.alertas:[]).map(a=>{
    const doDia=watch.filter(i=>String(i.case_id)===String(a.processo_id)&&i.prazo===a.due_at&&i.deadline_legal_truth);
    const w=doDia[0],p=(state.processes||[]).find(x=>String(x.id)===String(a.processo_id));
    const djenIds=[...new Set(doDia.map(i=>i.djen_id_origem).filter(Boolean).map(String))];
    if(!djenIds.length&&a.djen_id)djenIds.push(String(a.djen_id));
    return{processo_id:String(a.processo_id),titulo:w?.titulo||p?.nome||'Processo',numero:p?.numero||null,due_at:a.due_at,dias:w?w.days_to_due:null,marco:a.marco,djen_id:djenIds[0]||null,djen_ids:djenIds};
  });
  const djenFailure=djen.enabled&&djen.ok===false;
  return Object.freeze({
    ok:failed.length===0&&evidenceFailures.length===0&&!djenFailure&&!alerts.error,
    synced_at:now.toISOString(),
    djen:{
      enabled:!!djen.enabled,ok:djen.ok!==false,reason:djen.reason||null,error:djen.error||null,
      consultadas:djen.consultadas||0,casadas:djen.casadas||0,orfas:djen.orfas||0,canceladas:djen.canceladas||0,
      cunhar_total:Number.isFinite(djen.cunhar_total)?djen.cunhar_total:Array.isArray(djen.cunhar)?djen.cunhar.length:0,cunhar:Array.isArray(djen.cunhar)?djen.cunhar:[],sugestao_falhas:Array.isArray(djen.sugestao_falhas)?djen.sugestao_falhas:[],
      pendentes:pendentes
    },
    datajud:{enabled:datajudEnabled,total:sync.total,novos:Number(sync.novos)||0,falhas:failed.length,nao_encontrados:notFound.length,skipped:sync.skipped===true,reason:sync.reason||null},
    evidence:{validas:evidences.length,falhas:evidenceFailures.length},
    watch:{total:watch.length,atencao:attention.length,items:watch},
    alerts,
    lembretes,
    confirmarLembretes:()=>DeadlineAlerts.marcarEntregues(sbReq,alerts.alertas),
    exceptions:[
      ...(djenFailure?[{type:'djen_failed',error:djen.error||'Falha na leitura DJEN'}]:[]),
      ...(alerts.error?[{type:'deadline_alert_store_failed',error:alerts.error}]:[]),
      ...failed.map(x=>({type:'datajud_failed',processo_id:x.processo_id,error:x.error})),
      ...notFound.map(x=>({type:'datajud_not_found',processo_id:x.processo_id,error:x.error})),
      ...evidenceFailures.map(x=>({type:'court_evidence_failed',processo_id:x.processo_id,error:x.error})),
      ...attention.map(x=>({type:'deadline_attention',case_id:x.case_id,freshness:x.freshness,days_to_due:x.days_to_due,fatal_unconfirmed:x.fatal_unconfirmed}))
    ]
  });
}
module.exports={runDailyOfficeJobs};
