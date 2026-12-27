'use strict';
// =====================================================================
// SETORES E AGENTES, PARA A TELA
// ---------------------------------------------------------------------
// Quantos casos cada setor tem, o que pesa agora e a lista de casos dele, em partes de 40 para abrir bem
// com milhares de fichas. O setor é sempre o de lib/office-pipeline.js (stageOf): a tela não recalcula.
// Os agentes são os registrados em bot.js; o que cada um faz e se depende da IA é dito como está no código.
// Só leitura. Mudar de setor continua em /api/escritorio/mover.
// =====================================================================
const Pipeline=require('./office-pipeline');
const PASSO=40;
const SETORES=Object.freeze([
  ['recepcao','Recepção','Recebe quem chega e encaminha.',['Roteador']],
  ['cadastro','Cadastro','Confere cliente, documentos e o que falta.',['Cadastro']],
  ['iniciais','Iniciais','Prepara o caso novo para distribuir ou protocolar.',['Redação','Documental']],
  ['processos','Processos','Processos em andamento, sem data marcada agora.',['Assessor','Jurídico judicial','Jurídico administrativo','Tributário','Pesquisa decisória','PJe']],
  ['prazos','Prazos','Prazo, recurso ou audiência com data pela frente.',['Controladoria','Cobrador']],
  ['pecas','Peças','Petição, contestação e recurso em produção.',['Redação','Documental']],
  ['pericia','Perícia','Perícia marcada, quesitos, laudo e cálculo.',['Pericial']],
  ['revisao','Revisão','Trabalho pronto, à espera da sua conferência.',['Revisão']],
  ['concluidos','Concluídos','Casos encerrados, com o histórico guardado.',['Documental']]
].map(([codigo,nome,faz,agentes])=>Object.freeze({codigo,nome,faz,agentes})));
// ia: true = o trabalho dele para quando a IA para. pedir: frases que o LEX entende hoje.
// nomes: como o agente aparece nas tarefas gravadas, quando é diferente do nome da tela.
const AGENTES=Object.freeze([
  {nome:'Cadastro',faz:'Abre a ficha do cliente, lê os documentos que chegam, diz o que falta e faz a procuração e a declaração de hipossuficiência.',ia:false,pedir:['Cadastre a cliente Maria Souza','O que falta no cadastro da Maria?','Faz a procuração da Maria']},
  {nome:'Controladoria',faz:'Lê o Diário, separa o que tem prazo e mostra as datas para você confirmar.',ia:false,pedir:['Prazos da semana','Tem intimação nova?','Prazo de 15 dias no caso do João, publicado 10/12']},
  {nome:'Assessor',faz:'Estuda o processo: situação, riscos, pontos fortes e fracos e próximos passos.',ia:true,pedir:['Analise o processo do João','Quais os riscos e os próximos passos do caso do João?']},
  {nome:'Jurídico judicial',faz:'Analisa decisões e audita peças dos processos na Justiça.',ia:true,pedir:['Analise a última decisão do processo do João']},
  {nome:'Jurídico administrativo',faz:'Entra no lugar do judicial quando o caso é do INSS, da Receita ou de outro órgão.',ia:true,pedir:[],sozinho:true},
  {nome:'Redação',faz:'Escreve petição, contestação e recurso para a sua revisão.',ia:true,pedir:['Faz a contestação do João','Prepare o recurso do João']},
  {nome:'Pericial',faz:'Prepara quesitos, parecer e laudo, com o cálculo à mostra. A conta da dívida funciona sem IA.',ia:true,pedir:['Prepare os quesitos do caso do João'],pedido:'pericia_bancaria'},
  {nome:'Tributário',faz:'Analisa parcelamento, dívida ativa e auto de infração. Confere os documentos antes da tese e pede os que faltam.',ia:true,pedir:[],pedido:'tributaria'},
  {nome:'Pesquisa decisória',faz:'Mostra como o julgador decide, com as decisões lidas e o limite da amostra.',ia:true,pedir:[],tela:'juizes'},
  {nome:'Revisão',faz:'Confere fatos, pedidos e citações da peça antes do protocolo. A conferência funciona sem IA.',ia:false,pedir:[],acao:'auditar'},
  {nome:'PJe',faz:'Traz partes, andamentos e intimações direto do tribunal.',ia:false,pedir:[],precisaTribunal:true},
  {nome:'Documental',faz:'Gera o arquivo Word da minuta pronta.',ia:false,pedir:[],sozinho:true},
  {nome:'Roteador',faz:'Descobre de qual processo você está falando.',ia:false,pedir:[],sozinho:true},
  {nome:'Coordenador',faz:'Recebe o pedido, passa ao agente certo e acompanha até a entrega.',ia:false,pedir:[],sozinho:true},
  {nome:'Cobrador',faz:'Conta, no resumo do dia, quantos processos estão parados há muito tempo.',ia:false,pedir:[],sozinho:true}
].map(Object.freeze));

