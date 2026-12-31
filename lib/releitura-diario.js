'use strict';
// =====================================================================
// RELER O DIÁRIO PARA TRÁS
// ---------------------------------------------------------------------
// A leitura de hora em hora vai da última leitura em diante. Se o tribunal põe hoje no Diário uma publicação
// com data de dias atrás, ela não via. A ronda pelo número cobre os processos com ficha, mas leva um a dois
// dias por volta e não conhece processo novo. Aqui, uma vez por dia, a busca pela OAB e pelo nome volta 30 dias
// (aos domingos, 90) e compara com o que está guardado:
// Depois da volta do dia, de hora em hora, a mesma conferência nos últimos 3 dias: o que o tribunal puser com data de
// ontem ou anteontem é pego em até uma hora, não no dia seguinte.
//  - o que faltava entra como publicação nova; o de mais de 30 dias, com o cuidado da leitura antiga;
//  - o que o tribunal cancelou depois fica marcado como cancelado;
//  - o que já estava guardado não é regravado: ligação, prazo e decisão da pessoa ficam como estão;
//  - um aviso só, com o que chegou atrasado. O dos últimos dias já sai no aviso do Diário.
// Semana que não veio inteira não conta como relida: tenta de novo na rodada seguinte, e depois de três dias avisa.
// =====================================================================
const Djen=require('./djen');
const M=require('./djen-monitor');
const T=require('./djen-tratamento');
const {rowsFromResult}=require('./supabase');
const KEY='lex_releitura_diario',RAPIDA=3,CURTA=30,LONGA=90,NO_AVISO=10,INICIO_DJEN='2025-05-16';
const horaSP=d=>Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(d));
const curta=d=>d.slice(8,10)+'/'+d.slice(5,7);

