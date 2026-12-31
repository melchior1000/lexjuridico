'use strict';
// UM AVISO POR DIA NO TELEGRAM (pedido do titular, 31/12/2026)
// Tudo o que o LEX mandava por conta própria (publicação nova, sigilosa, prazo chegando, perícia, resumo, alarme) sai junto, às 9h.
//  - quem tem o que dizer é perguntado na hora do aviso e só marca como avisado quando a mensagem foi entregue;
//  - o que acontece fora dessa hora entra na fila, guardada no banco (com ele fora, na memória), e sai no próximo aviso;
//  - não entregou: tenta de novo a cada 10 minutos, até as 22h. Texto que não cabe numa mensagem segue em outra, na mesma hora;
//  - em dia de semana sai mesmo sem novidade: aviso que não chega é sinal de que o LEX parou.
// Resposta a quem escreveu e tarefa pedida não passam por aqui: saem na hora.
const crypto=require('node:crypto');
const {hora,dia,AVISO}=require('./horarios-diario');
const KEY='lex_aviso_do_dia',CABE=3700,FILA_MAX=300;
const marca=t=>crypto.createHash('sha256').update(String(t)).digest('hex').slice(0,24);
const util=ymd=>![0,6].includes(new Date(ymd+'T12:00:00Z').getUTCDay());
// Parte em mensagens sem cortar bloco nem linha.
function emMensagens(blocos,cabe=CABE){
  const out=[];let atual=null;
  const por=(t,ids)=>{if(atual&&atual.texto.length+t.length+2<=cabe){atual.texto+='\n\n'+t;atual.ids.push(...ids)}else{atual={texto:t,ids:[...ids]};out.push(atual)}};
  for(const b of blocos){
    if(b.texto.length<=cabe){por(b.texto,b.ids);continue}
    let p='',ids=b.ids;
    for(const linha of b.texto.split('\n').flatMap(l=>l.length<=cabe?[l]:l.match(new RegExp('[\\s\\S]{1,'+cabe+'}','g')))){if(p&&p.length+linha.length+1>cabe){por(p,ids);ids=[];p=linha}else p=p?p+'\n'+linha:linha}
    if(p)por(p,ids);
  }
  return out;
}
function createAvisoDoDia({records,enviar,fontes=[],cabecalho=async()=>'',pronto=async()=>true,log=()=>{},now=()=>new Date(),aPartirDe=AVISO,ate=22,limiteMs=2*60*1000,intervalMs=10*60*1000}={}){
  if(!records?.read||!records?.change||typeof enviar!=='function')throw new Error('Aviso do dia sem dependências.');
  let rodando=false,lenta=false,timer=null,primeiro=null,feito=null,coleta=null,memoria=[];
  const novo=(fila,x)=>fila.some(y=>y.id===x.id)?fila:[...fila,x];
  async function juntar(texto,quais){
    const t=String(texto||'').trim();if(!t)return false;
    const x={id:marca(t),texto:t.slice(0,12000),ids:(Array.isArray(quais)?quais:quais?.todas||quais?.ids||[]).map(String),em:now().toISOString()};
    try{
      let cheia=false;
      await records.change(KEY,cur=>{const fila=cur?.fila||[];cheia=fila.length>=FILA_MAX;if(cheia)return undefined;return{...(cur||{}),fila:novo(fila,x)}});
      if(cheia){log('[Aviso do dia] fila cheia');return false}
    }catch(e){log('[Aviso do dia] guardei na memória: '+(e?.message||e));memoria=novo(memoria,x)}
    return true;
  }
  // Durante o aviso, quem fala espera a entrega para saber se foi. Fora dele, vai para a fila.
  function notificar(nome,texto,quais){
    const f=coleta?.get(nome);if(!f||f.fim)return juntar(texto,quais);
    return new Promise(res=>{f.fala.push({texto:String(texto||''),quais,res});coleta.acorda()});
  }
  async function quietos(f){
    const fim=Date.now()+limiteMs;
    while(!f.every(x=>x.fim||x.fala.length)){
      const falta=fim-Date.now();if(falta<=0){for(const x of f)if(!x.fim&&!x.fala.length){x.fim=true;lenta=true;log('[Aviso do dia] '+x.nome+' demorou; sigo sem ela e continuo daqui a pouco.')}break}
      await new Promise(r=>{const t=setTimeout(r,falta);coleta.acorda=()=>{clearTimeout(t);r()}});
    }
  }
  const idsDe=q=>(Array.isArray(q)?q:q?.ids||q?.todas||[]).map(String),botaoDe=q=>(Array.isArray(q)?q:q?.todas||q?.ids||[]).map(String);
  async function mandar(blocos,botao){
    const ms=emMensagens(blocos);
    for(let i=0;i<ms.length;i++){const ultima=i===ms.length-1;if(await enviar(ms[i].texto,{ids:ms[i].ids,todas:ultima?botao:[],ultima})!==true)return i?'parte':false}
    return true;
  }
  async function tick(){
    const agora=now(),h=hora(agora),hoje=dia(agora);
    if(h<aPartirDe||h>ate)return{skipped:'fora_horario'};
    if(feito===hoje)return{skipped:'ja_enviado'};if(rodando)return{skipped:'em_execucao'};
    rodando=true;lenta=false;
    try{
      let st=null;try{st=(await records.read(KEY))?.value||{}}catch(e){log('[Aviso do dia] sem o banco: '+(e?.message||e))}
      if(st?.dia===hoje&&!st.resto){feito=hoje;return{skipped:'ja_enviado'}}
      // Diário de hoje ainda não lido: espera uma hora por ele. Depois sai assim mesmo, dizendo que não leu.
      if(h===aPartirDe&&!await pronto().catch(()=>true))return{skipped:'esperando_leitura'};
      const fila=[...(st?.fila||[]),...memoria.filter(x=>!(st?.fila||[]).some(y=>y.id===x.id))],continua=st?.dia===hoje;
      const f=fontes.map(x=>({nome:x.nome,fala:[],fim:false}));coleta=new Map(f.map(x=>[x.nome,x]));coleta.acorda=()=>{};
      const corre=fontes.map((x,i)=>Promise.resolve().then(()=>x.rodar()).catch(e=>log('[Aviso do dia] '+x.nome+': '+(e?.message||e))).finally(()=>{f[i].fim=true;coleta?.acorda()}));
      let volta=0,mensagens=0,ok=true;const oferecidas=new Set();
      const fechar=async(resto)=>{
        const foram=new Set(fila.map(x=>x.id));memoria=memoria.filter(x=>!foram.has(x.id));if(!resto)feito=hoje;
        await records.change(KEY,cur=>({...(cur||{}),fila:(cur?.fila||[]).filter(x=>!foram.has(x.id)),dia:hoje,resto:!!resto,voltas:cur?.dia===hoje?cur.voltas||0:0,enviado_em:agora.toISOString()})).catch(e=>log('[Aviso do dia] não gravei que saiu: '+(e?.message||e)));
      };
      for(;;){
        await quietos(f);
        const falas=f.flatMap(x=>x.fala.splice(0).map(y=>({...y,nome:x.nome}))),blocos=[...falas.filter(x=>x.texto.trim()).map(x=>({texto:x.texto.trim(),ids:idsDe(x.quais)})),...(volta?[]:fila.map(x=>({texto:x.texto,ids:x.ids||[]})))];
        if(!volta){
          if(!blocos.length&&(continua||!util(hoje))){await fechar(false);ok=true;for(const x of falas)x.res(true);break}
          blocos.unshift({texto:continua?'Continuação do aviso de hoje.':(await cabecalho({now:agora,vazio:!blocos.length}).catch(()=>''))||'Aviso do dia, '+hoje.slice(8,10)+'/'+hoje.slice(5,7)+'.',ids:[]});
        }
        if(blocos.length){
          const botao=[...new Set([...falas.flatMap(x=>botaoDe(x.quais)),...(volta?[]:fila.flatMap(x=>x.ids||[]))])].filter(x=>!oferecidas.has(x));botao.forEach(x=>oferecidas.add(x));
          const foi=await mandar(blocos,botao).catch(e=>{log('[Aviso do dia] '+(e?.message||e));return false});ok=foi===true;
          if(foi)mensagens++;
          if(!volta&&foi===true)await fechar(false);
          if(foi!==true&&volta)await fechar(true);
        }
        for(const x of falas)x.res(ok);volta++;
        if(f.every(x=>x.fim)&&!f.some(x=>x.fala.length))break;
        if(!ok){coleta.clear();break}
      }
      const c=coleta;coleta=null;c.clear();
      let espera;await Promise.race([Promise.all(corre),new Promise(r=>{espera=setTimeout(r,limiteMs)})]);clearTimeout(espera);
      if(!ok){feito=null;log('[Aviso do dia] entrega não confirmada; tento de novo.')}
      // Assunto que demorou não espera o dia seguinte: sai numa continuação. No máximo três, para um assunto travado não virar rotina.
      else if(lenta&&(st?.dia===hoje?st.voltas||0:0)<3){
        await records.change(KEY,cur=>({...(cur||{}),resto:true,voltas:(cur?.voltas||0)+1})).then(()=>{feito=null}).catch(()=>{});
      }
      return{ok,mensagens};
    }catch(e){log('[Aviso do dia] '+(e?.message||e));return{ok:false,erro:e?.message}}
    finally{coleta=null;rodando=false}
  }
  const enviadoHoje=()=>feito===dia(now());
  function start(){if(timer)return;primeiro=setTimeout(tick,5*60*1000);timer=setInterval(tick,intervalMs);primeiro.unref?.();timer.unref?.()}
  function stop(){clearTimeout(primeiro);clearInterval(timer);timer=primeiro=null}
  return{juntar,notificar,tick,enviadoHoje,start,stop};
}
module.exports={KEY,createAvisoDoDia,emMensagens};