const erro=(m,status=422)=>Object.assign(new Error(m),{status});
const plano=v=>String(v||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
const digitos=v=>String(v||'').replace(/\D/g,'');
const DIA=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'});
function iso(v){const s=String(v||'').trim();let m=s.match(/^(\d{4}-\d{2}-\d{2})/);if(m)return m[1];m=s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);return m?m[3]+'-'+m[2]+'-'+m[1]:null}
const br=d=>d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4);
const ABERTAS=new Set(['na_fila','executando']);
const doAgente=(t,nome)=>String(t?.agente||'').replace(/^LEX /,'')===nome;

function ultimaDoDiario(p){
  let m=null;for(const a of Array.isArray(p.andamentos)?p.andamentos:[]){const d=iso(a?.data);if(d&&(!m||d>m.data))m={data:d,diario:a.origem==='djen',texto:String(a.txt||a.descricao||'').replace(/^\[[^\]]*\]\s*/,'').replace(/\s+/g,' ').trim().slice(0,90)}}
  return m;
}
// O que este caso faz neste setor: o motivo da regra, ou o que a própria ficha diz.
function porque(p,setor){
  const a=p.setor_auto;
  if(a?.setor===setor&&a.motivo)return{motivo:String(a.motivo),data:iso(a.data)};
  if(setor==='cadastro'){const f=Pipeline.missingDocs(p);return{motivo:f?'Falta: '+f.slice(0,90):'Conferir o cadastro',data:null}}
  if(setor==='prazos'&&(p.prazoReal||p.prazo))return{motivo:'Prazo anotado, a conferir',data:iso(p.prazoReal||p.prazo)};
  if(setor==='iniciais')return{motivo:'Preparar para distribuir',data:null};
  return{motivo:null,data:null};
}
function linha(p,setor,{comDestinos=true}={}){
  const w=porque(p,setor),u=ultimaDoDiario(p),nome=String(p.cliente||'').trim(),titulo=String(p.nome_oficial||p.nome||p.partes||'').trim();
  return{id:String(p.id),nome:nome||titulo||'Cliente a identificar',...(nome&&titulo&&plano(titulo)!==plano(nome)&&!digitos(titulo)?{caso:titulo.slice(0,120)}:{}),numero:String(p.numero||'').trim()||null,tribunal:p.tribunal||null,vara:p.vara||null,
    motivo:w.motivo,data:w.data,...(u?{ultima:u.data,ultima_texto:u.texto,...(u.diario?{do_diario:true}:{})}:{}),...(comDestinos?{destinos:destinos(p)}:{})};
}
// Para onde o caso pode ir de verdade, pela mesma regra que move.
function destinos(p){
  const de=Pipeline.stageOf(p);
  return SETORES.filter(s=>{if(s.codigo===de)return false;try{Pipeline.validateHandoff(p,s.codigo,{allowReopen:true});return true}catch{return false}}).map(s=>s.codigo);
}
const chip=(x,setor)=>['pericia','prazos'].includes(setor)?x.motivo:x.tribunal;
function ordenar(l,setor,hoje){
  const peso=x=>x.data?(x.data>=hoje?0:2):1;
  if(['pericia','prazos'].includes(setor))return l.sort((a,b)=>peso(a)-peso(b)||(peso(a)===0?a.data.localeCompare(b.data):peso(a)===2?b.data.localeCompare(a.data):0)||String(b.ultima||'').localeCompare(String(a.ultima||''))||a.nome.localeCompare(b.nome,'pt-BR'));
  return l.sort((a,b)=>String(b.ultima||'').localeCompare(String(a.ultima||''))||a.nome.localeCompare(b.nome,'pt-BR'));
}

