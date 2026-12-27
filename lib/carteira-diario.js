'use strict';
// =====================================================================
// CARTEIRA A PARTIR DO DIÁRIO: O QUE FAZER E QUEM É O CLIENTE
// ---------------------------------------------------------------------
// O escritório tem centenas de processos e poucos cadastrados. O Diário já diz o número, o cliente, a
// vara e o que saiu. Aqui isso vira duas coisas:
//  - o painel do que fazer: uma linha por processo em cada grupo (lib/providencias.js), a data mais
//    próxima primeiro, sem precisar cadastrar nada antes;
//  - a ficha por cliente: os processos da mesma pessoa juntos, com o que falta marcado.
// Ler não grava nada. Criar as fichas no LEX é ato do titular, não duplica processo que já existe e
// pode ser desfeito enquanto ninguém mexeu nelas.
// =====================================================================
const crypto=require('node:crypto');
const T=require('./djen-tratamento');
const Djen=require('./djen');
const {GRUPOS,superada,comDiaAnotado,lerProvidencia,rascunho,plano}=require('./providencias');
const {cnjValid,formatCnj}=require('./carteira-audit');
const {processCnjs}=require('./pje-sync');
const {tribunalFromCnj}=require('./pje-process-sync');
const {cleanText}=require('./deadline-suggestion');
const Resumo=require('./resumo-processo');

const REGISTRO='lex_carteira_diario',PEDIDO='lex_carteira_diario_pedido';
const CAMPOS=T.CAMPOS+',destinatarios:payload->destinatarios,classe:payload->>nomeClasse,orgao:payload->>nomeOrgao,link:payload->>link';
const PODE=new Set(['admin','advogado']);
const erro=(m,status=400)=>Object.assign(new Error(m),{status});
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
// O Diário traz o endereço do documento no tribunal. Só passa o que é https e do Judiciário.
function linkDoTribunal(v){
  try{const u=new URL(String(v||''));return u.protocol==='https:'&&!u.username&&/(^|\.)jus\.br$/.test(u.hostname)?u.href:null}catch{return null}
}
// Perícia, audiência e julgamento têm cartão próprio: outro ato do mesmo processo nunca os esconde.
const DO_DIA=new Set(['pericia','pericia_sem_data','audiencia','audiencia_sem_data','julgamento']);
const digitos=v=>String(v||'').replace(/\D/g,'');

