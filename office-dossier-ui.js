(function(){
'use strict';
const esc=v=>(globalThis.lexFixText||String)(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const list=()=>{try{return typeof getProcs==='function'?(getProcs()||[]):[]}catch{return[]}};
const byId=id=>list().find(p=>String(p.id)===String(id));
const when=x=>x?.occurred_at||x?.created_at||x?.data||x?.date||x?.recebido_em||x?.criado_em||'';
const originLabel=v=>{const s=String(v||'manual').toLowerCase();if(s.includes('whatsapp'))return'WhatsApp';if(s.includes('telegram'))return'Telegram';if(s.includes('datajud'))return'Datajud';if(s.includes('pje'))return'PJe';if(s.includes('lex'))return'LEX';return s==='upload'?'Manual':String(v||'Manual')};
function timeline(p){const out=[],seen=new Set();const push=x=>{const key=x.key||[x.kind,x.title,x.at,x.detail].join('|');if(seen.has(key))return;seen.add(key);out.push({...x,key})};
 for(const e of (Array.isArray(p.case_events)?p.case_events:[]).filter(e=>e&&typeof e==='object'))push({kind:eventKind(e.event_type),title:eventTitle(e),detail:eventDetail(e),at:when(e),source:e.actor_id||e.actor_type||'LEX'});
 for(const field of ['entrada_processual','arquivos','recebimentos'])for(const d of (Array.isArray(p[field])?p[field]:[]).filter(d=>d&&typeof d==='object')){const status=String(d.status||d.motivo||'recebido').replaceAll('_',' ');const gate=/quar|confer|reject/i.test(status)?'A conferir':(/duplic/i.test(status)?'Pode ser repetido':status);push({kind:'documentos',title:d.nome||d.arquivo||'Documento recebido',detail:[originLabel(d.origem||field),gate].join(' · '),at:when(d),source:originLabel(d.origem||field),key:'doc:'+(d.sha256||[d.nome,when(d)].join('|'))})}
 for(const a of (Array.isArray(p.andamentos)?p.andamentos:[]).filter(a=>a&&typeof a==='object'))push({kind:'andamentos',title:a.txt||a.texto||'Andamento',detail:originLabel(a.origem||''),at:when(a),source:originLabel(a.origem||'')});
 for(const d of (Array.isArray(p.deadlines)?p.deadlines:[]))push({kind:'prazos',title:d.type||d.tipo||'Prazo',detail:d.status||'',at:d.due_at||d.prazo||when(d),source:'Prazos'});
 for(const d of (Array.isArray(p.drafts)?p.drafts:[]))push({kind:'pecas',title:d.title||d.titulo||d.type||'Peça',detail:['versão '+(d.version_number||d.versao||'?'),d.approval_status||d.status||''].filter(Boolean).join(' · '),at:when(d),source:d.agent_id||'Peças'});
 return out.sort((a,b)=>instante(b.at)-instante(a.at))}
function eventKind(t=''){if(t.startsWith('document.'))return'documentos';if(t.startsWith('deadline.'))return'prazos';if(t.startsWith('draft.'))return'pecas';return'andamentos'}
function eventTitle(e){const t=String(e.event_type||'Evento');const map={'case.sector_changed':'Processo movimentado','document.received':'Documento recebido','document.gate_passed':'Documento conferido','document.probable_duplicate':'Pode ser repetido','document.quarantined':'Documento separado para conferir','document.override_authorized':'Uso autorizado por exceção','task.completed':'Tarefa concluída','task.blocked':'Tarefa bloqueada','draft.version_created':'Nova versão de peça','draft.returned':'Peça devolvida','draft.approved':'Peça aprovada','deadline.created':'Prazo criado','deadline.changed':'Prazo alterado','human.authorization.granted':'Autorizado pelo escritório','human.authorization_granted':'Autorizado pelo escritório'};return map[t]||t.replaceAll('.',' · ')}
function eventDetail(e){const p=e.payload||e.payload_json||{};if(e.event_type==='case.sector_changed')return[(p.from||e.previous_state_json?.sector),(p.to||e.new_state_json?.sector)].filter(Boolean).join(' → ');if(e.event_type==='document.quarantined')return p.message||p.reason||'A conferir';return p.reason||e.result||''}
// Dia de Brasília em qualquer formato do LEX: "13/10/2026", "2026-10-13" ou ISO (o ISO do Datajud
// às 23h59 de Brasília já é o dia seguinte em UTC; data sem hora vem como meia-noite UTC).
const FMT_DIA=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
function brDate(v){const s=String(v||'').trim();let m=s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);if(m)return m[1]+'/'+m[2]+'/'+m[3];
 if(/^\d{4}-\d{2}-\d{2}$/.test(s)||/^\d{4}-\d{2}-\d{2}T00:00:00(?:\.0+)?Z$/.test(s))return s.slice(8,10)+'/'+s.slice(5,7)+'/'+s.slice(0,4);
 if(/^\d{4}-\d{2}-\d{2}T/.test(s)){const t=Date.parse(s);if(Number.isFinite(t)){const d=FMT_DIA.format(new Date(t));return d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4)}}
 return s.slice(0,19).replace('T',' ')}
// Instante para ordenar (data sem hora vale como meio-dia de Brasília).
function instante(v){const s=String(v||'').trim();let m=s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);if(m)return Date.parse(m[3]+'-'+m[2]+'-'+m[1]+'T12:00:00-03:00')||0;
 if(/^\d{4}-\d{2}-\d{2}$/.test(s)||/^\d{4}-\d{2}-\d{2}T00:00:00(?:\.0+)?Z$/.test(s))return Date.parse(s.slice(0,10)+'T12:00:00-03:00')||0;
 const t=Date.parse(s);return Number.isFinite(t)?t:0}
