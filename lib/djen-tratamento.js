'use strict';
// =====================================================================
// INTIMAÇÕES DO DIÁRIO (DJEN) A TRATAR
// ---------------------------------------------------------------------
// Como fazem ADVBOX, Projuris, Astrea e AASP: cada intimação fica PENDENTE até uma pessoa
// decidir o que fazer com ela — o contador só zera com decisão humana. Antes, o LEX avisava
// uma vez e, se ninguém agisse, a intimação de processo não cadastrado sumia do radar, e a
// casada esperava uma confirmação que nenhuma tela oferecia.
//
// Pendente é:
//  - "casada" com um processo e sem prazo confirmado (prazo_cunhado false);
//  - "órfã": o número não está na carteira (processo não cadastrado ou número a conferir);
//  - "nova": lida e gravada, mas o LEX não conseguiu ligar ao processo (aparece "a conferir");
// e que ninguém marcou como "sem prazo para o escritório", "não é nosso" ou "já tratada fora".
//
// Regras (cinto):
//  - marcar é ato do titular (admin/advogado), pela frase exata ou pelo botão — nunca pela IA;
//  - fica registrado quem, quando, o quê e por quê; pode ser desfeito (reabrir);
//  - nada é apagado: a comunicação continua no banco e no histórico do processo;
//  - banco fora do ar: falha fechada (nunca "nenhuma pendência").
// Desde 16/05/2025 o prazo do advogado conta da publicação no DJEN (Res. CNJ 455/2022, art. 11,
// §3º, red. Res. 569/2024): publicação no 1º dia útil após a disponibilização e início no dia útil
// seguinte (CPC, art. 224, §§ 2º e 3º). Havendo intimação também no portal: lib/regra-prazo.js.
// =====================================================================
const {divergenciaPublicacao,ALERTAS,textoDoAlerta,cleanText,sourceHash,buildDeadlineSuggestion,regimeDaLista,semTexto,contaDeOutroDia}=require('./deadline-suggestion');
const {PORTAL:REGRA_PORTAL}=require('./regra-prazo');
const AGORA=new Set(['prazo_em_horas','cumprir_ja','sem_texto']);
const {rowsFromResult}=require('./supabase');
const Calendar=require('./forensic-calendar');
const Djen=require('./djen');
const Avisos=require('./avisos-publicacao');
const {pelaMemoria}=require('./publicacoes-vivas');

const KEY='lex_djen_tratamento';
const ACOES=Object.freeze({
  sem_prazo:'sem prazo para o escritório',
  nao_e_nosso:'não é processo do escritório',
  tratada_fora:'já tratada fora do LEX'
});
const PODE_TRATAR=new Set(['admin','advogado']);
// Publicação trazida pela leitura dos meses anteriores (lib/diario-antigo.js): fica guardada como "ignorada"
// com esta marca e só entra no que fazer quando ainda tem data pela frente.
const HISTORICO='lex-historico';
const PARADA_MS=3*60*60*1000;
// Um ano: a pendência não some da lista por ficar velha, só quando alguém confere.
const JANELA_DIAS=365,PAGINA=500,MAX_PAGINAS=20,HISTORICO_MAX=300;
// O endereço que o próprio Diário traz para abrir o ato no tribunal. Só vale site oficial, com conexão segura.
function linkOficial(valor){
  try{const u=new URL(String(valor||''));return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.hostname.endsWith('.jus.br')?u.href:null}
  catch{return null}
}
const CAMPOS='link:payload->>link,classe_ato:payload->>nomeClasse,importado_em,djen_id,status,cnj,tribunal,tipo,data_disponibilizacao,data_publicacao,processo_id,prazo_cunhado,prazo_cunhado_por,prazo_cunhado_em,prazo_sugestao,motivo_cancelamento,numero_oab,uf_oab,texto,advogados:payload->destinatarioadvogados,inscricao:payload->lex_inscricao';