// Órgão público e nome de sistema nunca são o cliente.
const NAO_E_CLIENTE=/^(instituto nacional|uniao\b|fazenda (nacional|publica)|caixa economica|ministerio publico|defensoria|procuradoria|advocacia.geral|estado d|municipio d|distrito federal|agencia nacional|usuario do sistema|gerente executivo|chefe da agencia|central de (analise|pericia)|perit[oa]\b|justica |sigilo|segredo)/;
const MINUSCULAS=new Set(['da','de','do','das','dos','e']);
function nomeBonito(v){
  let s=String(v||'').replace(/\s+/g,' ').trim();
  // O Diário manda "CíVEL": maiúscula com o acento em minúscula. Volta tudo a maiúscula antes de arrumar.
  if(s&&s!==s.toUpperCase()&&s.replace(/[^\x00-\x7f]/g,'')===s.replace(/[^\x00-\x7f]/g,'').toUpperCase())s=s.toUpperCase();
  if(!s||s!==s.toUpperCase())return s;
  return s.toLowerCase().split(' ').map((w,i)=>i&&MINUSCULAS.has(w)?w:w.charAt(0).toUpperCase()+w.slice(1)).join(' ').replace(/\b(Ltda|Eireli|Epp|Me|S\/a|S\.a\.)\b/g,x=>x.toUpperCase());
}
const chaveNome=v=>plano(v).replace(/\([^)]*\)/g,' ').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
// Quem é o cliente: o destinatário do lado do escritório. Quando o próprio advogado é parte, o caso é
// do escritório. Com gente nos dois lados o LEX mostra o nome e pede para conferir.
function clienteDe(row){
  const dest=(Array.isArray(row?.destinatarios)?row.destinatarios:[]).map(d=>({nome:String(d?.nome||'').trim(),polo:String(d?.polo||'').toUpperCase()})).filter(d=>d.nome);
  const adv=Djen.advogadosDoItem({destinatarioadvogados:row?.advogados}).filter(a=>a.oab.replace(/^0+/,'')===digitos(row?.numero_oab).replace(/^0+/,'')).map(a=>chaveNome(a.nome)).filter(n=>n.split(' ').length>1);
  const meu=dest.find(d=>adv.some(n=>chaveNome(d.nome).startsWith(n)));
  if(meu)return{nome:nomeBonito(meu.nome),chave:adv.find(n=>chaveNome(meu.nome).startsWith(n)),polo:meu.polo,proprio:true,conferir:false};
  const gente=dest.filter(d=>!NAO_E_CLIENTE.test(chaveNome(d.nome))),a=gente.filter(d=>d.polo==='A'),p=gente.filter(d=>d.polo==='P'),lado=a.length?a:p.length?p:gente;
  if(!lado.length)return{nome:null,chave:null,polo:null,proprio:false,conferir:true};
  return{nome:nomeBonito(lado[0].nome.replace(/\s*\([^)]*\)\s*$/,'')),chave:chaveNome(lado[0].nome),polo:lado[0].polo,proprio:false,conferir:a.length>0&&p.length>0,outros:lado.slice(1,4).map(d=>nomeBonito(d.nome))};
}

const lidas=new Map(),LIDAS_MAX=6000; // a mesma publicação não é relida a cada abertura da tela
function providenciaDe(row,item,hoje,cliente=clienteDe(row)){
  const k=hoje+'|'+row.djen_id+'|'+String(row.texto||'').length+'|'+(item.prazo_proposto||'')+'|'+(item.data_marcada||'');
  let v=lidas.get(k);
  if(!v){v=lerProvidencia(row,item,{hoje,cliente});if(lidas.size>=LIDAS_MAX)lidas.delete(lidas.keys().next().value);lidas.set(k,v)}
  return v;
}
const dias=(de,ate)=>Math.round((Date.parse(ate+'T12:00:00Z')-Date.parse(de+'T12:00:00Z'))/864e5);
// Dentro do grupo: o que está sem o dia (perícia, audiência), depois a data mais próxima. No que já passou, a mais recente vem
// antes: é a que ainda tem mais chance de conserto.
function ordem(grupo){
  return(a,b)=>{
    if(!a.data&&!b.data&&a.agora!==b.agora)return a.agora?-1:1;
    if(a.correr!==b.correr)return a.correr?-1:1;
    if(!!a.data!==!!b.data)return a.data?-1:1;
    if(a.data&&a.data!==b.data)return(a.data<b.data?-1:1)*(grupo==='conferir'?-1:1);
    return String(b.saiu||'').localeCompare(String(a.saiu||''))||a.k.localeCompare(b.k);
  };
}

