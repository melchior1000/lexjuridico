'use strict';
// =====================================================================
// O DIÁRIO PELO NÚMERO DO PROCESSO
// ---------------------------------------------------------------------
// A leitura de cada hora procura a nossa OAB. Publicação em que ela não aparece (outro advogado no processo,
// outra inscrição, parte sem advogado) nunca chegava, e a ficha dizia "nenhuma publicação". Aqui o LEX pergunta
// ao Diário pelo número de cada processo que tem ficha.
//  - modo "olhar": só conta o que existe e quem foi intimado; não guarda nada. Serve para conferir antes.
//  - modo "guardar": guarda com o cuidado da leitura antiga (história não vira prazo vencido nem aviso).
// Um processo por vez, com pausa. Começa com pedido no banco; parou no meio, continua de onde estava.
//
// A RONDA é a mesma pergunta, todo dia, para a carteira inteira. Só roda ligada no banco (lex_ronda_numero).
//  - primeira volta: lê o período inteiro do Diário e guarda como história, sem aviso; o que ainda pode ter
//    prazo aberto entra na lista;
//  - depois: olha os últimos 60 dias de cada processo. Tudo o que a leitura da OAB não trouxe entra como
//    publicação nova: aparece no que fazer. O dos últimos 10 dias sai no aviso do Diário; o mais antigo, que o
//    aviso não olha, sai num aviso próprio, porque pode ter prazo correndo. Antes ele era guardado calado.
//    Processo que ainda não tinha nada guardado: é novo o que saiu nos últimos 30 dias; antes disso, história.
// =====================================================================
const Djen=require('./djen');
const M=require('./djen-monitor');
const T=require('./djen-tratamento');
const Carteira=require('./carteira-diario');
const Numeros=require('./numeros-ficha');
const {cnjValid}=require('./carteira-audit');
const {rowsFromResult}=require('./supabase');
const {KEY:DEVENDO}=require('./releitura-diario');
const ESTADO='lex_diario_numero',RONDA='lex_ronda_numero',INICIO_DJEN='2025-05-16',TENTATIVAS=3;
const RECENTE=10,JANELA_RONDA=60,SEM_NADA=30,VOLTA_MIN=20*60*60*1000,HISTORIA=1000;
const plano=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z ]/g,' ').replace(/\s+/g,' ').trim();

