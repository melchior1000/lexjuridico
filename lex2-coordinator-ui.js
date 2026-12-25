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
  ['Roteador','Entende a ordem, identifica o processo e decide para onde encaminhar.',false],
  ['Cadastrador / Autuação','Organiza cliente, processo, documentos e dados faltantes.',false],
  ['Cobrador','Acompanha tarefas e pendências que precisam voltar para a equipe.',false],
  ['Assessor','Análise do processo: diagnóstico, estratégia, risco, pontos fortes/fracos e próximos passos.',true],
  ['Jurídico judicial','Trabalho jurídico de processos judiciais e apoio às peças e providências.',true],
  ['Jurídico administrativo','Trabalho jurídico de processos e demandas administrativas.',true],
  ['Pesquisa decisória','Perfil / padrão decisório do magistrado com decisões identificadas, fundamentos, provas e limites da amostra.',true],
  ['Pericial','Cálculos, quesitos, pareceres e análise técnica.',true],
  ['PJe','Fontes oficiais: número, partes, andamentos e expedientes nas integrações disponíveis.',false],
  ['Coordenador','Coordena o escritório inteiro, distribui ordens e acompanha a execução.',true],
  ['Redação','Produz petições, contestações, recursos e outras minutas para revisão.',true],
  ['Revisão','Confere entregas antes da liberação e devolve correções quando necessário.',true],
  ['Controladoria','Prazos, DJEN, expedientes, conferência e organização das pendências processuais.',false],
  ['Documental','Organiza documentos, autos, anexos e material vinculado ao processo.',false]
];
const OFFICE_SECTORS=[
  ['recepcao','Recepção','Recebe clientes e mensagens, identifica a demanda e encaminha.'],
  ['cadastro','Cadastro','Confere cliente, processo, documentos e dados faltantes.'],
  ['iniciais','Iniciais','Prepara o caso conferido para distribuição ou protocolo.'],
  ['processos','Processos','Mantém a carteira distribuída: partes, vara, tribunal, andamentos e situação.'],
  ['prazos','Prazos','Controladoria de DJEN, expedientes e prazos confirmados.'],
  ['pecas','Peças','Produz petições, contestações, recursos e minutas.'],
  ['pericia','Perícia','Cuida de cálculos, quesitos, pareceres e material técnico.'],
  ['revisao','Revisão','Confere entregas, devolve correções e libera a próxima etapa.'],
  ['concluidos','Concluídos','Encerra o fluxo sem apagar o histórico nem o banco do processo.']
];
function stageOf(p){
  const s=String(p?.office_stage||p?.fluxo_setor||p?.setor_fluxo||'').toLowerCase();
  if(OFFICE_SECTORS.some(([code])=>code===s))return s;
  if(/CONCLU|ARQUIV|ENTREGUE|GANHO|PERDIDO/i.test(String(p?.status||'')))return'concluidos';
  if(String(p?.docsFaltantes||p?.docs_faltantes||'').trim())return'cadastro';
  if(String(p?.setor||'').toLowerCase()==='autuacao'||/EM_PREP|PRONTO|AGUARDANDO_APROVACAO/i.test(String(p?.status||'')))return'iniciais';
  if(p?.prazoReal||p?.prazo)return'prazos';
  return'processos';
}
function sectorCounts(){
  const counts=Object.fromEntries(OFFICE_SECTORS.map(([code])=>[code,0]));
  for(const p of procs())counts[stageOf(p)]=(counts[stageOf(p)]||0)+1;
  return counts;
}
function specialistMap(){
  return '<details class="lex2-specialists"><summary><span><b>14 agentes do LEX</b><small>Funcionários internos que o LEX aciona automaticamente. Você não precisa escolher agente.</small></span><strong>Ver agentes</strong></summary>'
    +'<div class="lex2-specialist-grid">'+LEX_SPECIALISTS.map(([name,desc,needsAi])=>'<div class="lex2-specialist-card"><span><b>'+esc(name)+'</b><small>'+esc(desc)+'</small></span><em class="'+(needsAi?'needs-ai':'operational')+'">'+(needsAi?'IA':'OP')+'</em></div>').join('')+'</div>'
    +'</details>';
}
function officeMap(){
  const rows=procs(),counts=sectorCounts(),official=rows.filter(processOfficial).length;
  return '<details class="lex2-office-map"><summary><span><b>Escritório completo</b><small>Banco processual: '+rows.length+' processo'+(rows.length===1?'':'s')+' · '+official+' com leitura oficial</small></span><strong>Ver setores</strong></summary>'
    +'<div class="lex2-database"><button type="button" onclick="lexProcessos()"><span><b>Banco processual</b><small>Número, cliente, partes, andamentos, prazos, documentos, histórico, tarefas e fontes permanecem aqui.</small></span><em>Abrir carteira</em></button></div>'
    +'<div class="lex2-sector-grid">'+OFFICE_SECTORS.map(([code,name,desc])=>'<button type="button" onclick="lex2Prefill(\'Explique o setor '+esc(name)+' e o que ele tem para fazer agora.\')"><span><b>'+esc(name)+'</b><small>'+esc(desc)+'</small></span><em>'+Number(counts[code]||0)+'</em></button>').join('')+'</div>'
    +'</details>';
}
function processOfficial(p){return !!(p?.last_court_sync_at||p?.partes_verificadas_em||p?.cadastro_conferido==='tribunal'||p?.numero_verificado_fonte==='pje')}
function safeLabel(p){
  if(!p)return'Processo';
  if(processOfficial(p))return p.nome_oficial||p.nome||p.partes||p.numero||'Processo';
  const m=String(p.numero||'').match(/\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}/);
  return m?'Processo '+m[0]+' — dados a conferir':'Processo — dados a conferir';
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
    +'<div class="lex2-process-search"><span>⌕</span><input id="lex-process-search" type="search" autocomplete="off" placeholder="'+(id?'Trocar processo…':'Buscar por CNJ, cliente, parte ou nome…')+'" oninput="lexSearchProcessContext(this.value)" onfocus="lexSearchProcessContext(this.value)"><button type="button" onclick="lexToggleProcessPicker(false)" aria-label="Fechar a busca">×</button></div>'
    +'<div id="lex-process-results" class="lex2-process-results" role="listbox" aria-label="Resultados da busca"></div>'
    +'</div>'
    +'<input id="lex-chat-process" type="hidden" value="'+esc(String(id||''))+'">';
}
function dock(on){return '<nav class="lex-dock"><button onclick="lexHome()"><b>⌂</b><span>Início</span></button><button onclick="lexProcessos()"><b>▣</b><span>Processos</span></button><button class="lex-main'+(on?'':' on')+'" onclick="lexChat()"><b>◉</b><span>LEX</span></button><button onclick="lexPrazos()"><b>◷</b><span>Prazos</span></button><button '+(on==='mais'?'class="on" ':'')+'onclick="lexMais()"><b>☰</b><span>Mais</span></button></nav>'}
function chips(id){
  if(!id)return '<nav class="lex2-context-chips" aria-label="Ações do escritório"><button type="button" class="pick" onclick="lexToggleProcessPicker()">⚖ Escolher processo</button><button type="button" onclick="lex2Prefill(\'O que precisa de mim agora?\')">O que precisa de mim</button><button type="button" onclick="lexProcessos()">Processos</button><button type="button" onclick="lexPrazos()">Prazos</button><button type="button" onclick="lexChannel(\'all\')">Mensagens</button><button type="button" onclick="lex2Prefill(\'Quero cadastrar cliente, caso ou processo. Diga o que falta e encaminhe ao Cadastro.\')">Cadastros</button></nav>';
  const c=[
    ['Análise do processo','Analise integralmente o processo selecionado: situação, últimos andamentos, pontos fortes e fracos, pendências, risco e próximos passos. Não invente fato nem prazo.'],
    ['Perfil do magistrado','Analise o perfil/padrão decisório do magistrado deste processo usando somente decisões identificadas e fontes verificáveis. Mostre fundamentos recorrentes, provas valorizadas, teses acolhidas/rejeitadas e os limites da amostra.'],
    ['Peça','Prepare uma minuta de peça para minha revisão.'],
    ['Risco','Analise os riscos e próximos passos deste caso.'],
    ['Jurisprudência','Pesquise jurisprudência atual e relevante para este caso.'],
    ['Levar para perícia','Levar para perícia este processo e dizer o que falta.']
  ];
  return '<div class="lex2-context-chips"><button type="button" class="pick" onclick="lexToggleProcessPicker()">⚖ Trocar processo</button><button type="button" class="principal" onclick="lexAuditarPeca()">📄 Auditar peça</button>'+c.map(([label,prompt])=>'<button type="button" onclick="lex2Prefill(\''+esc(prompt)+'\')">'+esc(label)+'</button>').join('')+'</div>'
}
function welcome(id){
  return '<div class="lex-msg bot lex2-welcome"><b>'+(id?'Vamos resolver este processo.':'O que precisamos resolver?')+'</b><br>Estou aqui. Dê a ordem em linguagem normal: eu acho o processo, aciono quem precisa e volto com o resultado. Se depender de você, digo quem, o quê e qual ação está pendente.</div>';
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
  window.lexSelectChatProcess?.(id);if(id)rememberProcess(id);
  document.body.classList.add('lex-commercial','lex2-core','lex2-coordinator');
  host.innerHTML='<main class="lex-screen lex2-lex">'
    +'<header class="lex-top"><div class="lex-brand-stack" style="display:flex;flex-direction:column;align-items:flex-start"><div><strong>LEX</strong><small>COORDENADOR DO ESCRITÓRIO</small></div>'+(typeof lexAvisoHtml==='function'?lexAvisoHtml():'')+'</div><div class="lex-top-actions"><span class="lex2-autonomy" title="O LEX executa as tarefas; atos externos e protocolo dependem da sua aprovação">EXECUTA · APROVA</span><button onclick="lexToggleTheme()" aria-label="Tema">◐</button><button onclick="lexMais()" aria-label="Mais opções">☰</button></div></header>'
    // Uma linha de estado; com processo, o nome dele e o × para voltar à conversa geral.
    +(p?'<section class="lex2-lex-head com-processo"><span><small>PROCESSO EM CONTEXTO</small><h1>'+esc(safeLabel(p))+'</h1><p>'+esc([p.numero,p.cliente].filter(Boolean).join(' · ')||'sem número')+'</p></span><button type="button" onclick="lexClearProcessContext()" aria-label="Tirar o processo da conversa">×</button></section>'
      :'<section class="lex2-lex-head"><div id="lex2-operational-status" class="lex2-operational-status" role="status">Conferindo o estado do escritório…</div></section>')
    +'<section id="lex-conversation" class="lex-conversation" role="log" aria-label="Conversa com o LEX" aria-live="polite">'+(id?'':'<div id="lex2-briefing" class="lex2-briefing"><div class="lex-msg bot lex2-briefing-wait">Um instante. Estou lendo o estado do escritório.</div></div>')+history(id)+'</section>'
    +'<form class="lex2-command" onsubmit="return lexSendChat(event)">'
    +chips(id)+processPickerHtml(id)
    +'<div class="lex2-command-row"><button class="lex2-attach" data-lex-attachment type="button" aria-label="Anexar documento ou planilha">＋</button><textarea id="lex-chat-input" aria-label="Sua ordem ao LEX" rows="2" onkeydown="lexChatTecla(event)" placeholder="Dê uma ordem ao LEX…"></textarea><button class="lex2-send" type="submit" aria-label="Enviar">↑</button></div></form>'
    +dock()+'</main>';
  // Conversa já começada: abre no fim. Sem conversa: abre no alto, onde estão os avisos do LEX.
  setTimeout(()=>{const conv=document.getElementById('lex-conversation');if(conv)conv.scrollTop=conversou(id)?conv.scrollHeight:0;if(!id)renderBriefing();window.lexRetomarTarefa?.(id)},40)
}
// O LEX fala primeiro: cada aviso é uma mensagem com o botão que executa a ação
// (mesmo caminho das ordens do WhatsApp/Telegram). Só prazo confirmado vira urgência.
async function renderBriefing(){
  const box=document.getElementById('lex2-briefing');if(!box||typeof window.lexBriefing!=='function')return;
  let b;
  try{b=await window.lexBriefing()}catch(e){box.innerHTML='<div class="lex-msg bot">Não consegui ler o estado do escritório agora. Não vou interpretar ausência de dado como ausência de problema.</div>';return}
  if(!box.isConnected)return;
  // O que vence vem primeiro; o que falta ligar vem depois. Quatro avisos à vista, o resto num toque.
  const peso={late:0,urgent:1,soon:2,ok:3,info:4,warn:5};
  const items=(b.messages||[]).filter(m=>m.actions&&m.actions.length).map((m,i)=>[m,i]).sort((x,y)=>(peso[x[0].tone]??4)-(peso[y[0].tone]??4)||x[1]-y[1]).map(x=>x[0]);
  const cartao=m=>'<div class="lex-msg bot lex2-says '+esc(m.tone||'info')+'"><p>'+esc(m.text)+'</p><div class="lex2-says-actions">'+m.actions.map(a=>'<button type="button" onclick="'+esc(a.onclick)+'">'+esc(a.label)+'</button>').join('')+'</div></div>';
  const resto=items.slice(4);
  const html=items.slice(0,4).map(cartao).join('')+(resto.length?'<details class="lex2-mais-avisos"><summary>Mais '+resto.length+' aviso'+(resto.length===1?'':'s')+'</summary>'+resto.map(cartao).join('')+'</details>':'');
  const failed=b.failures&&b.failures.length?'<div class="lex-msg bot lex2-says warn"><p>Não consegui ler '+esc(b.failures.join(', '))+'. Não vou interpretar ausência de dado como ausência de problema.</p></div>':'';
  // Sem leitura completa não se afirma "nada exige você": ausência de dado não é ausência de problema.
  const needsYou=(b.messages||[]).some(m=>m?.needsYou===true);
  box.innerHTML=failed+html+((needsYou||failed)?'':'<div class="lex-msg bot lex2-says ok"><p>Nada exige você agora. <span id="lex2-aviso-onde">'+esc(avisoOnde())+'</span> quando chegar intimação, prazo ou mensagem de cliente.</p></div>')+'<div id="lex2-canais"></div>';
  conferirCanais();
  const status=document.getElementById('lex2-operational-status');
  if(status&&b.status)status.innerHTML='<b>LEX</b><span>'+esc(b.status)+' · '+esc(b.active.length)+' processo'+(b.active.length===1?'':'s')+' acompanhado'+(b.active.length===1?'':'s')+'.</span>';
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
  box.innerHTML='<div class="lex-msg bot lex2-says warn"><p>'+esc(nomes)+(fora.length>1?' estão desligados':' está desligado')+': por '+(fora.length>1?'eles':'ele')+' eu não consigo avisar você nem falar com cliente.</p><div class="lex2-says-actions">'+fora.map(x=>'<button type="button" onclick="ir(\''+x[1]+'\')">Ver '+esc(x[0])+'</button>').join('')+'</div></div>';
}
async function refreshOperationalStatus(){
  const box=document.getElementById('lex2-operational-status');if(!box)return;
  try{
    const d=await lexApi('/api/trabalho');
    const total=Number(d?.contagens?.total??procs().length);
    const pending=(d?.tarefas||[]).filter(t=>['aguardando_revisao','aguardando_dados','aguardando_documento_nitido','aguardando_configuracao','falhou'].includes(t?.status)).length;
    const ai=d?.ia_estado||((d?.ia_configurada===true)?'disponivel':'sem_chave');
    const aiText=ai==='teto_atingido'?'IA jurídica pausada: o escritório atingiu o teto de gasto de IA deste mês. Banco e rotinas operacionais continuam funcionando.'
      :ai==='sem_credito'?'IA jurídica sem crédito: análise, redação, perfil do magistrado e jurisprudência estão pausados; banco e rotinas operacionais continuam funcionando.'
      :ai==='disponivel'?'IA jurídica disponível para os especialistas que precisam dela.'
      :'IA jurídica sem chave ativa: banco e rotinas operacionais continuam funcionando.';
    box.innerHTML='<b>LEX operacional</b><span>'+esc(total)+' processo'+(total===1?'':'s')+' no banco · '+esc(pending)+' pendência'+(pending===1?'':'s')+' de tarefa. '+esc(aiText)+'</span>';
  }catch(e){box.innerHTML='<b>LEX</b><span>Não consegui ler o estado do escritório agora. O banco não foi alterado.</span>'}
}
window.lex2Prefill=function(text){const i=document.getElementById('lex-chat-input');if(!i)return;i.value=text;i.focus()};
window.lexSearchProcessContext=function(query){
  const box=document.getElementById('lex-process-results');if(!box)return;
  const rows=searchProcesses(query,12);
  box.innerHTML=rows.map(p=>'<button type="button" role="option" onclick="lexChooseProcessContext(\''+esc(String(p.id))+'\')"><span><b>'+esc(safeLabel(p))+'</b><small>'+esc([p.numero,p.cliente||p.tribunal||p.vara].filter(Boolean).join(' · '))+'</small></span></button>').join('')
    +(procs().length>12?'<small class="lex2-process-result-note">Mostrando no máximo 12 resultados. Refine a busca para localizar outro processo.</small>':'');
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
// tela nova aparece aqui sozinha; as de administrador só para quem é. Início, Processos e Prazos já
// estão na barra de baixo e não se repetem.
const MAIS_GRUPOS=[
  ['Acompanhar',['recibos','trabalho','recepcao','mensagens','calendario','estatisticas']],
  ['Produzir',['peticao','pericia','juris','juizes']],
  ['Cadastrar',['agenda','autuacao','preparacao','processos_admin']],
  ['Configurar',['escritorio','whatsapp','telegram','pje','senhas']]
];
const MAIS_FORA=['painel','processos','prazos'];
const MAIS_DICA={recibos:'Mensagens, andamentos, prazos e tarefas de hoje',trabalho:'Entregas em andamento e minutas para revisar',recepcao:'Clientes que chegaram e esperam resposta',mensagens:'O que entrou e saiu pelos canais',calendario:'Prazos e compromissos por dia',estatisticas:'Números da carteira',
  peticao:'Petições, recursos e minutas',pericia:'Cálculos, quesitos e laudos',juris:'Pesquisa de decisões',juizes:'Como cada julgador decide',agenda:'Clientes e telefones',autuacao:'Casos novos e documentos',preparacao:'O que falta para distribuir',processos_admin:'INSS, Receita e outros órgãos',
  escritorio:'Setores e atividade dos agentes',whatsapp:'Ligar e conferir o número',telegram:'Ligar e conferir o bot',pje:'Tribunais ligados ao LEX',senhas:'Trocar senha e e-mail de entrada'};
const maisLinha=(acao,icone,titulo,dica)=>'<button type="button" onclick="'+acao+'">'+esc(icone)+'<span><strong>'+esc(titulo)+'</strong><small>'+esc(dica)+'</small></span><b>›</b></button>';
function maisHtml(){
  const nav=window.lexNav,rotas=Array.isArray(nav?.rotas)?nav.rotas:[];
  // Sem permissão conhecida, não mostra tela de administrador (o servidor também barra).
  let admin=false;try{admin=typeof window.podeConfig==='function'?!!window.podeConfig():true}catch{admin=false}
  const vistas=new Set(MAIS_FORA);
  const linha=r=>{vistas.add(r.id);return maisLinha('ir(\''+esc(r.id)+'\')',r.icone||'›',r.titulo,MAIS_DICA[r.id]||'')};
  const extras={Configurar:maisLinha('lexOab()','⚖','Diário, PJe e eproc','OAB ligada e fontes oficiais')+maisLinha('lexEquipe()','👥','Equipe e acessos','Contas, senhas e desligamento')+(admin?maisLinha("abrirCentroDados()",'💾','Centro de Dados','Cópia de segurança e importação'):'')};
  const grupo=(titulo,itens,extra)=>itens||extra?'<h2 class="lex2-mais-titulo">'+esc(titulo)+'</h2><div class="lex-menu lex2-mais">'+itens+(extra||'')+'</div>':'';
  const partes=MAIS_GRUPOS.map(([titulo,ids])=>grupo(titulo,ids.map(id=>rotas.find(r=>r.id===id)).filter(r=>r&&(!r.admin||admin)).map(linha).join(''),extras[titulo]));
  const novas=rotas.filter(r=>!vistas.has(r.id)&&!MAIS_GRUPOS.some(g=>g[1].includes(r.id))&&(!r.admin||admin)).map(linha).join('');
  return partes.join('')+grupo('Outras telas',novas);
}
function settings(){
  const host=document.getElementById('content');if(!host)return;
  host.innerHTML='<main class="lex-screen lex2-settings"><header class="lex-top"><div><strong>Mais</strong><small>TODAS AS TELAS</small>'+(typeof lexAvisoHtml==='function'?lexAvisoHtml():'')+'</div><div class="lex-top-actions"><button onclick="lexChat()" aria-label="Voltar ao LEX">‹</button></div></header>'
    +maisHtml()
    // Mapa de setores e agentes: consulta, não menu. Fica aqui, fora da conversa.
    +'<section class="lex2-office-tools"><details class="lex2-tools-details"><summary>Setores e especialistas do escritório</summary>'+officeMap()+specialistMap()+'</details></section>'
    +dock('mais')+'</main>';
}
function patch(){
  window.lexChat=render;
  window.lexHome=render;
  window.renderPainel=render;
  window.lexMais=settings;
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>setTimeout(patch,0),{once:true});else setTimeout(patch,0);
})();
