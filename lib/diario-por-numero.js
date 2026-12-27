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
// =====================================================================
const Djen=require('./djen');
const M=require('./djen-monitor');
const T=require('./djen-tratamento');
const Carteira=require('./carteira-diario');
const Numeros=require('./numeros-ficha');
const {cnjValid}=require('./carteira-audit');
const ESTADO='lex_diario_numero',INICIO_DJEN='2025-05-16',TENTATIVAS=3;
const plano=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z ]/g,' ').replace(/\s+/g,' ').trim();

function createDiarioPorNumero({records,sbReq,processStore,oabs,guardar,log=()=>{},now=()=>new Date(),clientOptions={},entreMs=3000,paradoMs=2*60*1000}={}){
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
  async function daCarteira(){
    const ps=(await processStore.read()).processes||[],n=new Set();
    for(const p of ps)for(const x of Numeros.numerosDaFicha(p))if(x.cnj)n.add(x.cnj);
    return[...n];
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
    try{r=await Djen.porProcesso(cnj,{inicio:st.de||INICIO_DJEN,fim:st.ate||T.ymdSP(now())},clientOptions);if(r.incompletas?.length)throw new Error(r.incompletas[0].erro)}
    catch(e){
      const n=Number(st.tentativas||0)+1;log('[Diário por número] '+e.message);
      await mudar(c=>n<TENTATIVAS?{tentativas:n,ultimo_erro:String(e.message).slice(0,200)}:{tentativas:0,fila:c.fila.slice(1),lidos:{...c.lidos,[cnj]:{erro:String(e.message).slice(0,200)}}});return{ativo:true,espera:n*20*1000};
    }
    const nossos=await nossosNomes(),rows=[],advs=new Map(),dias=[];
    for(const item of r.items){
      const l=Djen.advogadosDoItem(item),eu=l.find(a=>nossos.has(plano(a.nome)));
      for(const a of l)advs.set(a.nome+' '+a.oab+'/'+a.uf,nossos.has(plano(a.nome)));
      const row=M.communicationRow(item,eu?eu.oab:'NUMERO',eu?eu.uf:'NR',r.itemAudits?.[Djen.itemKey(item)]||{});if(!row||row.cnj!==cnj)continue;rows.push(row);dias.push(row.data_disponibilizacao);
    }
    dias.sort();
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
  async function tick(){if(rodando)return{ativo:true};rodando=true;try{return await rodada()}finally{rodando=false}}
  function start(){
    if(timer)return;
    const agendar=ms=>{timer=setTimeout(async()=>{let r={ativo:false};try{r=await tick()}catch(e){log('[Diário por número] '+e.message)}agendar(r.ativo?(r.espera||entreMs):paradoMs)},ms);timer.unref?.()};
    agendar(60*1000);
  }
  function stop(){clearTimeout(timer);timer=null}
  return{tick,start,stop};
}
module.exports={ESTADO,createDiarioPorNumero};