const FMT_DIA=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'});
function ymdSP(d){return FMT_DIA.format(d)}
function addDays(ymd,n){const d=new Date(ymd+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
function diasEntre(de,ate){return Math.round((Date.parse(ate+'T12:00:00Z')-Date.parse(de+'T12:00:00Z'))/86400000)}
function brData(ymd){const m=String(ymd||'').match(/^(\d{4})-(\d{2})-(\d{2})/);return m?m[3]+'/'+m[2]+'/'+m[1]:'—'}
function brCurta(ymd){const m=String(ymd||'').match(/^(\d{4})-(\d{2})-(\d{2})/);return m?m[3]+'/'+m[2]:'—'}
function cnjMask(d){const x=String(d||'').replace(/\D/g,'');return x.length===20?x.slice(0,7)+'-'+x.slice(7,9)+'.'+x.slice(9,13)+'.'+x.slice(13,14)+'.'+x.slice(14,16)+'.'+x.slice(16):(x||'sem número')}
function dbDe(deps){return typeof deps?.sbReq==='function'?deps.sbReq:typeof deps?.records?.request==='function'?deps.records.request:null}
function erro(msg,status=400){return Object.assign(new Error(msg),{status})}

// Publicação: a informada pelo DJEN ou o 1º dia útil seguinte à disponibilização (CPC, art. 224, §2º).
function publicacaoDe(row){
  if(/^\d{4}-\d{2}-\d{2}$/.test(String(row?.data_publicacao||'')))return row.data_publicacao;
  try{return Calendar.publicacaoDjen(String(row?.data_disponibilizacao||''),[],row?.tribunal||null)}catch{return null}
}

// Audiência marcada há muito tempo para uma data que ainda vem não pode sair da lista por ser antiga.
async function antigasComData(sbReq,desde,campos){
  const rows=rowsFromResult(await sbReq('GET','djen_comunicacoes',null,{select:campos+',request_id',status:'in.(orfa,casada)',request_id:'eq.'+HISTORICO,data_disponibilizacao:'lt.'+desde,order:'data_disponibilizacao.asc,djen_id.asc',limit:String(PAGINA)}),'Listar publicações antigas com data pela frente');
  return rows.filter(r=>r?.request_id===HISTORICO&&String(r.data_disponibilizacao||'')<desde&&r.prazo_cunhado!==true);
}
async function lerComunicacoes(sbReq,desde,campos=CAMPOS){
  // Com a memória ligada (lib/publicacoes-vivas.js), só o que mudou vem do banco. Os mesmos recortes daqui de baixo.
  const todas=await pelaMemoria(sbReq,v=>v.abertas());
  if(todas){
    const antes=r=>String(r.data_disponibilizacao||'')<desde;
    return[...todas.filter(r=>antes(r)&&r.status!=='nova'&&r.request_id===HISTORICO).slice(0,PAGINA),...todas.filter(r=>!antes(r))];
  }
  const out=[];
  for(let pagina=0;pagina<MAX_PAGINAS;pagina++){
    const rows=rowsFromResult(await sbReq('GET','djen_comunicacoes',null,{
      // Só o que pode estar pendente: órfã, ou casada sem prazo confirmado (o banco filtra; a
      // confirmada não precisa vir com o texto inteiro a cada abertura do app).
      select:campos,or:'(status.eq.orfa,status.eq.nova,and(status.eq.casada,prazo_cunhado.not.is.true))',data_disponibilizacao:'gte.'+desde,
      order:'data_disponibilizacao.asc,djen_id.asc',limit:String(PAGINA),offset:String(pagina*PAGINA)
    }),'Listar intimações do Diário a tratar');
    out.push(...rows);
    if(rows.length<PAGINA)return[...await antigasComData(sbReq,desde,campos),...out];
  }
  // Nunca corta em silêncio: com mais do que isso, o LEX não afirma que a lista está completa.
  throw new Error('Há mais de '+(PAGINA*MAX_PAGINAS)+' intimações na janela; a lista foi interrompida para não esconder nenhuma.');
}

async function lerEstado(records){
  const v=(await records.read(KEY))?.value;
  return v&&typeof v==='object'?{itens:v.itens&&typeof v.itens==='object'?v.itens:{},historico:Array.isArray(v.historico)?v.historico:[],avisos:v.avisos&&typeof v.avisos==='object'?v.avisos:{},dias:v.dias&&typeof v.dias==='object'?v.dias:{}}:{itens:{},historico:[],avisos:{},dias:{}};
}

// Advogados que o próprio Diário nomeou na publicação (nome e OAB), para agrupar por advogado.
function advogadosDe(row){
  return Djen.advogadosDoItem({destinatarioadvogados:row?.advogados}).filter(a=>a.nome||a.oab).slice(0,12)
    .map(a=>({nome:a.nome.slice(0,120)||null,oab:a.oab&&a.uf?String(Number(a.oab)||a.oab)+'/'+a.uf:null}));
}
// A inscrição que o Diário traz ao lado do nome buscado: pode ser outra do mesmo advogado, ou de homônimo.
function inscricaoDe(row){
  const i=String(row?.numero_oab||'')==='NOME'?(row.inscricao||row.payload?.lex_inscricao):null,o=String(i?.oab||''),uf=String(i?.uf||'').toUpperCase();
  return /^\d{1,7}$/.test(o)&&/^[A-Z]{2}$/.test(uf)?o+'/'+uf:null;
}
// Antes deste dia o LEX não lia o Diário todo dia: o que entrou de uma vez não é atraso da leitura.
const LEITURA_DIARIA='2026-12-28';
// Saiu, lida, avisada, aberta, conferida: cada passo com a hora, e com quem quando foi uma pessoa.
function controleDe(row,{tratamento,aviso}){
  const conf=tratamento?{em:tratamento.em||null,por:tratamento.nome||tratamento.por||null}:row.prazo_cunhado===true?{em:row.prazo_cunhado_em||null,por:row.prazo_cunhado_por||null}:null;
  return{saiu:row.data_disponibilizacao||null,lida:row.importado_em||null,avisada:aviso?.avisada||null,propria:aviso?.propria||null,mensagem:aviso?.mensagem||null,aberta:aviso?.aberta||null,aberta_por:aviso?.aberta_por||null,conferida:conf?.em||null,conferida_por:conf?.por||null};
}
// Dias entre a data que o Diário traz e o dia em que o LEX pegou a publicação. Só passa de 1 quando houve atraso.
function atrasoDe(row,hoje){
  const saiu=String(row?.data_disponibilizacao||'').slice(0,10),em=row?.importado_em?new Date(row.importado_em):null;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(saiu))return 0;
  const leu=em&&!Number.isNaN(em.getTime())?ymdSP(em):hoje;
  return leu?Math.max(0,diasEntre(saiu,leu)):0;
}
// Processo que pode correr no recesso (CPC, art. 215, II): pela classe ou, sem ela, pelo que o texto manda.
const CORRE_CLASSE=/interdica|curatel|\btutor|nomeacao ou remocao|alimento/,CORRE_TEXTO=/\bcurador[a]? provisori|\bcuratela provisoria|\bacao de (?:interdicao|curatela|alimentos)|\b(?:execucao|exoneracao|revisao|revisional) de alimentos|\balimentos provisorios|\bprestacao alimenticia/;
const semAcento=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const podeCorrerNoRecesso=row=>CORRE_CLASSE.test(semAcento(row.classe??row.classe_ato))||CORRE_TEXTO.test(semAcento(cleanText(row.texto)).replace(/\s+/g,' '));
// A data se o prazo não parar no recesso; só quando a conta passa por ele. Com mais de um prazo no texto, vale o
// menor: o aviso sai com a data mais cedo, e quem lê escolhe.
function semRecesso(row,sug,proposto){
  if(!podeCorrerNoRecesso(row))return null;
  const lidos=(Array.isArray(sug?.candidates)?sug.candidates:[]).map(c=>Number(c?.dias)).filter(n=>n>0),dias=proposto?Number(sug.dias):lidos.length&&sug.status!=='depende_de_outro_ato'?Math.min(...lidos):0;
  if(!dias)return null;
  try{const data=Calendar.dataSemRecesso(row.data_disponibilizacao,dias),fim=proposto||data;if(!data||proposto&&data>=proposto)return null;
    for(let x=String(row.data_disponibilizacao).slice(0,10);x<=fim;x=addDays(x,1))if(Calendar.isRecess(new Date(x+'T12:00:00Z')))return{data,dias,menor:!proposto&&new Set(lidos).size>1};
    return null}catch{return null}
}
function itemDe(row,{hoje,nomes,tratamento,aviso=null}){
  const sug=row.prazo_sugestao&&typeof row.prazo_sugestao==='object'?row.prazo_sugestao:null;
  const publicada=publicacaoDe(row);
  const diverge=divergenciaPublicacao(row),previa=cleanText(row.texto);
  const proposto=!diverge&&/^\d{4}-\d{2}-\d{2}$/.test(String(sug?.due_at_proposto||''))?sug.due_at_proposto:null;
  const diasAte=proposto?diasEntre(hoje,proposto):null,noRecesso=semRecesso(row,sug,proposto);
  const diasDesde=publicada?diasEntre(publicada,hoje):null;
  // Avisos do leitor de prazo: hora, ordem imediata, data marcada, em dobro... Nunca ficam calados.
  const alertas=[...(semTexto(row)?['sem_texto']:[]),...(Array.isArray(sug?.alertas)?sug.alertas:[sug?.alerta]).filter(a=>ALERTAS[a])];
  const marcada=/^\d{4}-\d{2}-\d{2}$/.test(String(sug?.data_marcada||''))?sug.data_marcada:null,diasAteMarcada=marcada?diasEntre(hoje,marcada):null;
  const orfa=row.status==='orfa',naoLigada=row.status==='nova',guardada=row.status==='ignorada',ligada=row.processo_id!=null&&!orfa&&!naoLigada;
  const situacao=row.motivo_cancelamento||row.status==='cancelada'?'cancelada':guardada?'guardada':orfa?'processo_nao_cadastrado':naoLigada?'a_conferir':row.prazo_cunhado===true?'prazo_confirmado':'prazo_a_confirmar';
  return{
    djen_id:String(row.djen_id),situacao,link_oficial:linkOficial(row.link??row.payload?.link),
    processo_id:ligada?String(row.processo_id):null,
    processo:orfa||naoLigada?null:(nomes.get(String(row.processo_id))||null),
    cnj:row.cnj||null,cnj_formatado:row.cnj?cnjMask(row.cnj):null,tribunal:row.tribunal||null,tipo:row.tipo||'Comunicação',
    disponibilizada_em:row.data_disponibilizacao||null,publicada_em:publicada,dias_desde_publicacao:diasDesde,
    prazo_proposto:proposto,dias_ate_prazo_proposto:diasAte,
    // Data segura: sem contar as suspensões publicadas pelo tribunal (court-calendar.js). Só
    // aparece quando difere da data pelo calendário do tribunal; é a que vale na dúvida.
    sem_texto:alertas[0]==='sem_texto',publicacao_divergente:diverge,previa_parcial:previa.length>600,
    prazo_seguro:!diverge&&/^\d{4}-\d{2}-\d{2}$/.test(String(sug?.due_at_seguro||''))&&sug.due_at_seguro!==proposto?sug.due_at_seguro:null,termo_inicial_proposto:diverge?null:sug?.termo_inicial_proposto||null,
    lida_em:row.importado_em||null,controle:controleDe(row,{tratamento,aviso}),atraso_dias:row.importado_em?atrasoDe(row,hoje):0,
    atrasada:!!row.importado_em&&ymdSP(new Date(row.importado_em))>=LEITURA_DIARIA&&atrasoDe(row,hoje)>1,conferir_portal:!semTexto(row)&&contaDeOutroDia(row.texto),
    // Não é a proposta: é a data mais cedo se o prazo não parar de 20/12 a 20/01.
    data_sem_recesso:noRecesso?.data||null,
    dias_prazo:Number.isFinite(Number(sug?.dias))?Number(sug.dias):null,regime:sug?.regime||null,trecho:sug?.trecho?String(sug.trecho).slice(0,300):null,
    sugestao_hash:sug?.source_hash||null,
    // Mais de um prazo no texto: o LEX não escolhe sozinho, mostra quais são.
    prazos_no_texto:!proposto&&Array.isArray(sug?.candidates)?[...new Set(sug.candidates.map(c=>Number(c?.dias)).filter(n=>n>0))].sort((x,y)=>x-y).slice(0,6):[],
    depende_de_outro_ato:sug?.status==='depende_de_outro_ato',
    alerta:alertas[0]||null,alertas,data_marcada:marcada,
    alerta_texto:[diverge?'O Diário informa publicação em '+brData(diverge.declarada)+(diverge.calculada?', e a conta dá '+brData(diverge.calculada):'')+'. Confira a certidão antes de escolher a data.':null,
      noRecesso?'Este tipo de processo (curatela, tutela ou alimentos) pode não parar no recesso (CPC, art. 215, II). Se não parar, o prazo '+(noRecesso.menor?'menor do texto, de '+noRecesso.dias+' dias, ':'')+(noRecesso.data<hoje?'já venceu em ':'vence em ')+brData(noRecesso.data)+'. Não conte com a suspensão sem conferir.':null,
      ...alertas.map(a=>textoDoAlerta({alerta:a,data:/_data$/.test(a)?marcada:null}))].filter(Boolean).join(' ')||null,
    // Urgente: prazo em horas, ordem imediata ou data marcada em até 3 dias; prazo proposto em até 3 dias (ou já passado); sem proposta, publicada há 3 dias ou mais.
    urgente:guardada?false:!!diverge||(noRecesso&&diasEntre(hoje,noRecesso.data)<=5)||alertas.some(a=>AGORA.has(a))||(diasAteMarcada!=null&&diasAteMarcada<=3)?true:proposto?Math.min(diasAte,sug?.due_at_seguro&&/^\d{4}-\d{2}-\d{2}$/.test(String(sug.due_at_seguro))?diasEntre(hoje,sug.due_at_seguro):diasAte)<=3:['sem_prazo_explicito','depende_de_outro_ato'].includes(sug?.status)&&(orfa||naoLigada)&&!alertas.length?false:(diasDesde!=null&&diasDesde>=3),
    oab:row.numero_oab&&!['NOME','NUMERO'].includes(String(row.numero_oab))?String(row.numero_oab)+'/'+String(row.uf_oab||'').toUpperCase():null,
    // Achada só pelo nome do advogado (OAB faltando ou errada na publicação): pode ser homônimo.
    achada_pelo_numero:String(row.numero_oab||'')==='NUMERO',
    achada_pelo_nome:String(row.numero_oab||'')==='NOME',inscricao_achada:inscricaoDe(row),
    advogados:advogadosDe(row),
    texto:previa.slice(0,600),
    ...(tratamento?{tratamento}:{})
  };
}
// Publicação sem processo no LEX não passa pela rotina que grava a proposta de prazo, e ficava sem
// data nenhuma. A proposta dela é calculada na hora de listar, só pelas regras (sem IA, sem gasto) e
// sem gravar. Quando o processo é cadastrado, a rotina normal assume; até ela passar, vale a conta na hora,
// para a data não sumir da tela logo depois do cadastro.
const propostas=new Map(),PROPOSTAS_MAX=3000;
async function comProposta(row){
  if(!row||row.prazo_sugestao||!['orfa','nova','casada'].includes(row.status)||row.prazo_cunhado===true||row.motivo_cancelamento)return row;
  try{
    const chave=row.djen_id+'|'+sourceHash(row);
    let p=propostas.get(chave);
    if(!p){
      p=await buildDeadlineSuggestion({communication:row,aiAnalyze:null,feriados:[],calendarioVerificado:false,regimeSemIa:regimeDaLista(row)});
      if(propostas.size>=PROPOSTAS_MAX)propostas.delete(propostas.keys().next().value);
      propostas.set(chave,p);
    }
    return{...row,prazo_sugestao:p};
  }catch{return row} // sem proposta: a tela pede para ler e informar a data
}
function ordenar(a,b){
  if(a.urgente!==b.urgente)return a.urgente?-1:1;
  // A data que manda: a do prazo ou a da audiência, perícia ou sessão marcada, a que vier antes.
  const quando=i=>[i.prazo_proposto,i.data_marcada].filter(Boolean).sort()[0]||null,x=quando(a),y=quando(b);
  if(x&&y&&x!==y)return x<y?-1:1;
  if(!!x!==!!y)return x?-1:1;
  return String(a.disponibilizada_em||'').localeCompare(String(b.disponibilizada_em||''))||a.djen_id.localeCompare(b.djen_id);
}

// Lista o que falta tratar (e as últimas tratadas, para conferência e para desfazer).
// comLinha: devolve também a linha crua de cada publicação, para o painel do que fazer (carteira-diario.js).
async function listarPendentes(deps={},{now=new Date(),janelaDias=JANELA_DIAS,campos=CAMPOS,comLinha=false}={}){
  const sbReq=dbDe(deps);
  if(typeof sbReq!=='function'||!deps.records?.read)throw erro('Banco de intimações indisponível: isso NÃO significa que não há intimações. Confira o DJEN diretamente.',503);
  const hoje=ymdSP(now),desde=addDays(hoje,-Math.max(1,janelaDias));
  const [rows,estado,avisadas]=await Promise.all([lerComunicacoes(sbReq,desde,campos),lerEstado(deps.records),Avisos.ler(deps.records)]);
  let nomes=new Map();
  try{const st=await deps.processStore?.read?.();nomes=new Map((st?.processes||[]).map(p=>[String(p.id),String(p.nome_oficial||p.nome||p.cliente||p.partes||'Processo')]))}catch{/* sem nome: o número basta */}
  const pendentes=[],tratadas=[],linhas=comLinha?new Map():null;
  for(const linha of rows){
    if(!linha||linha.djen_id==null||linha.motivo_cancelamento)continue;
    const row=estado.itens[String(linha.djen_id)]?linha:await comProposta(linha);
    if(row.status==='casada'&&row.prazo_cunhado===true)continue;
    linhas?.set(String(row.djen_id),row);
    const t=estado.itens[String(row.djen_id)];
    if(t){tratadas.push(itemDe(row,{hoje,nomes,tratamento:t,aviso:avisadas.get(String(row.djen_id))}));continue}
    pendentes.push(itemDe(row,{hoje,nomes,aviso:avisadas.get(String(row.djen_id))}));
  }
  pendentes.sort(ordenar);
  tratadas.sort((a,b)=>String(b.tratamento.em||'').localeCompare(String(a.tratamento.em||'')));
  return{ok:true,total:pendentes.length,orfas:pendentes.filter(i=>i.situacao==='processo_nao_cadastrado').length,
    urgentes:pendentes.filter(i=>i.urgente).length,pendentes,tratadas_recentes:tratadas.slice(0,10),janela_desde:desde,...(linhas?{linhas,tratadas,estado}:{})};
}

// Tudo o que saiu no Diário nos últimos dias, tratado ou não: é a tela de Publicações.
async function listarRecentes(deps={},{now=new Date(),dias=30}={}){
  const sbReq=dbDe(deps);
  if(typeof sbReq!=='function'||!deps.records?.read)throw erro('Banco de publicações indisponível: isso NÃO significa que não houve publicação. Confira o DJEN diretamente.',503);
  const hoje=ymdSP(now),desde=addDays(hoje,-Math.max(1,Math.min(120,dias)));
  // Todas, em páginas: com mais de 500 no mês, as mais antigas sumiam da lista. As guardadas pela leitura dos
  // meses anteriores também aparecem aqui, marcadas, para nada existir no banco sem ter onde ser visto.
  const [estado,avisadas]=await Promise.all([lerEstado(deps.records),Avisos.ler(deps.records)]),porId=new Map();let incompleta=true;
  const daMemoria=await pelaMemoria(sbReq,v=>v.cobre(desde)?v.recentes(desde):undefined);
  if(daMemoria){for(const r of daMemoria.reverse())porId.set(String(r.djen_id),r);incompleta=false}
  for(let p=0;incompleta&&p<MAX_PAGINAS;p++){
    const lote=rowsFromResult(await sbReq('GET','djen_comunicacoes',null,{select:CAMPOS,data_disponibilizacao:'gte.'+desde,order:'data_disponibilizacao.desc,djen_id.desc',limit:String(PAGINA),offset:String(p*PAGINA)}),'Listar publicações do Diário');
    for(const r of lote)if(r?.djen_id!=null)porId.set(String(r.djen_id),r);
    if(lote.length<PAGINA){incompleta=false;break}
  }
  let nomes=new Map();
  try{const st=await deps.processStore?.read?.();nomes=new Map((st?.processes||[]).map(p=>[String(p.id),String(p.nome_oficial||p.nome||p.cliente||p.partes||'Processo')]))}catch{/* sem nome: o número basta */}
  const visiveis=await Promise.all([...porId.values()].map(comProposta));
  const publicacoes=visiveis.map(r=>itemDe(r,{hoje,nomes,tratamento:estado.itens[String(r.djen_id)],aviso:avisadas.get(String(r.djen_id))}));
  return{ok:true,desde,total:publicacoes.length,incompleta,publicacoes};
}

// Fala em prazo (data proposta, vários prazos, hora ou ordem imediata) e a data não passou. O número da faixa e a lista
// que ela abre usam esta mesma conta: aviso "em 48 horas" não tem data e também conta.
function prazoEmAberto(i){return!i.sem_texto&&!!(i.prazo_proposto||i.alerta_texto||i.prazos_no_texto?.length)&&!(i.dias_ate_prazo_proposto<0)}
// O que falta alguém conferir, contado num lugar só. Sai daqui quando a publicação é tratada ou o prazo é confirmado.
function pendencias(lista){
  const p=lista?.pendentes||[];
  return{total:p.length,sigilo:p.filter(i=>i.sem_texto).length,atrasadas:p.filter(i=>i.atrasada).length,prazo:p.filter(prazoEmAberto).length};
}
// Quando o LEX leu o Diário por último, por OAB. Sem isso a tela não pode dizer "nada novo".
async function lerLeitura(deps={},{now=new Date()}={}){
  const sbReq=dbDe(deps),oabs=typeof deps.oab?.get==='function'?deps.oab.get()||[]:[];
  if(!oabs.length)return{oabs:[]};
  if(typeof sbReq!=='function')return{oabs:[],erro:'Banco indisponível: não sei quando o Diário foi lido.'};
  const {readSyncState}=require('./djen-monitor'),hoje=ymdSP(now),hora=Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(now)),out=[];
  // Leu hoje, mas parou: três horas depois da hora de ler (6h e 15h, lib/horarios-diario.js) sem ter lido é falha.
  const J=require('./horarios-diario').janela(now);
  const parada=em=>!!em&&hora>=9&&hora<=22&&ymdSP(new Date(em))===hoje&&Date.parse(em)<J&&now.getTime()-J>=PARADA_MS;
  let semEntrega=null;try{semEntrega=(await deps.records?.read?.('lex_djen_avisados'))?.value?.sem_entrega?.desde||null}catch{/* o estado do aviso não impede mostrar a leitura */}
  try{
    for(const o of oabs){
      const st=await readSyncState(sbReq,o.oab,o.uf),em=st?.last_success_at||null;
      out.push({oab:o.oab+'/'+String(o.uf).toUpperCase(),ultima:em,lida_hoje:!!em&&ymdSP(new Date(em))===hoje,...(parada(em)?{parada:true}:{})});
    }
    return{oabs:out,...(semEntrega?{aviso_sem_entrega_desde:semEntrega}:{})};
  }catch(e){return{oabs:[],erro:'Não consegui conferir a leitura do Diário: '+e.message}}
}