function listar(processes,{setor,q='',filtro='',pagina=1,now=new Date()}={}){
  const s=SETORES.find(x=>x.codigo===String(setor||''));if(!s)throw erro('Setor não encontrado.',404);
  const hoje=DIA.format(now),todos=(processes||[]).filter(p=>p&&Pipeline.stageOf(p)===s.codigo),porId=new Map(todos.map(p=>[String(p.id),p]));
  let l=todos.map(p=>linha(p,s.codigo,{comDestinos:false}));
  const conta=new Map();for(const x of l){const c=chip(x,s.codigo);if(c)conta.set(c,(conta.get(c)||0)+1)}
  const filtros=conta.size>1?[...conta].sort((a,b)=>b[1]-a[1]).slice(0,8).map(([nome,total])=>({nome,total})):[];
  if(filtro)l=l.filter(x=>chip(x,s.codigo)===filtro);
  const palavras=plano(q).split(/\s+/).filter(Boolean),num=digitos(q);
  if(palavras.length)l=l.filter(x=>{const p=porId.get(x.id),quem=plano([x.nome,x.caso,x.tribunal,x.vara,x.motivo,p.partes,p.classe].join(' ')),onde=quem+' '+(x.numero||'');return palavras.every(w=>(/^\d{1,3}$/.test(w)?quem:onde).includes(w))||(num.length>=4&&digitos(p.numero).includes(num))});
  ordenar(l,s.codigo,hoje);
  const n=Math.max(1,Math.floor(Number(pagina))||1),fim=n*PASSO;
  return{ok:true,hoje,setor:s,total:todos.length,achados:l.length,pagina:n,mais:l.length>fim,filtros,itens:l.slice(fim-PASSO,fim).map(x=>({...x,destinos:destinos(porId.get(x.id))}))};
}

function visao(processes,{tarefas=[],conversas=null,ia='disponivel',tribunalLigado=false,now=new Date()}={}){
  const hoje=DIA.format(now),contas=Pipeline.summary(processes),revisar=tarefas.filter(t=>t.status==='aguardando_revisao').length,fazendo=tarefas.filter(t=>ABERTAS.has(t.status));
  const datas={pericia:[],prazos:[]},semDia={pericia:0,prazos:0};
  for(const p of processes||[]){const s=p&&Pipeline.stageOf(p);if(!datas[s])continue;const w=porque(p,s);if(w.data&&w.data>=hoje)datas[s].push(w.data);else if(!w.data)semDia[s]++}
  const nota=c=>{
    if(c==='recepcao')return conversas?(conversas===1?'1 conversa espera resposta':conversas+' conversas esperam resposta'):null;
    if(c==='revisao')return revisar?(revisar===1?'1 trabalho para revisar':revisar+' trabalhos para revisar'):null;
    if(c==='pecas'){const n=fazendo.filter(t=>doAgente(t,'Redação')).length;return n?n+' em produção':null}
    if(!datas[c])return null;const prox=datas[c].sort()[0];
    return[prox&&'a próxima em '+br(prox),semDia[c]&&semDia[c]+' sem o dia no Diário'].filter(Boolean).join(', ')||null;
  };
  const espera={recepcao:conversas||0,revisao:revisar};
  return{ok:true,hoje,total:contas.total,ia,setores:SETORES.map(s=>({...s,total:contas[s.codigo]||0,nota:nota(s.codigo),...(espera[s.codigo]?{espera:espera[s.codigo]}:{})})),
    agentes:AGENTES.map(({precisaTribunal,...a})=>({...a,setores:SETORES.filter(s=>s.agentes.includes(a.nome)).map(s=>s.codigo),fazendo:fazendo.filter(t=>doAgente(t,a.nome)).length,
      situacao:a.ia&&ia!=='disponivel'?'ia_parada':precisaTribunal&&!tribunalLigado?'sem_tribunal':'pronto'}))};
}
module.exports={SETORES,AGENTES,PASSO,listar,visao,destinos,linha};
