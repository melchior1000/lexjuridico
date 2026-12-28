'use strict';
// =====================================================================
// O DIÁRIO DOS MESES ANTERIORES, PELA MESMA OAB
// ---------------------------------------------------------------------
// A leitura de cada hora só olha para a frente. Processo que não teve publicação desde que a OAB foi ligada
// não aparece no LEX. Aqui a leitura volta no tempo, sete dias por vez, do mais novo para o mais antigo, sem
// atrapalhar a leitura do dia:
//  - tudo fica guardado e aparece no resumo do processo;
//  - só entra em "O que fazer" o que ainda tem data pela frente, ou ainda PODE ter prazo aberto (em sigilo, sem
//    prazo escrito, com mais de um prazo no texto), e ninguém superou depois. O resto é história:
//    não vira prazo vencido, não vira aviso no Telegram, não gasta IA;
//  - no fim, cada processo que ainda não tinha ficha ganha uma, sem repetir as que existem.
// Também lê pelo NOME do advogado (outra inscrição, OAB faltando): aí processo que o LEX não conhece não
// ganha ficha sozinho, porque pode ser de alguém com o mesmo nome. Vai para a lista "São nossos?".
// Começa só com pedido do dono no banco (status "pedido"); parou no meio, continua de onde estava. Semana que
// o Diário não entregou inteira é lida de novo e, se não der, fica na lista de falhas, nunca calada.
// =====================================================================
const Djen=require('./djen');
const M=require('./djen-monitor');
const T=require('./djen-tratamento');
const Carteira=require('./carteira-diario');
const {superada}=require('./providencias');
const {semTexto,regimeDaLista}=require('./deadline-suggestion');
const Calendar=require('./forensic-calendar');
const Numeros=require('./numeros-ficha');
const {hasCnj}=require('./pje-sync');
const {cnjValid}=require('./carteira-audit');
const {rowsFromResult}=require('./supabase');

const ESTADO='lex_diario_antigo',FICHAS='lex_carteira_diario_antigo';
// Antes desta data o prazo não contava do Diário nacional e a leitura não é completa (Res. CNJ 569/2024).
const INICIO_DJEN='2025-05-16';
const SEM_DIA_RECENTE=60,TENTATIVAS=4,LOTE=40;
const FINAIS=new Set(['feito','falhou','cancelado']);
const CAMPOS_PAYLOAD=['destinatarios','destinatarioadvogados','nomeClasse','nomeOrgao','link','lex_nome','lex_inscricao'];
const dia=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''))?String(v):null;
const maior=(a,b)=>a>b?a:b;
const familia=r=>/^(pericia|audiencia)/.test(r||'')?r.split('_')[0]:null;

// Guarda só o que as telas usam: o recibo inteiro de cada página pesa 150 KB por publicação.
function enxugar(row){
  const p=row.payload||{};
  return{...row,payload:Object.fromEntries(CAMPOS_PAYLOAD.filter(k=>p[k]!=null).map(k=>[k,p[k]])),raw_receipt:'',request_id:T.HISTORICO,status:row.status==='cancelada'?'cancelada':'ignorada'};
}
const paraLer=row=>({...row,status:'orfa',prazo_cunhado:false,prazo_sugestao:null,destinatarios:row.destinatarios??row.payload?.destinatarios,advogados:row.advogados??row.payload?.destinatarioadvogados,classe:row.classe??row.payload?.nomeClasse,orgao:row.orgao??row.payload?.nomeOrgao});
async function lerAto(row,hoje){
  const r=await T.comProposta(paraLer(row));return Carteira.providenciaDe(r,T.itemDe(r,{hoje,nomes:new Map()}),hoje);
}
// Sem data calculada não é sem risco. Até 27/12/2026 a publicação em sigilo, ou com mais de um prazo no texto, entrava
// como história e sumia. Aqui ela só vira história quando nem o prazo comum de 15 dias úteis (ou o maior que o texto
// cita), com dois dias de folga, ainda estaria correndo. Não é conta de prazo: serve só para decidir se aparece.
const PRAZO_COMUM=15,MAIOR_PRAZO=60,FOLGA=2;
function podeTerPrazo(v,row,hoje,sug=null){
  const saiu=String(row.data_disponibilizacao||'');
  if(!dia(saiu)||/^(pauta|ata|lista)/i.test(String(row.tipo||''))||v.grupo==='ciencia')return false;
  if(semTexto(row))return saiu>=Djen.addDaysYmd(hoje,-SEM_DIA_RECENTE);
  const no=(sug?.candidates||[]).map(c=>Number(c?.dias)).filter(n=>n>0&&n<=MAIOR_PRAZO),dias=sug?.due_at_proposto?Number(sug.dias)||PRAZO_COMUM:Math.max(PRAZO_COMUM,...no),regime=regimeDaLista(row);
  try{return Calendar.proposeDjenDeadline({regime:regime==='clt'?'clt':'cpc',dias:dias+FOLGA,data_disponibilizacao:saiu,tribunal:row.tribunal||null}).due_at_proposto>=hoje}
  catch{return saiu>=Djen.addDaysYmd(hoje,-SEM_DIA_RECENTE)} // sem conta possível, aparece
}
// Ainda há o que fazer? Data pela frente, prazo que ainda pode correr, ou perícia e audiência recente sem o dia.
function podeEstarViva(v,row,hoje,ate,sug=null){
  if(podeTerPrazo(v,row,hoje,sug))return true;
  if(v.grupo==='tempo'&&v.data&&v.data>=hoje&&!v.passou)return true;
  return/_sem_data$/.test(v.regra)&&String(row.data_disponibilizacao)>=Djen.addDaysYmd(ate,-SEM_DIA_RECENTE);
}