async function montarPainel(deps={},{now=new Date()}={}){
  const hoje=T.ymdSP(now);
  const [lista,estado,contatos]=await Promise.all([
    T.listarPendentes(deps,{now,campos:CAMPOS,comLinha:true}),
    deps.processStore?.read?.().catch(()=>null)??null,
    require('./contatos').listar(deps.records).catch(()=>[])
  ]);
  const processos=estado?.processes||[],porCnj=new Map();
  for(const p of processos)for(const c of processCnjs(p?.numero))porCnj.set(c,p);
  const telefones=new Map(contatos.filter(c=>c?.nome&&digitos(c.telefone)).map(c=>[chaveNome(c.nome),digitos(c.telefone)]));
  const itens=new Map([...lista.pendentes,...lista.tratadas].map(i=>[i.djen_id,i])),pendente=new Set(lista.pendentes.map(i=>i.djen_id));
  const casos=new Map(),cartoes=new Map(),laudos=new Map(),decisoes=new Map();
  for(const [id,row] of lista.linhas){
    const item=itens.get(id);if(!item)continue;
    const cnj=digitos(row.cnj),chave=cnj.length===20?cnj:'pub-'+id,cli=clienteDe(row),ficha=porCnj.get(cnj)||null;
    let caso=casos.get(chave);
    if(!caso){caso={cnj:cnj.length===20?cnj:null,numero:item.cnj_formatado,tribunal:row.tribunal||null,vara:row.orgao||null,classe:row.classe||null,cliente:null,ficha,ultima:null};casos.set(chave,caso)}
    if(cli.nome&&(!caso.cliente||cli.proprio||(caso.cliente.conferir&&!cli.conferir)))caso.cliente=cli;
    if(String(row.data_disponibilizacao||'')>String(caso.ultima||''))Object.assign(caso,{ultima:row.data_disponibilizacao,vara:row.orgao||caso.vara,classe:row.classe||caso.classe});
    const v=comDiaAnotado(providenciaDe(row,item,hoje,cli),lista.estado.dias?.[id],{hoje});
    if(/laudo/.test(v.regra)){const l=laudos.get(chave)||[];l.push({id,evento:v.evento,saiu:String(row.data_disponibilizacao||'')});laudos.set(chave,l)}
    {const d=decisoes.get(chave)||[];d.push({id,v,saiu:String(row.data_disponibilizacao||'')});decisoes.set(chave,d)}
    if(!pendente.has(id))continue;
    const k=chave+'|'+v.grupo+(DO_DIA.has(v.regra)?'|'+v.regra.split('_')[0]:''),velho=cartoes.get(k);
    const novo={k,id,caso,grupo:v.grupo,v,ids:[id],saiu:row.data_disponibilizacao||null,link:linkDoTribunal(row.link),avisado:lista.estado.avisos[id]?.em||null};
    if(!velho){cartoes.set(k,novo);continue}
    // Um cartão por processo em cada grupo: manda a publicação da data mais próxima (ou a mais nova).
    const ganha=v.grupo==='conferir'?!velho.v.data||(v.data&&v.data>velho.v.data):(v.data&&(!velho.v.data||v.data<velho.v.data))||(!v.data&&!velho.v.data&&String(novo.saiu)>String(velho.saiu));
    const ids=[...velho.ids,id];
    if(ganha)cartoes.set(k,{...novo,ids:[id,...velho.ids]});else velho.ids=ids;
  }
  // Laudo que saiu depois da designação: aquela perícia já aconteceu. O cartão dela se junta ao do laudo.
  // Designação nova depois do laudo é outra perícia, e continua à vista.
  for(const [k,x] of [...cartoes]){
    if(!/^pericia(_sem_data)?$/.test(x.v.regra))continue;
    const l=(laudos.get(k.split('|')[0])||[]).find(l=>l.evento&&x.v.evento?l.evento>x.v.evento:l.saiu>String(x.saiu||'')&&(!x.v.data||x.v.data<=l.saiu));if(!l)continue;
    cartoes.delete(k);const dele=[...cartoes.values()].find(y=>y.ids.includes(l.id));if(dele)dele.ids=[...dele.ids,...x.ids];
  }
  for(const [k,x] of [...cartoes]){
    const d=(decisoes.get(k.split('|')[0])||[]).filter(d=>d.saiu>String(x.saiu||'')&&superada(x.v,d.v)).pop();if(!d)continue;
    const dele=[...cartoes.values()].find(y=>y!==x&&y.ids.includes(d.id));if(!dele)continue; // decisão já resolvida: a antiga ainda precisa de um toque
    cartoes.delete(k);dele.ids=[...dele.ids,...x.ids];
  }
  const fone=c=>{const f=c.ficha?.cliente_whatsapp?digitos(c.ficha.cliente_whatsapp):null;return f||telefones.get(c.cliente?.chave||'')||null};
  const grupos=Object.fromEntries(GRUPOS.map(g=>[g,[]]));
  for(const x of cartoes.values()){
    const {caso:c,v}=x,texto=v.mensagem&&!c.cliente?.proprio?rascunho(v.mensagem,{nome:c.cliente?.nome,processo:c.numero,data:['pericia','audiencia'].includes(v.data_tipo)?v.data:null,hora:v.hora,local:v.local}):null;
    grupos[x.grupo].push({k:x.k,ids:x.ids,cnj:c.cnj,numero:c.numero,tribunal:c.tribunal,processo_id:c.ficha?String(c.ficha.id):null,cliente:c.cliente?.nome||null,cliente_chave:c.cliente?.chave||null,proprio:c.cliente?.proprio===true,conferir_cliente:c.cliente?.conferir!==false,
      regra:v.regra,titulo:v.titulo,passo:v.passo,data:v.data,data_tipo:v.data_tipo,dias:v.dias,dias_ate:v.data?dias(hoje,v.data):null,pela_lei:v.pela_lei,passou:v.passou,agora:v.agora,correr:v.correr,outra_parte:v.outra_parte,outro_passou:v.outro_passou,varios:v.varios_prazos,hora:v.hora,local:v.local,anotado:v.anotado===true,evento_do_dia:/^(pericia|audiencia)/.test(v.regra)?v.regra.split('_')[0]:null,id_do_dia:x.id,
      saiu:x.saiu,link:x.link,mensagem:texto,incompleta:!!texto&&/\[[^\]]+\]/.test(texto),telefone:texto?fone(c):null,avisado:x.avisado});
  }
  for(const g of GRUPOS)grupos[g].sort(ordem(g));
  // Clientes: a mesma pessoa, uma ficha só. Sem CPF no Diário, nome igual não prova que é a mesma: avisa.
  const clientes=new Map(),deQual=new Map();
  for(const g of GRUPOS)for(const x of grupos[g]){const l=deQual.get(x.k.split('|')[0])||[];l.push(x);deQual.set(x.k.split('|')[0],l)}
  const usados=new Set();
  for(const [chave,c] of casos){
    const kc=c.cliente?.chave||'sem-nome',l=deQual.get(chave)||[],mais=l[0]||null;if(c.ficha)usados.add(String(c.ficha.id));
    let q=clientes.get(kc);
    if(!q){q={chave:kc,nome:c.cliente?.nome||'Cliente a identificar',proprio:c.cliente?.proprio===true,processos:[],telefone:null};clientes.set(kc,q)}
    q.telefone=q.telefone||fone(c);
    q.processos.push({cnj:c.cnj,numero:c.numero,tribunal:c.tribunal,vara:c.vara,classe:c.classe,processo_id:c.ficha?String(c.ficha.id):null,ultima:c.ultima,titulo:mais?.titulo||'Nada pendente',data:mais?.data||null,passou:mais?.passou===true,grupo:mais?.grupo||null,abertos:l.filter(x=>x.grupo!=='ciencia'&&x.grupo!=='tribunal').length});
  }
  for(const p of processos){ // cadastrados que o Diário não trouxe continuam na lista
    if(!p||usados.has(String(p.id)))continue;
    const nome=String(p.cliente||p.nome_oficial||p.nome||p.numero||'Processo').trim(),kc=p.cliente?chaveNome(p.cliente):'id-'+p.id;
    let q=clientes.get(kc);if(!q){q={chave:kc,nome,proprio:false,processos:[],telefone:p.cliente_whatsapp?digitos(p.cliente_whatsapp):null};clientes.set(kc,q)}
    q.processos.push({cnj:processCnjs(p.numero)[0]||null,numero:p.numero||null,tribunal:p.tribunal||null,vara:p.vara||null,classe:p.classe||null,processo_id:String(p.id),ultima:null,titulo:'Sem publicação na janela lida',data:null,passou:false,grupo:null,abertos:0});
  }
  const GRUPO_ORDEM=Object.fromEntries(GRUPOS.map((g,i)=>[g,i]));
  const cl=[...clientes.values()].map(q=>{
    q.processos.sort((a,b)=>(GRUPO_ORDEM[a.grupo]??9)-(GRUPO_ORDEM[b.grupo]??9)||String(a.data||'9').localeCompare(String(b.data||'9')));
    const falta=q.proprio?[]:[!q.telefone&&'telefone','CPF',q.processos.some(p=>p.processo_id==null)&&'ficha no LEX'].filter(Boolean);
    const fichaCpf=processos.some(p=>q.processos.some(x=>x.processo_id===String(p.id))&&(p.cliente_cpf||p.cpf));
    return{...q,falta:fichaCpf?falta.filter(x=>x!=='CPF'):falta,homonimo:!q.proprio&&q.processos.length>1&&new Set(q.processos.map(p=>p.tribunal)).size>1};
  }).sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'));
  const semFicha=[...casos.values()].filter(c=>c.cnj&&!c.ficha&&cnjValid(c.cnj)).length;
  let criacao=null;try{const r=(await deps.records.read(REGISTRO))?.value;if(r?.status==='criado')criacao={em:r.em,total:r.criados?.length||0}}catch{/* sem registro */}
  return{ok:true,hoje,janela_desde:lista.janela_desde,publicacoes:lista.total,
    totais:{processos:cl.reduce((n,q)=>n+q.processos.length,0),clientes:cl.filter(q=>!q.proprio).length,no_diario:casos.size,cadastrados:processos.length,sem_ficha:semFicha,...Object.fromEntries(GRUPOS.map(g=>[g,grupos[g].length]))},
    correr:{pericias:grupos.abrir.filter(x=>x.regra==='pericia_sem_data').length,audiencias:grupos.abrir.filter(x=>x.regra==='audiencia_sem_data').length},
    agora:Object.values(grupos).flat().filter(x=>x.agora).length,grupos,clientes:cl,criacao};
}