function partesOf(p){
 if(Array.isArray(p.polos)&&p.polos.length){const nome={AT:'Autor',PA:'Réu',TC:'Terceiro',FL:'Fiscal da lei',VI:'Vítima',AD:'Assistente'};return p.polos.map(x=>esc(nome[x.polo]||x.polo||'Parte')+': '+esc((x.partes||[]).join(', '))).join(' · ')}
 return p.partes?esc(p.partes):''}
function row(x){const detail=x.detail&&x.detail!==x.source?'<p>'+esc(x.detail)+'</p>':'';return '<article class="lex-timeline-item" data-kind="'+esc(x.kind)+'"><time>'+esc(x.at?brDate(x.at):'')+(x.source?' · '+esc(x.source):'')+'</time><div><strong>'+esc(x.title)+'</strong>'+detail+'</div></article>'}
function shell(p){const id=esc(String(p.id)),numero=esc(p.numero||p.case_number||''),nome=esc(p.nome||p.cliente||p.partes||p.title||'Processo'),caseType=esc(p.case_type||p.tipo_processo||'judicial'),next=esc(p.next_action||p.proxima_acao||'nenhuma registrada'),due=esc(brDate(p.next_action_due_at||p.prazo||''));const items=timeline(p);
 const partes=partesOf(p);
 const dockNav=typeof lexDock==='function'?lexDock(''):'';
 const body='<main class="lex-screen lex-dossier-screen">'+(typeof lexTopo==='function'?lexTopo({voltar:typeof window.lexBack==='function'?'lexBack()':'lexProcessos()'}):'')
  +'<section class="lex-dossier-head"><div><small>'+caseType+(numero?' · '+numero:', sem número')+'</small><h1>'+nome+'</h1>'
  +(partes?'<p class="lex-dossier-partes">'+partes+'</p>':'')
  +'<p>Próxima ação: '+next+(due?' · <b>'+due+'</b>':'')+'</p></div></section>'
  +'<section class="lex-dossier-primary"><button class="lex-dossier-main" onclick="lexDossierTalk(\''+id+'\')">Falar com o LEX</button><button onclick="lexDossierAttach(\''+id+'\')">Anexar documento</button>'+(numero.replace(/\D/g,'').length===20?'<button onclick="lexResumoProcesso(\''+numero+'\',{daFicha:true})">Resumo do processo</button>':'')+'<button onclick="lexDossierDatajud(\''+id+'\')">Atualizar no tribunal</button><button onclick="lexDossierTask(\''+id+'\')">Pedir uma peça</button><button onclick="lexDossierPapeis(\''+id+'\')">Procuração e declaração</button></section>'
  +'<nav class="lex-dossier-filters" aria-label="Filtrar"><button class="active" onclick="lexDossierFilter(this,\'tudo\')">Tudo</button><button onclick="lexDossierFilter(this,\'documentos\')">Documentos</button><button onclick="lexDossierFilter(this,\'andamentos\')">Andamentos</button><button onclick="lexDossierFilter(this,\'prazos\')">Prazos</button><button onclick="lexDossierFilter(this,\'pecas\')">Peças</button></nav>'
  +'<section class="lex-panel lex-dossier-timeline">'+(items.length?items.map(row).join(''):'<div class="lex-empty">Nada registrado neste processo. Toque em Atualizar no tribunal para buscar os andamentos.</div>')+'</section>'
  +'<section class="lex-dossier-ask"><button onclick="lexDossierTalk(\''+id+'\')">Perguntar ao LEX sobre este processo</button></section></main>'+dockNav;const host=document.getElementById('content');if(host){document.body.classList.add('lex-commercial');host.innerHTML=body}}
