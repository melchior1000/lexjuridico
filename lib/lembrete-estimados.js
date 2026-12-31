'use strict';
// Prazo estimado que ninguém confirmou também tem lembrete. O lembrete de vencimento (deadline-scheduler) só olha
// prazo confirmado, então a data que o LEX leu no Diário passava calada para quem não abriu a lista.
//  - avisa quando faltam 5 dias, 2 dias, na véspera e no dia; vale a data mais cedo (a segura ou a do tribunal);
//  - avisa de novo, uma vez por dia e numa mensagem só, a publicação que saiu sem texto e ninguém conferiu nos autos;
//  - cada marco sai uma vez, numa mensagem só. Sem entrega confirmada, tenta de novo;
//  - diz sempre que é estimativa e que falta confirmar. Não confirma nada.
const T=require('./djen-tratamento');
const KEY='lex_lembrete_estimados';
const horaSP=d=>Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(d));
const marcoDe=f=>f===0?'dia':f===1?'vespera':f===2?'2dias':f>2&&f<=5?'5dias':null;
const br=d=>d.slice(8,10)+'/'+d.slice(5,7);
const quem=i=>(i.processo||i.cnj_formatado||'sem número').slice(0,70)+(i.processo&&i.cnj_formatado?' ('+i.cnj_formatado+')':'');
function devidos(r,enviados={}){
  const datas=T.vencendo(r,5).map(i=>({i,marco:marcoDe(i.falta),chave:i.djen_id+'|'+i.quando+'|'+marcoDe(i.falta)}));
  const semTexto=(r?.pendentes||[]).filter(i=>i.sem_texto&&!i.prazo_proposto&&i.dias_desde_publicacao>=1&&i.dias_desde_publicacao<=60).map(i=>({i,marco:'sem_texto',chave:i.djen_id+'|sem_texto|'+i.dias_desde_publicacao}));
  return[...datas,...semTexto].filter(x=>x.marco&&!enviados[x.chave]);
}
function texto(l){
  const d=l.filter(x=>x.marco!=='sem_texto'),s=l.filter(x=>x.marco==='sem_texto'),quando=f=>f===0?'HOJE':f===1?'amanhã':'em '+f+' dias',out=[];
  if(d.length)out.push('PRAZOS: '+d.length+(d.length===1?' prazo estimado está chegando e falta confirmar.':' prazos estimados estão chegando e falta confirmar.'),'',...d.slice(0,15).map(x=>'- '+br(x.i.quando)+' ('+quando(x.i.falta)+'): '+quem(x.i)+', nº '+x.i.djen_id),...(d.length>15?['E mais '+(d.length-15)+', na tela Prazos.']:[]),'','A data foi contada pelo Diário. Confira no processo.');
  if(s.length)out.push(...(d.length?['']:[]),(d.length?'':'PRAZOS: ')+s.length+(s.length===1?' publicação saiu':' publicações saíram')+' sem o texto e ninguém marcou como vista. Abra os autos:',...s.slice(0,10).map(x=>'- '+quem(x.i)+', saiu em '+br(String(x.i.disponibilizada_em))+', nº '+x.i.djen_id),...(s.length>10?['E mais '+(s.length-10)+', em Publicações.']:[]));
  return out.join('\n');
}
function createLembreteEstimados({records,sbReq,processStore,avisar,log=()=>{},now=()=>new Date(),intervalMs=30*60*1000,ate=20,sigiloAvisa=false}={}){
  if(!records?.change||typeof avisar!=='function')throw new Error('Lembrete de prazo estimado sem dependências.');
  let rodando=false,timer=null,primeiro=null;
  async function tick({urgente=null}={}){
    const mandar=urgente||avisar;
    const agora=now(),h=horaSP(agora);if(h<8||h>(urgente?22:ate))return{skipped:'fora_horario'};
    if(rodando)return{skipped:'em_execucao'};rodando=true;
    try{
      const r=await T.listarPendentes({records,sbReq,processStore},{now:agora}),enviados=(await records.read(KEY))?.value?.enviados||{};
      // A que teve aviso há pouco não volta no mesmo dia.
      const haPouco=c=>[c?.avisada,c?.propria].some(x=>x&&agora.getTime()-Date.parse(x)<20*36e5);
      const l=devidos(r,enviados).filter(x=>x.marco!=='sem_texto'||(!haPouco(x.i.controle)&&(!sigiloAvisa||x.i.controle?.propria))).filter(x=>!urgente||x.marco==='dia'||x.marco==='vespera');
      if(!l.length)return{ok:true,enviados:0};
      if((await mandar(texto(l),l.map(x=>x.i.djen_id)))!==true){log('[Estimados] entrega não confirmada; tento de novo.');return{ok:false,enviados:0,devidos:l.length}}
      await records.change(KEY,c=>{const e={...(c?.enviados||{})};for(const [k,em] of Object.entries(e))if(Date.parse(em)<agora.getTime()-60*864e5)delete e[k];for(const x of l)e[x.chave]=agora.toISOString();return{...(c||{}),enviados:e}});
      return{ok:true,enviados:l.length};
    }catch(e){log('[Estimados] '+(e?.message||e));return{ok:false,erro:e?.message}}
    finally{rodando=false}
  }
  function start(){if(timer)return;primeiro=setTimeout(tick,6*60*1000);timer=setInterval(tick,intervalMs);primeiro.unref?.();timer.unref?.()}
  function stop(){clearTimeout(primeiro);clearInterval(timer);timer=primeiro=null}
  return{tick,start,stop};
}
module.exports={KEY,createLembreteEstimados,devidos,texto,marcoDe};