// Uma publicação por inteiro, só quando a pessoa abre o cartão (a lista vai sem os textos, para ser leve).
async function verPublicacao(deps={},djenId,{now=new Date()}={}){
  const sbReq=typeof deps.sbReq==='function'?deps.sbReq:deps.records?.request;
  if(typeof sbReq!=='function')throw erro('Banco de publicações indisponível.',503);
  const row=await T.comProposta(await T.lerComunicacao(sbReq,djenId,CAMPOS)),hoje=T.ymdSP(now);
  const nomes=new Map(((await deps.processStore?.read?.().catch(()=>null))?.processes||[]).map(p=>[String(p.id),String(p.nome_oficial||p.nome||p.cliente||'Processo')]));
  const item=T.itemDe(row,{hoje,nomes});
  return{ok:true,item:{...item,cliente:clienteDe(row).nome,vara:row.orgao||null,classe:row.classe||null,link:linkDoTribunal(row.link),texto:cleanText(row.texto).slice(0,20000)},providencia:lerProvidencia(row,item,{hoje,cliente:clienteDe(row)})};
}

// O processo inteiro numa folha, como uma secretária passaria (lib/resumo-processo.js): junta tudo o que o
// Diário trouxe dele, tratado ou não. Ler não grava nada.
async function resumoDoProcesso(deps={},{cnj,id},{now=new Date()}={}){
  const sbReq=typeof deps.sbReq==='function'?deps.sbReq:deps.records?.request;if(typeof sbReq!=='function'||!deps.records?.read)throw erro('Banco de publicações indisponível.',503);
  const n=digitos(cnj),hoje=T.ymdSP(now);let linhas;
  if(n.length===20)linhas=T.linhasDe(await sbReq('GET','djen_comunicacoes',null,{select:CAMPOS,cnj:'eq.'+n,order:'data_disponibilizacao.desc,djen_id.desc',limit:'60'}));
  else linhas=[await T.lerComunicacao(sbReq,id,CAMPOS)];
  linhas=linhas.filter(r=>r&&!r.motivo_cancelamento&&r.status!=='ignorada');
  if(!linhas.length)throw erro('O Diário não trouxe publicação deste processo desde que o LEX começou a ler.',404);
  const [estado,carteira]=await Promise.all([T.lerEstado(deps.records),deps.processStore?.read?.().catch(()=>null)??null]);
  const ficha=n?(carteira?.processes||[]).find(p=>processCnjs(p?.numero).includes(n))||null:null;
  return montarResumo(await Promise.all(linhas.map(T.comProposta)),{tratadas:estado.itens,dias:estado.dias,ficha,hoje});
}
function montarResumo(rows,{tratadas={},dias:anotados={},ficha=null,hoje}){
  const pubs=rows.map(row=>{const item=T.itemDe(row,{hoje,nomes:new Map()});return{row,item,v:comDiaAnotado(providenciaDe(row,item,hoje),anotados[String(row.djen_id)],{hoje}),tratada:!!tratadas[String(row.djen_id)]||row.prazo_cunhado===true}});
  const novo=pubs.reduce((a,b)=>String(b.row.data_disponibilizacao||'')>String(a.row.data_disponibilizacao||'')?b:a),c=rows.map(clienteDe).filter(x=>x.nome).sort((a,b)=>(b.proprio-a.proprio)||(a.conferir-b.conferir))[0]||null;
  const r=Resumo.resumir({pubs,cliente:c,hoje,nomeBonito,processo:{numero:novo.item.cnj_formatado,tribunal:novo.row.tribunal||null,vara:nomeBonito(novo.row.orgao||'')||null,classe:nomeBonito(novo.row.classe||'')||null}});
  return{ok:true,...r,cnj:digitos(novo.row.cnj)||null,processo_id:ficha?String(ficha.id):null,link:linkDoTribunal(novo.row.link),texto:Resumo.emTexto(r)};
}

