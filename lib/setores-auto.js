'use strict';
// =====================================================================
// CADA FICHA NO SETOR DELA, POR REGRA E SEM IA
// ---------------------------------------------------------------------
// Ficha criada a partir do Diário caía sempre em Processos, e os outros setores ficavam vazios. Aqui o que o
// Diário mostra decide o setor, e a ficha volta sozinha quando a situação passa:
//  - perícia marcada, ou designada sem o dia: Perícia;
//  - prazo, recurso ou audiência com data pela frente: Prazos (se a perícia vier antes, fica em Perícia);
//  - o resto fica em Processos. Na dúvida, Processos.
// Quem mandou a ficha para um setor à mão (office_stage) manda sempre: a regra não toca nela. Fica gravado
// só em "setor_auto"; desligar apaga essa marca e tudo volta como era.
// =====================================================================
const Carteira=require('./carteira-diario');
const CHAVE='lex_setores_auto';
const manual=p=>!!(p?.office_stage||p?.fluxo_setor||p?.setor_fluxo);
// Setor pelo que há a fazer no processo. null = sem motivo para sair de Processos.
function setorDe(cartoes){
  const pericias=cartoes.filter(x=>x.evento_do_dia==='pericia'&&(x.grupo==='abrir'||(x.grupo==='tempo'&&!x.passou))),datas=cartoes.filter(x=>x.grupo==='tempo'&&x.data&&!x.passou&&x.evento_do_dia!=='pericia').sort((a,b)=>a.data.localeCompare(b.data));
  const p=pericias.sort((a,b)=>String(a.data||'9').localeCompare(String(b.data||'9')))[0],d=datas[0];
  if(p&&(!d||!p.data||p.data<=d.data))return{setor:'pericia',motivo:p.data?'Perícia marcada':'Perícia sem o dia no Diário',data:p.data||null};
  if(d)return{setor:'prazos',motivo:d.titulo,data:d.data};
  return null;
}
function planejar(painel,processos){
  const por=new Map();for(const [grupo,l0] of Object.entries(painel.grupos))for(const x of l0)if(x.processo_id){const l=por.get(x.processo_id)||[];l.push({...x,grupo});por.set(x.processo_id,l)}
  const plano=new Map();for(const p of processos)if(p&&!manual(p))plano.set(String(p.id),setorDe(por.get(String(p.id))||[]));
  return plano;
}
const mesma=(a,b)=>(a?.setor||null)===(b?.setor||null)&&(a?.data||null)===(b?.data||null)&&(a?.motivo||null)===(b?.motivo||null);
function createSetoresAuto({records,sbReq,processStore,now=()=>new Date(),log=()=>{},intervalMs=60*60*1000}={}){
  let rodando=false,timer=null;
  async function tick(){
    if(rodando)return{skipped:'em_execucao'};rodando=true;
    try{
      const ligado=(await records.read(CHAVE))?.value?.ligado;
      if(ligado==null)return{skipped:'desligado'};
      const {processes}=await processStore.read();let plano=new Map(processes.filter(Boolean).map(p=>[String(p.id),null]));
      if(ligado===true)plano=planejar(await Carteira.montarPainel({records,sbReq,processStore},{now:now()}),processes);
      const muda=ps=>{let n=0;for(const p of ps){if(!p||!plano.has(String(p.id)))continue;const q=plano.get(String(p.id));if(mesma(p.setor_auto,q))continue;if(q&&!manual(p))p.setor_auto=q;else delete p.setor_auto;n++}return n};
      if(!muda(structuredClone(processes)))return{ok:true,mudaram:0}; // nada mudou: não regrava a carteira
      const r=await processStore.mutate(muda,'LEX');log('[Setores] fichas que mudaram de setor: '+r.value);return{ok:true,mudaram:r.value};
    }finally{rodando=false}
  }
  function start(){if(timer)return;const vai=()=>tick().catch(e=>log('[Setores] '+e.message));setTimeout(vai,4*60*1000).unref?.();timer=setInterval(vai,intervalMs);timer.unref?.()}
  function stop(){clearInterval(timer);timer=null}
  return{tick,start,stop};
}
module.exports={CHAVE,setorDe,planejar,createSetoresAuto};