async function lerComunicacao(sbReq,djenId,campos=CAMPOS){
  const id=String(djenId||'').trim();
  if(!/^[A-Za-z0-9_-]{1,40}$/.test(id))throw erro('Número da intimação inválido.');
  const rows=rowsFromResult(await sbReq('GET','djen_comunicacoes',null,{select:campos,djen_id:'eq.'+id,limit:'2'}),'Ler intimação do Diário');
  if(rows.length!==1)throw erro(rows.length?'Intimação duplicada no banco; confira antes de tratar.':'Não encontrei a intimação nº '+id+' no LEX.',rows.length?409:404);
  return rows[0];
}

// Marca uma intimação como tratada sem prazo confirmado no LEX. Ato do titular.
async function tratar(deps={},{djenId,acao,motivo='',perfil,autor=null,now=new Date()}={}){
  if(!PODE_TRATAR.has(String(perfil||'')))throw erro('Só o advogado ou o administrador pode dar uma intimação por tratada.',403);
  if(!ACOES[acao])throw erro('Escolha: sem prazo para o escritório, não é nosso, ou já tratada fora do LEX.');
  const sbReq=dbDe(deps);
  if(typeof sbReq!=='function'||!deps.records?.change)throw erro('Banco de intimações indisponível; nada foi marcado.',503);
  const row=await lerComunicacao(sbReq,djenId);
  if(row.motivo_cancelamento)throw erro('Essa intimação foi cancelada no Diário; não precisa de tratamento.',409);
  if(row.status==='casada'&&row.prazo_cunhado===true)throw erro('O prazo dessa intimação já foi confirmado; não há o que tratar.',409);
  if(!['casada','orfa','nova'].includes(String(row.status)))throw erro('Essa intimação não está entre as que esperam tratamento.',409);
  const quando=now.toISOString(),id=String(row.djen_id);
  const registro={acao,descricao:ACOES[acao],motivo:String(motivo||'').replace(/\s+/g,' ').trim().slice(0,300)||null,por:String(perfil),...nomeDe(autor),em:quando,situacao_anterior:row.status};
  let jaTratada=null;
  await deps.records.change(KEY,cur=>{
    const base=cur&&typeof cur==='object'?cur:{};
    const itens={...(base.itens||{})};
    if(itens[id]){jaTratada=itens[id];return undefined}
    itens[id]=registro;
    // Retenção: some da lista de tratadas depois de 180 dias (a comunicação continua no banco).
    const corte=now.getTime()-180*86400000;
    for(const [k,v] of Object.entries(itens))if(Date.parse(v?.em||0)<corte)delete itens[k];
    const historico=[{djen_id:id,...registro},...(Array.isArray(base.historico)?base.historico:[])].slice(0,HISTORICO_MAX);
    return{...base,itens,historico};
  });
  if(jaTratada)return{ok:true,ja_tratada:true,djen_id:id,tratamento:jaTratada};
  return{ok:true,djen_id:id,tratamento:registro};
}