const ha=(d,hoje)=>{const n=hoje?Math.round((Date.parse(hoje)-Date.parse(d))/864e5):0;return n>1?', há '+n+' dias':''};
function textoAtrasadas(l,hoje=null){
  return['PRAZOS: '+(l.length===1?'uma publicação saiu':l.length+' publicações saíram')+' no Diário com atraso. '+(l.length===1?'A data dela é':'As datas são')+' de dias atrás, então o prazo pode já estar correndo:','',
    ...l.slice(0,10).map(x=>'- '+curta(x.data_disponibilizacao)+ha(x.data_disponibilizacao,hoje)+', '+(x.tribunal||'tribunal não informado')+', '+T.cnjMask(x.cnj)+', nº '+x.djen_id),...(l.length>10?['E mais '+(l.length-10)+', em Publicações.']:[])].join('\n');
}
function createReleitura({records,sbReq,processStore,oabs,nomes=async()=>[],guardar,avisar=null,avisarNovas=null,log=()=>{},now=()=>new Date(),clientOptions={},horaInicio=7,devida=null,intervalMs=20*60*1000}={}){
  if(!records?.change||typeof sbReq!=='function'||typeof oabs!=='function'||typeof guardar!=='function')throw new Error('Releitura do Diário sem dependências.');
  let rodando=false,timer=null,primeiro=null;
  async function tem(ids){
    const m=new Map();
    for(let i=0;i<ids.length;i+=80)for(const r of rowsFromResult(await sbReq('GET','djen_comunicacoes',null,{select:'djen_id,status,motivo_cancelamento',djen_id:'in.('+ids.slice(i,i+80).join(',')+')',limit:'80'}),'Conferir o que já está guardado'))m.set(String(r.djen_id),r);
    return m;
  }
  async function reler(dias){
    const hoje=T.ymdSP(now()),minhas=(oabs()||[]).filter(o=>o?.oab&&o?.uf),pelosNomes=await nomes().catch(()=>[]);
    const out={faltavam:[],historia:[],vivas:[],canceladas:0,lidas:0,falhas:[]},resumo={consultadas:0,casadas:0,orfas:0,canceladas:0,duplicadas:0,falhas_classificacao:[]};
    const desde=[Djen.addDaysYmd(hoje,-dias),INICIO_DJEN].sort()[1],corte=Djen.addDaysYmd(hoje,-CURTA);
    for(let fim=hoje;fim>=desde;fim=Djen.addDaysYmd(fim,-7)){
      const inicio=[Djen.addDaysYmd(fim,-6),desde].sort()[1],rows=new Map();
      for(const b of[...minhas,...pelosNomes.map(nome=>({nome}))]){
        try{
          const r=b.nome?await Djen.porNome(b.nome,{inicio,fim},clientOptions):await Djen.porOab(b.oab,b.uf,{inicio,fim},clientOptions);
          for(const item of r.items){const audit=r.itemAudits?.[Djen.itemKey(item)]||{},row=b.nome?M.linhaPeloNome(item,b.nome,minhas,audit):M.communicationRow(item,b.oab,b.uf,audit);if(row?.data_disponibilizacao&&!rows.has(String(row.djen_id)))rows.set(String(row.djen_id),row)}
          if(r.incompletas?.length)out.falhas.push(inicio+' a '+fim+': '+(r.incompletas[0].erro||'incompleta'));
        }catch(e){out.falhas.push(inicio+' a '+fim+': '+String(e?.message||e).slice(0,160))}
      }
      out.lidas+=rows.size;
      const ids=[...rows.keys()].filter(x=>/^[A-Za-z0-9_-]{1,60}$/.test(x)),guardadas=await tem(ids);
      for(const id of ids){
        const row=rows.get(id),ja=guardadas.get(id);
        if(ja){if(row.status==='cancelada'&&ja.status!=='cancelada'){await M.markCommunication(sbReq,id,{status:'cancelada',motivo_cancelamento:row.motivo_cancelamento});out.canceladas++}continue}
        if(row.data_disponibilizacao<corte){out.historia.push(row);continue}
        await M.classificar({processStore,sbReq,row,resumo,now:now()});if(row.status!=='cancelada')out.faltavam.push(row);
      }
    }
    if(out.historia.length){const g=await guardar(out.historia,{ate:hoje}),v=new Set(g.ids||[]);out.vivas=out.historia.filter(r=>v.has(String(r.djen_id)))}
    return out;
  }
  async function tick(){
    const agora=now(),hoje=T.ymdSP(agora),h=horaSP(agora);if(h<horaInicio||h>22)return{skipped:'fora_horario'};
    if(!(oabs()||[]).length)return{skipped:'sem_oab'};if(rodando)return{skipped:'em_execucao'};
    rodando=true;
    try{
      let st=(await records.read(KEY))?.value||{};
      // Aviso que não foi entregue volta antes de qualquer leitura.
      if(st.devendo?.length&&typeof avisar==='function'){if((await avisar(textoAtrasadas(st.devendo,hoje),st.devendo.map(x=>String(x.djen_id))))===true)st=(await records.change(KEY,c=>({...c,devendo:[]})))?.value||{...st,devendo:[]}}
      if(st.dia===hoje){
        if(devida?!devida(agora,st.rapida?.em||st.em):agora.getTime()-Date.parse(st.rapida?.em||st.em||0)<55*60*1000)return{skipped:'ja_releu'};
        const r=await reler(RAPIDA);
        await records.change(KEY,c=>({...c,rapida:{em:agora.toISOString(),dias:RAPIDA,lidas:r.lidas,faltavam:r.faltavam.length,falhas:r.falhas.slice(0,2)}}));
        // A que faltava é dos últimos dias: sai no aviso do Diário, agora, sem esperar a rodada dele.
        if(r.faltavam.length){log('[Releitura] '+RAPIDA+' dias: '+r.faltavam.length+' faltavam');if(typeof avisarNovas==='function')await avisarNovas().catch(()=>{})}
        return{ok:!r.falhas.length,rapida:true,lidas:r.lidas,faltavam:r.faltavam.length};
      }
      if((st.tentou&&agora.getTime()-Date.parse(st.tentou)<60*60*1000))return{skipped:'ja_releu'};
      const domingo=new Date(hoje+'T12:00:00Z').getUTCDay()===0,dias=!st.longa_em||domingo||Date.parse(hoje)-Date.parse(st.longa_em)>=7*864e5?LONGA:CURTA,r=await reler(dias);
      const limite=Djen.addDaysYmd(hoje,-NO_AVISO),atrasadas=[...r.faltavam.filter(x=>x.data_disponibilizacao<limite),...r.vivas].map(x=>({djen_id:String(x.djen_id),cnj:x.cnj||null,tribunal:x.tribunal||null,data_disponibilizacao:x.data_disponibilizacao})),inteira=!r.falhas.length;
      await records.change(KEY,c=>({...c,tentou:agora.toISOString(),...(inteira?{dia:hoje,em:agora.toISOString(),dias,...(dias===LONGA?{longa_em:hoje}:{}),falhas:[],avisou_falha:null}:{falhas:r.falhas.slice(0,8)}),lidas:r.lidas,faltavam:r.faltavam.length,historia:r.historia.length,canceladas:r.canceladas,devendo:[...(c?.devendo||[]),...atrasadas].slice(-100)}));
      if(atrasadas.length&&typeof avisar==='function'&&(await avisar(textoAtrasadas(atrasadas,hoje),atrasadas.map(x=>x.djen_id)))===true)await records.change(KEY,c=>({...c,devendo:[]}));
      if(!inteira&&st.em&&!st.avisou_falha&&agora.getTime()-Date.parse(st.em)>3*864e5&&typeof avisar==='function'&&(await avisar('Atenção: PRAZOS: há três dias não consigo reler os últimos '+CURTA+' dias do Diário, que é a rede para o que sai com atraso. A leitura do dia segue à parte. Confira em comunica.pje.jus.br.',[]))===true)await records.change(KEY,c=>({...c,avisou_falha:agora.toISOString()}));
      log('[Releitura] '+dias+' dias: '+r.lidas+' lidas, '+r.faltavam.length+' faltavam, '+r.historia.length+' antigas, '+r.canceladas+' canceladas'+(inteira?'':', falhou '+r.falhas[0]));
      return{ok:inteira,dias,lidas:r.lidas,faltavam:r.faltavam.length,historia:r.historia.length,canceladas:r.canceladas,avisadas:atrasadas.length};
    }catch(e){log('[Releitura] '+(e?.message||e));return{ok:false,erro:e?.message}}
    finally{rodando=false}
  }
  function start(){if(timer)return;primeiro=setTimeout(tick,8*60*1000);timer=setInterval(tick,intervalMs);primeiro.unref?.();timer.unref?.()}
  function stop(){clearTimeout(primeiro);clearInterval(timer);timer=primeiro=null}
  return{tick,start,stop};
}
module.exports={KEY,createReleitura,textoAtrasadas};