// ---- Fichas ----
const LEITURA=new Set(['court_readings','datajud_atualizado_em','last_court_sync_at','last_court_sync_source','datajud_alias','atualizado_em','ficha_sha','djen_id_origem']);
// Publicação nova que o próprio LEX juntou não conta como trabalho de alguém na ficha.
const marca=p=>hash(JSON.stringify(Object.keys(p).filter(k=>!LEITURA.has(k)&&p[k]!=null).sort().map(k=>[k,k==='andamentos'&&Array.isArray(p[k])?p[k].filter(a=>a?.origem!=='djen'):p[k]])));
function fichaDoCaso(rows,{lote,agora}){
  const r=rows[rows.length-1],cli=rows.map(clienteDe).sort((a,b)=>(b.proprio-a.proprio)||(a.conferir-b.conferir))[0]||{},cnj=digitos(r.cnj),numero=formatCnj(cnj);
  const partes=[...new Set(rows.flatMap(x=>(Array.isArray(x.destinatarios)?x.destinatarios:[]).map(d=>nomeBonito(d?.nome)).filter(n=>n&&!/^usuario do sistema/.test(chaveNome(n)))))].slice(0,6);
  const p={id:'dj-'+hash(cnj).slice(0,16),numero,tribunal:r.tribunal||tribunalFromCnj(cnj),vara:r.orgao||null,classe:r.classe||null,
    nome:cli.nome||('Processo '+numero),cliente:cli.proprio?null:cli.nome||null,partes:partes.join(' x ')||null,caso_proprio:cli.proprio||undefined,
    status:'ATIVO',tipo:'judicial',setor:'judicial',origem_cadastro:'diario',importacao_id:lote,cadastrado_em:agora,cadastro_conferido:'diario',
    andamentos:rows.slice().reverse().map(x=>({data:String(x.data_disponibilizacao||'').slice(0,10),txt:'[DJEN] '+[x.tipo,cleanText(x.texto).slice(0,140)].filter(Boolean).join(': '),origem:'djen',djen_id:x.djen_id,cnj}))};
  p.ficha_sha=marca(p);
  return p;
}
async function criarFichas(deps={},{cnjs=null,perfil,now=new Date()}={}){
  if(!PODE.has(String(perfil||'')))throw erro('Só o advogado ou o administrador cria fichas.',403);
  if(!deps.processStore?.mutate||!deps.records?.change)throw erro('Carteira indisponível; nada foi criado.',503);
  const lista=await T.listarPendentes(deps,{now,campos:CAMPOS,comLinha:true}),so=Array.isArray(cnjs)&&cnjs.length?new Set(cnjs.map(digitos)):null;
  const porCnj=new Map();
  for(const row of lista.linhas.values()){const c=digitos(row.cnj);if(!cnjValid(c)||(so&&!so.has(c)))continue;const l=porCnj.get(c)||[];l.push(row);porCnj.set(c,l)}
  if(!porCnj.size)throw erro('Não achei no Diário processo para criar.',404);
  for(const l of porCnj.values())l.sort((a,b)=>String(a.data_disponibilizacao).localeCompare(String(b.data_disponibilizacao)));
  const agora=now.toISOString(),lote='diario-'+hash(agora+porCnj.size).slice(0,12);let criados=[],existiam=0;
  const r=await deps.processStore.mutate(ps=>{
    criados=[];existiam=0;const ja=new Set(ps.flatMap(p=>processCnjs(p?.numero))),ids=new Set(ps.map(p=>String(p?.id)));
    for(const [c,rows] of porCnj){
      if(ja.has(c)){existiam++;continue}
      const p=fichaDoCaso(rows,{lote,agora});if(ids.has(p.id)){existiam++;continue}
      ps.push(p);criados.push({id:p.id,cnj:c});
    }
    return criados.length;
  },String(perfil));
  if(!so&&criados.length)await deps.records.change(REGISTRO,()=>({status:'criado',lote,em:agora,por:String(perfil),criados}));
  const donos=new Map((r?.processes||[]).flatMap(p=>processCnjs(p?.numero).map(c=>[c,p.id])));
  const falhas=await ligar(deps,[...porCnj.keys()].filter(c=>donos.has(c)).map(c=>({cnj:c,patch:{status:'casada',processo_id:String(donos.get(c))},filtro:{status:'eq.orfa'}})));
  return{ok:true,criados:criados.length,existiam,processo_id:so&&so.size===1?String(donos.get([...so][0])||''):undefined,falhas_ao_ligar:falhas};
}
// Pedido deixado no banco pelo dono (criar ou desfazer as fichas em massa): o servidor cumpre uma vez, ao
// subir, e deixa ali o resultado. Pedido em andamento, feito ou recusado nunca se repete.
async function cumprirPedido(deps={},{now=new Date()}={}){
  let pegou=null;
  await deps.records.change(PEDIDO,cur=>{pegou=null;if(cur?.status!=='pedido'||!['criar','desfazer'].includes(cur.acao))return undefined;pegou=cur;return{...cur,status:'em_andamento',comecou_em:now.toISOString()}});
  if(!pegou)return null;
  let fim;try{const r=pegou.acao==='criar'?await criarFichas(deps,{perfil:'admin',now}):await desfazerFichas(deps,{perfil:'admin',now});fim={status:'feito',resultado:r}}
  catch(e){fim={status:'falhou',erro:String(e?.message||e).slice(0,200)}}
  await deps.records.change(PEDIDO,cur=>({...cur,...fim,terminou_em:new Date().toISOString()}));
  return fim;
}
// Liga (ou solta) as publicações do processo, poucas de cada vez para não pesar no banco.
async function ligar(deps,trabalhos){
  const sbReq=typeof deps.sbReq==='function'?deps.sbReq:deps.records?.request;if(typeof sbReq!=='function')return trabalhos.length;
  let falhas=0;const fila=trabalhos.slice();
  await Promise.all(Array.from({length:4},async()=>{for(let t;(t=fila.shift());){try{const x=await sbReq('PATCH','djen_comunicacoes',t.patch,{cnj:'eq.'+t.cnj,...t.filtro});if(x?.ok===false)falhas++}catch{falhas++}}}));
  return falhas;
}
// Desfaz a última criação em massa: sai só a ficha em que ninguém mexeu.
async function desfazerFichas(deps={},{perfil,now=new Date()}={}){
  if(!PODE.has(String(perfil||'')))throw erro('Só o advogado ou o administrador desfaz.',403);
  const r=(await deps.records.read(REGISTRO))?.value;
  if(r?.status!=='criado')throw erro('Não há criação de fichas para desfazer.',404);
  const alvo=new Map(r.criados.map(x=>[String(x.id),x.cnj]));let saiu=[],ficou=0;
  await deps.processStore.mutate(ps=>{
    saiu=[];ficou=0;
    for(let i=ps.length-1;i>=0;i--){const p=ps[i];if(!alvo.has(String(p?.id)))continue;if(p.ficha_sha&&marca(p)===p.ficha_sha){ps.splice(i,1);saiu.push(p.id)}else ficou++}
    return saiu.length;
  },String(perfil));
  await deps.records.change(REGISTRO,x=>({...x,status:'desfeito',desfeito_em:now.toISOString(),desfeito_por:String(perfil)}));
  const falhas=await ligar(deps,saiu.map(id=>({cnj:alvo.get(String(id)),patch:{status:'orfa',processo_id:null},filtro:{processo_id:'eq.'+id,prazo_cunhado:'not.is.true'}})));
  return{ok:true,removidos:saiu.length,mantidos:ficou,falhas_ao_soltar:falhas};
}

