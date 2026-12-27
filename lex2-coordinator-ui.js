// Enter envia; Shift+Enter quebra linha; não envia no meio da composição de acento (auditoria 01/12/2026).
function lexChatTecla(e){
  if(e.key!=='Enter'||e.shiftKey||e.isComposing)return;
  e.preventDefault();
  if(typeof window.lexSendChat==='function')window.lexSendChat(e);
}
(function(){
'use strict';
const esc=v=>(globalThis.lexFixText||String)(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const procs=()=>{try{return typeof getProcs==='function'?(getProcs()||[]):[]}catch{return[]}};
const LEX_SPECIALISTS=[
  ['Roteador','Lê o pedido, acha o processo e encaminha.',false],
  ['Cadastrador / Autuação','Organiza cliente, processo, documentos e dados faltantes.',false],
  ['Cobrador','Acompanha tarefas e pendências até o fim.',false],
  ['Assessor','Analisa o processo: situação, riscos, pontos fortes e fracos e próximos passos.',true],
  ['Jurídico judicial','Processos judiciais, peças e providências.',true],
  ['Jurídico administrativo','Processos em órgãos administrativos.',true],
  ['Pesquisa decisória','Como o julgador decide, com as decisões lidas e os limites da amostra.',true],
  ['Pericial','Cálculos, quesitos, pareceres e análise técnica.',true],
  ['PJe','Número, partes, andamentos e expedientes no tribunal.',false],
  ['Coordenador','Distribui os pedidos e acompanha a execução.',true],
  ['Redação','Escreve petições, contestações e recursos para a sua revisão.',true],
  ['Revisão','Confere o trabalho antes de liberar e devolve o que falta corrigir.',true],
  ['Controladoria','Publicações, expedientes e prazos.',false],
  ['Documental','Organiza documentos e autos de cada processo.',false]
];
const OFFICE_SECTORS=[
  ['recepcao','Recepção','Recebe clientes e mensagens e encaminha.'],
  ['cadastro','Cadastro','Confere cliente, processo, documentos e dados faltantes.'],
  ['iniciais','Iniciais','Prepara o caso conferido para distribuição ou protocolo.'],
  ['processos','Processos','Partes, vara, tribunal, andamentos e situação.'],
  ['prazos','Prazos','Publicações, expedientes e prazos confirmados.'],
  ['pecas','Peças','Produz petições, contestações, recursos e minutas.'],
  ['pericia','Perícia','Cálculos, quesitos e pareceres.'],
  ['revisao','Revisão','Confere o trabalho e libera a próxima etapa.'],
  ['concluidos','Concluídos','Encerra o caso e guarda o histórico.']
];
function stageOf(p){
  const s=String(p?.office_stage||p?.fluxo_setor||p?.setor_fluxo||'').toLowerCase();
  if(OFFICE_SECTORS.some(([code])=>code===s))return s;
  if(/CONCLU|ARQUIV|ENTREGUE|GANHO|PERDIDO/i.test(String(p?.status||'')))return'concluidos';
  if(String(p?.docsFaltantes||p?.docs_faltantes||'').trim())return'cadastro';
  if(String(p?.setor||'').toLowerCase()==='autuacao'||/EM_PREP|PRONTO|AGUARDANDO_APROVACAO/i.test(String(p?.status||'')))return'iniciais';
  if(p?.prazoReal||p?.prazo)return'prazos';
  const auto=String(p?.setor_auto?.setor||''); // regra do servidor (lib/setores-auto.js)
  return OFFICE_SECTORS.some(([code])=>code===auto)?auto:'processos';
}
function sectorCounts(){
  const counts=Object.fromEntries(OFFICE_SECTORS.map(([code])=>[code,0]));
  for(const p of procs())counts[stageOf(p)]=(counts[stageOf(p)]||0)+1;
  return counts;
}
function specialistMap(){
  return '<details class="lex2-specialists"><summary><span><b>Os 14 especialistas do LEX</b><small>O LEX aciona cada um sozinho. Você só faz o pedido.</small></span><strong>Ver</strong></summary>'
    +'<div class="lex2-specialist-grid">'+LEX_SPECIALISTS.map(([name,desc,needsAi])=>'<div class="lex2-specialist-card"><span><b>'+esc(name)+'</b><small>'+esc(desc)+'</small></span><em class="'+(needsAi?'needs-ai':'operational')+'">'+(needsAi?'usa IA':'sem IA')+'</em></div>').join('')+'</div>'
    +'</details>';
}
function officeMap(){
  const rows=procs(),counts=sectorCounts(),official=rows.filter(processOfficial).length;
  return '<details class="lex2-office-map"><summary><span><b>Setores do escritório</b><small>'+rows.length+' processo'+(rows.length===1?'':'s')+', '+official+' conferido'+(official===1?'':'s')+' no tribunal</small></span><strong>Ver</strong></summary>'
    +'<div class="lex2-database"><button type="button" onclick="lexProcessos()"><span><b>Processos</b><small>Partes, andamentos, prazos, documentos e histórico de cada caso.</small></span><em>Abrir</em></button></div>'
    +'<div class="lex2-sector-grid">'+OFFICE_SECTORS.map(([code,name,desc])=>'<button type="button" onclick="lex2Prefill(\'Explique o setor '+esc(name)+' e o que ele tem para fazer agora.\')"><span><b>'+esc(name)+'</b><small>'+esc(desc)+'</small></span><em>'+Number(counts[code]||0)+'</em></button>').join('')+'</div>'
    +'</details>';
}
function processOfficial(p){return !!(p?.last_court_sync_at||p?.partes_verificadas_em||p?.cadastro_conferido==='tribunal'||p?.numero_verificado_fonte==='pje')}
function safeLabel(p){
  if(!p)return'Processo';
  if(processOfficial(p))return p.nome_oficial||p.nome||p.partes||p.numero||'Processo';
  const m=String(p.numero||'').match(/\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}/);
  return m?'Processo '+m[0]+', a conferir':'Processo a conferir';
}
function consumeContext(selectedId){
  const requested=String((selectedId===undefined?window.__lexDossierContext?.case_id:selectedId)||'');
  window.__lexDossierContext=null;
  return requested&&procs().some(p=>String(p.id)===requested)?requested:'';
}
function processSearchText(p){
  return [p?.numero,p?.nome,p?.nome_oficial,p?.partes,p?.cliente,p?.grupo,p?.assunto,p?.tribunal,p?.vara]
    .filter(Boolean).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
}
function recentProcessIds(){
  try{const a=JSON.parse(localStorage.getItem('lex_recent_processes')||'[]');return Array.isArray(a)?a.map(String).slice(0,8):[]}catch{return[]}
}
function rememberProcess(id){
  const sid=String(id||'');if(!sid)return;
  try{const next=[sid,...recentProcessIds().filter(x=>x!==sid)].slice(0,8);localStorage.setItem('lex_recent_processes',JSON.stringify(next))}catch{}
}
function searchProcesses(query,limit=12){
  const rows=procs(),q=String(query||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  if(!q){
    const recent=recentProcessIds().map(id=>rows.find(p=>String(p.id)===id)).filter(Boolean);
    const fallback=[...rows].sort((a,b)=>String(b?.atualizado_em||b?.updated_at||'').localeCompare(String(a?.atualizado_em||a?.updated_at||''))).slice(0,limit);
    const seen=new Set(),out=[];for(const p of [...recent,...fallback]){const id=String(p.id);if(seen.has(id))continue;seen.add(id);out.push(p);if(out.length>=limit)break}return out;
  }
  return rows.filter(p=>processSearchText(p).includes(q)).slice(0,limit);
}
// O processo da conversa: escolhido, aparece no alto com o ×; sem escolha, a busca só abre quando
// a pessoa toca em "Escolher processo" (a tela é da conversa, não do formulário).
function processPickerHtml(id){
  return '<div class="lex2-process-picker" id="lex2-process-picker" hidden>'
    +'<label for="lex-process-search">Processo da conversa</label>'
    +'<div class="lex2-process-search"><span>'+icone('buscar',18)+'</span><input id="lex-process-search" type="search" autocomplete="off" placeholder="'+(id?'Trocar processo':'Número, cliente ou parte')+'" oninput="lexSearchProcessContext(this.value)" onfocus="lexSearchProcessContext(this.value)"><button type="button" onclick="lexToggleProcessPicker(false)" aria-label="Fechar a busca">Fechar</button></div>'
    +'<div id="lex-process-results" class="lex2-process-results" role="listbox" aria-label="Resultados da busca"></div>'
    +'</div>'
    +'<input id="lex-chat-process" type="hidden" value="'+esc(String(id||''))+'">';
}
const icone=(n,t)=>typeof lexIcone==='function'?lexIcone(n,t):'';
function dock(on='lex'){return typeof lexDock==='function'?lexDock(on):''}
const topo=op=>typeof lexTopo==='function'?lexTopo(op):'';
function chips(id){
  if(!id)return '<nav class="lex2-context-chips" aria-label="Ações do escritório"><button type="button" class="pick" onclick="lexToggleProcessPicker()">Escolher processo</button><button type="button" onclick="lex2Prefill(\'O que precisa de mim agora?\')">O que precisa de mim</button><button type="button" onclick="lexProcessos()">Processos</button><button type="button" onclick="lexPrazos()">Prazos</button><button type="button" onclick="lexChannel(\'all\')">Mensagens</button><button type="button" onclick="lex2Prefill(\'Quero cadastrar cliente, caso ou processo. Diga o que falta e encaminhe ao Cadastro.\')">Cadastros</button></nav>';
  const c=[
    ['Análise do processo','Analise integralmente o processo selecionado: situação, últimos andamentos, pontos fortes e fracos, pendências, risco e próximos passos. Não invente fato nem prazo.'],
    ['Perfil do julgador','Analise o perfil/padrão decisório do magistrado deste processo usando somente decisões identificadas e fontes verificáveis. Mostre fundamentos recorrentes, provas valorizadas, teses acolhidas/rejeitadas e os limites da amostra.'],
    ['Peça','Prepare uma minuta de peça para minha revisão.'],
    ['Risco','Analise os riscos e próximos passos deste caso.'],
    ['Jurisprudência','Pesquise jurisprudência atual e relevante para este caso.'],
    ['Levar para perícia','Levar para perícia este processo e dizer o que falta.']
  ];
  return '<div class="lex2-context-chips"><button type="button" class="pick" onclick="lexToggleProcessPicker()">Trocar processo</button><button type="button" class="principal" onclick="lexAuditarPeca()">Auditar peça</button>'+c.map(([label,prompt])=>'<button type="button" onclick="lex2Prefill(\''+esc(prompt)+'\')">'+esc(label)+'</button>').join('')+'</div>'
}
function welcome(id){
  return '<div class="lex-msg bot lex2-welcome"><b>'+(id?'O que você precisa neste processo?':'O que você precisa?')+'</b><br>Escreva como falaria com alguém da equipe. '+(id?'Já estou com os dados deste processo.':'Eu localizo o processo, faço o trabalho e trago o resultado.')+' Quando faltar algo seu, eu aviso.</div>';
}
function history(id){
  try{
    const saved=JSON.parse(sessionStorage.getItem('lex_chat_history_'+(id?'process_'+id:'general'))||'[]');
    const rows=(Array.isArray(saved)?saved:[]).filter(m=>m&&['user','assistant'].includes(m.role)&&typeof m.content==='string').slice(-20);
    if(!rows.length)return welcome(id);
    return rows.map(m=>'<div class="lex-msg '+(m.role==='user'?'me':'bot')+'">'+esc(m.content)+'</div>').join('')
  }catch{return welcome(id)}
}
function conversou(id){try{const v=JSON.parse(sessionStorage.getItem('lex_chat_history_'+(id?'process_'+id:'general'))||'[]');return Array.isArray(v)&&v.length>0}catch{return false}}
function render(selectedId){
  const id=consumeContext(selectedId),p=procs().find(x=>String(x.id)===id);
  const host=document.getElementById('content');if(!host)return;
  window.lexNavMarca?.('lex');
  window.lexSelectChatProcess?.(id);if(id)rememberProcess(id);
  document.body.classList.add('lex-commercial','lex2-core','lex2-coordinator');
  host.innerHTML='<main class="lex-screen lex2-lex">'
    +topo()
    // Uma linha de estado; com processo, o nome dele e o × para voltar à conversa geral.
    +(p?'<section class="lex2-lex-head com-processo"><span><small>Processo desta conversa</small><h1>'+esc(safeLabel(p))+'</h1><p>'+esc([p.numero,p.cliente].filter(Boolean).join(' · ')||'sem número')+'</p></span><button type="button" onclick="lexClearProcessContext()" aria-label="Tirar o processo da conversa">Tirar</button></section>'
      :'<section class="lex2-lex-head"><div id="lex2-operational-status" class="lex2-operational-status" role="status">Lendo o escritório…</div></section>')
    +'<section id="lex-conversation" class="lex-conversation" role="log" aria-label="Conversa com o LEX" aria-live="polite">'+(id?'<div id="lex2-ia-aviso"></div>':'<div id="lex2-briefing" class="lex2-briefing"><div class="lex-msg bot lex2-briefing-wait">Lendo prazos, publicações e tarefas…</div></div>')+history(id)+'</section>'
    +'<form class="lex2-command" onsubmit="return lexSendChat(event)">'
    +chips(id)+processPickerHtml(id)
    +'<div class="lex2-command-row"><button class="lex2-attach" data-lex-attachment type="button" aria-label="Anexar documento ou planilha">'+icone('anexar',20)+'</button><textarea id="lex-chat-input" aria-label="Seu pedido ao LEX" rows="2" onkeydown="lexChatTecla(event)" placeholder="Peça ao LEX"></textarea><button class="lex2-send" type="submit" aria-label="Enviar">'+icone('enviar',20)+'</button></div></form>'
    +dock()+'</main>';
  // Conversa já começada: abre no fim. Sem conversa: abre no alto, onde estão os avisos do LEX.
  setTimeout(()=>{const conv=document.getElementById('lex-conversation');if(conv)conv.scrollTop=conversou(id)?conv.scrollHeight:0;if(id)avisarIaParada();else renderBriefing();window.lexRetomarTarefa?.(id)},40)
}
// O LEX fala primeiro: cada aviso é uma mensagem com o botão que executa a ação
// (mesmo caminho das ordens do WhatsApp/Telegram). Só prazo confirmado vira urgência.
async function renderBriefing(){
  const box=document.getElementById('lex2-briefing');if(!box||typeof window.lexBriefing!=='function')return;
  let b;
  try{b=await window.lexBriefing()}catch(e){box.innerHTML='<div class="lex-msg bot">Não consegui ler o escritório agora. Isso não quer dizer que não há pendência.</div>';return}
  if(!box.isConnected)return;
  // O que vence vem primeiro; o que falta ligar vem depois. Quatro avisos à vista, o resto num toque.
  const peso={late:0,urgent:1,soon:2,ok:3,info:4,warn:5};
  const items=(b.messages||[]).filter(m=>m.actions&&m.actions.length).map((m,i)=>[m,i]).sort((x,y)=>(peso[x[0].tone]??4)-(peso[y[0].tone]??4)||x[1]-y[1]).map(x=>x[0]);
  const cartao=m=>'<div class="lex-msg bot lex2-says '+esc(m.tone||'info')+'"><p>'+esc(m.text)+'</p><div class="lex2-says-actions">'+m.actions.map(a=>'<button type="button" onclick="'+esc(a.onclick)+'">'+esc(a.label)+'</button>').join('')+'</div></div>';
  const resto=items.slice(4);
  const html=items.slice(0,4).map(cartao).join('')+(resto.length?'<details class="lex2-mais-avisos"><summary>Mais '+resto.length+' aviso'+(resto.length===1?'':'s')+'</summary>'+resto.map(cartao).join('')+'</details>':'');
  const failed=b.failures&&b.failures.length?'<div class="lex-msg bot lex2-says warn"><p>Não consegui ler '+esc(b.failures.join(', '))+'. Isso não quer dizer que não há pendência.</p></div>':'';
  // Sem leitura completa não se afirma "nada exige você": ausência de dado não é ausência de problema.
  const needsYou=(b.messages||[]).some(m=>m?.needsYou===true);
  box.innerHTML=failed+html+((needsYou||failed)?'':'<div class="lex-msg bot lex2-says ok"><p>Nada espera você agora. <span id="lex2-aviso-onde">'+esc(avisoOnde())+'</span> quando chegar publicação, prazo ou mensagem de cliente.</p></div>')+'<div id="lex2-canais"></div>';
  conferirCanais();
  const status=document.getElementById('lex2-operational-status');
  if(status&&b.status)status.innerHTML='<b>LEX</b><span>'+esc(b.status)+'.</span>';
}
const avisoOnde=()=>typeof window.lexAvisoOnde==='function'?window.lexAvisoOnde():'Aviso aqui';
// Canal de aviso fora do ar é dito na conversa, com o botão que leva à tela de ligar.
async function conferirCanais(){
  if(typeof window.lexConferirCanais!=='function')return;
  const c=await window.lexConferirCanais();
  const onde=document.getElementById('lex2-aviso-onde');if(onde)onde.textContent=window.lexAvisoOnde(c);
  const box=document.getElementById('lex2-canais');if(!box)return;
  const fora=[['WhatsApp','whatsapp',c.whatsapp],['Telegram','telegram',c.telegram]].filter(x=>x[2]===false);
  if(!fora.length){box.innerHTML='';return}
  const nomes=fora.map(x=>x[0]).join(' e ');
  box.innerHTML='<div class="lex-msg bot lex2-says warn"><p>'+esc(nomes)+(fora.length>1?' estão desligados':' está desligado')+'. Por '+(fora.length>1?'eles':'ele')+' não consigo avisar você nem falar com clientes.</p><div class="lex2-says-actions">'+fora.map(x=>'<button type="button" onclick="ir(\''+x[1]+'\')">Ligar '+esc(x[0])+'</button>').join('')+'</div></div>';
}
window.lex2Prefill=function(text){const i=document.getElementById('lex-chat-input');if(!i)return;i.value=text;i.focus()};
// Com processo aberto: só fala da IA quando ela está parada (o escritório inteiro está no Início).
async function avisarIaParada(){
  const box=document.getElementById('lex2-ia-aviso');if(!box)return;
  try{
    const d=await lexApi('/api/trabalho');
    const ai=d?.ia_estado||(d?.ia_configurada===false?'sem_chave':'disponivel');
    const motivo={teto_atingido:'o gasto do mês chegou ao limite',sem_credito:'acabou o crédito no provedor',sem_chave:'falta a chave no servidor'}[ai];
    box.innerHTML=motivo?'<div class="lex-msg bot lex2-says warn"><p>A IA está parada: '+esc(motivo)+'. Análise, redação e pesquisa esperam. Prazos, cadastro e a conferência automática da peça funcionam.</p></div>':'';
  }catch{box.innerHTML=''}
}
window.lexSearchProcessContext=function(query){
  const box=document.getElementById('lex-process-results');if(!box)return;
  const rows=searchProcesses(query,12);
  box.innerHTML=rows.map(p=>'<button type="button" role="option" onclick="lexChooseProcessContext(\''+esc(String(p.id))+'\')"><span><b>'+esc(safeLabel(p))+'</b><small>'+esc([p.numero,p.cliente||p.tribunal||p.vara].filter(Boolean).join(' · '))+'</small></span></button>').join('')
    +(procs().length>12?'<small class="lex2-process-result-note">Mostrando 12. Escreva mais para achar outro.</small>':'');
  box.classList.toggle('open',rows.length>0);
};
window.lexToggleProcessPicker=function(abrir){
  const box=document.getElementById('lex2-process-picker');if(!box)return;
  const mostrar=typeof abrir==='boolean'?abrir:box.hidden;
  box.hidden=!mostrar;
  if(mostrar)document.getElementById('lex-process-search')?.focus?.();
  else document.getElementById('lex-process-results')?.classList?.toggle('open',false);
};
window.lexChooseProcessContext=function(id){rememberProcess(id);window.lexSelectChatProcess?.(id);render(id);window.lexProcessoEscolhido?.(id)};
window.lexClearProcessContext=function(){window.lexSelectChatProcess?.('');render('')};
// "Mais": todas as telas do LEX, por assunto. A lista sai do roteador único (lex-nav.js), então
// tela nova aparece aqui sozinha; as de administrador só para quem é. O que já está na barra de
// baixo (Início, Publicações, LEX, Conversas e Prazos) não se repete.
const MAIS_GRUPOS=[
  ['Acompanhar',['processos','recibos','trabalho','recepcao','mensagens','calendario','estatisticas']],
  ['Produzir',['peticao','pericia','juris','juizes']],
  ['Cadastrar',['agenda','autuacao','preparacao','processos_admin']],
  ['Configurar',['escritorio','whatsapp','telegram','pje','senhas']]
];
const MAIS_FORA=['painel','lex','publicacoes','conversas','prazos'];
const MAIS_DICA={processos:'Todos os casos, por cliente',recibos:'Mensagens, andamentos, prazos e tarefas de hoje',trabalho:'O que está em andamento e o que espera revisão',recepcao:'Clientes que chegaram e esperam resposta',mensagens:'O que entrou e saiu pelos canais',calendario:'Prazos e compromissos por dia',estatisticas:'Números da carteira',
  peticao:'Petições, recursos e minutas',pericia:'Cálculos, quesitos e laudos',juris:'Pesquisa de decisões',juizes:'Como cada julgador decide',agenda:'Clientes e telefones',autuacao:'Casos novos e documentos',preparacao:'O que falta para distribuir',processos_admin:'INSS, Receita e outros órgãos',
  escritorio:'Setores e o que cada um tem para fazer',whatsapp:'Ligar e conferir o número',telegram:'Ligar e conferir o robô',pje:'Tribunais ligados ao LEX',senhas:'Trocar senha e e-mail de entrada'};
const maisLinha=(acao,ic,titulo,dica)=>'<button type="button" onclick="'+acao+'">'+icone(ic,20)+'<span><strong>'+esc(titulo)+'</strong><small>'+esc(dica)+'</small></span>'+icone('seta',16)+'</button>';
function maisHtml(){
  const nav=window.lexNav,rotas=Array.isArray(nav?.rotas)?nav.rotas:[];
  // Sem permissão conhecida, não mostra tela de administrador (o servidor também barra).
  let admin=false;try{admin=typeof window.podeConfig==='function'?!!window.podeConfig():true}catch{admin=false}
  const vistas=new Set(MAIS_FORA);
  const linha=r=>{vistas.add(r.id);return maisLinha('ir(\''+esc(r.id)+'\')',r.id,r.titulo,MAIS_DICA[r.id]||'')};
  const extras={Configurar:maisLinha('lexOab()','pje','Diário, PJe e eproc','OAB ligada e tribunais')+maisLinha('lexEquipe()','equipe','Equipe e acessos','Contas, senhas e desligamento')+(admin?maisLinha("abrirCentroDados()",'dados','Cópia de segurança','Baixar e recuperar os dados do escritório'):'')};
  const grupo=(titulo,itens,extra)=>itens||extra?'<h2 class="lex2-mais-titulo">'+esc(titulo)+'</h2><div class="lex-menu lex2-mais">'+itens+(extra||'')+'</div>':'';
  const partes=MAIS_GRUPOS.map(([titulo,ids])=>grupo(titulo,ids.map(id=>rotas.find(r=>r.id===id)).filter(r=>r&&(!r.admin||admin)).map(linha).join(''),extras[titulo]));
  const novas=rotas.filter(r=>!vistas.has(r.id)&&!MAIS_GRUPOS.some(g=>g[1].includes(r.id))&&(!r.admin||admin)).map(linha).join('');
  return partes.join('')+grupo('Outras telas',novas);
}
function settings(){
  const host=document.getElementById('content');if(!host)return;
  window.lexNavMarca?.('mais');
  host.innerHTML='<main class="lex-screen lex2-settings">'+topo({voltar:'lexHome()'})+'<div class="lex-page-head"><div><h1>Todas as telas</h1></div></div>'
    +maisHtml()
    // Mapa de setores e agentes: consulta, não menu. Fica aqui, fora da conversa.
    +'<section class="lex2-office-tools"><details class="lex2-tools-details"><summary>Setores e especialistas do escritório</summary>'+officeMap()+specialistMap()+'</details></section>'
    +dock('mais')+'</main>';
}
function patch(){
  window.lexChat=render;
  window.lexMais=settings;
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>setTimeout(patch,0),{once:true});else setTimeout(patch,0);
})();