function createDiarioPorNumero({records,sbReq,processStore,oabs,guardar,log=()=>{},now=()=>new Date(),avisar=null,clientOptions={},entreMs=3000,paradoMs=2*60*1000,primeiraVoltaMs=8*1000,rondaMs=12*1000,voltaNova=null}={}){
  const mudar=f=>records.change(ESTADO,cur=>cur&&['pedido','em_andamento'].includes(cur.status)?{...cur,...f(cur),atualizado_em:now().toISOString()}:undefined);
  let rodando=false,timer=null;
  // Nome do nosso advogado, como o próprio Diário escreve ao lado da nossa OAB.
  let nomes=null;
  async function nossosNomes(){
    if(nomes?.size)return nomes;const out=nomes=new Set();
    for(const o of oabs()||[]){
      const r=await sbReq('GET','djen_comunicacoes',null,{select:'advogados:payload->destinatarioadvogados',numero_oab:'eq.'+o.oab,order:'data_disponibilizacao.desc',limit:'3'});
      for(const x of(Array.isArray(r?.body)?r.body:Array.isArray(r)?r:[]))for(const a of Djen.advogadosDoItem({destinatarioadvogados:x.advogados}))if(a.oab.replace(/^0+/,'')===String(o.oab).replace(/^0+/,'')&&a.uf===String(o.uf).toUpperCase())out.add(plano(a.nome));
    }
    return out;
  }
  // Processos de ficha feita à mão que ainda não mostram nada do Diário (a carteira inteira pesa: lê uma vez só).
  let semDiario=new Set();
  async function daCarteira(){
    const ps=(await processStore.read()).processes||[],n=new Set();semDiario=new Set();
    for(const p of ps)for(const x of Numeros.numerosDaFicha(p))if(x.cnj){n.add(x.cnj);if(p.origem_cadastro!=='diario'&&!(Array.isArray(p.andamentos)?p.andamentos:[]).some(a=>a?.origem==='djen'&&String(a.cnj||'').replace(/\D/g,'')===x.cnj))semDiario.add(x.cnj)}
    return[...n];
  }
  // Pergunta ao Diário por um processo e devolve as publicações dele e os advogados intimados.
  async function lerProcesso(cnj,janela){
    const r=await Djen.porProcesso(cnj,janela,clientOptions);if(r.incompletas?.length)throw new Error(r.incompletas[0].erro);
    const nossos=await nossosNomes(),rows=[],advs=new Map();
    for(const item of r.items){
      const l=Djen.advogadosDoItem(item),eu=l.find(a=>nossos.has(plano(a.nome)));
      for(const a of l)advs.set(a.nome+' '+a.oab+'/'+a.uf,nossos.has(plano(a.nome)));
      const row=M.communicationRow(item,eu?eu.oab:'NUMERO',eu?eu.uf:'NR',r.itemAudits?.[Djen.itemKey(item)]||{});if(row&&row.cnj===cnj)rows.push(row);
    }
    return{items:r.items,rows,advs};
  }
  async function rodada(){
    const st=(await records.read(ESTADO))?.value;if(!st||!['pedido','em_andamento'].includes(st.status))return{ativo:false};
    if(st.status==='pedido'){
      const fila=[...new Set((Array.isArray(st.numeros)&&st.numeros.length?st.numeros:await daCarteira()).map(x=>String(x).replace(/\D/g,'')).filter(cnjValid))];
      await mudar(()=>({status:'em_andamento',fila,total:fila.length,lidos:{},comecou_em:now().toISOString()}));return{ativo:true};
    }
    const cnj=st.fila?.[0];
    if(!cnj){await terminar(st);return{ativo:false}}
    let r;
    try{r=await lerProcesso(cnj,{inicio:st.de||INICIO_DJEN,fim:st.ate||T.ymdSP(now())})}
    catch(e){
      const n=Number(st.tentativas||0)+1;log('[Diário por número] '+e.message);
      await mudar(c=>n<TENTATIVAS?{tentativas:n,ultimo_erro:String(e.message).slice(0,200)}:{tentativas:0,fila:c.fila.slice(1),lidos:{...c.lidos,[cnj]:{erro:String(e.message).slice(0,200)}}});return{ativo:true,espera:n*20*1000};
    }
    const {rows,advs}=r,dias=rows.map(x=>x.data_disponibilizacao).sort();
    const nosso=[...advs].filter(([,e])=>e).map(([n])=>n),info={total:rows.length,primeira:dias[0]||null,ultima:dias[dias.length-1]||null,tribunal:rows[0]?.tribunal||null,nosso,outros:[...advs].filter(([,e])=>!e).map(([n])=>n).slice(0,8)};
    // Para conferir com uma pessoa antes de guardar: o texto e os intimados de cada publicação desde o dia pedido.
    if(st.detalhar_desde)info.publicacoes=r.items.map(i=>({row:M.communicationRow(i,'NUMERO','NR',{}),advs:Djen.advogadosDoItem(i)})).filter(x=>x.row?.cnj===cnj&&x.row.data_disponibilizacao>=st.detalhar_desde).map(({row:w,advs:a})=>({id:w.djen_id,data:w.data_disponibilizacao,tipo:w.tipo,cancelada:!!w.motivo_cancelamento,texto:w.texto.slice(0,9000),intimados:a.map(z=>z.nome+' '+z.oab+'/'+z.uf)})).sort((a,b)=>b.data.localeCompare(a.data));
    if(st.modo==='guardar'&&rows.length)Object.assign(info,await guardar(rows,{ate:st.ate}));
    await mudar(c=>({tentativas:0,ultimo_erro:null,fila:c.fila.slice(1),lidos:{...c.lidos,[cnj]:info}}));
    return{ativo:true};
  }
  async function terminar(st){
    const com=Object.entries(st.lidos||{}).filter(([,x])=>x.total>0).map(([c])=>c);let fichas=null;
    if(st.modo==='guardar'&&com.length){
      const porCnj=new Map();
      for(const c of com){const q=await sbReq('GET','djen_comunicacoes',null,{select:'djen_id,cnj,tribunal,tipo,data_disponibilizacao,numero_oab,uf_oab,texto,status,request_id,advogados:payload->destinatarioadvogados,destinatarios:payload->destinatarios,classe:payload->>nomeClasse,orgao:payload->>nomeOrgao',cnj:'eq.'+c,order:'data_disponibilizacao.desc',limit:'2'}),l=(Array.isArray(q?.body)?q.body:Array.isArray(q)?q:[]).filter(x=>x.status!=='cancelada').reverse();if(l.length)porCnj.set(c,l)}
      const g=await Carteira.gravarFichas({records,sbReq,processStore},porCnj,{perfil:'admin',now:now(),registro:'lex_carteira_diario_numero',acrescentar:true});fichas={novas:g.criados.length,completadas:g.acrescidos.length};
    }
    await mudar(()=>({status:'feito',terminou_em:now().toISOString(),com_publicacao:com.length,sem_publicacao:Object.values(st.lidos||{}).filter(x=>x.total===0).length,com_erro:Object.values(st.lidos||{}).filter(x=>x.erro).length,...(fichas?{fichas}:{})}));
    log('[Diário por número] terminou: '+com.length+' de '+(st.total||0)+' com publicação');
  }
  // A ronda: um processo por vez, em ordem de número, até dar a volta na carteira.
  let lista=null,listaEm=0;
  const naRonda=f=>records.change(RONDA,cur=>cur?.ligado===true?{...cur,...f(cur),atualizado_em:now().toISOString()}:undefined);
  async function ronda(){
    const st=(await records.read(RONDA))?.value;if(st?.ligado!==true){lista=null;return{ativo:false}}
    const agora=now().getTime(),volta=Number(st.volta||1),primeira=volta===1,espera=primeira?primeiraVoltaMs:rondaMs;
    // Volta terminada: a próxima começa no dia seguinte.
    if(st.descansando){if(voltaNova?!voltaNova(now(),st.comecou_em):agora-Date.parse(st.comecou_em)<VOLTA_MIN)return{ativo:false};await naRonda(()=>({volta:volta+1,descansando:false,ultimo:'',comecou_em:now().toISOString(),lidos:0,novas:0,guardadas:0,falhas:[]}));lista=null;return{ativo:true,espera}}
    if(!st.comecou_em)await naRonda(()=>({volta:1,ultimo:'',comecou_em:now().toISOString(),lidos:0,novas:0,guardadas:0,falhas:[]}));
    if(!lista||agora-listaEm>30*60*1000){lista=(await daCarteira()).sort();listaEm=agora}
    const cnj=lista.find(c=>c>String(st.ultimo||''));
    if(!cnj){await naRonda(c=>({descansando:true,ultima_volta:{volta,processos:c.lidos,novas:c.novas,guardadas:c.guardadas,falhas:(c.falhas||[]).length,terminou_em:now().toISOString()}}));log('[Ronda] volta '+volta+' terminou: '+(st.lidos||0)+' processos');return{ativo:false}}
    const hoje=T.ymdSP(now());let novas=0,guardadas=0;
    try{
      const tem=new Set(rowsFromResult(await sbReq('GET','djen_comunicacoes',null,{select:'djen_id',cnj:'eq.'+cnj,order:'data_disponibilizacao.desc',limit:String(HISTORIA)}),'Ler o que já temos do processo').map(x=>String(x.djen_id)));
      const {rows}=await lerProcesso(cnj,{inicio:primeira||!tem.size?INICIO_DJEN:Djen.addDaysYmd(hoje,-JANELA_RONDA),fim:hoje}),faltam=rows.filter(x=>!tem.has(String(x.djen_id))),corte=Djen.addDaysYmd(hoje,-RECENTE);
      const novidadeDe=tem.size?'':Djen.addDaysYmd(hoje,-SEM_NADA),deHoje=primeira?[]:faltam.filter(x=>x.data_disponibilizacao>=novidadeDe),atrasadas=deHoje.filter(x=>x.data_disponibilizacao<corte&&x.status!=='cancelada'),historia=faltam.filter(x=>!deHoje.includes(x));
      if(historia.length){
        const g=await guardar(historia,{ate:hoje}),vivas=new Set(g?.ids||[]);guardadas=historia.length;
        // Antiga que ainda pode ter prazo volta para a lista e é avisada; só a primeira volta, que lê o Diário inteiro, não avisa.
        if(!primeira)atrasadas.push(...historia.filter(x=>vivas.has(String(x.djen_id))));
        // A ficha feita à mão que não tinha nada do Diário ganha as duas últimas; a do Diário já as mostra no resumo.
        const ult=historia.slice().sort((a,b)=>a.data_disponibilizacao.localeCompare(b.data_disponibilizacao)).slice(-2);
        if(semDiario.delete(cnj))await Carteira.gravarFichas({records,sbReq,processStore},new Map([[cnj,ult]]),{perfil:'admin',now:now(),acrescentar:true});
      }
      if(deHoje.length){
        const resumo={consultadas:0,casadas:0,orfas:0,canceladas:0,duplicadas:0,falhas_classificacao:[]};
        for(const row of deHoje)await M.classificar({processStore,sbReq,row,resumo,now:now()});novas=deHoje.length;
      }
      if(atrasadas.length&&typeof avisar==='function'){
        let foi=false;try{foi=await avisar('PRAZOS: achei no Diário '+(atrasadas.length===1?'uma publicação que não tinha':atrasadas.length+' publicações que não tinham')+' chegado antes, no processo '+T.cnjMask(cnj)+':\n'
          +atrasadas.slice(0,8).map(x=>'• '+x.data_disponibilizacao.slice(8,10)+'/'+x.data_disponibilizacao.slice(5,7)+' · '+(x.tribunal||'tribunal?')+' · '+(x.tipo||'Comunicação')+', nº '+x.djen_id+', saiu há '+T.atrasoDe(x,hoje)+' dias').join('\n')+'\nPode haver prazo correndo. Veja em Publicações.',atrasadas.map(x=>String(x.djen_id)))}catch(e){log('[Ronda] aviso: '+e.message)}
        // Não chegou: fica devendo, e a releitura do Diário (lib/releitura-diario.js) entrega assim que o canal voltar.
        if(foi===false)await records.change(DEVENDO,c=>({...(c||{}),devendo:[...(c?.devendo||[]),...atrasadas.map(x=>({djen_id:String(x.djen_id),cnj:x.cnj||null,tribunal:x.tribunal||null,data_disponibilizacao:x.data_disponibilizacao}))].slice(-100)}));
      }
    }catch(e){
      const n=Number(st.tentativas||0)+1;log('[Ronda] '+e.message);
      await naRonda(c=>n<TENTATIVAS?{tentativas:n}:{tentativas:0,ultimo:cnj,falhas:[...(c.falhas||[]),{cnj,erro:String(e.message).slice(0,160)}].slice(-60)});return{ativo:true,espera:n*60*1000};
    }
    await naRonda(c=>({tentativas:0,ultimo:cnj,lidos:Number(c.lidos||0)+1,novas:Number(c.novas||0)+novas,guardadas:Number(c.guardadas||0)+guardadas}));
    return{ativo:true,espera};
  }
  // O pedido avulso passa na frente da ronda.
  async function tick(){if(rodando)return{ativo:true};rodando=true;try{const r=await rodada();return r.ativo?r:await ronda()}finally{rodando=false}}
  function start(){
    if(timer)return;
    const agendar=ms=>{timer=setTimeout(async()=>{let r={ativo:false};try{r=await tick()}catch(e){log('[Diário por número] '+e.message)}agendar(r.ativo?(r.espera||entreMs):paradoMs)},ms);timer.unref?.()};
    agendar(60*1000);
  }
  function stop(){clearTimeout(timer);timer=null}
  return{tick,start,stop};
}
module.exports={ESTADO,RONDA,createDiarioPorNumero};