const RESGATE='lex_resgate_publicacoes';
const vezDoTribunal=x=>!x.sigilo&&x.grupo==='tribunal';
const ordemDoResgate=l=>[...l].sort((a,b)=>Number(b.sigilo)-Number(a.sigilo)||Number(vezDoTribunal(a))-Number(vezDoTribunal(b))||b.saiu.localeCompare(a.saiu));
function textoDoResgate(itens){
  const s=itens.filter(x=>x.sigilo),t=itens.filter(vezDoTribunal).length,c=itens.length-s.length-t,curta=d=>d.slice(8,10)+'/'+d.slice(5,7),por=new Map();
  for(const x of s){const k=T.cnjMask(x.cnj)+(x.tribunal?' ('+x.tribunal+')':'');por.set(k,[...(por.get(k)||[]),x.saiu])}
  const l=['PRAZOS: '+itens.length+(itens.length===1?' publicação estava guardada':' publicações estavam guardadas')+' no LEX sem aparecer para você. Agora '+(itens.length===1?'está':'estão')+' em Publicações.',''];
  if(s.length)l.push(s.length+' em sigilo. O Diário não mostra o texto: abra os autos hoje.',...[...por].slice(0,12).map(([k,d])=>'- '+k+': '+[...new Set(d)].sort().map(curta).join(', ')),'');
  if(c)l.push(c+(c===1?' pede conferência: ainda pode':' pedem conferência: ainda podem')+' ter prazo correndo.');
  if(t)l.push(t+(t===1?' parece':' parecem')+' estar com o tribunal ou com a outra parte.');
  return l.join('\n').trim();
}
function createDiarioAntigo({records,sbReq,processStore,oabs,nomes=null,estado:ESTADO_=ESTADO,registro:FICHAS_=FICHAS,log=()=>{},now=()=>new Date(),clientOptions={},entreRodadasMs=12*1000,paradoMs=5*60*1000}={}){
  const mudar=patch=>records.change(ESTADO_,cur=>cur&&!FINAIS.has(cur.status)?{...cur,...(typeof patch==='function'?patch(cur):patch),atualizado_em:now().toISOString()}:undefined);
  let rodando=false,timer=null;

  // Devolve só as que podem ganhar vida: as que entraram agora, e as que uma tentativa anterior desta mesma
  // leitura deixou pela metade. A que já estava no LEX, ligada ou tratada, não é tocada.
  async function gravar(rows){
    const entrou=new Set(),minha=nomes?'NOME':null;
    for(let i=0;i<rows.length;i+=LOTE)for(const x of rowsFromResult(await sbReq('POST','djen_comunicacoes',rows.slice(i,i+LOTE),{on_conflict:'djen_id',select:'djen_id'},{Prefer:'resolution=ignore-duplicates,return=representation'}),'Guardar publicações antigas'))entrou.add(String(x.djen_id));
    return rows.filter(r=>entrou.has(String(r.djen_id))||r.numero_oab===(minha||r.numero_oab));
  }
  // Só a linha que esta leitura guardou como história muda de estado; o banco confere na hora de gravar.
  // Volta já ligada à ficha quando o número é de um processo só; sem ficha, fica como processo não cadastrado.
  async function ligador(){const ps=(await processStore.read()).processes||[];return c=>{const l=c?ps.filter(p=>hasCnj(p,c)):[];return l.length===1?{status:'casada',processo_id:String(l[0].id)}:{status:'orfa',processo_id:null}}}
  const acordar=async(row,liga)=>rowsFromResult(await sbReq('PATCH','djen_comunicacoes',{...liga(row.cnj),atualizado_em:now().toISOString()},{djen_id:'eq.'+row.djen_id,status:'eq.ignorada',request_id:'eq.'+T.HISTORICO},{Prefer:'return=representation'}),'Atualizar comunicação DJEN');
  // Das candidatas, sobra a que nenhum ato mais novo do mesmo processo superou.
  async function vivas(rows,hoje,ate){
    const out=[];
    for(const row of rows){
      if(row.status==='cancelada'||!row.cnj)continue;
      const r=await T.comProposta(paraLer(row)),v=await lerAto(row,hoje);if(!podeEstarViva(v,row,hoje,ate,r.prazo_sugestao))continue;
      const depois=rowsFromResult(await sbReq('GET','djen_comunicacoes',null,{select:T.CAMPOS+',destinatarios:payload->destinatarios,classe:payload->>nomeClasse,orgao:payload->>nomeOrgao',cnj:'eq.'+row.cnj,data_disponibilizacao:'gt.'+row.data_disponibilizacao,order:'data_disponibilizacao.asc',limit:'40'}),'Ler o que veio depois');
      let superou=false;
      for(const d of depois){if(d.motivo_cancelamento||!(String(d.data_disponibilizacao)>String(row.data_disponibilizacao)))continue;const w=await lerAto(d,hoje);if(superada(v,w)||(familia(v.regra)==='pericia'&&/laudo/.test(w.regra))||(familia(v.regra)&&familia(v.regra)===familia(w.regra))){superou=true;break}}
      if(!superou)out.push(row);
    }
    return out;
  }
  // Publicações achadas por outro caminho (pelo número do processo), com o mesmo cuidado: história não vira prazo.
  async function guardar(rows,{ate}={}){
    const hoje=T.ymdSP(now()),todas=rows.map(enxugar),podem=await gravar(todas);
    const v=await vivas(podem,hoje,ate||hoje),liga=v.length?await ligador():null;for(const row of v)await acordar(row,liga);
    return{lidas:todas.length,vivas:v.length,ids:v.map(x=>String(x.djen_id))};
  }
  // Uma vez só: as publicações dos últimos 60 dias que a regra antiga guardou caladas e ainda podem ter prazo.
  // Voltam para a lista ligadas à ficha a qualquer hora (soAcordar), e a pessoa recebe UM aviso, no horário,
  // não um por publicação. Os números ficam no registro.
  async function resgatar({avisar,soAcordar=false}={}){
    const st=(await records.read(RESGATE))?.value;if(st?.status==='feito'||(soAcordar&&st?.acordadas))return{feito:false};
    const hoje=T.ymdSP(now());let itens=st?.itens||null;
    if(!itens){
      const rows=[],desde=Djen.addDaysYmd(hoje,-SEM_DIA_RECENTE);
      for(let i=0;;i+=200){
        const l=rowsFromResult(await sbReq('GET','djen_comunicacoes',null,{select:T.CAMPOS+',request_id,destinatarios:payload->destinatarios,classe:payload->>nomeClasse,orgao:payload->>nomeOrgao',status:'eq.ignorada',request_id:'eq.'+T.HISTORICO,data_disponibilizacao:'gte.'+desde,order:'data_disponibilizacao.desc,djen_id.desc',limit:'200',offset:String(i)}),'Ler publicações guardadas');
        rows.push(...l);if(l.length<200)break;
      }
      const v=await vivas(rows,hoje,hoje);
      itens=[];for(const row of v)itens.push({id:String(row.djen_id),cnj:row.cnj||null,tribunal:row.tribunal||null,saiu:String(row.data_disponibilizacao),sigilo:semTexto(row),grupo:(await lerAto(row,hoje)).grupo});
      await records.change(RESGATE,()=>({status:'em_andamento',lidas:rows.length,itens,comecou_em:now().toISOString()}));
    }
    if(!st?.acordadas){
      const liga=await ligador();for(const x of itens)await acordar({djen_id:x.id,cnj:x.cnj},liga);
      await records.change(RESGATE,cur=>({...cur,acordadas:now().toISOString()}));
    }
    if(soAcordar)return{feito:false,itens:itens.length};
    if(itens.length&&typeof avisar==='function'&&(await avisar(textoDoResgate(itens),ordemDoResgate(itens).map(x=>x.id)))!==true)return{feito:false,itens:itens.length,erro:'aviso não entregue'};
    await records.change(RESGATE,cur=>({...cur,status:'feito',terminou_em:now().toISOString()}));
    log('[Diário] publicações trazidas de volta: '+itens.length);return{feito:true,itens:itens.length};
  }
  async function lerSemana(st){
    const minhas=(oabs()||[]).filter(o=>o?.oab&&o?.uf);if(!minhas.length)throw new Error('Nenhuma OAB ligada.');
    const lista=nomes?(await nomes()).map(nome=>({nome})):minhas;if(!lista.length)throw new Error('O Diário ainda não mostrou o nome do advogado.');
    const de=dia(st.de)||INICIO_DJEN,ate=dia(st.ate),refazer=st.fase==='refazer'?st.falhas?.[0]:null,fim=refazer?.fim||dia(st.proximo)||ate,inicio=refazer?.inicio||maior(Djen.addDaysYmd(fim,-6),de),hoje=T.ymdSP(now());
    const rows=new Map();let faltou=null;
    for(const o of lista){
      const r=o.nome?await Djen.porNome(o.nome,{inicio,fim},clientOptions):await Djen.porOab(o.oab,o.uf,{inicio,fim},clientOptions);
      for(const item of r.items){const audit=r.itemAudits?.[Djen.itemKey(item)]||{},row=o.nome?M.linhaPeloNome(item,o.nome,minhas,audit):M.communicationRow(item,o.oab,o.uf,audit);if(row&&row.data_disponibilizacao<=ate)rows.set(row.djen_id,enxugar(row))}
      if(r.incompletas?.length)faltou=r.incompletas[0].erro||'leitura incompleta';
    }
    const todas=[...rows.values()],podem=await gravar(todas);
    const v=await vivas(podem,hoje,ate),liga=v.length?await ligador():null;for(const row of v)await acordar(row,liga);
    return{inicio,fim,de,lidas:todas.length,vivas:v.length,faltou};
  }
  async function rodada(){
    const st=(await records.read(ESTADO_))?.value;
    if(!st||!['pedido','em_andamento','lido'].includes(st.status))return{ativo:false};
    if(!dia(st.ate)){await mudar({status:'falhou',erro:'Pedido sem a data final.'});return{ativo:false}}
    if(st.status==='lido'){const r=await assentar(st);return{ativo:false,...r}}
    if(st.status==='pedido')await mudar({status:'em_andamento',comecou_em:now().toISOString()});
    let r;
    try{r=await lerSemana(st);if(r.faltou)throw Object.assign(new Error(r.faltou),{parcial:r})}
    catch(e){
      const n=Number(st.tentativas||0)+1;log('[Diário antigo] '+e.message);
      if(n<TENTATIVAS){await mudar({tentativas:n,ultimo_erro:String(e.message).slice(0,200)});return{ativo:true,espera:n*30*1000}}
      if(st.fase==='refazer'){await mudar(c=>({tentativas:0,nao_lidas:[...(c.nao_lidas||[]),c.falhas[0]],falhas:c.falhas.slice(1),...(c.falhas.length===1?{status:'lido'}:{})}));return{ativo:true}}
      const de=dia(st.de)||INICIO_DJEN,fim=dia(st.proximo)||st.ate,inicio=maior(Djen.addDaysYmd(fim,-6),de);
      await mudar(c=>({tentativas:0,falhas:[...(c.falhas||[]),{inicio,fim,erro:String(e.message).slice(0,200)}],...seguinte(inicio,de,true)}));return{ativo:true};
    }
    await mudar(c=>({tentativas:0,ultimo_erro:null,semanas:Number(c.semanas||0)+1,lidas:Number(c.lidas||0)+r.lidas,com_data:Number(c.com_data||0)+r.vivas,lido_desde:!c.lido_desde||r.inicio<c.lido_desde?r.inicio:c.lido_desde,
      ...(c.fase==='refazer'?{falhas:c.falhas.slice(1),...(c.falhas.length===1?{status:'lido'}:{})}:seguinte(r.inicio,r.de,(c.falhas||[]).length>0))}));
    return{ativo:true};
  }
  // A semana anterior; acabou, refaz as que falharam e só então fecha.
  function seguinte(inicio,de,temFalha){
    const antes=Djen.addDaysYmd(inicio,-1);
    return antes>=de?{proximo:antes}:temFalha?{proximo:null,fase:'refazer'}:{proximo:null,status:'lido'};
  }
  // As fichas dos processos que só existiam nos meses anteriores.
  async function assentar(st){
    const porCnj=new Map(),comOab=new Set(),passo=300;
    for(let i=0;;i+=passo){
      const rows=rowsFromResult(await sbReq('GET','djen_comunicacoes',null,{select:'djen_id,cnj,tribunal,tipo,data_disponibilizacao,numero_oab,uf_oab,texto,status,request_id,advogados:payload->destinatarioadvogados,destinatarios:payload->destinatarios,classe:payload->>nomeClasse,orgao:payload->>nomeOrgao',request_id:'eq.'+T.HISTORICO,order:'data_disponibilizacao.desc,djen_id.desc',limit:String(passo),offset:String(i)}),'Ler as publicações antigas');
      for(const row of rows){
        if(row.request_id!==T.HISTORICO||row.status==='cancelada'||!cnjValid(String(row.cnj||'')))continue;
        if(row.numero_oab!=='NOME')comOab.add(row.cnj);
        const l=porCnj.get(row.cnj)||[];if(l.length>=2)continue;l.unshift({...row,texto:String(row.texto||'').slice(0,1500)});porCnj.set(row.cnj,l);
      }
      if(rows.length<passo)break;
    }
    // Pelo nome: completa quem já tem ficha e abre a do processo com a nossa OAB. O resto espera a pessoa dizer se é nosso.
    let confirmar=0;
    if(nomes){const {donos}=Numeros.donosDosNumeros((await processStore.read()).processes||[],[...porCnj.keys()]);for(const c of[...porCnj.keys()])if(!donos.has(c)&&!comOab.has(c)){porCnj.delete(c);confirmar++}}
    const g=await Carteira.gravarFichas({records,sbReq,processStore},porCnj,{perfil:'admin',now:now(),registro:FICHAS_,acrescentar:true});
    await mudar({status:'feito',terminou_em:now().toISOString(),processos:porCnj.size,fichas_novas:g.criados.length,ja_tinham:g.existiam,...(nomes?{para_confirmar:confirmar}:{}),completadas:g.acrescidos.length,falhas_ao_ligar:g.falhas});
    log('[Diário antigo] terminou: '+porCnj.size+' processos, '+g.criados.length+' fichas novas');
    return{feito:true};
  }
  async function tick(){if(rodando)return{ativo:true};rodando=true;try{return await rodada()}finally{rodando=false}}
  function start(){
    if(timer)return;
    const agendar=ms=>{timer=setTimeout(async()=>{let r={ativo:false};try{r=await tick()}catch(e){log('[Diário antigo] '+e.message);r={ativo:false}}agendar(r.ativo?(r.espera||entreRodadasMs):paradoMs)},ms);timer.unref?.()};
    agendar(2*60*1000);
  }
  function stop(){clearTimeout(timer);timer=null}
  return{tick,start,stop,guardar,resgatar};
}
module.exports={RESGATE,podeTerPrazo,textoDoResgate,ESTADO,FICHAS,ESTADO_NOME:'lex_diario_nome',FICHAS_NOME:'lex_carteira_diario_nome',INICIO_DJEN,createDiarioAntigo,enxugar};
