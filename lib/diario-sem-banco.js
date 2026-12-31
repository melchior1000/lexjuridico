'use strict';
// O DIÁRIO QUANDO O BANCO ESTÁ FORA
// A leitura normal começa e termina no banco; com ele recusando, o LEX ficava cego (30/12/2026). Enquanto durar, nas
// mesmas horas de sempre (6h e 15h), o LEX pergunta direto ao Diário pela OAB e manda ao titular a lista do que é novo. Nada é guardado nem
// dado como tratado: quando o banco volta, a leitura normal pega tudo de novo, com os botões e a conta do prazo.
const Djen=require('./djen');
const M=require('./djen-monitor');
const Alertas=require('./djen-alerts');
const T=require('./djen-tratamento');
const {textoDoAlerta}=require('./deadline-suggestion');
const MAX=20;
function createDiarioSemBanco({oabs,conhecidas=()=>null,notify,log=()=>{},now=()=>new Date(),cadaMs=60*60*1000,devida=null,clientOptions={}}={}){
  let ultima=0,tentou=0;const avisadas=new Set();
  async function ler({desde}={}){
    const agora=now(),h=Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(agora));
    if(h<6||h>22)return{skipped:'fora_horario'};
    if(devida?!devida(agora,ultima)||agora.getTime()-tentou<cadaMs/2:agora.getTime()-ultima<cadaMs)return{skipped:'cedo'};
    const lista=(oabs()||[]).filter(o=>o?.oab&&o?.uf);if(!lista.length)return{skipped:'sem_oab'};
    const antes=ultima;ultima=tentou=agora.getTime();
    // A passagem por São Paulo aceita até 7 dias por vez.
    const hoje=T.ymdSP(agora),piso=Djen.addDaysYmd(hoje,-6),parou=T.ymdSP(new Date(desde||agora)),inicio=parou>piso?parou:piso;
    const sabe=conhecidas(),novas=new Map(),falhas=[];
    for(const o of lista){
      try{
        const r=await Djen.porOab(o.oab,o.uf,{inicio,fim:hoje},clientOptions);
        for(const item of r.items){const row=M.communicationRow(item,o.oab,o.uf,{});if(row.status!=='cancelada'&&!sabe?.has(row.djen_id)&&!avisadas.has(row.djen_id))novas.set(row.djen_id,row)}
        for(const f of r.incompletas||[])falhas.push(f.erro);
      }catch(e){falhas.push(e.message)}
    }
    if(devida&&falhas.length)ultima=antes;
    if(falhas.length)log('[Diário sem banco] '+falhas.slice(0,2).join('; '));
    if(!novas.size)return{ok:!falhas.length,novas:0,falhas};
    const xs=await Promise.all([...novas.values()].sort((a,b)=>String(a.data_disponibilizacao).localeCompare(String(b.data_disponibilizacao))).slice(0,MAX).map(r=>T.comProposta(r)));
    const linhas=['Li direto no Diário, com o banco do LEX fora do ar: '+novas.size+(novas.size===1?' publicação':' publicações')+(sabe?' que o LEX ainda não tinha.':' desde '+T.brCurta(inicio)+'. Pode haver alguma que você já viu.')];
    for(const r of xs){
      linhas.push('• '+T.brCurta(r.data_disponibilizacao)+' · '+(r.tribunal||'tribunal?')+' · '+(r.tipo||'Comunicação')+' · '+Alertas.cnjMask(r.cnj));
      for(const a of Alertas.avisosDe(r))linhas.push('  ATENÇÃO: '+textoDoAlerta(a));
      const p=Alertas.prazoDe(r);if(p)linhas.push('  '+p);
    }
    if(novas.size>MAX)linhas.push('E mais '+(novas.size-MAX)+' que mando na próxima leitura.');
    linhas.push('Nada disto foi guardado ainda. Quando o banco voltar, mando de novo com os botões. Para o texto: comunica.pje.jus.br, pela OAB.');
    if((await notify(linhas.join('\n').slice(0,3900)))!==true){ultima=agora.getTime()-cadaMs+5*60*1000;return{ok:false,novas:novas.size,falhas}}
    for(const r of xs)avisadas.add(String(r.djen_id));
    return{ok:!falhas.length,novas:novas.size,falhas};
  }
  return{ler};
}
module.exports={createDiarioSemBanco};
