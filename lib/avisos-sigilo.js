'use strict';
// Publicação em sigilo, ou sem texto, ganha um aviso só dela no Telegram, com botões. No resumo ela se perde entre as
// outras, e é a que o LEX menos consegue ajudar: só abrindo os autos.
//  - uma mensagem por publicação, uma vez; até 10 por dia, das 8h às 22h;
//  - depois disso, quem insiste é o lembrete do dia (lib/lembrete-estimados.js), numa mensagem só;
//  - com um aviso por dia no Telegram (lib/aviso-do-dia.js), viram um bloco dele, na frente dos botões;
//  - a pendência só sai quando alguém confere. Mandar o aviso não tira ninguém da lista.
const T=require('./djen-tratamento');
const KEY='lex_avisos_sigilo',LIMITE=10,DIAS=60,ESPERA_MS=2*60*60*1000;
const horaSP=d=>Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(d));
function createAvisosSigilo({records,sbReq,processStore,mostrar=null,avisar=null,log=()=>{},now=()=>new Date(),intervalMs=10*60*1000,entreMs=1200}={}){
  if(!records?.change||(typeof mostrar!=='function'&&typeof avisar!=='function'))throw new Error('Aviso de publicação em sigilo sem dependências.');
  let rodando=false,timer=null,primeiro=null;
  async function tick(){
    const agora=now(),h=horaSP(agora);if(h<8||h>22)return{skipped:'fora_horario'};
    if(rodando)return{skipped:'em_execucao'};rodando=true;
    try{
      const hoje=T.ymdSP(agora),st=(await records.read(KEY))?.value||{};let enviados=st.dia===hoje?Number(st.enviados||0):0;
      if(enviados>=LIMITE)return{skipped:'limite_do_dia'};
      const {pendentes}=await T.listarPendentes({records,sbReq,processStore},{now:agora});
      // A que acabou de chegar sai pelo aviso do Diário, que já manda o cartão: aqui só entra se ele não mandou.
      const devidas=pendentes.filter(i=>i.sem_texto&&!i.controle.propria&&i.dias_desde_publicacao<=DIAS&&(i.controle.avisada||(!avisar&&(!i.lida_em||agora.getTime()-Date.parse(i.lida_em)>ESPERA_MS))))
        .sort((a,b)=>String(b.disponibilizada_em).localeCompare(String(a.disponibilizada_em))||a.djen_id.localeCompare(b.djen_id));
      if(avisar){
        const l=devidas.slice(0,LIMITE-enviados);if(!l.length)return{ok:true,enviados:0,faltam:0};
        const t=(l.length===1?'EM SIGILO OU SEM TEXTO: uma publicação que eu não consigo ler.':'EM SIGILO OU SEM TEXTO: '+l.length+' publicações que eu não consigo ler.')+' Só abrindo os autos:\n'
          +l.map(i=>'- '+(i.processo||i.cnj_formatado||'sem número').slice(0,70)+(i.processo&&i.cnj_formatado?' ('+i.cnj_formatado+')':'')+', '+(i.tribunal||'tribunal não informado')+', saiu em '+T.brCurta(String(i.disponibilizada_em))+', nº '+i.djen_id).join('\n')+(devidas.length>l.length?'\nE mais '+(devidas.length-l.length)+', no próximo aviso.':'');
        if((await avisar(t,l.map(i=>i.djen_id)))!==true)return{ok:false,enviados:0,faltam:devidas.length};
        await require('./avisos-publicacao').anotar(records,l.map(i=>i.djen_id),{propria:true,now:agora});await records.change(KEY,()=>({dia:hoje,enviados:enviados+l.length,ultimo:agora.toISOString()}));
        return{ok:true,enviados:l.length,faltam:devidas.length-l.length};
      }
      let agoraFoi=0;
      for(const i of devidas.slice(0,LIMITE-enviados)){
        if(await mostrar(i.djen_id)!==true){log('[Sigilo] aviso não entregue; tento de novo.');break}
        enviados++;agoraFoi++;await records.change(KEY,()=>({dia:hoje,enviados,ultimo:agora.toISOString()}));
        if(entreMs)await new Promise(r=>setTimeout(r,entreMs));
      }
      if(agoraFoi)log('[Sigilo] avisos próprios: '+agoraFoi);
      return{ok:true,enviados:agoraFoi,faltam:devidas.length-agoraFoi};
    }catch(e){log('[Sigilo] '+(e?.message||e));return{ok:false,erro:e?.message}}
    finally{rodando=false}
  }
  function start(){if(timer)return;primeiro=setTimeout(tick,4*60*1000);timer=setInterval(tick,intervalMs);primeiro.unref?.();timer.unref?.()}
  function stop(){clearTimeout(primeiro);clearInterval(timer);timer=primeiro=null}
  return{tick,start,stop};
}
module.exports={KEY,LIMITE,createAvisosSigilo};