window.lexDossierTimeline=timeline;window.lexDossierBrDate=brDate;
let aberta=null;
// Voltar leva de onde a pessoa veio (setor, publicações, prazos ou processos), não sempre a Processos.
window.lexDossierOpen=id=>{const p=byId(id??aberta);if(!p){window.lexProcessos?.();return}aberta=p.id;window.lexNavMarca?.('ficha');shell(p)};
window.lexDossierFilter=function(btn,kind){document.querySelectorAll('.lex-dossier-filters button').forEach(x=>x.classList.remove('active'));btn?.classList.add('active');document.querySelectorAll('.lex-timeline-item').forEach(x=>{x.hidden=kind!=='tudo'&&x.dataset.kind!==kind})};
window.lexDossierTalk=function(id){window.__lexDossierContext={case_id:String(id)};window.lexChat?.();setTimeout(()=>{const s=document.getElementById('lex-chat-process');if(s)s.value=String(id);const i=document.getElementById('lex-chat-input')||document.querySelector('.lex-chat-input textarea,.lex-chat-input input');if(i)i.placeholder='Pergunte sobre este processo'},80)};
window.lexDossierAttach=function(id){const p=byId(id);if(typeof window.lexAttachProcess==='function')return window.lexAttachProcess(id);window.__lexDossierContext={case_id:String(id)};window.lexChat?.();setTimeout(()=>document.querySelector('[data-lex-attach],#lex-attach')?.click(),80);return p};
// Atualizar do tribunal: PJe (andamentos e partes); sem PJe conectado, Datajud.
window.lexDossierDatajud=async function(id){
 const btn=[...document.querySelectorAll('.lex-dossier-primary button')].find(b=>/Atualizar/.test(b.textContent));
 const say=(msg,kind)=>{if(typeof toast==='function')toast(msg,kind||'ok');else alert(msg)};
 if(typeof lexApi!=='function'){say('O servidor do LEX não respondeu.','alert');return}
 if(btn){btn.disabled=true;btn.dataset.label=btn.textContent;btn.textContent='Atualizando…'}
 try{
  let msg;
  try{const d=await lexApi('/api/escritorio/pje/processos',{method:'POST',body:JSON.stringify({processo_id:String(id)}),timeoutMs:90000});msg=d.mensagem||'Processo atualizado pelo PJe.'}
  catch(e){
   // Sem PJe não há atualização: Datajud tem atraso e não reflete o Diário.
   if(/não configurado/i.test(String(e.message)))throw new Error('o PJe ainda não está ligado ao LEX. As publicações chegam pelo Diário; o que falta em cada tribunal está em Diário e tribunais.');
   throw e;
  }
  if(typeof verificarESincronizar==='function')await verificarESincronizar();
  window.lexDossierOpen(id);
  say(msg.split('\n')[0]);
 }catch(e){say('Não atualizei: '+e.message,'alert')}
 finally{if(btn&&document.body.contains(btn)){btn.disabled=false;btn.textContent=btn.dataset.label||'Atualizar no tribunal'}}
};
// Botões do dossiê pela mesma porta autenticada do resto do app (lexApi: endereço do servidor e login).
// Procuração e declaração de hipossuficiência prontas para imprimir e assinar, com os dados da ficha. Sem IA.
const CAMPOS_PAPEL=[['nome_completo','Nome completo'],['nacionalidade','Nacionalidade'],['estado_civil','Estado civil'],['profissao','Profissão'],['rg','RG'],['orgao_emissor','Órgão do RG (ex.: SSP/MG)'],['cpf','CPF'],['endereco','Endereço com cidade'],['cep','CEP']];
window.lexDossierPapeis=function(id){
 const p=byId(id);if(!p||typeof window.lexSheet!=='function')return;
 const pj=p.tipo_pessoa==='PJ'||(p.cnpj&&!p.cpf),campos=pj?[['representante','Quem representa a empresa'],['endereco','Endereço da sede']]:CAMPOS_PAPEL,valor=k=>k==='nome_completo'?(p.nome_completo||p.cliente||''):(p[k]||'');
 const s=window.lexSheet('Procuração e declaração');
 s.body.innerHTML='<form class="lex-papeis"><p class="lex-sheet-lead">Confira os dados do cliente. O que ficar vazio sai em branco, para preencher à mão.</p>'
  +campos.map(([k,r])=>'<label>'+esc(r)+'<input name="'+k+'" value="'+esc(valor(k))+'" autocomplete="off"></label>').join('')
  +'<button type="submit" class="lex-sheet-main" data-tipo="procuracao">Baixar a procuração</button>'+(pj?'':'<button type="submit" data-tipo="hipossuficiencia">Baixar a declaração de hipossuficiência</button>')
  +'<p class="lex-sheet-msg" role="status"></p></form>';
 const form=s.body.querySelector('form'),msg=s.body.querySelector('.lex-sheet-msg');
 form.addEventListener('submit',async ev=>{
  ev.preventDefault();const b=ev.submitter||form.querySelector('button'),tipo=b.dataset.tipo,dados={};
  for(const [k] of campos){const v=form.elements[k].value.trim();if(v&&v!==String(valor(k)))dados[k]=v}
  b.disabled=true;msg.className='lex-sheet-msg';msg.textContent='Preparando…';
  try{
   const d=await lexApi('/api/escritorio/cadastro/documento',{method:'POST',body:JSON.stringify({processo_id:String(id),tipo,dados})});
   Object.assign(p,d.processo||{});
   const bytes=Uint8Array.from(atob(d.base64),c=>c.charCodeAt(0)),u=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'})),a=document.createElement('a');
   a.href=u;a.download=d.arquivo;a.click();setTimeout(()=>URL.revokeObjectURL(u),30000);
   const branco=[...(d.faltam||[]),...(d.falta_escritorio||[])];
   msg.textContent='Pronta: '+d.arquivo+'.'+(branco.length?' Em branco: '+branco.join(', ')+'.':'')+(d.avisos?.length?' '+d.avisos.join(' '):'');
  }catch(e){msg.className='lex-sheet-msg lex-sheet-err';msg.textContent=e?.message||'Não consegui preparar agora.'}
  finally{b.disabled=false}
 });
};
window.lexDossierTask=async function(id){
 const say=(msg,kind)=>{if(typeof toast==='function')toast(msg,kind||'ok');else alert(msg)};
 if(typeof lexApi!=='function'){say('O servidor do LEX não respondeu.','alert');return null}
 const pedido=window.prompt('Qual peça preparar? Ex.: contestação, recurso, manifestação sobre o laudo','');
 if(!pedido||!pedido.trim())return null;
 try{const d=await lexApi('/api/tarefas',{method:'POST',body:JSON.stringify({processo_id:String(id),tipo:'peticao',instrucao:pedido.trim().slice(0,2000),origem:'dossie'})});say('Pedido registrado. A minuta aparece em Tarefas quando ficar pronta.');return d}
 catch(e){say('Não registrei o pedido: '+e.message,'alert');return null}
};
window.lexDossierMove=async function(id,to,reason){return lexApi('/api/escritorio/mover',{method:'POST',body:JSON.stringify({processo_id:String(id),destino:to,motivo:reason})})};
function boot(){const old=window.lexOpenProc;if(typeof old==='function'&&!old.__dossier){const fn=id=>window.lexDossierOpen(id);fn.__dossier=true;fn.legacy=old;window.lexOpenProc=fn}}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>setTimeout(boot,0),{once:true});else setTimeout(boot,0);
})();