// Várias de uma vez: só com a lista que o titular viu na tela. Uma gravação só, com desfazer.
const LOTE_MAX=500;
// Com conta própria, fica o nome de quem conferiu, e não só o perfil.
function nomeDe(autor){const n=String(autor||'').replace(/\s+/g,' ').trim().slice(0,100);return n?{nome:n}:{}}
function idsDoLote(ids){
  const l=[...new Set((Array.isArray(ids)?ids:[]).map(x=>String(x||'').trim()))];
  if(!l.length||l.length>LOTE_MAX||l.some(x=>!/^[A-Za-z0-9_-]{1,40}$/.test(x)))throw erro('Escolha de 1 a '+LOTE_MAX+' publicações.');
  return l;
}
async function tratarLote(deps={},{ids,acao,motivo='',perfil,autor=null,now=new Date()}={}){
  if(!PODE_TRATAR.has(String(perfil||'')))throw erro('Só o advogado ou o administrador pode dar publicações por tratadas.',403);
  if(!['sem_prazo','tratada_fora'].includes(acao))throw erro('Em lote, só dá para marcar como lidas ou como já tratadas.');
  const lista=idsDoLote(ids),sbReq=dbDe(deps);
  if(typeof sbReq!=='function'||!deps.records?.change)throw erro('Banco de intimações indisponível; nada foi marcado.',503);
  const rows=[];
  for(let i=0;i<lista.length;i+=80)rows.push(...rowsFromResult(await sbReq('GET','djen_comunicacoes',null,{select:'djen_id,status,prazo_cunhado,motivo_cancelamento',djen_id:'in.('+lista.slice(i,i+80).join(',')+')',limit:'80'}),'Conferir publicações'));
  const vale=new Map(rows.filter(r=>r&&!r.motivo_cancelamento&&!(r.status==='casada'&&r.prazo_cunhado===true)&&['casada','orfa','nova'].includes(String(r.status))).map(r=>[String(r.djen_id),r]));
  const quando=now.toISOString(),texto=String(motivo||'').replace(/\s+/g,' ').trim().slice(0,300)||null;let feitas=[];
  await deps.records.change(KEY,cur=>{
    const base=cur&&typeof cur==='object'?cur:{},itens={...(base.itens||{})};feitas=[];
    for(const id of lista)if(vale.has(id)&&!itens[id]){itens[id]={acao,descricao:ACOES[acao],motivo:texto,por:String(perfil),...nomeDe(autor),em:quando,lote:true,situacao_anterior:vale.get(id).status};feitas.push(id)}
    if(!feitas.length)return undefined;
    const historico=[{acao,lote:feitas.length,djen_ids:feitas,por:String(perfil),em:quando},...(Array.isArray(base.historico)?base.historico:[])].slice(0,HISTORICO_MAX);
    return{...base,itens,historico};
  });
  return{ok:true,feitas,puladas:lista.filter(x=>!feitas.includes(x))};
}
async function reabrirLote(deps={},{ids,perfil,now=new Date()}={}){
  if(!PODE_TRATAR.has(String(perfil||'')))throw erro('Só o advogado ou o administrador pode reabrir publicações.',403);
  if(!deps.records?.change)throw erro('Banco indisponível; nada foi alterado.',503);
  const lista=idsDoLote(ids);let voltaram=[];
  await deps.records.change(KEY,cur=>{
    const base=cur&&typeof cur==='object'?cur:{},itens={...(base.itens||{})};voltaram=lista.filter(id=>itens[id]);
    if(!voltaram.length)return undefined;
    for(const id of voltaram)delete itens[id];
    const historico=[{acao:'reaberta',lote:voltaram.length,djen_ids:voltaram,por:String(perfil),em:now.toISOString()},...(Array.isArray(base.historico)?base.historico:[])].slice(0,HISTORICO_MAX);
    return{...base,itens,historico};
  });
  return{ok:true,reabertas:voltaram};
}
// "Já avisei o cliente": fica anotado na publicação, que continua na lista até o dia passar.
async function marcarAvisado(deps={},{ids,desfazer=false,perfil,now=new Date()}={}){
  if(!PODE_TRATAR.has(String(perfil||'')))throw erro('Só o advogado ou o administrador pode registrar o aviso ao cliente.',403);
  if(!deps.records?.change)throw erro('Banco indisponível; nada foi anotado.',503);
  const lista=idsDoLote(ids);
  await deps.records.change(KEY,cur=>{
    const base=cur&&typeof cur==='object'?cur:{},avisos={...(base.avisos||{})},corte=now.getTime()-180*86400000;
    for(const id of lista)if(desfazer)delete avisos[id];else avisos[id]={por:String(perfil),em:now.toISOString()};
    for(const [k,v] of Object.entries(avisos))if(Date.parse(v?.em||0)<corte)delete avisos[k];
    return{...base,avisos};
  });
  return{ok:true,avisado:!desfazer};
}

