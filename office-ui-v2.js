(function(){
'use strict';
const $=(s,r=document)=>r.querySelector(s);
const esc=v=>(globalThis.lexFixText||String)(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const procs=()=>{try{return typeof getProcs==='function'?(getProcs()||[]):[]}catch{return[]}};
const prep=()=>{try{return typeof getPrep==='function'?(getPrep()||[]):[]}catch{return[]}};
const first=()=>{try{return String(typeof getResponsavel==='function'?getResponsavel():'').replace(/^dr\.?\s*/i,'').trim().split(/\s+/)[0]||'titular'}catch{return'titular'}};
const ico=(n,t)=>typeof lexIcone==='function'?lexIcone(n,t):'';
const go=p=>{if(typeof ir==='function')ir(p,null)};
const openProc=id=>{if(typeof abrirProc==='function')abrirProc(id)};
const days=p=>{const raw=p?.prazoReal||p?.prazo||p?.dataPrazo;if(!raw)return 9999;let d;if(/^\d{2}\/\d{2}\/\d{4}$/.test(raw)){const[a,b,c]=raw.split('/');d=new Date(+c,+b-1,+a)}else if(/^\d{4}-\d{2}-\d{2}$/.test(raw)){const[y,m,day]=raw.split('-');d=new Date(+y,+m-1,+day)}else d=new Date(raw);if(Number.isNaN(d.getTime()))return 9999;const n=new Date();n.setHours(0,0,0,0);d.setHours(0,0,0,0);return Math.round((d-n)/86400000)};
const active=p=>!/CONCLU|ARQUIV|ENTREGUE|GANHO|PERDIDO/i.test(String(p.status||''));
const CHAT_HISTORY_LIMIT=20;
let procTab='ativos',procQuery='',procSort='recentes',procPage=1,procView='clientes',procOpen=new Set(),procGroupShow={},prazoTab='todos',prazoPage=1,prazoQuery='',deadlineServerState=[];
const PROC_PAGE_SIZE=40,DEADLINE_PAGE_SIZE=40;
const PROC_GROUP_PAGE=25,PROC_GROUP_ROWS=30;
let navCurrent=null,navTrail=[],navRestoring=false;
// Quem rola muda com a tela e o aparelho (a caixa da tela, a página): vale para todas. Sem isto, a tela nova abria no meio da anterior.
const roladores=()=>{const l=new Set();for(let e=document.getElementById?.('content');e;e=e.parentElement)l.add(e);if(document.scrollingElement)l.add(document.scrollingElement);return[...l]};
window.lexRolagem=function(v){const l=roladores();if(v===undefined)return Math.max(0,...l.map(e=>e.scrollTop||0));for(const e of l)if((e.scrollTop||0)!==v)e.scrollTop=v};
// Aviso da tela anterior não fica por cima da nova; o que ainda oferece Desfazer continua até o fim do tempo dele.
const aoTopo=()=>{window.lexRolagem(0);const b=document.querySelector?.('body>.lex-fz-barra');if(b&&!b.querySelector('[data-desfazer]'))b.remove()};
function navMark(view){
  if(navRestoring){navCurrent=view;navRestoring=false;aoTopo();return}
  if(navCurrent===view)return;
  aoTopo();
  if(navCurrent)navTrail.push(navCurrent);
  if(navTrail.length>20)navTrail=navTrail.slice(-20);
  navCurrent=view;
}
function navGo(view){
  const map={home:()=>window.lexHome(),processos:()=>window.lexProcessos(),publicacoes:()=>window.lexPublicacoes(),conversas:()=>window.lexChannel('all'),recibos:()=>window.lexRecibos(),prazos:()=>window.lexPrazos(),lex:()=>window.lexChat(),mais:()=>window.lexMais(),tarefas:()=>window.lexTarefas(),setores:()=>window.lexSetores(),setor:()=>window.lexSetor(),agentes:()=>window.lexAgentes(),ficha:()=>window.lexDossierOpen(),pedidos:()=>window.lexPedidos(),pedido:()=>window.lexPedido(),'pedido-aberto':()=>window.lexVerPedido()};
  (map[view]||map.home)();
}
window.lexNavMarca=navMark;
window.lexBack=function(){const target=navTrail.pop()||'home';navRestoring=true;navGo(target)};
// Lista contínua: "page" é quantas levas já estão na tela. Descer até o fim (ou tocar no botão)
// traz a próxima leva embaixo, sem trocar de página e sem perder o lugar.
function pageSlice(list,page,size){
  const total=list.length,pages=Math.max(1,Math.ceil(total/size)),safe=Math.min(Math.max(1,page),pages),end=Math.min(safe*size,total);
  return{items:list.slice(0,end),page:safe,pages,total,start:0,end,size};
}
function pagerHtml(meta,kind,nome=['resultado','resultados']){
  const falta=meta.total-meta.end;
  if(falta<=0)return '<div class="lex-list-meta"><span>'+meta.total+' '+nome[meta.total===1?0:1]+'</span></div>';
  return '<div class="lex-mais-lista"><button type="button" data-lex-mais onclick="'+kind+'('+(meta.page+1)+')">Mostrar mais '+Math.min(meta.size,falta)+'</button><span>'+meta.end+' de '+meta.total+' '+nome[1]+'</span></div>';
}
// Chegou perto do fim da lista: puxa a próxima leva sozinho. Sem suporte no navegador, fica o botão.
let maisVigia=null;
function vigiarFimDaLista(){
  maisVigia?.disconnect?.();maisVigia=null;
  const b=document.querySelector?.('[data-lex-mais]');
  if(!b||typeof IntersectionObserver!=='function')return;
  maisVigia=new IntersectionObserver(es=>{if(es.some(e=>e.isIntersecting)&&b.isConnected){maisVigia?.disconnect?.();b.click()}},{rootMargin:'320px 0px'});
  maisVigia.observe(b);
}
const buscaHtml=(id,valor,dica,acao)=>'<div class="lex-search lex-busca-fixa"><span>'+ico('buscar',18)+'</span><input id="'+id+'" type="search" autocomplete="off" value="'+esc(valor)+'" placeholder="'+dica+'" aria-label="'+dica+'" oninput="'+acao+'(this.value)"></div>';

function chatHistoryKey(id){return 'lex_chat_history_'+(id?'process_'+String(id):'general')}
function loadChatHistory(id){try{const raw=sessionStorage.getItem(chatHistoryKey(id));const items=raw?JSON.parse(raw):[];if(!Array.isArray(items))return[];return items.filter(m=>m&&(m.role==='user'||m.role==='assistant')&&typeof m.content==='string'&&m.content.trim()).slice(-CHAT_HISTORY_LIMIT)}catch{return[]}}
function saveChatHistory(id,items){try{const clean=(Array.isArray(items)?items:[]).filter(m=>m&&(m.role==='user'||m.role==='assistant')&&typeof m.content==='string'&&m.content.trim()).slice(-CHAT_HISTORY_LIMIT);sessionStorage.setItem(chatHistoryKey(id),JSON.stringify(clean))}catch{}}
function chatHistoryHtml(id){return loadChatHistory(id).map(m=>'<div class="lex-msg '+(m.role==='user'?'me':'bot')+'">'+esc(m.content)+'</div>').join('')}

function bot(size='lg'){return '<div class="lex-bot '+size+'"><span class="ant"></span><div class="head"><i></i><i></i><b>LEX</b></div></div>'}
function applyTheme(day){
  document.body.classList.toggle('lex-day',!!day);
  document.body.classList.toggle('dia',!!day);
  document.body.classList.toggle('noite',!day);
  localStorage.setItem('lex_commercial_theme',day?'day':'night');
  localStorage.setItem('lex_tema',day?'dia':'noite');
  const btn=document.getElementById('tema-btn');if(btn)btn.textContent=day?'Modo escuro':'Modo claro';
}
function themeInit(){const modern=localStorage.getItem('lex_commercial_theme'),legacy=localStorage.getItem('lex_tema');const day=modern?modern==='day':legacy?legacy==='dia':document.body.classList.contains('dia');applyTheme(day)}
window.lexToggleTheme=function(){applyTheme(!document.body.classList.contains('lex-day'))};

function disableLegacySweep(){
  try{window.varreduraInicial=function(){return false}}catch{}
  const removeSweep=()=>document.getElementById('varredura-overlay')?.remove();
  removeSweep();let tries=0;const timer=setInterval(()=>{removeSweep();if(++tries>=12)clearInterval(timer)},250);
}
function syncLegacyThemeButton(){
  if(typeof window.alternarTema==='function'&&!window.alternarTema.__commercialSync){
    const old=window.alternarTema;
    window.alternarTema=function(){old.apply(this,arguments);applyTheme(document.body.classList.contains('dia'))};
    window.alternarTema.__commercialSync=true;
  }
}
// Telas da barra de baixo não têm "voltar": já se troca de uma para outra num toque.
const RAIZ=new Set(['home','publicacoes','lex','conversas','prazos']);
function dock(on){return typeof lexDock==='function'?lexDock(on):''}
function shell(title,body,on){const host=$('#content');if(!host)return;document.body.classList.add('lex-commercial');const back=!!navCurrent&&!RAIZ.has(navCurrent);host.innerHTML='<main class="lex-screen">'+(typeof lexTopo==='function'?lexTopo({voltar:back?'lexBack()':''}):'')+body+dock(on)+'</main>';const t=$('#page-title');if(t)t.textContent=title}
function badge(d){if(d===9999)return '';if(d<0)return '<em class="late">Vencido</em>';if(d===0)return '<em class="urgent">Prazo hoje</em>';if(d<=2)return '<em class="urgent">'+d+' dias</em>';if(d<=7)return '<em class="soon">'+d+' dias</em>';return '<em class="ok">Em curso</em>'}
function procRows(list,opts){return list.map(p=>procLine(p,opts)).join('')||'<div class="lex-empty">Nenhum processo encontrado.</div>'}
// Carteira: cliente é o campo cliente ou o que vem antes de " — " / " x " no nome.
const PROC_SEP=/\s+[—–-]\s+|\s+(?:x|×|vs\.?|versus)\s+/i;
function procClient(p){const c=String((globalThis.lexFixText||String)(p?.cliente||(p?.grupo&&!/^outros$/i.test(p.grupo)?p.grupo:''))).trim();if(c)return c;const n=String((globalThis.lexFixText||String)(p?.nome||'')).trim(),m=n.split(PROC_SEP);return m.length>1&&m[0].trim().length>=2?m[0].trim():''}
function procKey(name){return String(name||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/\s+/g,' ').trim()}
function processOfficial(p){return !!(p?.last_court_sync_at||p?.partes_verificadas_em||p?.cadastro_conferido==='tribunal'||p?.numero_verificado_fonte==='pje')}
function trustedDeadline(p){return p?.deadline_truth===true||p?.prazo_confirmado===true||deadlineConfirmed(p)}
function procTitle(p,client){if(judicial(p)&&active(p)&&!processOfficial(p)){const num=procShortNum(p);return num?'Processo '+num+', a conferir':'Processo a conferir'}const n=String((globalThis.lexFixText||String)(p.nome_oficial||p.nome||p.partes||'Processo')).trim();if(!client)return n;const rest=n.slice(0,client.length).toLowerCase()===client.toLowerCase()?n.slice(client.length).replace(/^\s*(?:[—–-]|x|×|vs\.?|versus)\s+/i,'').trim():n;return rest||n}
function procShortNum(p){const m=String(p.numero||'').match(/^\s*(\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4})/);return m?m[1]:''}
function procLine(p,opts){const d=trustedDeadline(p)?days(p):9999,num=procShortNum(p),where=p.tribunal||p.vara||p.area||'',unverified=judicial(p)&&active(p)&&!processOfficial(p),tone=unverified?'soon':d<0?'late':d<=2?'urgent':d<=7?'soon':active(p)?'ok':'done';
  // Linha enxuta: bolinha de estado, título, número e UM botão "falar com o LEX sobre este".
  return '<div class="lex-proc-line"><button class="open" onclick="lexOpenProc(\''+esc(String(p.id))+'\')"><i class="dot '+tone+'"></i><span class="txt"><strong>'+esc(procTitle(p,opts?.client))+'</strong><small>'+(num?(cnjOk(num)||!judicial(p)?'<code>'+esc(num)+'</code>':'<span class="nocnj">nº CNJ inválido</span>'):'<span class="nocnj">'+(judicial(p)?'sem nº CNJ':'administrativo')+'</span>')+(where?' · '+esc(where):'')+(unverified?' · <span class="nocnj">dados não conferidos no tribunal</span>':'')+'</small></span>'+(d<9999?'<span class="chips">'+badge(d)+'</span>':'')+'</button><button class="lex" onclick="lexChat(\''+esc(String(p.id))+'\')" aria-label="Falar com o LEX sobre este processo" title="Falar com o LEX sobre este processo">◉</button></div>'}
function procUrgency(list){const r={vencidos:0,hoje:0,semana:0};for(const p of list){if(!active(p)||!trustedDeadline(p))continue;const d=days(p);if(d<0)r.vencidos++;else if(d===0)r.hoje++;else if(d<=7)r.semana++}return r}
function procGroups(list){const map=new Map();for(const p of list){const name=procClient(p),key=procKey(name)||'~';if(!map.has(key))map.set(key,{key,name:name||'Sem cliente identificado',items:[]});map.get(key).items.push(p)}
  const groups=[],single=[];for(const g of map.values()){if(g.key!=='~'&&g.items.length>1)groups.push(g);else single.push(...g.items)}
  const byUrgency=(a,b)=>(active(a)&&trustedDeadline(a)?days(a):99999)-(active(b)&&trustedDeadline(b)?days(b):99999);
  for(const g of groups){g.u=procUrgency(g.items);g.items.sort(byUrgency)}
  groups.sort((a,b)=>b.u.vencidos-a.u.vencidos||b.u.hoje-a.u.hoje||b.u.semana-a.u.semana||b.items.length-a.items.length||a.name.localeCompare(b.name,'pt-BR'));
  if(single.length)single.sort(byUrgency),groups.push({key:'~outros',name:groups.length?'Demais clientes':'Processos',items:single,u:procUrgency(single),rest:true});
  return groups}
function initials(n){return String(n||'?').replace(/[^\p{L}\p{N}\s]/gu,'').trim().split(/\s+/).slice(0,2).map(w=>w[0]||'').join('').toUpperCase()||'?'}
function procGroupHtml(g){const open=procOpen.has(g.key),u=g.u,chips=(u.vencidos?'<em class="late">'+u.vencidos+' vencido'+(u.vencidos>1?'s':'')+'</em>':'')+(u.hoje?'<em class="urgent">'+u.hoje+' hoje</em>':'')+(u.semana?'<em class="soon">'+u.semana+' na semana</em>':'');
  const show=procGroupShow[g.key]||PROC_GROUP_ROWS,rows=open?g.items.slice(0,show):[];
  return '<section class="lex-proc-group'+(open?' open':'')+(u.vencidos||u.hoje?' hot':'')+'"><button class="head" aria-expanded="'+open+'" onclick="lexToggleProcGroup(\''+esc(g.key)+'\')"><span class="ava">'+(g.rest?ico('processos',18):esc(initials(g.name)))+'</span><span class="who"><strong>'+esc(g.name)+'</strong><small>'+g.items.length+' processo'+(g.items.length>1?'s':'')+'</small></span><span class="chips">'+chips+'</span><b>'+(open?'⌃':'⌄')+'</b></button>'
    +(open?'<div class="rows">'+procRows(rows,{client:g.rest?'':g.name})+(g.items.length>show?'<button class="more" onclick="lexMoreProcGroup(\''+esc(g.key)+'\')">Mostrar mais '+Math.min(PROC_GROUP_ROWS,g.items.length-show)+' de '+(g.items.length-show)+' restantes</button>':'')+'</div>':'')+'</section>'}
function procListHtml(list){
  if(procView==='clientes'&&!procQuery&&!['vencidos','hoje','semana','semcnj'].includes(procTab)){
    const groups=procGroups(list),meta=pageSlice(groups,procPage,PROC_GROUP_PAGE);procPage=meta.page;
    if(groups.length===1&&!procOpen.has(groups[0].key))procOpen.add(groups[0].key);
    return meta.items.map(procGroupHtml).join('')||'<div class="lex-empty">Nenhum processo encontrado.</div>';
  }
  const meta=pageSlice(list,procPage,PROC_PAGE_SIZE);procPage=meta.page;
  return '<div class="lex-proc-flat">'+procRows(meta.items)+'</div>'+pagerHtml(meta,'lexSetProcPage')}
function procGroupPager(list){if(procView!=='clientes'||procQuery||['vencidos','hoje','semana','semcnj'].includes(procTab))return'';const meta=pageSlice(procGroups(list),procPage,PROC_GROUP_PAGE);return meta.pages>1?pagerHtml(meta,'lexSetProcPage',['cliente','clientes']):''}
function processUpdatedAt(p){const raw=p?.atualizado_em||p?.ultima_atualizacao||p?.updated_at||p?.criado_em||'';const ms=Date.parse(raw);return Number.isFinite(ms)?ms:0}
function filteredProcesses(){
  let list=procs();
  if(procTab==='ativos')list=list.filter(active);
  else if(procTab==='prazos')list=list.filter(p=>trustedDeadline(p)&&days(p)<9999);
  else if(procTab==='arquivados')list=list.filter(p=>!active(p));
  else if(procTab==='vencidos')list=list.filter(p=>active(p)&&trustedDeadline(p)&&days(p)<0);
  else if(procTab==='hoje')list=list.filter(p=>active(p)&&trustedDeadline(p)&&days(p)===0);
  else if(procTab==='semana')list=list.filter(p=>active(p)&&trustedDeadline(p)&&days(p)>0&&days(p)<=7);
  else if(procTab==='semcnj')list=list.filter(cnjProblem);
  if(procQuery)list=list.filter(p=>[p.nome,p.numero,p.partes,p.assunto,p.area,p.tribunal,p.status,p.responsavel,p.cliente].join(' ').toLowerCase().includes(procQuery));
  if(procSort==='nome')list=[...list].sort((a,b)=>String(a.nome||a.partes||'').localeCompare(String(b.nome||b.partes||''),'pt-BR'));
  else if(procSort==='numero')list=[...list].sort((a,b)=>String(a.numero||'').localeCompare(String(b.numero||''),'pt-BR'));
  else list=[...list].sort((a,b)=>processUpdatedAt(b)-processUpdatedAt(a)||String(a.nome||a.partes||'').localeCompare(String(b.nome||b.partes||''),'pt-BR'));
  // Filtros de prazo: o mais atrasado primeiro.
  if(['prazos','vencidos','hoje','semana'].includes(procTab))list.sort((a,b)=>days(a)-days(b));
  return list
}
function renderProcessList(){
  const h=$('#lex-proc-list');if(!h)return;
  const list=filteredProcesses();
  h.innerHTML=procListHtml(list)+procGroupPager(list);
  const summary=$('#lex-proc-summary');if(summary)summary.innerHTML=procSummary(list,['vencidos','hoje','semana','semcnj'].includes(procTab));
  vigiarFimDaLista();
}
function setDeadlineServerState(work){deadlineServerState=Array.isArray(work?.prazos?.todos)?work.prazos.todos.filter(x=>x?.deadline_legal_truth===true&&x?.case_id!=null):[]}
// Prazos confirmados no servidor por processo (um processo pode ter vários: um por intimação).
function deadlineTruthMap(){const m=new Map();for(const x of deadlineServerState){const k=String(x.case_id);if(!m.has(k))m.set(k,[]);m.get(k).push(x)}return m}
// Mantida pelo contrato de prazos (test/commercial-ui-corrections); usada por trustedDeadline().
function deadlineConfirmed(p){return deadlineTruthMap().has(String(p?.id))}
function deadlineItems(){const trusted=deadlineTruthMap();return procs().flatMap(p=>{const ts=trusted.get(String(p.id));if(ts&&ts.length)return ts.map(t=>{const d=Number(t.days_to_due);return{p,d:Number.isFinite(d)?d:9999,confirmed:true,due:t.prazo||null,djen:t.djen_id_origem||null}});return[{p,d:days(p),confirmed:false,due:null}]}).filter(x=>x.d<9999).sort((a,b)=>a.d-b.d)}
// Prazo estimado: o que saiu no Diário e ninguém confirmou. Entra na mesma lista, pela data mais cedo e com o rótulo.
let prazoEstimados=null;
function estimadoItens(){const e=prazoEstimados;if(!e)return[];const item=(x,d)=>({p:{id:x.processo_id,nome:x.processo||x.numero||'Processo a conferir',numero:x.numero,tribunal:x.tribunal},d,confirmed:false,estimado:true,due:x.quando,djen:x.djen_id,saiu:x.saiu,dias:x.dias,semTexto:x.sem_texto});
  return[...(e.sem_texto||[]).map(x=>item(x,-1e6)),...(e.estimados||[]).map(x=>item(x,Number(x.falta)))]}
function prazosDaTela(){return[...deadlineItems(),...estimadoItens()].sort((a,b)=>a.d-b.d)}
function deadlineBuckets(all=deadlineItems()){return{estimados:all.filter(x=>x.estimado),revisar:all.filter(x=>!x.confirmed&&!x.estimado),vencidos:all.filter(x=>x.confirmed&&x.d<0),hoje:all.filter(x=>(x.confirmed||x.estimado)&&x.d===0),dias7:all.filter(x=>(x.confirmed||x.estimado)&&x.d>0&&x.d<=7),todos:all}}
function deadlineVisible(all=prazosDaTela()){const b=deadlineBuckets(all);return prazoTab==='estimados'?b.estimados:prazoTab==='revisar'?b.revisar:prazoTab==='vencidos'?b.vencidos:prazoTab==='hoje'?b.hoje:prazoTab==='7dias'?b.dias7:b.todos}
const prazoAchado=x=>{const q=simples(prazoQuery);return!q||simples([x.p.nome,x.p.nome_oficial,x.p.cliente,x.p.partes,x.p.numero,x.djen].join(' ')).includes(q)||(/\d{4,}/.test(q)&&String(x.p.numero||'').replace(/\D/g,'').includes(q.replace(/\D/g,'')))};
function simples(t){return String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()}
function prazoListaHtml(){const page=pageSlice(deadlineVisible().filter(prazoAchado),prazoPage,DEADLINE_PAGE_SIZE);prazoPage=page.page;
  return '<div class="lex-timeline">'+deadlineRows(page.items,prazoQuery?'Nenhum prazo com “'+prazoQuery+'” nesta aba.':undefined)+'</div>'+pagerHtml(page,'lexSetPrazoPage',['prazo','prazos'])}
function deadlineEmptyMessage(){return prazoTab==='estimados'?'Nenhuma publicação com data estimada esperando você.':prazoTab==='revisar'?'Nenhum prazo esperando conferência.':prazoTab==='vencidos'?'Nenhum prazo confirmado está vencido.':prazoTab==='hoje'?'Nenhum prazo vence hoje.':prazoTab==='7dias'?'Nenhum prazo vence nos próximos 7 dias.':'Nenhum prazo cadastrado.'}
function estimadoRow(x){const br=v=>diarioData(v).slice(0,5),id=diarioId(x.djen);
  return'<button class="lex-pz" onclick="'+(id?'lexPubAbrir(\''+id+'\')':'lexPublicacoes()')+'"><span class="dia">'+esc(x.semTexto?'sem data':br(x.due))+'</span><span class="ato">'+esc(x.p.nome)+'</span><span class="caso">'+esc([x.p.numero,x.p.tribunal,'saiu em '+br(x.saiu),x.semTexto?'sem o texto no Diário: abra os autos':x.dias?x.dias+' dias':null].filter(Boolean).join(' · '))+'</span><span class="lex-resta perto">'+(x.semTexto?'abrir autos':'estimado, '+(x.d===0?'hoje':x.d===1?'falta 1 dia':'faltam '+x.d+' dias'))+'</span></button>'}
function deadlineRows(list,emptyMessage=deadlineEmptyMessage()){return list.map(x=>{if(x.estimado)return estimadoRow(x);const legacy=!x.confirmed,br=v=>{const m=String(v||'').match(/^(\d{4})-(\d{2})-(\d{2})/);return m?m[3]+'/'+m[2]+'/'+m[1]:String(v||'')},data=br(x.due||x.p.prazoReal||x.p.prazo||''),
  resta=legacy?'<span class="lex-resta perto">a conferir</span>':x.d<0?'<span class="lex-vencido">vencido</span>':x.d===0?'<span class="lex-resta perto">hoje</span>':'<span class="lex-resta'+(x.d<=2?' perto':'')+'">'+(x.d===1?'falta 1 dia':'faltam '+x.d+' dias')+'</span>',
  meta=legacy?'Anotado no LEX, ainda não conferido no tribunal':[x.p.numero,x.p.tribunal,x.djen?'intimação nº '+x.djen:null].filter(Boolean).join(' · ');
  return'<button class="lex-pz" onclick="lexOpenProc(\''+esc(String(x.p.id))+'\')"><span class="dia">'+esc(data.slice(0,5)||'sem data')+'</span><span class="ato">'+esc(x.p.nome||x.p.numero||'Processo')+'</span><span class="caso">'+esc(meta)+'</span>'+resta+'</button>'}).join('')||'<p class="lex-vazio">'+esc(emptyMessage)+'</p>'}
function deadlineOrganizeCommand(){
  const critical=deadlineItems().filter(x=>!x.confirmed||x.d<=7).slice(0,30);
  if(!critical.length)return'Confira os prazos e diga se há alguma pendência que espera por mim. Não invente prazo nem vencimento.';
  const rows=critical.map(x=>{const id=(x.p.numero||'sem número')+' · '+(x.p.nome||x.p.partes||'Processo');if(!x.confirmed)return'- '+id+' · PRAZO A CONFERIR NO TRIBUNAL · data cadastrada '+(x.p.prazoReal||x.p.prazo||'não informada');return'- '+id+' · '+(x.d<0?'VENCIDO HÁ '+Math.abs(x.d)+' DIAS':x.d===0?'VENCE HOJE':'VENCE EM '+x.d+' DIAS')}).join('\n');
  return'Organize estes prazos por urgência e diga o que eu preciso fazer primeiro. Prazo a conferir é só anotação: não o trate como confirmado nem como vencido. Não altere datas.\n\n'+rows;
}
window.lexOrganizeDeadlines=function(){
  const command=deadlineOrganizeCommand();
  try{window.lexSelectChatProcess?.('')}catch{}
  if(typeof window.lexChat!=='function')return;
  window.lexChat('');
  setTimeout(()=>{
    const input=document.getElementById('lex-chat-input');
    if(!input){if(typeof window.toast==='function')window.toast('Não consegui abrir o LEX com os prazos.','erro');return}
    input.value=command;
    const form=input.closest('form');
    if(form&&typeof form.requestSubmit==='function')form.requestSubmit();
    else if(typeof window.lexSendChat==='function')window.lexSendChat({preventDefault(){}});
  },100);
}
// Número CNJ: dígito verificador (Res. CNJ 65/2008, mod 97). Mesmo cálculo do servidor (lib/carteira-audit.js).
function cnjOk(d){d=String(d||'').replace(/\D/g,'');if(d.length!==20||typeof BigInt!=='function')return d.length===20;const r=Number(BigInt(d.slice(0,7)+d.slice(9)+'00')%97n);return String(98-r).padStart(2,'0')===d.slice(7,9)}
function judicial(p){return !/administr|extrajud|consult/i.test(String(p?.tipo||'')+' '+String(p?.setor||''))}
function cnjProblem(p){if(!active(p)||!judicial(p))return false;const n=procShortNum(p);return !n||!cnjOk(n)}
window.lexAskLex=function(text){try{window.lexSelectChatProcess?.('')}catch{}if(typeof window.lexChat!=='function')return;window.lexChat('');setTimeout(()=>{const input=document.getElementById('lex-chat-input');if(!input)return;input.value=String(text||'');const form=input.closest('form');if(form&&typeof form.requestSubmit==='function')form.requestSubmit();else if(typeof window.lexSendChat==='function')window.lexSendChat({preventDefault(){}})},100)};
// Diário e tribunais: a OAB liga o Diário; o acesso ao tribunal, quem liga é o próprio advogado.
const ONDE_CNJ={406:'TRF6',401:'TRF1',813:'TJMG',807:'TJDFT',809:'TJGO',826:'TJSP'};
function tribCartao(t,quantos){
  const q=quantos[t.sigla]||0,ligado=t.situacao==='ligado',tem=ligado||t.situacao==='parado',b=(a,x,c='lex-oab-sec')=>'<button type="button" class="'+c+'" data-trib="'+a+'" data-sigla="'+esc(t.sigla)+'" aria-label="'+esc(x+' '+t.sigla)+'">'+x+'</button>';
  const linha=ligado?(t.falha?'A última leitura falhou: '+t.falha:t.ultima_leitura?(t.esperando?t.esperando+(t.esperando===1?' intimação espera':' intimações esperam')+' por você no tribunal':'Nenhuma intimação esperando')+'. Lido em '+pubHora(t.ultima_leitura)+'.':'Ligado. Ainda não li a lista.'):t.situacao==='pode_ligar'?'Pronto para o advogado ligar.':t.motivo||'';
  return'<li class="lex-trib"><div><b>'+esc(t.sigla)+'</b><span class="lex-conn '+(ligado?'on':'off')+'">'+(ligado?'Ligado':t.situacao==='parado'?'Parado':t.situacao==='pode_ligar'?'Pode ligar':'Ainda não dá')+'</span></div>'
    +'<small>'+esc(t.nome)+' · '+esc(t.sistema)+(q?' · '+q.toLocaleString('pt-BR')+(q===1?' processo':' processos'):'')+'</small><p>'+esc(linha)+'</p>'
    +(t.situacao==='pode_ligar'?b('ligar','Ligar','lex-oab-go'):tem?'<div class="lex-trib-acoes">'+(ligado?b('parar','Parar'):b('voltar','Voltar a ler'))+b('apagar','Apagar acesso')+'</div>':'')+'</li>';
}
function tribHtml(d,erro){
  if(erro)return'<div class="lex-warning">Não consegui ver os tribunais agora: '+esc(erro)+'</div>';
  const l=Array.isArray(d?.tribunais)?d.tribunais:[],on=l.filter(t=>t.situacao==='ligado'),quantos={};
  for(const p of procs()){const s=ONDE_CNJ[procShortNum(p).replace(/\D/g,'').slice(13,16)];if(s)quantos[s]=(quantos[s]||0)+1}
  return'<span class="lex-conn '+(on.length?'on':'off')+'">'+esc(on.length?'Ligado: '+on.map(t=>t.sigla).join(', '):'Nenhum tribunal ligado')+'</span>'
    +'<p>Com o acesso do advogado, o LEX vê a lista de intimações que esperam por ele no tribunal. Lê só a lista e não abre o texto, porque abrir dá ciência. Sem isso, as publicações chegam pelo Diário.</p>'
    +'<ul class="lex-tribs">'+l.map(t=>tribCartao(t,quantos)).join('')+'</ul><div class="lex-oab-out" id="lex-trib-out" role="status"></div>';
}
let tribDados=null;
function tribPinta(d){tribDados=d;const el=document.getElementById('lex-tribunais');if(el)el.innerHTML=tribHtml(d)}
function tribLigar(sigla){
  const t=tribDados?.tribunais.find(x=>x.sigla===sigla);if(!t)return;const s=window.lexSheet('Ligar o '+sigla);
  s.body.innerHTML='<div class="lex-oab"><p>Quem preenche é o próprio advogado, com o CPF e a senha que ele usa no '+esc(t.sistema)+' do '+esc(sigla)+'.</p>'
    +'<label for="lex-trib-cpf">CPF do advogado</label><input id="lex-trib-cpf" inputmode="numeric" autocomplete="off" maxlength="14">'
    +'<label for="lex-trib-senha">Senha do tribunal</label><input id="lex-trib-senha" type="password" autocomplete="new-password" maxlength="200">'
    +'<label class="lex-trib-ok"><input type="checkbox" id="lex-trib-sim"><span>Este acesso é meu e autorizo o LEX a ler a lista das minhas intimações neste tribunal.</span></label>'
    +'<p>A senha fica guardada cifrada e não aparece em nenhuma tela. Dá para parar ou apagar quando quiser.</p>'
    +'<button type="button" class="lex-oab-go">Ligar o '+esc(sigla)+'</button><div class="lex-oab-out" role="status"></div></div>';
  const q=x=>s.body.querySelector(x),bt=q('.lex-oab-go'),out=q('.lex-oab-out'),cpf=q('#lex-trib-cpf'),senha=q('#lex-trib-senha'),sim=q('#lex-trib-sim');
  const dizer=(x,c='erro')=>{out.className='lex-oab-out '+c;out.textContent=x};
  bt.addEventListener('click',async()=>{
    if(cpf.value.replace(/\D/g,'').length!==11)return dizer('Escreva os 11 números do CPF.');if(!senha.value)return dizer('Escreva a senha.');if(!sim.checked)return dizer('Marque a autorização para ligar.');
    bt.disabled=true;dizer('Conferindo com o tribunal…','');
    try{const d=await lexApi('/api/escritorio/tribunais',{method:'POST',body:JSON.stringify({acao:'ligar',sigla,cpf:cpf.value,senha:senha.value,autorizo:true}),timeoutMs:90000});cpf.value='';senha.value='';s.close();tribPinta(d)}
    catch(e){dizer(e?.message||'Não consegui ligar agora.')}finally{senha.value='';bt.disabled=false}
  });
}
document.addEventListener('click',async e=>{
  const b=e.target.closest?.('[data-trib]');if(!b)return;const {trib:acao,sigla}=b.dataset;if(acao==='ligar')return tribLigar(sigla);
  if(acao==='apagar'&&b.dataset.certeza!=='1'){b.dataset.certeza='1';b.textContent='Toque de novo para apagar';return}
  b.disabled=true;try{tribPinta(await lexApi('/api/escritorio/tribunais',{method:'POST',body:JSON.stringify({acao,sigla}),timeoutMs:90000}))}
  catch(err){b.disabled=false;const o=document.getElementById('lex-trib-out');if(o){o.className='lex-oab-out erro';o.textContent=err?.message||'Não consegui agora.'}}
});
window.lexOab=async function(){
  navMark('mais');let atuais=[],diario={},erro='',trib=null,erroTrib='';
  await Promise.all([
    lexApi('/api/escritorio/oab').then(d=>{atuais=Array.isArray(d.oabs)?d.oabs:[];diario=d.diario||{}},e=>{erro=e?.message||'servidor indisponível'}),
    lexApi('/api/escritorio/tribunais').then(d=>{trib=d},e=>{erroTrib=e?.message||'servidor indisponível'})]);
  const lista=atuais.map(o=>o.oab+'/'+o.uf).join(', ');tribDados=trib;
  const vias=['pela OAB',diario.numero&&'pelo número de cada processo',diario.nome&&'pelo nome do advogado'].filter(Boolean),por=vias.length>1?vias.slice(0,-1).join(', ')+' e '+vias.at(-1):vias[0];
  const body='<div class="lex-page-head"><div><small>Conexões</small><h1>Diário e tribunais</h1></div></div>'
    +(erro?'<div class="lex-warning">Não consegui ler as conexões: '+esc(erro)+'</div>':'')
    +'<section class="lex-oab"><h2>Diário de Justiça</h2><span class="lex-conn '+(lista?'on':'off')+'">'+esc(lista?'OAB ligada: '+lista:'Nenhuma OAB ligada')+'</span>'
    +'<p>'+(lista?'O LEX lê o Diário todos os dias '+por+'. Cada publicação vai para o processo dela.':'Ligue a OAB para o LEX ler o Diário todos os dias.')+'</p>'
    +'<label for="lex-oab-in">OAB (mais de uma, separe por vírgula)</label><input id="lex-oab-in" inputmode="text" autocomplete="off" placeholder="123456/MG, 65432/DF" value="'+esc(lista)+'">'
    +'<button class="lex-oab-go" onclick="lexOabSave()">'+(lista?'Atualizar OAB e buscar publicações':'Ligar OAB e buscar publicações')+'</button>'
    +'<div id="lex-oab-out" class="lex-oab-out" role="status"></div></section>'
    +'<section class="lex-oab"><h2>Tribunais</h2><div id="lex-tribunais">'+tribHtml(trib,erroTrib)+'</div></section>';
  shell('Diário e tribunais',body,'mais');
};
window.lexOabSave=async function(){
  const input=$('#lex-oab-in'),out=$('#lex-oab-out'),btn=$('.lex-oab-go');const v=String(input?.value||'').trim();
  if(!v){if(out)out.textContent='Digite a OAB, por exemplo 123456/MG.';return}
  if(btn){btn.disabled=true;btn.textContent='Ligando e lendo o Diário…'}
  try{const d=await lexApi('/api/escritorio/oab',{method:'POST',body:JSON.stringify({oab:v}),timeoutMs:120000});if(out){out.textContent=d.mensagem||'OAB ligada.';out.className='lex-oab-out '+(d.djen&&d.djen.ok===false?'erro':'ok')}}
  catch(e){if(out){out.textContent='Não liguei: '+(e?.message||'erro');out.className='lex-oab-out erro'}}
  finally{if(btn){btn.disabled=false;btn.textContent='Atualizar OAB e buscar publicações'}}
};
// Equipe: cada pessoa com login próprio. Desativar corta o acesso na hora.
window.lexEquipe=async function(msg){
  navMark('mais');let contas=[],erro='',pode=false,desligado=false;
  try{const d=await lexApi('/api/equipe');contas=Array.isArray(d.contas)?d.contas:[];pode=d.pode_gerenciar===true;desligado=d.login_compartilhado_desligado===true}catch(e){erro=e?.message||'sem acesso'}
  const papel=p=>p==='admin'?'Administrador ou advogado':'Secretária';
  const linhas=contas.length?contas.map(c=>'<div class="lex-eq-row'+(c.ativo?'':' off')+'"><div><strong>'+esc(c.nome)+'</strong><small>'+esc(c.email)+' · '+papel(c.papel)+(c.senior?' · sênior':'')+(c.oab?' · OAB '+esc(c.oab):'')+(c.ativo?'':' · desativada')+'</small></div>'+(pode&&c.ativo?'<span class="lex-eq-acoes"><button onclick="lexEquipeSenhaProvisoria(\''+esc(c.id)+'\',\''+esc(c.nome).replace(/'/g,'')+'\')">Senha provisória</button> <button onclick="lexEquipeDesativar(\''+esc(c.id)+'\',\''+esc(c.nome).replace(/'/g,'')+'\')">Desativar</button></span>':'')+'</div>').join(''):'<p class="lex-eq-vazio">Nenhuma conta individual ainda.</p>';
  const body='<div class="lex-page-head"><div><small>Acesso</small><h1>Equipe</h1></div></div>'
    +(erro?'<div class="lex-warning">'+esc(erro)+'</div>':'')
    +(msg?'<div class="lex-eq-msg" role="status">'+esc(msg)+'</div>':'')
    +(erro?'':'<section class="lex-oab"><h2>Contas</h2>'+linhas+(pode?'':'<p>Só o advogado sênior cria ou desativa contas.</p>')+'</section>')
    +(pode?'<section class="lex-oab"><h2>Login compartilhado</h2>'
      +'<p>'+(desligado?'Desligado: só entra quem tem conta individual.':'Ligado: quem souber a senha única do perfil ainda entra. Quando todos tiverem conta, desligue: quem sair do escritório perde o acesso.')+'</p>'
      +'<button class="'+(desligado?'lex-oab-sec':'lex-oab-go')+'" onclick="lexEquipeLoginCompartilhado('+(!desligado)+')">'+(desligado?'Religar login compartilhado':'Desligar login compartilhado')+'</button></section>'
      +'<section class="lex-oab"><h2>Nova conta</h2>'
      +'<label for="eq-nome">Nome</label><input id="eq-nome" autocomplete="off">'
      +'<label for="eq-email">E-mail</label><input id="eq-email" type="email" autocomplete="off">'
      +'<label for="eq-papel">Papel</label><select id="eq-papel"><option value="admin">Administrador ou advogado</option><option value="secretaria">Secretária</option></select>'
      +'<label class="lex-eq-check"><input id="eq-senior" type="checkbox"> Advogado sênior (pode criar e desativar contas)</label>'
      +'<label for="eq-oab">OAB (opcional)</label><input id="eq-oab" placeholder="123456/MG" autocomplete="off">'
      +'<label for="eq-senha">Senha inicial (8+ caracteres, letras e números)</label><input id="eq-senha" type="password" autocomplete="new-password">'
      +'<button class="lex-oab-go" onclick="lexEquipeCriar()">Criar conta</button>'
      +'<p>A pessoa entra com este e-mail e senha. Se ela sair do escritório, toque em Desativar e o acesso cai na hora.</p></section>':'')
    +'<section class="lex-oab"><h2>Minha senha</h2><p>Para quem entra com conta individual.</p>'
    +'<label for="eq-atual">Senha atual</label><input id="eq-atual" type="password" autocomplete="current-password">'
    +'<label for="eq-nova">Nova senha</label><input id="eq-nova" type="password" autocomplete="new-password">'
    +'<button class="lex-oab-sec" onclick="lexEquipeMinhaSenha()">Trocar minha senha</button>'
    +'<p>Esqueceu a senha? Na tela de entrada, use o código de recuperação que o LEX mostrou. Perdeu o código? Gere outro aqui.</p>'
    +'<button class="lex-oab-sec" onclick="lexNovoCodigoRecuperacao()">Gerar novo código de recuperação</button></section>';
  shell('Equipe',body,'mais');
};
window.lexEquipeLoginCompartilhado=async function(desligar){
  if(desligar&&!window.confirm('Desligar o login compartilhado? Só quem tem conta individual vai entrar, e as sessões abertas pelo perfil caem agora.'))return;
  try{await lexApi('/api/equipe/login-compartilhado',{method:'POST',body:JSON.stringify({desligar})});window.lexEquipe(desligar?'Login compartilhado desligado.':'Login compartilhado religado.')}
  catch(e){window.lexEquipe('Não alterei: '+(e?.message||'erro'))}
};
window.lexEquipeMinhaSenha=async function(){
  const v=id=>String(($('#'+id)||{}).value||'');
  try{const d=await lexApi('/api/equipe/minha-senha',{method:'POST',body:JSON.stringify({senhaAtual:v('eq-atual'),senhaNova:v('eq-nova')})});if(d&&d.token&&typeof _saveSess==='function'){const s0=typeof _loadSess==='function'?_loadSess():null;_saveSess(d.token,s0?.perfil,s0?.perms||{})}window.lexEquipe('Senha trocada. As outras sessões desta conta foram encerradas.');if(d&&d.codigoRecuperacao)lexMostrarCodigo(d.codigoRecuperacao,{titulo:'Senha trocada',texto:'Guarde este código de recuperação novo: o anterior deixou de valer.'})}
  catch(e){window.lexEquipe('Não troquei: '+(e?.message||'erro'))}
};
// Mostra uma vez, com Copiar (janela da página principal; sem ela, um aviso simples).
function lexMostrarCodigo(codigo,opcoes){if(typeof window.mostrarCodigoRecuperacao==='function')window.mostrarCodigoRecuperacao(codigo,opcoes||{});else window.alert((opcoes&&opcoes.titulo?opcoes.titulo+'\n\n':'')+codigo)}
window.lexNovoCodigoRecuperacao=async function(){
  if(!window.confirm('Gerar um código de recuperação novo? O anterior deixa de valer.'))return;
  try{const d=await lexApi('/api/senha/novo-codigo',{method:'POST',body:'{}'});lexMostrarCodigo(d.codigoRecuperacao)}
  catch(e){window.lexEquipe('Não gerei: '+(e?.message||'erro'))}
};
window.lexEquipeSenhaProvisoria=async function(id,nome){
  if(!window.confirm('Gerar uma senha provisória para '+nome+'? A senha atual dela deixa de valer e ela sai do sistema.'))return;
  try{const d=await lexApi('/api/equipe/senha-provisoria',{method:'POST',body:JSON.stringify({id})});window.lexEquipe('Senha provisória gerada para '+nome+'.');lexMostrarCodigo(d.senhaProvisoria,{titulo:'Senha provisória de '+nome,texto:'Entregue esta senha à pessoa. Ao entrar, ela recebe o próprio código de recuperação e pode trocar a senha em Mais, Equipe.',botao:'Fechar'})}
  catch(e){window.lexEquipe('Não gerei: '+(e?.message||'erro'))}
};
window.lexEquipeCriar=async function(){
  const v=id=>String(($('#'+id)||{}).value||'').trim();
  try{await lexApi('/api/equipe',{method:'POST',body:JSON.stringify({nome:v('eq-nome'),email:v('eq-email'),papel:v('eq-papel'),oab:v('eq-oab')||null,senior:!!($('#eq-senior')||{}).checked,senha:v('eq-senha')})});window.lexEquipe('Conta criada para '+v('eq-email')+'.')}
  catch(e){window.lexEquipe('Não criei: '+(e?.message||'erro'))}
};
window.lexEquipeDesativar=async function(id,nome){
  if(!window.confirm('Desativar a conta de '+nome+'? O acesso cai na hora.'))return;
  try{await lexApi('/api/equipe/desativar',{method:'POST',body:JSON.stringify({id})});window.lexEquipe('Conta de '+nome+' desativada. Se a OAB dela estava ligada ao Diário, troque em Diário e tribunais.')}
  catch(e){window.lexEquipe('Não desativei: '+(e?.message||'erro'))}
};
window.lexOpenProc=id=>openProc(id);

window.lexProcessos=function(){
  navMark('processos');
  const all=procs(),filtered=filteredProcesses(),urgentTab=['vencidos','hoje','semana','semcnj'].includes(procTab);
  const closed=all.filter(x=>!active(x)).length;
  // Tela enxuta: busca, grupos por cliente e a barra de ordem ao LEX. Urgências e conferências
  // são avisos na Conversa (Início); aqui só se consulta e se fala com o LEX sobre um processo.
  const body='<div class="lex-page-head"><div><h1>Processos</h1></div><button onclick="goLex(\'autuacao\')" aria-label="Cadastrar processo">'+ico('anexar',20)+'</button></div>'
    +buscaHtml('lex-q',procQuery,'Cliente, número, parte ou assunto','lexFilterProc')
    +'<div class="lex-list-summary" id="lex-proc-summary">'+procSummary(filtered,urgentTab)+'</div>'
    +'<div id="lex-proc-list">'+procListHtml(filtered)+procGroupPager(filtered)+'</div>'
    +(procTab!=='arquivados'&&closed?'<section class="lex-proc-group lex-proc-closed"><button class="head" aria-expanded="false" onclick="lexSetProcFilter(\'arquivados\')"><span class="ava">▣</span><span class="who"><strong>Encerrados</strong><small>'+closed+' processo'+(closed>1?'s':'')+' · toque para ver</small></span><b>⌄</b></button></section>':'')
    +'<form class="lex-proc-order" onsubmit="event.preventDefault();var q=this.querySelector(\'input\');if(q.value.trim())lexAskLex(q.value.trim())"><input type="text" placeholder="Diga ao LEX o que fazer… ex.: cadastre o processo do PDF" aria-label="Ordem ao LEX"><button type="submit" aria-label="Enviar ordem">↑</button></form>';
  shell('Processos',body,'processos');vigiarFimDaLista()
};
function procSummary(list,urgentTab){const label={vencidos:'com prazo vencido',hoje:'com prazo hoje',semana:'com prazo nos próximos 7 dias',semcnj:'com número faltando ou errado. O LEX acha o número certo: toque em Resolver'}[procTab];
  if(label)return list.length+' processo'+(list.length===1?'':'s')+' '+label+' · <button class="link" onclick="lexSetProcFilter(\'todos\')">ver todos</button>';
  if(procView==='clientes'&&!procQuery&&!urgentTab){const g=procGroups(list);const n=g.filter(x=>!x.rest).length;return list.length+' processo'+(list.length===1?'':'s')+(n?' · '+n+' cliente'+(n===1?'':'s')+' · toque para abrir':'')}
  if(procTab==='arquivados')return list.length+' processo'+(list.length===1?' encerrado':'s encerrados')+' · <button class="link" onclick="lexSetProcFilter(\'ativos\')">voltar aos ativos</button>';
  return list.length+' processo'+(list.length===1?'':'s')+(procQuery?' encontrados':' neste filtro')}
window.lexSetProcFilter=tab=>{procTab=['todos','ativos','prazos','arquivados','vencidos','hoje','semana','semcnj'].includes(tab)?tab:'todos';procPage=1;window.lexProcessos()};
window.lexSetProcView=view=>{procView=view==='lista'?'lista':'clientes';procPage=1;window.lexProcessos()};
window.lexToggleProcGroup=key=>{const k=String(key);if(procOpen.has(k))procOpen.delete(k);else procOpen.add(k);renderProcessList()};
window.lexMoreProcGroup=key=>{const k=String(key);procGroupShow[k]=(procGroupShow[k]||PROC_GROUP_ROWS)+PROC_GROUP_ROWS;renderProcessList()};
window.lexSetProcSort=value=>{procSort=['recentes','nome','numero'].includes(value)?value:'recentes';procPage=1;renderProcessList()};
window.lexSetProcPage=page=>{procPage=Math.max(1,Number(page)||1);renderProcessList()};
window.lexFilterProc=q=>{procQuery=String(q||'').toLowerCase();procPage=1;renderProcessList()};
// Publicações: intimações do DJEN a tratar (lib/djen-tratamento.js). Cada uma mostra QUEM,
// O QUÊ, POR QUÊ e a AÇÃO; confirmar prazo e dar por tratada são atos do advogado (o servidor confere).
let diarioResumo=null,diarioLista=[];
function diarioData(ymd){const m=String(ymd||'').match(/^(\d{4})-(\d{2})-(\d{2})/);return m?m[3]+'/'+m[2]+'/'+m[1]:'—'}
// O número vai dentro de onclick="...('nº')": só letras, números, - e _ (o resto não gera botão).
function diarioId(v){const s=String(v??'');return /^[A-Za-z0-9_-]{1,40}$/.test(s)?s:null}
function linkDoTribunal(i){return/^https:\/\/[a-z0-9.-]+\.jus\.br\//i.test(i.link_oficial||'')?'<a class="lex-diario-segura" target="_blank" rel="noopener noreferrer" href="'+esc(i.link_oficial)+'">Abrir no tribunal</a>':''}
// O caminho da publicação: quando saiu, quando o LEX leu, quando o aviso foi aceito pelo Telegram, quem abriu e quem conferiu.
function diarioHoras(i){
  if(!i.lida_em)return'';const c=i.controle||{},por=x=>x?' por '+esc(x):'',l=['LEX leu em '+pubHora(i.lida_em)+(i.atraso_dias>1?(i.atrasada?', <span class="lex-vencido">':', <span>')+Number(i.atraso_dias)+' dias depois de sair</span>':'')];
  l.push(c.propria?'aviso próprio enviado em '+pubHora(c.propria):c.avisada?'avisada num resumo em '+pubHora(c.avisada):'sem registro de aviso');
  if(c.aberta)l.push('aberta em '+pubHora(c.aberta)+por(c.aberta_por));
  l.push(c.conferida?'conferida em '+pubHora(c.conferida)+por(c.conferida_por):'<b>falta conferir</b>');
  return'<small>'+l.join(' · ')+'</small>';
}
function diarioCard(i){
  const orfa=i.situacao==='processo_nao_cadastrado',naoLigada=i.situacao==='a_conferir',id=diarioId(i.djen_id),aTratar=!i.tratamento&&(orfa||naoLigada||i.situacao==='prazo_a_confirmar');
  const quem=i.processo||(orfa?'Processo não cadastrado':naoLigada?'Processo a conferir':'Processo');
  const linha=[i.cnj_formatado,i.tribunal,i.oab?'OAB '+i.oab:null].filter(Boolean).join(' · ');
  const passou=i.dias_ate_prazo_proposto<0;
  // O que o LEX não calcula (hora, ordem imediata, data marcada, em dobro) vem antes da data proposta.
  const alerta=aTratar&&i.alerta_texto?'<p class="lex-diario-alerta" role="note">'+esc(i.alerta_texto)+'</p>':'';
  const prazo=!aTratar?'':i.prazo_proposto&&i.conferir_portal?'<div class="lex-pub-prazo"><span>Conferir no processo: o texto fala em intimação pessoal ou pelo sistema, e o prazo pode contar de outro dia. Só pelo Diário seria '+diarioData(i.prazo_proposto)+'.</span></div>':i.prazo_proposto
    ?'<div class="lex-pub-prazo"><span>'+(i.dias_prazo?i.dias_prazo+' dias, ':'')+(passou?'venceu em':i.dias_ate_prazo_proposto===0?'vence hoje':'vence em')+'</span><b>'+diarioData(i.prazo_proposto)+(passou?' <em class="lex-vencido">vencido</em>':'')+'</b>'
      +(i.prazo_seguro?'<span>Data segura: '+diarioData(i.prazo_seguro)+', sem contar as suspensões do tribunal</span>':'')+'<span>Proposta do LEX. Confira no texto.</span></div>'
    :i.prazos_no_texto?.length?'<div class="lex-pub-prazo"><span>O texto fala em '+i.prazos_no_texto.map(Number).join(', ').replace(/, (\d+)$/,' e $1')+' dias. '+(i.depende_de_outro_ato?'Parece começar só depois de outro ato. Leia e confira.':'Leia e veja qual é o seu.')+'</span></div>'
    :alerta?'':'<div class="lex-pub-prazo"><span>O LEX não achou prazo no texto. Leia e informe a data.</span></div>';
  const feito=i.tratamento?esc(i.tratamento.descricao||'Tratada')+' em '+diarioData(String(i.tratamento.em||'').slice(0,10)):i.situacao==='prazo_confirmado'?'Prazo confirmado':i.situacao==='cancelada'?'Cancelada no Diário':i.situacao==='guardada'?'Publicação antiga, guardada sem pedir ação. Na dúvida, confira nos autos.':'';
  const conta=i.prazo_proposto&&i.dias_prazo&&['cpc','clt'].includes(i.regime)?'<button type="button" class="ghost" onclick="lexDiarioConta(\''+id+'\')">Ver a conta</button>':'';
  const botoes=!aTratar?'<span class="lex-pub-prazo">'+feito+'</span>':!id?'<small>Número inválido. Trate esta publicação pela conversa com o LEX.</small>':orfa
    ?'<button onclick="lexDiarioCadastrar(\''+id+'\')">Cadastrar processo</button>'+conta+'<button class="ghost" onclick="lexDiarioTratar(\''+id+'\',\'nao_e_nosso\')">Não é nosso</button>'
    :naoLigada
    ?'<button onclick="lexDiarioTratar(\''+id+'\',\'tratada_fora\')">Já tratei</button><button class="ghost" onclick="lexDiarioTratar(\''+id+'\',\'sem_prazo\')">Sem prazo para nós</button>'
    :'<button onclick="lexDiarioConfirmar(\''+id+'\')">Confirmar prazo</button>'+conta+'<button class="ghost" onclick="lexDiarioTratar(\''+id+'\',\'sem_prazo\')">Sem prazo para nós</button>';
  const texto=String(i.texto||''),trecho=i.trecho||texto.slice(0,220)+(texto.length>220?'…':'');
  return'<article class="lex-diario-item'+(i.urgente&&aTratar?' urgente':'')+'"><div class="lex-pub-quem"><b>'+esc(quem)+'</b><small>'+esc(linha)+'</small><small>'+esc(i.tipo)+' · disponibilizada em '+diarioData(i.disponibilizada_em)+(i.publicada_em?' · publicada em '+diarioData(i.publicada_em):'')+'</small>'+diarioHoras(i)+'</div>'
    +(i.achada_pelo_nome?'<p class="lex-pub-prazo">Achada pelo nome do advogado, '+(i.inscricao_achada?'com a OAB '+esc(i.inscricao_achada):'sem a OAB')+'. Confira se não é de homônimo.</p>':'')
    +(orfa&&aTratar?'<p class="lex-pub-prazo">Este processo não está no LEX.</p>':naoLigada&&aTratar?'<p class="lex-pub-prazo">O LEX não conseguiu ligar ao processo. Confira e anote o prazo.</p>':'')
    +alerta
    +(trecho?'<p class="lex-pub-texto">'+esc(trecho)+'</p>':'')
    +(texto&&texto!==trecho?'<details><summary>Ler o texto</summary><p class="lex-pub-texto">'+esc(texto)+'</p></details>':'')
    +(id&&i.previa_parcial?'<button type="button" class="lex-diario-segura" onclick="lexDiarioInteiro(this,\''+id+'\')">Ler o texto inteiro</button>':'')+linkDoTribunal(i)
    +prazo+'<div class="lex-diario-acoes">'+botoes+'</div></article>';
}
// Publicações: tudo o que saiu no Diário, por cliente, por advogado ou por OAB. A tela só diz "nada
// novo" quando o servidor confirma que o Diário foi lido hoje.
let pubVer='tratar',pubPor='fazer',pubQuery='',pubDados=null,pubEquipe=null;
const PUB_POR=[['fazer','O que fazer'],['clientes','Clientes'],['advogado','Por advogado'],['oab','Por OAB']];
function pubHora(iso){const d=new Date(iso);if(Number.isNaN(d.getTime()))return'';const f=o=>new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',...o}).format(d);return f({day:'2-digit',month:'2-digit'})+' às '+f({hour:'2-digit',minute:'2-digit'})}
function pubEstado(l){
  const oabs=Array.isArray(l?.oabs)?l.oabs:[];
  if(l?.erro)return{ok:false,texto:l.erro+' Confira o DJEN antes de contar com esta lista.'};
  if(!oabs.length)return{ok:false,texto:'Nenhuma OAB ligada. O LEX não está lendo o Diário.',botao:'Ligar OAB'};
  const nunca=oabs.filter(o=>!o.ultima),atras=oabs.filter(o=>o.ultima&&!o.lida_hoje);
  if(nunca.length)return{ok:false,texto:'O Diário ainda não foi lido para a OAB '+nunca.map(o=>o.oab).join(', ')+'.',botao:'Ver a ligação'};
  // Antes das 7h a primeira leitura do dia ainda não saiu: isso não é falha. A busca pela OAB está ligada.
  const RITMO='O LEX lê o Diário de hora em hora, das 6h às 22h.',agora=new Date(),diaSP=d=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(d),horaSP=Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(agora));
  if(atras.length&&horaSP<7&&atras.every(o=>diaSP(new Date(o.ultima))===diaSP(new Date(agora.getTime()-864e5))))return{ok:true,texto:'Busca pela OAB '+oabs.map(o=>o.oab).join(', ')+' ligada. '+RITMO+' Última leitura: '+pubHora(atras[0].ultima)+'.'};
  if(atras.length)return{ok:false,texto:'O Diário ainda não foi lido hoje para a OAB '+atras.map(o=>o.oab).join(', ')+'. Última leitura: '+pubHora(atras[0].ultima)+'.',botao:'Ver a ligação'};
  // Leu cedo e parou, ou leu e o aviso não chegou em canal nenhum: "lido hoje" sozinho esconderia isso.
  const paradas=oabs.filter(o=>o.parada);
  if(paradas.length)return{ok:false,texto:'O LEX parou de conseguir ler o Diário. Última leitura: '+pubHora(paradas.map(o=>o.ultima).sort()[0])+'. Confira as intimações no site do Diário até voltar.',botao:'Ver a ligação'};
  if(l.aviso_sem_entrega_desde)return{ok:false,texto:'O Diário foi lido, mas desde '+pubHora(l.aviso_sem_entrega_desde)+' os avisos não chegam ao Telegram nem ao WhatsApp. Acompanhe por esta lista.'};
  return{ok:true,texto:'Diário lido hoje, '+pubHora(oabs.map(o=>o.ultima).sort()[0]).replace(/^.* às /,'às ')+', para a OAB '+oabs.map(o=>o.oab).join(', ')+'. '+RITMO};
}
function pubCliente(i){const p=i.processo_id!=null?procs().find(x=>String(x.id)===String(i.processo_id)):null;return(p&&procClient(p))||(i.processo?String(i.processo).split(PROC_SEP)[0].trim():'')||'Processo não cadastrado'}
// Advogado: o nome que o próprio Diário trouxe para a OAB; sem ele, o da equipe do escritório.
const oabChave=v=>{const m=String(v||'').toUpperCase().match(/(\d+)\D*([A-Z]{2})\s*$/);return m?Number(m[1])+'/'+m[2]:''};
function pubAdvogados(i){
  const nossas=new Set([...(pubDados?.leitura?.oabs||[]).map(o=>oabChave(o.oab)),oabChave(i.oab),...(pubEquipe||[]).map(c=>oabChave(c.oab))].filter(Boolean));
  const doDiario=(i.advogados||[]).filter(a=>a.nome&&a.oab&&nossas.has(oabChave(a.oab))).map(a=>a.nome);
  if(doDiario.length)return[...new Set(doDiario)];
  const c=(pubEquipe||[]).find(x=>x.oab&&oabChave(x.oab)===oabChave(i.oab));
  return[c?.nome||(i.oab?'OAB '+i.oab+' (nome não informado)':'Achadas pelo nome, sem OAB')];
}
function pubGrupos(lista){
  const mapa=new Map();
  for(const i of lista)for(const nome of pubPor==='cliente'?[pubCliente(i)]:pubPor==='advogado'?pubAdvogados(i):[i.oab?'OAB '+i.oab:'Sem OAB na publicação']){
    const k=simples(nome);if(!mapa.has(k))mapa.set(k,{nome,itens:[]});mapa.get(k).itens.push(i);
  }
  return[...mapa.values()].sort((a,b)=>b.itens.filter(i=>i.urgente).length-a.itens.filter(i=>i.urgente).length||a.nome.localeCompare(b.nome,'pt-BR'));
}
// "falta" é a mesma conta do servidor (prazoEmAberto, lib/djen-tratamento.js): o número da faixa bate com a lista.
const PUB_FILTRO={prazo:i=>pubTemPrazo(i),falta:i=>!i.sem_texto&&pubTemPrazo(i)&&!(i.dias_ate_prazo_proposto<0),sigilo:i=>i.sem_texto,atraso:i=>i.atrasada};
const PUB_PASSO=40;let pubLimite=PUB_PASSO;
function pubTemPrazo(i){return!!(i.prazo_proposto||i.alerta_texto||i.prazos_no_texto?.length)}
function pubTextoBusca(i,grupo){return simples([grupo,i.processo,i.cnj_formatado,i.cnj,i.tribunal,i.tipo,i.oab,i.djen_id,i.texto,i.trecho,...(i.advogados||[]).map(a=>a.nome)].filter(Boolean).join(' '))}
function pubListaHtml(){
  const toda=pubDados?.lista||[],lista=PUB_FILTRO[pubVer]?toda.filter(PUB_FILTRO[pubVer]):toda,estado=pubEstado(pubDados?.leitura);
  if(!lista.length)return'<p class="lex-vazio">'+({prazo:'Nenhuma publicação com prazo no texto.',falta:'Nenhum prazo esperando confirmação.',sigilo:'Nenhuma publicação em sigilo esperando conferência.',atraso:'Nenhuma publicação chegou com atraso.'}[pubVer]||(pubVer==='tratar'?'Nenhuma publicação esperando você.':'Nenhuma publicação nos últimos 30 dias.'))+(estado.ok?'':' Isso não quer dizer que não houve publicação: a leitura do Diário não está em dia.')+'</p>';
  // A busca olha a lista inteira; a tela mostra um tanto por vez, para não travar o celular.
  const q=simples(pubQuery),grupos=pubGrupos(lista).map(g=>({...g,vistos:q?g.itens.filter(i=>pubTextoBusca(i,g.nome).includes(q)):g.itens})).filter(g=>g.vistos.length);
  if(!grupos.length)return'<p class="lex-vazio">Nada encontrado para “'+esc(pubQuery)+'”.</p>';
  let resta=pubLimite,escondidas=0;
  const html=grupos.map(g=>{const mostra=g.vistos.slice(0,Math.max(0,resta));resta-=mostra.length;escondidas+=g.vistos.length-mostra.length;
    return mostra.length?'<section class="lex-pub-grupo"><h2>'+esc(g.nome)+'<span>'+g.vistos.length+(g.vistos.length===1?' publicação':' publicações')+'</span></h2>'+mostra.map(diarioCard).join('')+'</section>':''}).join('');
  return html+(escondidas?'<button type="button" class="lex-btn lex-pub-mais" onclick="lexPubMais()">Mostrar mais ('+escondidas+')</button>':'')
    +(pubDados.incompleta?'<p class="lex-vazio">A lista é muito grande e não coube inteira. Procure pelo número do processo.</p>':'');
}
function pubTratadasHtml(){
  const t=pubVer==='tratar'?pubDados?.tratadas||[]:[];if(!t.length)return'';
  return'<details class="lex-diario-tratadas lex-pub-tratadas"><summary>Tratadas há pouco ('+t.length+')</summary>'+t.map(x=>{const id=diarioId(x.djen_id);return'<div class="lex-linha"><div class="cima"><b>'+esc(x.processo||x.cnj_formatado||'Publicação nº '+x.djen_id)+'</b>'+(id?'<button class="ghost" onclick="lexDiarioReabrir(\''+id+'\')">Reabrir</button>':'')+'</div><small>'+esc(x.tratamento?.descricao||'')+(x.tratamento?.motivo?' ('+esc(x.tratamento.motivo)+')':'')+' · '+esc(x.tratamento?.por||'')+' em '+diarioData(String(x.tratamento?.em||'').slice(0,10))+'</small></div>'}).join('')+'</details>';
}
function pubDesenhar(){
  const box=$('#lex-pub-lista');if(!box)return;box.innerHTML=pubListaHtml()+pubTratadasHtml();
}
window.lexDiarioHoras=diarioHoras;
window.lexDiarioInteiro=async(b,id)=>{
  if(b.disabled)return;b.disabled=true;b.textContent='Lendo…';
  try{const d=await lexApi('/api/escritorio/intimacoes/texto?id='+encodeURIComponent(id)),p=document.createElement('p');p.className='lex-pub-texto';p.textContent=d.texto||'O Diário não trouxe o texto. Abra os autos.';b.replaceWith(p)}
  catch{b.disabled=false;b.textContent='Não abriu. Tentar de novo'}
};
window.lexPublicacoes=async function(){
  navMark('publicacoes');pubLimite=PUB_PASSO;
  const abas='<div class="lex-abas" role="tablist">'+PUB_POR.map(([k,t])=>'<button type="button" role="tab" aria-selected="'+(pubPor===k)+'" class="'+(pubPor===k?'on':'')+'" onclick="lexPubPor(\''+k+'\')">'+t+'</button>').join('')+'</div>';
  // O que fazer e Clientes (office-fazer-ui.js). Se a leitura falhar, a tela diz e aponta a lista de sempre.
  const nova={fazer:['lexFazerHtml','lexFazerAbrir'],clientes:['lexClientesHtml','lexClientesAbrir']}[pubPor];
  if(nova&&typeof window[nova[0]]==='function'){
    shell('Publicações','<div class="lex-page-head"><div><h1>'+(pubPor==='fazer'?'O que fazer':'Clientes')+'</h1></div></div>'+abas+'<div id="lex-pub-estado" role="status"></div>'+window[nova[0]](),'publicacoes');
    const onde=$('#lex-pub-estado');
    try{
      const d=await window[nova[1]]();if(!onde?.isConnected)return;
      const e=pubEstado(d?.leitura);onde.innerHTML='<div class="lex-pub-estado'+(e.ok?'':' falta')+'"><span>'+esc(e.texto)+'</span>'+(e.botao?'<button type="button" class="lex-btn" onclick="lexOab()">'+e.botao+'</button>':'')+'</div>';
      pubPendencias(onde);window.lexAtualizarContas?.();return;
    }catch(err){if(!onde?.isConnected)return;onde.innerHTML='<div class="lex-pub-estado falta"><span>Não consegui montar esta lista: '+esc(err?.message||'falha no servidor')+'. Isso não quer dizer que não há nada a fazer. As publicações estão em Por OAB.</span><button type="button" class="lex-btn" onclick="lexPublicacoes()">Tentar de novo</button></div>';for(const x of ['#lex-fz-lista','#lex-cl-lista']){const l=$(x);if(l)l.innerHTML=''}return}
  }
  shell('Publicações','<div class="lex-page-head"><div><h1>Publicações</h1></div></div>'+abas+'<div id="lex-pub-estado" role="status"><p class="lex-vazio">Lendo as publicações…</p></div>'+buscaHtml('lex-pub-q',pubQuery,'Cliente, processo ou texto','lexPubBuscar')
    +'<div class="lex-pub-ver"><button type="button" class="'+(pubVer==='tratar'?'on':'')+'" onclick="lexPubVer(\'tratar\')">Esperando você</button><button type="button" class="'+(pubVer==='prazo'?'on':'')+'" onclick="lexPubVer(\'prazo\')">Com prazo</button>'+(pubVer==='falta'?'<button type="button" class="on" onclick="lexPubVer(\'falta\')">Sem confirmar</button>':'')+'<button type="button" class="'+(pubVer==='sigilo'?'on':'')+'" onclick="lexPubVer(\'sigilo\')">Em sigilo</button><button type="button" class="'+(pubVer==='atraso'?'on':'')+'" onclick="lexPubVer(\'atraso\')">Com atraso</button><button type="button" class="'+(pubVer==='recentes'?'on':'')+'" onclick="lexPubVer(\'recentes\')">Últimos 30 dias</button></div><div id="lex-pub-lista"></div>','publicacoes');
  const alvo=$('#lex-pub-estado');let r;
  try{r=await lexApi('/api/escritorio/intimacoes'+(pubVer==='recentes'?'?ver=recentes':''))}
  catch(err){diarioLista=[];pubDados=null;if(alvo?.isConnected)alvo.innerHTML='<div class="lex-pub-estado falta"><span>Não consegui ler as publicações: '+esc(err?.message||'falha no servidor')+'. Isso não quer dizer que não houve publicação. Confira o DJEN.</span></div>';return}
  if(pubPor==='advogado'&&!pubEquipe){try{pubEquipe=(await lexApi('/api/equipe')).contas||[]}catch{pubEquipe=[]}}
  if(!alvo?.isConnected)return;
  diarioLista=Array.isArray(r?.publicacoes)?r.publicacoes:Array.isArray(r?.pendentes)?r.pendentes:[];
  pubDados={lista:diarioLista,tratadas:Array.isArray(r?.tratadas_recentes)?r.tratadas_recentes:[],leitura:r?.leitura||null,incompleta:r?.incompleta===true};
  if(pubVer!=='recentes')diarioResumo={total:Number(r?.total)||0,orfas:Number(r?.orfas)||0,urgentes:Number(r?.urgentes)||0};
  const e=pubEstado(pubDados.leitura);
  alvo.innerHTML='<div class="lex-pub-estado'+(e.ok?'':' falta')+'"><span>'+esc(e.texto)+'</span>'+(e.botao?'<button type="button" class="lex-btn" onclick="lexOab()">'+e.botao+'</button>':'')+'</div>';
  pubDesenhar();window.lexAtualizarContas?.();
};
// Pendências: o que ninguém conferiu ainda. Só sai daqui com uma conferência registrada, nunca porque o Diário foi lido de novo.
async function pubPendencias(onde){
  let d;try{d=await lexApi('/api/escritorio/pendencias')}catch{return}
  if(!onde?.isConnected)return;
  const b=(n,k,um,varios)=>n?'<button type="button" class="lex-btn" onclick="lexPendencia(\''+k+'\')">'+Number(n)+' '+(n===1?um:varios)+'</button>':'';
  const h=b(d.sigilo,'sigilo','em sigilo','em sigilo')+b(d.atrasadas,'atraso','com atraso','com atraso')+b(d.prazo,'falta','prazo sem confirmar','prazos sem confirmar');
  if(h||d.semanas_sem_reler)onde.insertAdjacentHTML('beforeend','<div class="lex-pub-estado falta" data-pendencias><span>Falta conferir'+(d.semanas_sem_reler?'. Há semanas do Diário que não consegui reler; tento de novo a cada hora':'')+'</span><span class="lex-pub-ver">'+h+'</span></div>');
}
window.lexPendencia=k=>{pubPor='oab';pubQuery='';window.lexPubVer(k)};
window.lexPubPor=k=>{pubPor=PUB_POR.some(x=>x[0]===k)?k:'fazer';window.lexPublicacoes()};
window.lexPubVer=k=>{pubVer=['recentes','prazo','falta','sigilo','atraso'].includes(k)?k:'tratar';window.lexPublicacoes()};
window.lexPubBuscar=q=>{pubQuery=String(q||'');pubLimite=PUB_PASSO;pubDesenhar()};
window.lexPubMais=()=>{pubLimite+=PUB_PASSO;pubDesenhar()};
window.lexPubOab=q=>{pubPor='oab';pubVer='recentes';pubQuery=String(q||'');window.lexPublicacoes()};
window.lexPubAbrir=id=>{pubPor='oab';pubVer='tratar';pubQuery=String(id||'');window.lexPublicacoes()};
window.lexDiarioConta=id=>{const i=diarioLista.find(x=>x.djen_id===id);if(i)window.lexContaPrazo?.({data_disponibilizacao:i.disponibilizada_em,dias:i.dias_prazo,regime:i.regime,tribunal:i.tribunal,calcular:true})};
// Folha de tratamento: o texto da intimação fica ao lado da data. O LEX propõe; quem confirma é o
// advogado, no botão. Erro do servidor aparece na própria folha, sem perder o que foi digitado.
const DIARIO_ATOS={
  confirmar:{titulo:'Confirmar prazo',botao:'Confirmar prazo'},
  sem_prazo:{titulo:'Sem prazo para nós',botao:'Marcar: sem prazo',pergunta:'Use quando a intimação não pede nada do escritório.'},
  nao_e_nosso:{titulo:'Não é nosso',botao:'Marcar: não é nosso',pergunta:'Use quando a intimação não é de processo do escritório.'},
  tratada_fora:{titulo:'Já tratei',botao:'Marcar: já tratei',pergunta:'Use quando o prazo já está anotado e a providência já foi tomada.'}
};
// Prazo processual do CPC ou da CLT não vence entre 20/12 e 20/01. Se a data cair ali, a tela avisa e
// pede um segundo toque: há prazo que corre no recesso (réu preso, prazo de direito material).
function diarioNoRecesso(iso){const md=String(iso||'').slice(5,10);return /^\d{2}-\d{2}$/.test(md)&&(md>='12-20'||md<='01-20')}
const DIARIO_AVISO_RECESSO='Esta data cai na suspensão de 20/12 a 20/01 (CPC, art. 220; CLT, art. 775-A), quando prazo processual em regra não vence. Curatela, tutela, alimentos e réu preso podem correr: confira nos autos.';
function diarioFolhaHtml(i,ato){
  const a=DIARIO_ATOS[ato],confirmar=ato==='confirmar',iso=/^\d{4}-\d{2}-\d{2}/.test(String(i.prazo_proposto||''))?String(i.prazo_proposto).slice(0,10):'';
  const segura=i.prazo_seguro?String(i.prazo_seguro).slice(0,10):'';
  const campo=confirmar
    ?(i.alerta_texto?'<p class="lex-diario-alerta" role="note">'+esc(i.alerta_texto)+'</p>':'')+'<label class="lex-diario-campo">Último dia do prazo<input type="date" data-diario-data value="'+esc(iso)+'"></label>'
      +'<p class="lex-diario-alerta" role="alert" data-diario-recesso'+(diarioNoRecesso(iso)?'':' hidden')+'>'+DIARIO_AVISO_RECESSO+'</p>'
      +'<p class="lex-sheet-lead">'+(iso?'Proposta do LEX: <b>'+diarioData(iso)+'</b>'+(i.dias_prazo?', '+esc(i.dias_prazo)+' dias':'')+(['cpc','clt'].includes(i.regime)?', contados pela regra do '+i.regime.toUpperCase():'')+'. Confira no texto antes de confirmar.':i.alerta_texto?'Leia o texto e escolha a data.':'O LEX não achou prazo no texto. Leia e escolha a data.')+'</p>'
      +(segura&&segura!==iso?'<button type="button" class="lex-diario-segura" data-diario-segura="'+esc(segura)+'">Usar a data segura: '+diarioData(segura)+'<small>Sem contar as suspensões do tribunal. Na dúvida, fique com esta.</small></button>':'')
    :'<p class="lex-sheet-lead">'+esc(a.pergunta)+' Ela sai do que falta tratar, fica registrada com o seu nome e pode ser reaberta.</p><label class="lex-diario-campo">Motivo (se quiser)<input type="text" data-diario-motivo maxlength="300" placeholder="Ex.: publicação só para ciência"></label>';
  return '<div class="lex-diario-folha"><section class="lex-diario-texto" aria-label="Texto da intimação"><b>'+esc(i.processo||i.cnj_formatado||'Processo não identificado')+'</b><small>'+esc([i.processo?i.cnj_formatado:null,i.tribunal,'intimação nº '+i.djen_id,'publicada '+diarioData(i.publicada_em)].filter(Boolean).join(' · '))+'</small><p data-diario-corpo>'+esc(i.texto||i.trecho||'O Diário não trouxe o texto. Abra no site do tribunal antes de decidir.')+(i.previa_parcial?'…':'')+'</p>'+linkDoTribunal(i)+(i.previa_parcial?'<button type="button" class="lex-diario-segura" data-diario-inteiro>Ler o texto inteiro</button>':'')+'</section>'
    +'<section class="lex-diario-decisao">'+campo+'<p class="lex-sheet-msg" role="status" aria-live="polite"></p><button type="button" class="lex-sheet-main" data-diario-ok>'+a.botao+'</button></section></div>';
}
function diarioAbrirFolha(id,ato,gravar,depois=()=>window.lexPublicacoes()){
  const i=diarioLista.find(x=>x.djen_id===id);if(!i||!DIARIO_ATOS[ato]||typeof window.lexSheet!=='function')return;
  const s=window.lexSheet(DIARIO_ATOS[ato].titulo);s.el.classList.add('larga');s.body.innerHTML=diarioFolhaHtml(i,ato);
  const q=x=>s.body.querySelector(x),msg=q('.lex-sheet-msg'),ok=q('[data-diario-ok]');
  q('[data-diario-inteiro]')?.addEventListener('click',async e=>{const b=e.currentTarget;b.disabled=true;b.textContent='Abrindo o texto…';
    try{const d=await lexApi('/api/escritorio/intimacoes/texto?id='+encodeURIComponent(i.djen_id));q('[data-diario-corpo]').textContent=d.texto||'O Diário não trouxe o texto.';b.remove()}
    catch(err){b.disabled=false;b.textContent='Ler o texto inteiro';msg.className='lex-sheet-msg lex-sheet-err';msg.textContent=err?.message||'Não consegui abrir o texto inteiro.'}});
  q('[data-diario-segura]')?.addEventListener('click',e=>{const alvo=q('[data-diario-data]');alvo.value=e.currentTarget.getAttribute('data-diario-segura');msg.textContent='Data segura escolhida. Falta confirmar.';conferirRecesso()});
  // Mudou a data, o aviso é refeito e a confirmação volta ao começo.
  let avisada='';
  const conferirRecesso=()=>{const campo=q('[data-diario-data]'),aviso=q('[data-diario-recesso]');avisada='';if(aviso)aviso.hidden=!diarioNoRecesso(campo.value);ok.textContent=DIARIO_ATOS[ato].botao};
  q('[data-diario-data]')?.addEventListener('input',conferirRecesso);
  q('[data-diario-data]')?.addEventListener('change',conferirRecesso);
  ok.addEventListener('click',async()=>{
    msg.className='lex-sheet-msg';
    const valor=(q('[data-diario-data]')||q('[data-diario-motivo]')).value;
    if(ato==='confirmar'&&!/^\d{4}-\d{2}-\d{2}$/.test(valor)){msg.className='lex-sheet-msg lex-sheet-err';msg.textContent='Escolha a data do último dia do prazo.';return}
    if(ato==='confirmar'&&diarioNoRecesso(valor)&&avisada!==valor){avisada=valor;q('[data-diario-recesso]').hidden=false;ok.textContent='Confirmar mesmo assim';msg.className='lex-sheet-msg lex-sheet-err';msg.textContent='Nada foi gravado ainda. Se o prazo corre no recesso, toque de novo para confirmar.';return}
    ok.disabled=true;msg.textContent='Gravando…';
    try{await gravar(i,valor);s.close();depois()}
    catch(err){ok.disabled=false;msg.className='lex-sheet-msg lex-sheet-err';msg.textContent=(err?.message||'O servidor não confirmou')+'. Nada foi gravado.'}
  });
}
// O que fazer abre a mesma folha com a publicação que ele já leu.
window.lexDiarioFolhaPrazo=(i,gravar)=>{diarioLista=[i,...diarioLista.filter(x=>x.djen_id!==i.djen_id)];diarioAbrirFolha(i.djen_id,'confirmar',gravar,()=>{})};
window.lexDiarioConfirmar=async function(id){
  diarioAbrirFolha(id,'confirmar',async(i,iso)=>{await lexApi('/api/escritorio/prazos/cunhar',{method:'POST',body:JSON.stringify({djen_id:i.djen_id,due_at:iso,regime:i.regime||'manual',suggestion_source_hash:i.sugestao_hash||null,observacao:'Confirmado em Publicações'})});window.toast?.('Prazo confirmado: '+diarioData(iso)+'.','ok')});
};
window.lexDiarioTratar=async function(id,acao){
  diarioAbrirFolha(id,acao,async(i,motivo)=>{await lexApi('/api/escritorio/intimacoes/tratar',{method:'POST',body:JSON.stringify({djen_id:id,acao,motivo})});window.toast?.('Intimação marcada.','ok')});
};
window.lexDiarioReabrir=async function(id){
  try{await lexApi('/api/escritorio/intimacoes/reabrir',{method:'POST',body:JSON.stringify({djen_id:id})});window.toast?.('Intimação voltou para a lista.','ok')}
  catch(err){window.toast?.(err?.message||'Não reabri','erro')}
  window.lexPublicacoes();
};
window.lexDiarioCadastrar=function(id){const i=diarioLista.find(x=>x.djen_id===id);if(i?.cnj_formatado&&typeof window.lexAskLex==='function')window.lexAskLex('cadastre o processo '+i.cnj_formatado)};
window.lexPrazos=async function(){
  navMark('prazos');let serverError=null;
  try{const d=await lexApi('/api/trabalho');setDeadlineServerState(d);diarioResumo=d?.prazos?.intimacoes&&!d.prazos.intimacoes.erro?d.prazos.intimacoes:diarioResumo}
  catch(err){deadlineServerState=[];serverError=err?.message||'falha no servidor'}
  let erroEstimados=null;
  try{prazoEstimados=await lexApi('/api/escritorio/prazos/estimados')}catch(err){prazoEstimados=null;erroEstimados=err?.message||'falha no servidor'}
  const all=prazosDaTela(),b=deadlineBuckets(all);
  const aba=(id,nome,n)=>'<button class="'+(prazoTab===id?'on':'')+'" onclick="lexSetPrazoTab(\''+id+'\')">'+nome+' <b>'+n+'</b></button>';
  const dica=b.vencidos.length?b.vencidos.length+(b.vencidos.length===1?' prazo confirmado venceu. Confira se foi cumprido e dê baixa.':' prazos confirmados venceram. Confira se foram cumpridos e dê baixa.')
    :b.revisar.length?b.revisar.length+(b.revisar.length===1?' prazo foi anotado':' prazos foram anotados')+' sem conferência no tribunal. Não conte com a data antes de conferir.':'';
  const body='<div class="lex-page-head"><div><h1>Prazos</h1></div><button onclick="lexContaPrazo()">Calcular prazo</button></div>'
    +(serverError?'<div class="lex-pub-estado falta"><span>Não consegui ler os prazos confirmados: '+esc(serverError)+'. As datas abaixo são as anotadas neste aparelho. Confira antes de usar.</span></div>':'')
    +(erroEstimados?'<div class="lex-pub-estado falta"><span>Não consegui ler os prazos estimados do Diário: '+esc(erroEstimados)+'. Isso não quer dizer que não há prazo.</span></div>':'')
    +'<div class="lex-tabs">'+aba('todos','Todos',b.todos.length)+aba('vencidos','Vencidos',b.vencidos.length)+aba('hoje','Hoje',b.hoje.length)+aba('7dias','7 dias',b.dias7.length)+aba('estimados','Estimados',b.estimados.length)+aba('revisar','A conferir',b.revisar.length)+'</div>'
    +(diarioResumo?.total?'<div class="lex-pub-estado falta"><span>'+diarioResumo.total+(diarioResumo.total===1?' publicação espera':' publicações esperam')+' você. A data estimada só vale depois da sua confirmação.'+(prazoEstimados?.passaram?' '+prazoEstimados.passaram+(prazoEstimados.passaram===1?' tem data que já passou.':' têm data que já passou.'):'')+(prazoEstimados?.sem_data?' '+prazoEstimados.sem_data+' sem data calculada: isso não quer dizer sem prazo.':'')+'</span><button type="button" class="lex-btn" onclick="lexPublicacoes()">Ver</button></div>':'')
    +buscaHtml('lex-prazo-q',prazoQuery,'Cliente, número ou intimação','lexFilterPrazo')+'<div id="lex-prazo-lista">'+prazoListaHtml()+'</div>'
    +(dica?'<div class="lex-recommend"><p>'+esc(dica)+'</p>'+(b.vencidos.length?'<button onclick="lexPrazosVencidos()">Dar baixa</button>':'<button onclick="lexOrganizeDeadlines()">Organizar com o LEX</button>')+'</div>':'');
  shell('Prazos',body,'prazos');vigiarFimDaLista();
};
window.lexSetPrazoTab=tab=>{if(tab==='diario')return window.lexPublicacoes();prazoTab=['estimados','revisar','vencidos','hoje','7dias','todos'].includes(tab)?tab:'todos';prazoPage=1;window.lexPrazos()};
window.lexSetPrazoPage=page=>{prazoPage=Math.max(1,Number(page)||1);const box=$('#lex-prazo-lista');if(!box)return window.lexPrazos();box.innerHTML=prazoListaHtml();vigiarFimDaLista()};
window.lexFilterPrazo=q=>{prazoQuery=String(q||'');prazoPage=1;const box=$('#lex-prazo-lista');if(box){box.innerHTML=prazoListaHtml();vigiarFimDaLista()}};
// No Diário a busca só esconde os cartões que não batem: nada sai da lista do que falta tratar.
let taskWatch=null;
function stopTaskWatch(expected){if(taskWatch&&(!expected||taskWatch===expected)){clearInterval(taskWatch);taskWatch=null}}
// Uma tarefa aberta é re-lida a cada 15 s enquanto ainda estiver em execução/fila
// (não há evento SSE de tarefa no servidor); ao sair da tela, o relógio para.
async function loadTasks(selectedId){
  const detail=$('#lex-task-detail');if(!detail||!detail.isConnected)return false;
  try{
    const d=await lexApi('/api/trabalho');if(!detail.isConnected)return false;
    if(!Array.isArray(d.tarefas))throw new Error('O servidor não devolveu as tarefas.');
    const tasks=selectedId?d.tarefas.filter(t=>String(t.id)===String(selectedId)):d.tarefas;
    if(selectedId){
      const t=tasks[0];
      detail.innerHTML='<button class="btn-outline" onclick="lexTarefas()">Ver todas as tarefas</button>'+(t?(typeof lexTaskDetailHtml==='function'?lexTaskDetailHtml(t):lexTaskCard(t)):'<div class="lex-empty">Esta tarefa não existe mais.</div>');
      return !!t&&['na_fila','executando'].includes(t.status);
    }
    const order=['aguardando_revisao','aguardando_dados','aguardando_documento_nitido','aguardando_configuracao','falhou','executando','na_fila','aguardando_ia','concluida'];
    const sorted=tasks.slice().sort((a,b)=>order.indexOf(a.status)-order.indexOf(b.status));
    detail.innerHTML=sorted.length?sorted.map(t=>'<div class="lex-task-row" onclick="lexTarefas(\''+esc(String(t.id))+'\')">'+lexTaskCard(t)+'</div>').join(''):'<div class="lex-empty">Nenhuma tarefa.</div>';
    return false;
  }catch(err){
    if(!detail.isConnected)return false;
    detail.textContent='Não consegui carregar as tarefas: '+(err.message||'falha no servidor');
    return !!selectedId;
  }
}
window.lexTarefas=async function(selectedId){navMark('tarefas');stopTaskWatch();
  shell(selectedId?'Tarefa':'Tarefas','<div class="lex-page-head"><div><small>'+(selectedId?'Em andamento':'Entregas do escritório')+'</small><h1>'+(selectedId?'Tarefa #'+esc(String(selectedId).slice(0,8)):'Tarefas')+'</h1></div></div><div id="lex-task-detail" class="lex-panel" role="status">Lendo as tarefas…</div>','home');
  const keepPolling=await loadTasks(selectedId);
  if(!selectedId||!keepPolling)return;
  const handle=setInterval(async()=>{if(!(await loadTasks(selectedId))&&taskWatch===handle)stopTaskWatch(handle)},15000);
  taskWatch=handle;
};
// Recibos do dia: tudo que o LEX fez hoje, com hora, alvo, quem autorizou e origem.
const RECEIPT_LABEL={mensagem_enviada:'Mensagem enviada',ordem_confirmada:'Pedido confirmado',atendimento_recepcao:'Cliente atendido',andamento_registrado:'Andamento registrado',prazo_confirmado:'Prazo confirmado',prazo_cumprido:'Prazo cumprido',tarefa_concluida:'Tarefa concluída',minuta_pronta:'Minuta pronta',rotina_noturna:'Rotina da noite'};
const RECEIPT_SOURCE={whatsapp:'WhatsApp',telegram:'Telegram',datajud:'Datajud',djen:'Diário de Justiça',pje:'PJe',conector:'conector do navegador',task_engine:'LEX',lex:'LEX',manual:'cadastro manual'};
function receiptHtml(r){
  const fix="Corrija o recibo de "+(r.hora?r.hora+' ':'')+'('+(RECEIPT_LABEL[r.tipo]||r.tipo)+'): '+r.oque;
  const open=r.tipo==='tarefa_concluida'||r.tipo==='minuta_pronta'?(r.ref?'<button onclick="lexTarefas(\''+esc(String(r.ref))+'\')">Ver tarefa</button>':''):r.tipo==='andamento_registrado'||r.tipo==='prazo_confirmado'||r.tipo==='prazo_cumprido'?(r.ref?'<button onclick="lexOpenProc(\''+esc(String(r.ref))+'\')">Abrir processo</button>':''):r.tipo==='atendimento_recepcao'||r.tipo==='mensagem_enviada'||r.tipo==='ordem_confirmada'?'<button onclick="lexChannel(\'all\')">Ver conversa</button>':'';
  return '<article class="lex-receipt"><div class="lex-receipt-head"><span class="ok">'+esc(RECEIPT_LABEL[r.tipo]||r.tipo)+'</span><span>'+esc(r.hora||'sem hora')+'</span></div><dl>'
    +'<dt>O quê</dt><dd>'+esc(r.oque||'')+'</dd>'
    +(r.para?'<dt>Para quem</dt><dd>'+esc(r.para)+'</dd>':'')
    +(r.autorizado_por?'<dt>Autorizado</dt><dd>por '+esc(r.autorizado_por)+'</dd>':'')
    +(r.origem?'<dt>Origem</dt><dd>'+esc(RECEIPT_SOURCE[r.origem]||r.origem)+'</dd>':'')
    +'</dl><div class="lex-receipt-actions">'+open+'<button class="ghost" onclick="lexChat();setTimeout(()=>lexPrefill('+esc(JSON.stringify(fix))+'),120)">Enviar correção</button></div></article>';
}
window.lexRecibos=async function(){navMark('recibos');
  shell('Recibos','<div class="lex-page-head"><div><h1>O que o LEX fez hoje</h1></div></div><div id="lex-receipts" class="lex-panel" role="status">Lendo os registros de hoje…</div>','mais');
  const box=$('#lex-receipts');if(!box)return;
  try{
    const d=await lexApi('/api/escritorio/recibos');if(!box.isConnected)return;
    const c=d.contagens||{},rows=Array.isArray(d.recibos)?d.recibos:[];
    const counters='<div class="lex-receipt-grid"><div><strong class="g">'+Number(c.concluidas||0)+'</strong><span>concluídas</span></div><div><strong class="b">'+Number(c.em_andamento||0)+'</strong><span>em andamento</span></div><div class="'+(Number(c.aguardam_voce||0)?'hot':'')+'"><strong class="a">'+Number(c.aguardam_voce||0)+'</strong><span>aguarda'+(Number(c.aguardam_voce||0)===1?'':'m')+' você</span></div></div>';
    const fail=Array.isArray(d.falhas)&&d.falhas.length?'<div class="lex-warning">Não consegui ler '+esc(d.falhas.join(', '))+'. A lista pode estar incompleta.</div>':'';
    box.innerHTML=counters+fail+(rows.length?rows.map(receiptHtml).join(''):'<div class="lex-empty">Nenhum registro hoje.'+(fail||!d.mensagem?'':' '+esc(String(d.mensagem)))+'</div>');
  }catch(err){if(box.isConnected)box.innerHTML='<div class="lex-warning">Não consegui ler os recibos: '+esc(err.message||'falha no servidor')+'</div>'}
};
window.lexSelectChatProcess=function(id){try{sessionStorage.setItem('lex_chat_process_id',String(id||''))}catch{}};
window.lexSwitchChatProcess=function(id){window.lexSelectChatProcess(id);window.lexChat(id)};
window.lexStartVoice=function(){const SR=window.SpeechRecognition||window.webkitSpeechRecognition;const input=$('#lex-chat-input');if(!input)return;if(!SR){input.placeholder='Ditado por voz não disponível neste navegador.';input.focus();return}const rec=new SR();rec.lang='pt-BR';rec.interimResults=false;rec.maxAlternatives=1;const btn=$('#lex-mic-btn');if(btn)btn.classList.add('listening');rec.onresult=e=>{const txt=e.results?.[0]?.[0]?.transcript||'';input.value=(input.value?input.value+' ':'')+txt;input.focus()};rec.onerror=()=>{input.placeholder='Não consegui ouvir. Digite sua mensagem.'};rec.onend=()=>btn?.classList.remove('listening');rec.start()};
window.lexChat=function(selectedId){navMark('lex');const items=procs();let saved='';try{saved=String(selectedId||sessionStorage.getItem('lex_chat_process_id')||'')}catch{saved=String(selectedId||'')}if(saved&&!items.some(p=>String(p.id)===saved))saved='';window.lexSelectChatProcess(saved);const history=chatHistoryHtml(saved);const body='<div class="lex-chat-head">'+bot()+'<div><h1>Olá, '+esc(first())+'!</h1><p>Como posso ajudar hoje?</p></div></div><div class="lex-search lex-chat-context"><span>⚖</span><select id="lex-chat-process" onchange="lexSwitchChatProcess(this.value)" style="width:100%;min-height:44px;background:transparent;border:0;color:inherit;outline:0"><option value="">Conversa geral, sem processo</option>'+items.slice(0,150).map(p=>'<option value="'+esc(String(p.id))+'" '+(String(p.id)===saved?'selected':'')+'>'+esc((p.numero||'sem número')+' · '+(p.nome||p.partes||'Processo'))+'</option>').join('')+'</select></div><div class="lex-chat-shortcuts"><button onclick="lexPrefill(\'Analise o processo selecionado e a última decisão.\')">Analisar processo</button><button onclick="lexPrefill(\'Prepare uma minuta de peça para minha revisão.\')">Minuta de peça</button><button onclick="lexPrazos()">Ver prazos</button><button onclick="lexPrefill(\'Analise os riscos e próximos passos deste caso.\')">Analisar risco</button><button onclick="lexPrefill(\'Pesquise jurisprudência atual e relevante para este caso.\')">Jurisprudência</button><button onclick="lexSetores()">Setores</button></div><div class="lex-conversation" id="lex-conversation"><div class="lex-msg bot">Peça uma análise, uma peça ou um prazo. O que eu preparar passa pela sua revisão.</div>'+history+'</div><form class="lex-chatbar" onsubmit="lexSendChat(event)"><textarea id="lex-chat-input" rows="1" placeholder="Peça ao LEX"></textarea><button id="lex-mic-btn" type="button" title="Falar" onclick="lexStartVoice()">Falar</button><button type="submit">Enviar</button></form><div class="lex-suggestion"><b>Sugestão do LEX</b><span>Começar pelos casos com prazo mais próximo?</span><button onclick="lexPrazos()">Ver prazos</button></div>';shell('LEX',body,'lex');setTimeout(()=>{const c=$('#lex-conversation');if(c)c.scrollTop=c.scrollHeight;$('#lex-chat-input')?.focus()},60)};
window.lexPrefill=t=>{const i=$('#lex-chat-input');if(i){i.value=t;i.focus()}};
// Mudança no processo preparada pelo LEX: mostra o antes → depois e grava só no Confirmar.
const lexPropostas=new Map();
function lexPropostaLinhas(p,atual){const l=[];const st=p.status||p.novo_status;if(st&&String(st).toUpperCase()!==String(atual.status||'').toUpperCase())l.push(['Status',(atual.status||'?')+' → '+st]);if(p.setor&&p.setor!==atual.setor)l.push(['Setor',(atual.setor||'?')+' → '+p.setor]);const an=p.andamento||p.andamento_novo;if(an)l.push(['Andamento novo',String(an).slice(0,400)]);const px=p.proxima_acao||p.nova_proxacao;if(px)l.push(['Próxima ação',String(px).slice(0,200)]);const pr=p.prazo!==undefined?p.prazo:p.novo_prazo;if(pr)l.push(['Prazo novo',String(pr)]);if(p.integrar_parecer)l.push(['Resumo do parecer',String(p.integrar_parecer).slice(0,200)]);if(Array.isArray(p.lembretes_concluidos)&&p.lembretes_concluidos.length)l.push(['Lembretes concluídos',String(p.lembretes_concluidos.length)]);return l}
function lexPropostaHtml(proposta,process){const linhas=lexPropostaLinhas(proposta||{},process||{});if(!linhas.length)return'';const key='prop-'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);lexPropostas.set(key,{processo_id:process.id,proposta});return'<div class="lex-msg bot lex-proposta" id="'+key+'"><strong>Mudança preparada, ainda não gravada</strong><ul>'+linhas.map(([k,v])=>'<li><b>'+esc(k)+':</b> '+esc(v)+'</li>').join('')+'</ul><div class="lex-proposta-acoes"><button type="button" onclick="lexConfirmarProposta(\''+key+'\')">Confirmar</button> <button type="button" onclick="lexCancelarProposta(\''+key+'\')">Cancelar</button></div></div>'}
window.lexConfirmarProposta=async function(key){const item=lexPropostas.get(key),el=document.getElementById(key);if(!item||!el)return;const acoes=el.querySelector('.lex-proposta-acoes');if(acoes)acoes.textContent='Gravando…';try{await lexApi('/api/vivo/aplicar',{method:'POST',body:JSON.stringify({processo_id:item.processo_id,proposta:item.proposta})});lexPropostas.delete(key);if(acoes)acoes.textContent='Gravado no processo.';try{if(typeof carregarDoServidor==='function')await carregarDoServidor()}catch{}}catch(err){if(acoes)acoes.innerHTML='Não gravei: '+esc(err.message||'falha no servidor')+' <button type="button" onclick="lexConfirmarProposta(\''+key+'\')">Tentar de novo</button>'}};
window.lexCancelarProposta=function(key){lexPropostas.delete(key);const acoes=document.getElementById(key)?.querySelector('.lex-proposta-acoes');if(acoes)acoes.textContent='Descartada. Nada mudou no processo.'};
window.lexSendChat=async function(e){e?.preventDefault();const input=$('#lex-chat-input'),box=$('#lex-conversation');const text=input?.value.trim();if(!text||!box)return;const selected=String($('#lex-chat-process')?.value||'');const process=procs().find(p=>String(p.id)===selected)||null;if(selected&&!process){box.insertAdjacentHTML('beforeend','<div class="lex-msg bot error">Este processo não está mais na lista. Escolha de novo.</div>');return}window.lexSelectChatProcess(selected);const historico=loadChatHistory(selected);box.insertAdjacentHTML('beforeend','<div class="lex-msg me">'+esc(text)+'</div>');input.value='';box.insertAdjacentHTML('beforeend','<div class="lex-msg bot pending" id="lex-pending">LEX está analisando…</div>');box.scrollTop=box.scrollHeight;const espera=setTimeout(()=>{const p=$('#lex-pending');if(p)p.textContent='O LEX ainda está trabalhando… Pedidos maiores levam alguns minutos; não precisa reenviar.'},15000);try{const payload={mensagem:text,historico};if(process){payload.processo_id=process.id;payload.numero_processo=process.numero||null;payload.processo_nome=process.nome||process.partes||null;payload.setor=process.setor||null}const d=await lexApi('/api/vivo/conversar',{method:'POST',body:JSON.stringify(payload),timeoutMs:240000});const ans=d?.resposta||d?.reply||d?.mensagem||d?.texto||d?.resultado||d?.content||'A IA não respondeu e nada foi feito. Peça de novo.';const answer=typeof ans==='string'?ans:JSON.stringify(ans);$('#lex-pending')?.remove();box.insertAdjacentHTML('beforeend','<div class="lex-msg bot">'+esc(answer)+'</div>');if(d?.proposta&&process)box.insertAdjacentHTML('beforeend',lexPropostaHtml(d.proposta,process));saveChatHistory(selected,[...historico,{role:'user',content:text},{role:'assistant',content:answer}]);if(d?.tarefa?.id&&typeof window.lexAcompanharTarefa==='function')window.lexAcompanharTarefa(d.tarefa.id,selected);else if(d?.precisa_anexo&&typeof window.lexPedirPeca==='function')box.insertAdjacentHTML('beforeend','<div class="lex2-says-actions"><button type="button" class="principal" onclick="lexAuditarPeca()">Anexar a peça</button></div>')}catch(err){$('#lex-pending')?.remove();box.insertAdjacentHTML('beforeend','<div class="lex-msg bot error">Não consegui responder agora: '+esc(err.message||'falha no servidor')+'.</div>')}finally{clearTimeout(espera)}box.scrollTop=box.scrollHeight};

const channelDesk={channel:'all',rows:[],selected:null,query:'',historyGeneration:0};
function channelName(channel){return channel==='telegram'?'Telegram':channel==='whatsapp'?'WhatsApp':'Conversas'}
const canalEstado=v=>v===true?['on','ligado']:v===false?['off','desligado']:['','não conferido'];
function channelIcon(channel,t=15){return ico(channel==='telegram'?'telegram':'whatsapp',t)}
function channelKey(row){return String(row.origem||'whatsapp')+':'+String(row.id||row.numero||'')}
function channelWhen(value){if(!value)return'';const d=new Date(value);return Number.isNaN(d.getTime())?'':d.toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}
async function loadChannelRows(channel){
  const statuses=['urgente','aguardando_advogado','administrativo','arquivado'];
  const batches=await Promise.all(statuses.map(status=>lexApi('/api/escritorio/recepcao?status='+status)));
  const map=new Map();
  for(const batch of batches)for(const row of (batch.contatos||[])){
    if(channel!=='all'&&row.origem!==channel)continue;
    map.set(channelKey(row),row);
  }
  return [...map.values()].sort((a,b)=>String(b.atualizado_em||'').localeCompare(String(a.atualizado_em||'')));
}
function channelListHtml(){
  const q=channelDesk.query.toLowerCase();
  const rows=channelDesk.rows.filter(row=>!q||[row.nome,row.id,row.numero,row.ultima_mensagem,row.classe].join(' ').toLowerCase().includes(q));
  return rows.map(row=>{
    const key=channelKey(row),active=channelDesk.selected===key?' active':'',archived=row.status==='arquivado';
    return '<button class="lex-channel-contact'+active+'" onclick="lexSelectChannelContact(\''+esc(String(row.origem||'whatsapp'))+'\',\''+esc(String(row.id||row.numero||''))+'\')"><span class="lex-channel-avatar">'+esc(initials(row.nome||'Contato'))+'</span><span class="lex-channel-contact-copy"><strong>'+esc(row.nome||'Contato')+'</strong><small>'+esc(row.ultima_mensagem||'Sem mensagem')+'</small><em>'+esc(channelWhen(row.atualizado_em))+'</em></span><span class="lex-channel-contact-meta"><span>'+channelIcon(row.origem)+' '+esc(channelWhen(row.atualizado_em))+'</span>'+(row.urgente?'<b>urgente</b>':'')+(archived?'<i>arquivada</i>':'')+'</span></button>';
  }).join('')||'<p class="lex-vazio">'+(channelDesk.query?'Nenhuma conversa com esse nome ou texto.':'Nenhum atendimento de cliente '+(channelDesk.channel==='all'?'ainda.':'no '+channelName(channelDesk.channel)+'.'))+'</p>';
}
function renderChannelList(){
  const list=$('#lex-channel-list');if(list)list.innerHTML=channelListHtml();
  const count=$('#lex-channel-count');if(count)count.textContent=String(channelDesk.rows.filter(x=>x.status!=='arquivado').length);
}
window.lexChannelSearch=function(value){channelDesk.query=String(value||'');renderChannelList()};
window.lexChannel=async function(channel='all'){navMark('conversas');
  channelDesk.channel=['whatsapp','telegram','all'].includes(channel)?channel:'all';channelDesk.selected=null;channelDesk.query='';channelDesk.historyGeneration++;
  const canal=id=>'<button type="button" id="lex-canal-'+id+'" class="'+(channelDesk.channel===id?'on':'')+'" aria-pressed="'+(channelDesk.channel===id)+'" onclick="lexChannel(\''+(channelDesk.channel===id?'all':id)+'\')">'+channelIcon(id,19)+'<b>'+channelName(id)+'</b><small>conferindo…</small></button>';
  const body='<div class="lex-page-head lex-channel-page-head"><div><h1>Conversas</h1></div><button onclick="lexChannel(\''+esc(channelDesk.channel)+'\')" aria-label="Atualizar as conversas">'+ico('atualizar',19)+'</button></div>'
    +'<div class="lex-canais">'+canal('whatsapp')+canal('telegram')+'</div><div id="lex-canal-aviso"></div>'
    +'<section class="lex-channel-console" id="lex-channel-console"><aside class="lex-channel-sidebar"><div id="lex-minhas" class="lex-minhas"></div><label class="lex-channel-search">'+ico('buscar',18)+'<input placeholder="Buscar conversa" aria-label="Buscar conversa" oninput="lexChannelSearch(this.value)"></label><div id="lex-channel-list" class="lex-channel-list"><p class="lex-vazio">Carregando as conversas…</p></div></aside>'
    +'<section class="lex-channel-chat" id="lex-channel-chat"><div class="lex-channel-placeholder"><h2>Escolha uma conversa</h2><p>A resposta sai pelo mesmo canal em que a mensagem chegou, e só depois do seu OK.</p></div></section></section>';
  shell('Conversas',body,'conversas');
  // A conversa dele com o LEX vem no alto (office-conversa-ui.js); abaixo, os clientes.
  window.lexMinhas?.(channelDesk.channel);conferirCanaisDaTela();
  try{channelDesk.rows=await loadChannelRows(channelDesk.channel);renderChannelList();window.lexAtualizarContas?.()}catch(err){const list=$('#lex-channel-list');if(list)list.innerHTML='<p class="lex-vazio">Não consegui carregar as conversas: '+esc(err.message||'falha no servidor')+'</p>'}
};
// Cliente que escreve com a tela aberta entra na lista sem ninguém tocar em nada.
window.lexAtualizarClientes=async function(){
  if(!$('#lex-channel-list')||channelDesk.selected||channelDesk.query)return;
  const canal=channelDesk.channel;let rows;try{rows=await loadChannelRows(canal)}catch{return}
  if(canal!==channelDesk.channel||channelDesk.selected||channelDesk.query||JSON.stringify(rows)===JSON.stringify(channelDesk.rows))return;
  channelDesk.rows=rows;renderChannelList();
};
// Estado real de cada canal, dito pelo servidor. Sem resposta, a tela diz "não conferido".
async function conferirCanaisDaTela(){
  if(typeof window.lexConferirCanais!=='function')return;
  const c=await window.lexConferirCanais(),fora=[];
  for(const id of ['whatsapp','telegram']){
    const b=document.getElementById('lex-canal-'+id),x=b?.querySelector('small');if(!x)continue;
    const [classe,texto]=canalEstado(c?.[id]);x.className=classe;x.textContent=texto;if(c?.[id]===false)fora.push(id);
  }
  const aviso=$('#lex-canal-aviso');if(!aviso||!fora.length)return;
  let admin=false;try{admin=typeof window.podeConfig==='function'&&!!window.podeConfig()}catch{}
  aviso.innerHTML='<div class="lex-pub-estado falta"><span>'+fora.map(channelName).join(' e ')+(fora.length>1?' estão desligados':' está desligado')+'. Mensagem nova não chega ao LEX por '+(fora.length>1?'eles':'ele')+'.'+(admin?'':' Peça ao administrador para ligar.')+'</span>'+(admin?'<button type="button" class="lex-btn" onclick="goLex(\''+fora[0]+'\')">'+(fora[0]==='whatsapp'&&window.lexWhatsappFora?.(c?.detalheWhatsapp)?'Ver o que falta':'Ligar')+'</button>':'')+'</div>';
}
function bolhasCliente(history){
    return history.map(m=>{
      const outgoing=m.direcao!=='entrada',who=m.direcao==='saida_operador'?'Equipe':m.direcao==='saida_lex'?'LEX':'Contato';
      return '<div class="lex-channel-bubble '+(outgoing?'out':'in')+'"><small>'+esc(who)+'</small><p>'+esc(m.texto||'')+'</p><time>'+esc(channelWhen(m.criado_em))+'</time></div>';
    }).join('')||'<div class="lex-empty">Sem histórico registrado.</div>';
}
window.lexRelerCliente=async function(){
  const key=channelDesk.selected,generation=channelDesk.historyGeneration,box=$('#lex-channel-messages');
  if(!key||!box)return;
  const [origem,id]=key.split(':');
  const atual=()=>box.isConnected&&channelDesk.selected===key&&generation===channelDesk.historyGeneration;
  try{
    const d=await lexApi('/api/escritorio/recepcao/historico?origem='+encodeURIComponent(origem)+'&id='+encodeURIComponent(id));
    if(!atual())return;
    if(!Array.isArray(d?.historico))throw new Error();
    box.parentElement.querySelector('[data-reler-erro]')?.remove();
    const html=bolhasCliente(d.historico);
    if(box._lido!==html){
      const fim=box.scrollHeight-box.scrollTop-box.clientHeight<80,topo=box.scrollTop;
      box.innerHTML=html;box._lido=html;box.scrollTop=fim?box.scrollHeight:topo;
    }
  }catch{
    if(atual()&&!box.parentElement.querySelector('[data-reler-erro]'))box.insertAdjacentHTML('afterend','<small role="status" data-reler-erro>Histórico desatualizado. Tentando novamente.</small>');
  }
};
window.lexSelectChannelContact=async function(origem,id){
  window.lexFecharMinha?.();
  const key=String(origem)+':'+String(id);channelDesk.selected=key;const generation=++channelDesk.historyGeneration;renderChannelList();
  if(channelDesk.commandTimer){clearTimeout(channelDesk.commandTimer);channelDesk.commandTimer=null}
  const consoleEl=$('#lex-channel-console'),chat=$('#lex-channel-chat');if(consoleEl)consoleEl.classList.add('has-open-chat');if(!chat)return;
  const row=channelDesk.rows.find(x=>channelKey(x)===key)||{origem,id,nome:'Contato'};
  chat.innerHTML='<div class="lex-channel-chat-loading">Carregando histórico…</div>';
  try{
    const [d,pending]=await Promise.all([
      lexApi('/api/escritorio/recepcao/historico?origem='+encodeURIComponent(origem)+'&id='+encodeURIComponent(id)),
      lexApi('/api/escritorio/recepcao/comandos?origem='+encodeURIComponent(origem)+'&id='+encodeURIComponent(id))
    ]);
    if(generation!==channelDesk.historyGeneration||channelDesk.selected!==key||!chat.isConnected)return;
    const history=Array.isArray(d.historico)?d.historico:[];
    const msgs=bolhasCliente(history);
    chat.innerHTML='<header class="lex-channel-chat-head"><button class="lex-channel-back" onclick="lexCloseChannelContact()" aria-label="Voltar às conversas">'+ico('voltar',20)+'</button><span class="lex-channel-avatar">'+esc(initials(row.nome||'Contato'))+'</span><div><strong>'+esc(row.nome||'Contato')+'</strong><small>'+esc(channelName(origem))+' · '+esc(String(id))+'</small></div><button class="lex-channel-archive" onclick="lexArchiveChannelContact(\''+esc(origem)+'\',\''+esc(String(id))+'\')" '+(row.status==='arquivado'?'disabled':'')+'>'+(row.status==='arquivado'?'Arquivado':'Arquivar')+'</button></header><div class="lex-channel-messages" id="lex-channel-messages">'+msgs+'</div><div class="lex-channel-command-status" id="lex-channel-command-status"></div><form class="lex-channel-compose" onsubmit="lexSendChannelCommand(event)"><textarea id="lex-channel-compose-text" rows="1" maxlength="3500" placeholder="Dê uma ordem ao LEX…"></textarea><button type="submit">Executar</button></form>';
    const messages=$('#lex-channel-messages');if(messages)messages.scrollTop=messages.scrollHeight;$('#lex-channel-compose-text')?.focus();
    const jobs=Array.isArray(pending?.jobs)?pending.jobs:[],latest=jobs.length?jobs[jobs.length-1]:null;
    if(latest){lexRenderChannelCommand(latest);if(!['aguardando_confirmacao','falhou','cancelado','enviado'].includes(latest.status))lexWatchChannelCommand(latest.id,key)}
  }catch(err){if(generation!==channelDesk.historyGeneration||channelDesk.selected!==key||!chat.isConnected)return;chat.innerHTML='<div class="lex-channel-placeholder"><h2>Não consegui abrir a conversa</h2><p>'+esc(err.message||'falha no servidor')+'</p><button onclick="lexCloseChannelContact()">Voltar</button></div>'}
};
window.lexCloseChannelContact=function(){
  window.lexFecharMinha?.();
  channelDesk.historyGeneration++;channelDesk.selected=null;
  if(channelDesk.commandTimer){clearTimeout(channelDesk.commandTimer);channelDesk.commandTimer=null}
  $('#lex-channel-console')?.classList.remove('has-open-chat');renderChannelList();
  const chat=$('#lex-channel-chat');if(chat)chat.innerHTML='<div class="lex-channel-placeholder">'+bot('sm')+'<h2>Escolha uma conversa</h2><p>A resposta sai pelo mesmo canal em que a mensagem chegou, e só depois do seu OK.</p></div>'
};
window.lexRenderChannelCommand=function(job){
  const box=$('#lex-channel-command-status');if(!box||!job)return;
  const status=String(job.status||'');
  if(status==='pendente'||status==='interpretando'){
    box.innerHTML='<div class="lex-command-card working"><strong>O LEX está analisando…</strong><small>'+esc(job.comando||'')+'</small></div>';return;
  }
  if(status==='aguardando_confirmacao'){
    box.innerHTML='<div class="lex-command-card preview"><strong>Mensagem preparada pelo LEX</strong><small>Confira antes do envio para '+esc(job.contato_nome||'o contato')+'.</small><textarea id="lex-command-preview-text" maxlength="3500">'+esc(job.texto_final||'')+'</textarea><div class="lex-command-actions"><button type="button" class="btn-primary" onclick="lexConfirmChannelCommand(\''+esc(job.id)+'\')">Confirmar envio</button><button type="button" class="btn-outline" onclick="lexCancelChannelCommand(\''+esc(job.id)+'\')">Cancelar</button></div></div>';return;
  }
  if(status==='confirmado'||status==='enviando'){
    box.innerHTML='<div class="lex-command-card working"><strong>Enviando pelo '+esc(channelName(job.origem))+'…</strong><small>O canal ainda vai confirmar a entrega.</small></div>';return;
  }
  if(status==='enviado'){
    box.innerHTML='<div class="lex-command-card success"><strong>Enviado</strong><small>Mensagem confirmada pelo '+esc(channelName(job.origem))+'.</small></div>';return;
  }
  if(status==='falhou'){
    box.innerHTML='<div class="lex-command-card error"><strong>Envio não concluído</strong><small>'+esc(job.last_error||'O canal não informou o motivo.')+'</small></div>';return;
  }
  if(status==='cancelado'){
    box.innerHTML='<div class="lex-command-card"><strong>Envio cancelado.</strong></div>';return;
  }
  box.innerHTML='';
};
window.lexWatchChannelCommand=async function(jobId,selected){
  if(!jobId||channelDesk.selected!==selected)return;
  try{
    const d=await lexApi('/api/escritorio/recepcao/comando/'+encodeURIComponent(jobId),{timeoutMs:60000});
    if(channelDesk.selected!==selected)return;
    const job=d.job;lexRenderChannelCommand(job);
    if(['pendente','interpretando','confirmado','enviando'].includes(job?.status)){
      channelDesk.commandTimer=setTimeout(()=>lexWatchChannelCommand(jobId,selected),1800);
    }else if(job?.status==='enviado'){
      const [origem,id]=selected.split(':');
      channelDesk.commandTimer=setTimeout(()=>{if(channelDesk.selected===selected)lexSelectChannelContact(origem,id)},700);
    }
  }catch(err){
    const box=$('#lex-channel-command-status');if(box&&channelDesk.selected===selected)box.innerHTML='<div class="lex-command-card error"><strong>Não consegui consultar o envio</strong><small>'+esc(err.message||'falha de rede')+'</small></div>'
  }
};
window.lexSendChannelCommand=async function(e){
  e?.preventDefault();const input=$('#lex-channel-compose-text');const comando=String(input?.value||'').trim();if(!comando||!channelDesk.selected)return;
  const selected=channelDesk.selected,[origem,id]=selected.split(':'),button=e?.submitter||e?.target?.querySelector('button[type=submit]');if(button)button.disabled=true;
  const box=$('#lex-channel-command-status');if(box)box.innerHTML='<div class="lex-command-card working"><strong>Enviando ao LEX…</strong></div>';
  try{
    const d=await lexApi('/api/escritorio/recepcao/comando',{method:'POST',body:JSON.stringify({origem,id,comando}),timeoutMs:90000});
    if(input)input.value='';lexRenderChannelCommand(d.job);lexWatchChannelCommand(d.job.id,selected);
  }catch(err){
    if(box)box.innerHTML='<div class="lex-command-card error"><strong>O LEX não recebeu o pedido</strong><small>'+esc(err.message||'falha no servidor')+'</small></div>';
    if(typeof window.toast==='function')window.toast(err.message||'Pedido não registrado','erro')
  }finally{if(button)button.disabled=false}
};
window.lexConfirmChannelCommand=async function(jobId){
  const selected=channelDesk.selected,input=$('#lex-command-preview-text'),texto=String(input?.value||'').trim();if(!selected||!texto)return;
  try{
    const d=await lexApi('/api/escritorio/recepcao/comando/'+encodeURIComponent(jobId)+'/confirmar',{method:'POST',body:JSON.stringify({texto}),timeoutMs:60000});
    lexRenderChannelCommand(d.job);lexWatchChannelCommand(jobId,selected);
  }catch(err){if(typeof window.toast==='function')window.toast(err.message||'Confirmação não registrada','erro')}
};
window.lexCancelChannelCommand=async function(jobId){
  try{
    const d=await lexApi('/api/escritorio/recepcao/comando/'+encodeURIComponent(jobId)+'/cancelar',{method:'POST',body:'{}',timeoutMs:60000});
    lexRenderChannelCommand(d.job);
  }catch(err){if(typeof window.toast==='function')window.toast(err.message||'Não foi possível cancelar','erro')}
};
window.lexArchiveChannelContact=async function(origem,id){
  if(!confirm('Arquivar esta conversa?'))return;
  try{await lexApi('/api/escritorio/recepcao/arquivar',{method:'POST',body:JSON.stringify({origem,id})});channelDesk.rows=await loadChannelRows(channelDesk.channel);window.lexCloseChannelContact()}
  catch(err){if(typeof window.toast==='function')window.toast(err.message||'Não foi possível arquivar','erro')}
};

window.goLex=p=>go(p);
window.renderTrabalho=window.lexTarefas;window.renderProcessos=window.lexProcessos;window.renderPrazos=window.lexPrazos;window.lexFocusV2=window.lexChat;
function hook(){themeInit();disableLegacySweep();syncLegacyThemeButton();if(typeof window.ir==='function'&&!window.ir.__commercial){const old=window.ir;window.ir=function(page){if(page==='painel'){window.lexHome();return}if(page==='trabalho'){window.lexTarefas();return}if(page==='processos'){window.lexProcessos();return}if(page==='prazos'){window.lexPrazos();return}return old.apply(this,arguments)};window.ir.__commercial=true}setTimeout(()=>{disableLegacySweep();syncLegacyThemeButton();const c=$('#content');if(c&&c.offsetParent!==null&&!$('.lex-screen',c))window.lexHome()},120)}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',hook,{once:true});else hook();
})();