// Resumo da manhã: cabe na tela do celular. Conta, o que vence antes e o que está sem dia.
function resumoDaManha(p,{max=4}={}){
  const br=d=>d.slice(8,10)+'/'+d.slice(5,7),n=(q,a,b)=>q+' '+(q===1?a:b),t=p.totais,g=p.grupos;
  if(!p.publicacoes)return'O que fazer: nenhuma publicação do Diário espera você.';
  const L=['O que fazer (leitura automática do Diário, confira no texto):'],hoje=g.tempo.filter(x=>x.dias_ate===0).length,semana=g.tempo.filter(x=>x.dias_ate>0&&x.dias_ate<=7).length;
  L.push([hoje?n(hoje,'vence hoje','vencem hoje'):'',semana?n(semana,'vence em até 7 dias','vencem em até 7 dias'):'',!hoje&&!semana?'Nada vence nos próximos 7 dias':''].filter(Boolean).join(', ')+'.');
  for(const x of g.tempo.slice(0,max))L.push('• '+br(x.data)+(x.hora?' às '+x.hora:'')+': '+x.titulo+', '+(x.cliente||x.numero||'cliente a identificar')+(x.avisado?' (cliente avisado)':''));
  if(p.correr.pericias||p.correr.audiencias)L.push('Sem o dia no Diário: '+[p.correr.pericias?n(p.correr.pericias,'perícia','perícias'):'',p.correr.audiencias?n(p.correr.audiencias,'audiência','audiências'):''].filter(Boolean).join(' e ')+'. Só vendo no processo.');
  const resto=[t.conferir?t.conferir+' para conferir se foi cumprido':'',t.dinheiro?t.dinheiro+' de dinheiro a receber':''].filter(Boolean);
  if(resto.length)L.push('Também: '+resto.join(', ')+'.');
  return L.join('\n');
}
module.exports={linkDoTribunal,montarPainel,verPublicacao,resumoDoProcesso,montarResumo,criarFichas,desfazerFichas,cumprirPedido,PEDIDO,resumoDaManha,clienteDe,nomeBonito,chaveNome,CAMPOS,REGISTRO};
