'use strict';
// Lembrete de perícia e audiência para o ESCRITÓRIO: sete dias antes, na véspera e no dia.
// Lê o que o Diário trouxe e o dia que o escritório anotou, e guarda uma agenda própria: a publicação sai da
// janela de leitura ou é dada por resolvida, e o compromisso continua de pé. Nada é mandado a cliente.
// Cada marco sai uma vez; mudou o dia, o lembrete recomeça para o dia novo. Sem entrega confirmada, tenta de novo.
const C=require('./carteira-diario');
const T=require('./djen-tratamento');
const {comDiaAnotado,lerProvidencia}=require('./providencias');
const KEY='lex_agenda_compromissos';
const digitos=v=>String(v||'').replace(/\D/g,'');
const faltam=(hoje,data)=>Math.round((Date.parse(data+'T12:00:00Z')-Date.parse(hoje+'T12:00:00Z'))/864e5);
const marcoDe=d=>d===0?'dia':d===1?'vespera':d>1&&d<=7?'semana':null;
const br=d=>d.slice(8,10)+'/'+d.slice(5,7);
const horaSP=d=>Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(d));

// Compromissos com dia que a janela do Diário mostra hoje. Vale a publicação mais nova de cada tipo no processo.
async function doDiario(deps,{now}){
  const hoje=T.ymdSP(now),lista=await T.listarPendentes(deps,{now,campos:C.CAMPOS,comLinha:true}),por=new Map();
  for(const [id,row] of lista.linhas){
    const cliente=C.clienteDe(row),item=T.itemDe(row,{hoje,nomes:new Map()}),v=comDiaAnotado(lerProvidencia(row,item,{hoje,cliente}),lista.estado.dias?.[id],{hoje});
    if(!v.data||!/^(pericia|audiencia)$/.test(v.data_tipo||''))continue;
    const cnj=digitos(row.cnj),chave=(cnj.length===20?cnj:'pub-'+id)+'|'+v.data_tipo,saiu=String(row.data_disponibilizacao||''),velho=por.get(chave);
    if(velho&&(velho.saiu>saiu||(velho.saiu===saiu&&velho.data<=v.data)))continue;
    por.set(chave,{chave,tipo:v.data_tipo,data:v.data,hora:v.hora||null,local:v.local||null,cliente:C.nomeOuSegredo(cliente),numero:item.cnj_formatado||null,tribunal:row.tribunal||null,saiu,anotado:v.anotado===true,djen_id:String(id)});
  }
  return{hoje,por,avisos:lista.estado.avisos||{},vistos:new Set(lista.linhas.keys())};
}
function texto(lista,hoje){
  const quando=d=>d===0?'HOJE':d===1?'amanhã':'em '+d+' dias',nome=x=>x.tipo==='pericia'?'Perícia':'Audiência';
  const blocos=lista.slice(0,8).map(x=>[
    nome(x)+' '+quando(faltam(hoje,x.data))+', '+br(x.data)+(x.hora?' às '+x.hora:' (falta a hora)'),
    [x.cliente||'Cliente a identificar',x.numero,x.tribunal].filter(Boolean).join(', '),
    'Local: '+(x.local||'não consta na publicação'),
    'Cliente: '+(x.avisado?'avisado em '+br(T.ymdSP(new Date(x.avisado))):'ainda não consta como avisado')
  ].join('\n'));
  if(lista.length>8)blocos.push('E mais '+(lista.length-8)+'. Veja em Publicações, O que fazer.');
  return['Compromissos do escritório',...blocos,'Dia lido no Diário ou anotado por vocês. Confira no processo se não mudou.'].join('\n\n');
}
function createLembreteCompromissos({records,sbReq,processStore,notify,log=()=>{},now=()=>new Date(),intervalMs=30*60*1000,ate=19}={}){
  if(!records?.change||typeof notify!=='function')throw new Error('Lembrete de compromissos sem dependências.');
  let rodando=false,primeiro=null,timer=null;
  // Agenda como o banco a mostrou por último, e o que foi avisado sem ele. Banco fora não cala lembrete de perícia (30/12/2026).
  let ultima=null,semBanco={};
  const aVencer=(itens,enviados,hoje)=>Object.values(itens).map(x=>({...x,marco:marcoDe(faltam(hoje,x.data))})).filter(x=>x.marco&&!enviados[x.chave+'|'+x.data+'|'+x.marco]).sort((a,b)=>(a.data+(a.hora||'')).localeCompare(b.data+(b.hora||'')));
  const marcas=(lista,em)=>Object.fromEntries(lista.map(x=>[x.chave+'|'+x.data+'|'+x.marco,em]));
  // urgente: o que é hoje ou amanhã e não coube no aviso do dia, porque chegou depois dele (lib/aviso-do-dia.js).
  async function pelaMemoria(agora,notify){
    if(!ultima)return null;
    const hoje=T.ymdSP(agora),devidos=aVencer(ultima.itens,{...ultima.enviados,...semBanco},hoje);
    if(!devidos.length)return{ok:true,enviados:0,sem_banco:true};
    if((await notify(texto(devidos,hoje)+'\n\nO banco do LEX está fora do ar; esta é a agenda de '+br(T.ymdSP(ultima.em))+'.'))!==true)return{ok:false,enviados:0,sem_banco:true};
    Object.assign(semBanco,marcas(devidos,agora.toISOString()));return{ok:true,enviados:devidos.length,sem_banco:true};
  }
  async function tick({urgente=null}={}){
    const mandar=urgente||notify;
    const agora=now(),h=horaSP(agora);if(h<8||h>(urgente?22:ate))return{skipped:'fora_horario'};
    if(rodando)return{skipped:'em_execucao'};rodando=true;
    try{
      const {hoje,por,avisos,vistos}=await doDiario({records,sbReq,processStore},{now:agora});let devidos=[],nova=null;
      await records.change(KEY,cur=>{
        const itens={...(cur?.itens||{})},enviados={...(cur?.enviados||{}),...semBanco};
        for(const [k,x] of por){if(itens[k]&&itens[k].saiu>x.saiu)continue;itens[k]={...x,avisado:avisos[x.djen_id]?.em||(itens[k]?.data===x.data?itens[k].avisado:null)||null}}
        for(const [k,x] of Object.entries(itens))if(x.data<hoje||(x.anotado&&vistos.has(x.djen_id)&&!por.has(k)))delete itens[k]; // passou, ou o dia anotado foi apagado
        for(const [k,em] of Object.entries(enviados))if(Date.parse(em)<agora.getTime()-60*864e5)delete enviados[k];
        devidos=aVencer(itens,enviados,hoje).filter(x=>!urgente||x.marco!=='semana');nova={itens,enviados,em:agora};
        return{...(cur||{}),itens,enviados};
      });
      ultima=nova;semBanco={};
      if(!devidos.length)return{ok:true,enviados:0};
      if((await mandar(texto(devidos,hoje)))!==true){log('[Compromissos] entrega não confirmada; tento de novo.');return{ok:false,enviados:0,devidos:devidos.length}}
      // Entregue: fica marcado aqui antes do banco. Se ele cair agora, o mesmo lembrete não sai de novo.
      Object.assign(semBanco,marcas(devidos,agora.toISOString()));
      await records.change(KEY,cur=>({...cur,enviados:{...(cur?.enviados||{}),...semBanco}}));
      Object.assign(ultima.enviados,semBanco);semBanco={};
      return{ok:true,enviados:devidos.length};
    }catch(e){
      log('[Compromissos] '+(e?.message||e));
      const r=await pelaMemoria(agora,mandar).catch(()=>null);return r?.enviados?r:{ok:false,erro:e?.message};
    }
    finally{rodando=false}
  }
  function start(){if(timer)return;primeiro=setTimeout(tick,4*60*1000);timer=setInterval(tick,intervalMs);primeiro.unref?.();timer.unref?.()}
  function stop(){clearTimeout(primeiro);clearInterval(timer);timer=primeiro=null}
  return{tick,start,stop};
}
module.exports={createLembreteCompromissos,texto,marcoDe,KEY};