// Dia, hora e local vistos no processo, quando o Diário só avisou que a perícia ou audiência foi marcada.
// Sem data apaga a anotação. Não vira prazo e não manda nada a ninguém.
async function anotarDia(deps={},{ids,data=null,hora=null,local=null,perfil,now=new Date()}={}){
  if(!['admin','advogado','secretaria'].includes(String(perfil||'')))throw erro('Perfil sem permissão para anotar o dia.',403);
  if(!deps.records?.change)throw erro('Banco indisponível; nada foi anotado.',503);
  const lista=idsDoLote(ids),d=String(data||'').trim(),h=String(hora||'').trim(),l=String(local||'').replace(/\s+/g,' ').trim().slice(0,240);
  if(d){
    const x=new Date(d+'T12:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(x.getTime())||x.toISOString().slice(0,10)!==d)throw erro('Informe o dia certo.');
    const dist=(x.getTime()-now.getTime())/864e5;if(dist<-366||dist>800)throw erro('Confira o ano: esse dia está longe demais.');
    if(h&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(h))throw erro('Informe a hora no formato 14:30.');
  }
  await deps.records.change(KEY,cur=>{
    const base=cur&&typeof cur==='object'?cur:{},dias={...(base.dias||{})};
    for(const id of lista)if(d)dias[id]={data:d,hora:h||null,local:l||null,por:String(perfil),em:now.toISOString()};else delete dias[id];
    for(const [k,v] of Object.entries(dias))if(Date.parse(v?.em||0)<now.getTime()-400*864e5)delete dias[k];
    return{...base,dias};
  });
  return{ok:true,anotado:!!d};
}
// Desfaz a marcação: a intimação volta para a lista de pendentes.
async function reabrir(deps={},{djenId,perfil,now=new Date()}={}){
  if(!PODE_TRATAR.has(String(perfil||'')))throw erro('Só o advogado ou o administrador pode reabrir uma intimação.',403);
  if(!deps.records?.change)throw erro('Banco indisponível; nada foi alterado.',503);
  const id=String(djenId||'').trim();
  let antes=null;
  await deps.records.change(KEY,cur=>{
    const base=cur&&typeof cur==='object'?cur:{};
    if(!base.itens?.[id])return undefined;
    antes=base.itens[id];
    const itens={...base.itens};delete itens[id];
    const historico=[{djen_id:id,acao:'reaberta',por:String(perfil),em:now.toISOString()},...(Array.isArray(base.historico)?base.historico:[])].slice(0,HISTORICO_MAX);
    return{...base,itens,historico};
  });
  if(!antes)return{ok:false,djen_id:id,erro:'A intimação nº '+id+' não estava marcada como tratada.'};
  return{ok:true,djen_id:id,reaberta:true,antes};
}

// Texto para conversa, resumo da manhã e "o que precisa de mim". Cada linha diz QUEM, O QUÊ,
// POR QUÊ e a AÇÃO (com a frase exata, que só vale digitada pelo titular).
function linhaPendente(i){
  const onde=i.situacao==='processo_nao_cadastrado'?i.cnj_formatado+', processo não cadastrado no LEX'
    :i.situacao==='a_conferir'?(i.cnj_formatado||'sem número')+', o LEX leu, mas não conseguiu ligar ao processo (tenta de novo a cada leitura)'
    :(i.processo||'Processo')+(i.cnj_formatado?' ('+i.cnj_formatado+')':'');
  const prazo=i.prazo_proposto?'prazo proposto '+brData(i.prazo_proposto)+(i.dias_ate_prazo_proposto<0?' — JÁ PASSOU':i.dias_ate_prazo_proposto===0?' — HOJE':' — faltam '+i.dias_ate_prazo_proposto+(i.dias_ate_prazo_proposto===1?' dia':' dias'))
      +(i.prazo_seguro?' (data segura '+brData(i.prazo_seguro)+', sem contar as suspensões do tribunal)':'')
    :'sem prazo calculado'+(i.dias_desde_publicacao!=null&&i.dias_desde_publicacao>0?' — publicada há '+i.dias_desde_publicacao+(i.dias_desde_publicacao===1?' dia':' dias'):'');
  const acao=i.situacao==='processo_nao_cadastrado'
    ?'cadastre: "cadastre o processo '+i.cnj_formatado+'" ou responda NÃO É NOSSO '+i.djen_id
    :i.situacao==='a_conferir'
    ?'confira no processo e anote o prazo; depois responda JÁ TRATEI '+i.djen_id+' (ou SEM PRAZO '+i.djen_id+')'
    :'confirme: CONFIRMO PRAZO '+i.djen_id+' '+(i.prazo_proposto?brData(i.prazo_proposto):'dd/mm/aaaa')+' — ou SEM PRAZO '+i.djen_id;
  return'• '+(i.urgente?'🔴 ':'')+'nº '+i.djen_id+' · '+brCurta(i.disponibilizada_em)+' · '+(i.tribunal||'tribunal?')+' · '+i.tipo+' — '+onde
    +(i.achada_pelo_nome?'\n  Atenção: achada pelo nome do advogado, '+(i.inscricao_achada?'com a OAB '+i.inscricao_achada:'sem a sua OAB')+': confira se é sua (homônimo → NÃO É NOSSO '+i.djen_id+')':'')+(i.alerta_texto?'\n  ATENÇÃO: '+i.alerta_texto:'')+'\n  '+prazo+'\n  '+acao;
}
function mensagemPendentes(r,{max=8}={}){
  if(!r?.total)return'Nenhuma intimação do Diário (DJEN) esperando tratamento.';
  const lines=['📌 '+r.total+(r.total===1?' intimação do Diário a tratar':' intimações do Diário a tratar')+(r.orfas?' ('+r.orfas+' de processo não cadastrado)':'')+(r.urgentes?' — '+r.urgentes+' urgente(s)':'')+':'];
  for(const i of r.pendentes.slice(0,max))lines.push(linhaPendente(i));
  if(r.total>max)lines.push('… e mais '+(r.total-max)+'. Veja todas em Publicações.');
  lines.push(REGRA_PORTAL+' Confirmar prazo, "sem prazo" e "não é nosso" só valem digitados por você (ou pelos botões em Publicações).');
  return lines.join('\n');
}
// Prazo proposto que chega em até 5 dias sem ninguém ter confirmado. O lembrete de vencimento só cobre prazo
// confirmado; sem isto, a data passava sem nenhum aviso. Manda a mais cedo: a segura ou a do tribunal.
// A segura já passou e a do tribunal não: o prazo ainda pode estar aberto, então vale a do tribunal, sem sumir da lista.
function dataQueManda(i){
  if(!i?.prazo_proposto)return null;
  // Pode correr no recesso: enquanto essa data não passou, é ela que chama a atenção.
  if(i.data_sem_recesso&&i.dias_ate_prazo_proposto-diasEntre(i.data_sem_recesso,i.prazo_proposto)>=0)return i.data_sem_recesso;
  const s=i.prazo_seguro;return s&&s<i.prazo_proposto&&i.dias_ate_prazo_proposto-diasEntre(s,i.prazo_proposto)>=0?s:i.prazo_proposto;
}
function vencendo(r,dias=5){
  return(r?.pendentes||[]).filter(i=>i.prazo_proposto&&Number.isFinite(i.dias_ate_prazo_proposto)).map(i=>{
    const quando=dataQueManda(i);
    return{...i,quando,falta:i.dias_ate_prazo_proposto-diasEntre(quando,i.prazo_proposto)};
  }).filter(i=>i.falta>=0&&i.falta<=dias).sort((a,b)=>a.falta-b.falta);
}
// A tela Prazos mostra também o que ninguém confirmou: a data estimada (vale a mais cedo) e o que saiu sem texto.
function estimados(r){
  const futuros=vencendo(r,400),semData=(r?.pendentes||[]).filter(i=>i.sem_texto&&!i.prazo_proposto&&Number(i.dias_desde_publicacao)<=60);
  const curto=i=>({djen_id:i.djen_id,processo_id:i.processo_id,processo:i.processo,numero:i.cnj_formatado,tribunal:i.tribunal,tipo:i.tipo,saiu:i.disponibilizada_em,quando:i.quando||null,falta:i.quando?i.falta:null,dias:i.dias_prazo,sem_texto:i.sem_texto===true});
  return{estimados:futuros.map(curto),sem_texto:semData.map(curto),passaram:(r?.pendentes||[]).filter(i=>i.prazo_proposto&&i.dias_ate_prazo_proposto<0).length,sem_data:(r?.pendentes||[]).filter(i=>!i.prazo_proposto&&!i.sem_texto).length};
}
function linhaResumo(r){
  if(!r)return null;
  if(!r.total)return'📌 Diário: nenhuma intimação esperando tratamento.';
  const top=r.pendentes[0],perto=vencendo(r),quem=i=>(i.processo||i.cnj_formatado||'sem número');
  if(perto.length)return'📌 Diário: '+r.total+' intimação(ões) a tratar'+(r.orfas?' ('+r.orfas+' de processo não cadastrado)':'')+'. '+(perto.length===1?'1 tem data':perto.length+' têm data')+' até o fim de 5 dias e ninguém confirmou:\n'
    +perto.slice(0,12).map(i=>'  '+brData(i.quando)+(i.falta===0?' (HOJE)':i.falta===1?' (amanhã)':'')+': nº '+i.djen_id+' · '+quem(i)).join('\n')
    +(perto.length>12?'\n  e mais '+(perto.length-12)+', em Publicações':'')+'\n  Data estimada pelo Diário. Confirme, ou marque "sem prazo".';
  return'📌 Diário: '+r.total+' intimação(ões) a tratar'+(r.orfas?' ('+r.orfas+' de processo não cadastrado)':'')+(r.urgentes?' · '+r.urgentes+' URGENTE(S)':'')
    +(top?' — a primeira: nº '+top.djen_id+' · '+(top.processo||top.cnj_formatado||'sem número')+(top.prazo_proposto?' · prazo proposto '+brData(top.prazo_proposto):''):'');
}

const linhasDe=r=>rowsFromResult(r,'Ler publicações do processo');
// O texto inteiro de uma publicação, só quando a pessoa pede (a lista leva o começo).
async function textoInteiro(deps,id){
  const v=String(id||'');if(!/^[A-Za-z0-9_-]{1,40}$/.test(v))throw Object.assign(new Error('Informe a publicação.'),{status:400});
  const r=rowsFromResult(await deps.sbReq('GET','djen_comunicacoes',null,{select:'djen_id,texto,original:payload->>texto',djen_id:'eq.'+v,limit:'1'}),'Ler o texto da publicação')[0];
  if(!r)throw Object.assign(new Error('Publicação não encontrada.'),{status:404});
  const inteiro=typeof r.original==='string'?require('./djen').sanitizeText(r.original):'',gravado=cleanText(r.texto);
  return{djen_id:v,texto:inteiro.length>gravado.length?inteiro:gravado};
}
module.exports={pendencias,atrasoDe,linkOficial,textoInteiro,KEY,HISTORICO,ACOES,CAMPOS,linhasDe,lerEstado,itemDe,comProposta,lerComunicacao,ymdSP,tratarLote,reabrirLote,marcarAvisado,anotarDia,JANELA_DIAS,listarPendentes,listarRecentes,lerLeitura,tratar,reabrir,mensagemPendentes,linhaPendente,linhaResumo,vencendo,dataQueManda,estimados,publicacaoDe,cnjMask,brCurta};
