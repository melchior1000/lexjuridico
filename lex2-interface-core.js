(function(){
'use strict';
const esc=v=>(globalThis.lexFixText||String)(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const procs=()=>{try{return typeof getProcs==='function'?(getProcs()||[]):[]}catch{return[]}};
const list=v=>Array.isArray(v)?v:[];
const dock=()=>typeof lexDock==='function'?lexDock('home'):'';
function days(p){
 const raw=p?.prazoReal||p?.prazo||p?.dataPrazo||p?.next_action_due_at;if(!raw)return 9999;
 let d;if(/^\d{2}\/\d{2}\/\d{4}$/.test(raw)){const[a,b,c]=raw.split('/');d=new Date(+c,+b-1,+a)}else if(/^\d{4}-\d{2}-\d{2}$/.test(raw)){const[y,m,day]=raw.split('-');d=new Date(+y,+m-1,+day)}else d=new Date(raw);
 if(Number.isNaN(d.getTime()))return 9999;const n=new Date();n.setHours(0,0,0,0);d.setHours(0,0,0,0);return Math.round((d-n)/86400000);
}
function sheet(title,onClose){
 document.querySelector?.('.lex-sheet')?.remove?.();
 const previous=document.activeElement;
 const el=document.createElement('div');el.className='lex-sheet';
 el.innerHTML='<div class="lex-sheet-card" role="dialog" aria-modal="true" aria-label="'+esc(title)+'" tabindex="-1"><header><strong>'+esc(title)+'</strong><button type="button" class="lex-sheet-x" aria-label="Fechar">'+(typeof lexIcone==='function'?lexIcone('fechar',20):'×')+'</button></header><div class="lex-sheet-body"><p class="lex-sheet-lead">Conferindo…</p></div></div>';
 let closed=false;
 const close=()=>{if(closed)return;closed=true;el.remove();previous?.focus?.();if(onClose)onClose()};
 el.addEventListener('click',e=>{if(e.target===el||e.target.closest?.('.lex-sheet-x'))close()});
 el.addEventListener('keydown',e=>{
   if(e.key==='Escape'){e.preventDefault?.();close();return}
   if(e.key!=='Tab')return;
   const focusables=[...(el.querySelectorAll?.('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')||[])].filter(x=>x.offsetParent!==null||x===document.activeElement);
   if(!focusables.length)return;
   const first=focusables[0],last=focusables[focusables.length-1];
   if(e.shiftKey&&document.activeElement===first){e.preventDefault?.();last.focus?.()}
   else if(!e.shiftKey&&document.activeElement===last){e.preventDefault?.();first.focus?.()}
 });
 document.body.appendChild(el);
 setTimeout(()=>{(el.querySelector?.('.lex-sheet-x')||el.querySelector?.('.lex-sheet-card'))?.focus?.()},0);
 return{el,body:el.querySelector('.lex-sheet-body'),close};
}
window.lexSheet=sheet; // a mesma folha serve as outras telas (Publicações)
async function pullProcs(){try{if(typeof verificarESincronizar==='function')await verificarESincronizar()}catch{/* a sincronização periódica traz depois */}}
const onHome=()=>!!document.querySelector?.('.lex-inicio');
const refreshHome=()=>{if(onHome())inicio()};
// Números CNJ: o LEX confere, acha o número nas publicações da OAB e corrige em lote.
async function fixCnj(){
 const s=sheet('Números dos processos',refreshHome);
 let r;try{r=await lexApi('/api/escritorio/processos/conferencia')}catch(e){s.body.innerHTML='<p class="lex-sheet-err">'+esc(e.message||'Não consegui conferir agora.')+'</p>';return}
 const probs=list(r?.problemas),found=probs.filter(p=>list(p.sugestoes).length),missing=probs.filter(p=>!list(p.sugestoes).length);
 if(!probs.length){s.body.innerHTML='<p class="lex-sheet-ok">✓ Conferi '+(r?.total||0)+' processos judiciais: todos os números são válidos.</p>';return}
 const sug=x=>esc(x.numero)+(x.tribunal?' · '+esc(x.tribunal):'');
 s.body.innerHTML=(found.length?'<p class="lex-sheet-lead">Achei nas publicações da sua OAB o número certo de '+found.length+(found.length>1?' processos':' processo')+'. Ao aplicar, o LEX já traz as publicações de cada um.</p>'
   +found.map((p,i)=>'<label class="lex-fix-row" data-fix="'+i+'"><input type="checkbox" checked data-fix-check="'+i+'"><span><b>'+esc(p.nome)+'</b><small>'+(p.numero_atual?'Hoje: '+esc(p.numero_atual.slice(0,48)):'Sem número')+'</small>'
     +(p.sugestoes.length>1?'<select data-fix-pick="'+i+'">'+p.sugestoes.map(x=>'<option value="'+esc(x.numero)+'">'+sug(x)+'</option>').join('')+'</select>':'<em>→ '+sug(p.sugestoes[0])+'</em>')
     +(p.sugestoes[0].motivo?'<small>'+esc(p.sugestoes[0].motivo)+'</small>':'')+'</span></label>').join('')
   +'<button class="lex-sheet-main" data-fix-apply>Aplicar '+(found.length>1?found.length+' correções':'correção')+'</button>':'')
  +(missing.length?'<p class="lex-sheet-lead">'+(found.length?'Estes não têm publicação para eu achar o número. Digite e eu gravo:':'Não achei o número destes nas publicações da sua OAB. Digite e eu gravo:')+'</p>'
   +missing.map((p,i)=>'<div class="lex-fix-row manual" data-miss="'+i+'"><span><b>'+esc(p.nome)+'</b><small>'+esc(p.motivo)+'</small></span><div class="lex-fix-input"><input inputmode="numeric" autocomplete="off" placeholder="0000000-00.0000.0.00.0000" data-fix-num="'+i+'"><button data-fix-save="'+i+'">Gravar</button></div></div>').join(''):'')
  +'<p class="lex-sheet-msg" role="status"></p>';
 const msg=s.body.querySelector('.lex-sheet-msg');
 const post=(id,numero)=>lexApi('/api/escritorio/processos/numero',{method:'POST',body:JSON.stringify({processo_id:id,numero}),timeoutMs:90000});
 const said=out=>[out.publicacoes?out.publicacoes+' publicação(ões) do Diário':null,out.diario_erro?'Diário com falha: '+out.diario_erro:null,out.tribunal==='atualizado'?'tribunal atualizado':null].filter(Boolean).join(', ');
 s.body.addEventListener('click',async e=>{
  const apply=e.target.closest?.('[data-fix-apply]'),save=e.target.closest?.('[data-fix-save]');
  if(apply){
   apply.disabled=true;apply.textContent='Corrigindo…';let ok=0;const errs=[],extras=[];
   for(const [i,p] of found.entries()){
    const row=s.body.querySelector('[data-fix="'+i+'"]');if(row?.classList?.contains('done'))continue;
    const chk=s.body.querySelector('[data-fix-check="'+i+'"]');if(chk&&!chk.checked)continue;
    const pick=s.body.querySelector('[data-fix-pick="'+i+'"]');
    try{const out=await post(p.id,pick?pick.value:p.sugestoes[0].numero);ok++;row?.classList?.add('done');const x=said(out);if(x)extras.push(p.nome+': '+x)}
    catch(err){errs.push(p.nome+': '+(err.message||'erro'))}
   }
   msg.textContent=[ok?'✓ Corrigi '+ok+(ok>1?' números.':' número.'):null,extras.length?'Trouxe '+extras.join('; ')+'.':null,errs.length?'Não corrigi: '+errs.join('; '):null].filter(Boolean).join(' ');
   await pullProcs();
   apply.textContent=errs.length?'Tentar de novo':'Feito ✓';apply.disabled=!errs.length;return;
  }
  if(save){
   const i=Number(save.dataset.fixSave),p=missing[i],input=s.body.querySelector('[data-fix-num="'+i+'"]'),numero=String(input?.value||'').trim();
   if(numero.replace(/\D/g,'').length!==20){msg.textContent='Digite o número CNJ completo (20 dígitos).';input?.focus?.();return}
   save.disabled=true;save.textContent='…';
   try{const out=await post(p.id,numero);s.body.querySelector('[data-miss="'+i+'"]')?.classList?.add('done');save.textContent='✓';const x=said(out);msg.textContent='✓ Número de '+p.nome+' gravado.'+(x?' Trouxe '+x+'.':'');await pullProcs()}
   catch(err){save.disabled=false;save.textContent='Gravar';msg.textContent=err.message||'Não consegui gravar.'}
  }
 });
}
// Prazo confirmado vencido: baixa/Desfazer são atômicos no servidor.
function deadlineTruthDue(p){
 const t=p?.deadline_truth;
 if(t&&typeof t==='object'&&t.legal_truth===true&&t.due_at)return String(t.due_at);
 if(t===true)return String(p?.prazoReal||p?.prazo||p?.dataPrazo||p?.next_action_due_at||'');
 return'';
}
function formatPrazo(v){const raw=String(v||'');const m=raw.match(/^(\d{4})-(\d{2})-(\d{2})/);return m?m[3]+'/'+m[2]+'/'+m[1]:raw}
function prazoOf(p){return formatPrazo(deadlineTruthDue(p)||p?.prazoReal||p?.prazo||p?.dataPrazo||p?.next_action_due_at||'')}
function deadlineDays(p){
 const raw=deadlineTruthDue(p);if(!raw)return 9999;
 const copy={prazoReal:raw};return days(copy);
}
function prazosSheet(ids){
 const s=sheet(ids.length>1?'Prazos vencidos':'Prazo vencido',refreshHome),marked=new Set();
 const render=()=>{
  const rows=procs().filter(p=>ids.includes(String(p.id)));
  s.body.innerHTML='<p class="lex-sheet-lead">Este prazo foi confirmado no LEX e já venceu. Confira no tribunal se foi cumprido; a baixa e o Desfazer são gravados no servidor sem sobrescrever outros dados do processo.</p>'
   +rows.map(p=>{const id=String(p.id),done=marked.has(id)||p?.prazo_baixa?.ativa===true;return'<div class="lex-fix-row'+(done?' done':'')+'"><span><b>'+esc(safeCaseLabel(p))+'</b><small>'+(done?'✓ Cumprido · registrado no histórico':'Prazo confirmado: '+esc(prazoOf(p)||'—'))+'</small></span><div class="lex-row-actions">'
     +(done?'<button type="button" data-undo="'+esc(id)+'">Desfazer baixa</button>':'<button type="button" class="ok" data-done="'+esc(id)+'">Cumprido</button><button type="button" data-open="'+esc(id)+'">Abrir</button>')+'</div></div>'}).join('')
   +'<p class="lex-sheet-msg" role="status" aria-live="polite"></p>';
 };
 render();
 s.body.addEventListener('click',async e=>{
  const done=e.target.closest?.('[data-done]'),back=e.target.closest?.('[data-undo]'),open=e.target.closest?.('[data-open]');
  if(open){s.close();window.lexOpenProc?.(open.dataset.open);return}
  const msg=s.body.querySelector?.('.lex-sheet-msg');
  if(done){
   const id=done.dataset.done;done.disabled=true;
   try{
     // Diz QUAL prazo foi cumprido (o processo pode ter vários abertos): clique repetido não baixa o seguinte.
     const alvo=procs().find(p=>String(p.id)===id);
     const r=await lexApi('/api/escritorio/prazos/cumprido',{method:'POST',body:JSON.stringify({processo_id:id,acao:'marcar',vencimento:alvo?deadlineTruthDue(alvo)||undefined:undefined,djen_id:alvo?.deadline_truth?.source_ref||undefined})});
     const restantes=Number(r?.processo?.prazo_baixa?.restantes)||0;
     if(!restantes)marked.add(id);
     await pullProcs();render();
     const aviso=s.body.querySelector?.('.lex-sheet-msg');
     if(restantes&&aviso)aviso.textContent='Prazo baixado. Este processo ainda tem '+restantes+' prazo(s) aberto(s): o próximo aparece acima.';
   }catch(err){done.disabled=false;if(msg)msg.textContent=err.message||'Não consegui marcar o prazo como cumprido.'}
   return;
  }
  if(back){
   const id=back.dataset.undo;
   if(typeof confirm==='function'&&!confirm('Desfazer somente a baixa deste prazo? Outros andamentos do processo serão preservados.'))return;
   back.disabled=true;
   try{
     await lexApi('/api/escritorio/prazos/cumprido',{method:'POST',body:JSON.stringify({processo_id:id,acao:'desfazer'})});
     marked.delete(id);await pullProcs();render();
   }catch(err){back.disabled=false;if(msg)msg.textContent=err.message||'Não consegui desfazer a baixa.'}
  }
 });
}
function processOfficial(p){return !!(p?.last_court_sync_at||p?.partes_verificadas_em||p?.cadastro_conferido==='tribunal'||p?.numero_verificado_fonte==='pje')}
function safeCaseLabel(p){if(processOfficial(p))return p?.nome_oficial||p?.partes||p?.nome||p?.numero||'Processo';const m=String(p?.numero||'').match(/\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}/);return m?'Processo '+m[0]+', a conferir':'Processo a conferir'}
function vencidosIds(){return procs().filter(p=>processOfficial(p)&&deadlineTruthDue(p)&&!p?.prazo_baixa?.ativa&&!p?.deadline_truth_resolvido_em&&deadlineDays(p)<0&&!/CONCLU|ARQUIV|ENTREGUE|GANHO|PERDIDO/i.test(String(p.status||''))).map(p=>String(p.id))}
window.lexFixCnj=fixCnj;
window.lexPrazosVencidos=ids=>prazosSheet(Array.isArray(ids)&&ids.length?ids.map(String):vencidosIds());
// Estado do escritório em mensagens do LEX, cada uma com a ação que executa.
// Determinístico (sem IA): lê tarefas/prazos, conexões e recepção e devolve
// {messages:[{text,tone,actions:[{label,onclick}]}], failures, pjeOk, djenOk, status}.
// Reutilizado pela tela "Hoje" (today) e pela Conversa (lex2-coordinator-ui.js).
async function briefing(){
 const ps=procs(),failures=[];
 const active=ps.filter(p=>!/CONCLU|ARQUIV|ENTREGUE|GANHO|PERDIDO/i.test(String(p.status||'')));
 const official=active.filter(processOfficial),pending=active.filter(p=>!processOfficial(p));
 const results=await Promise.allSettled([lexApi('/api/trabalho'),lexApi('/api/escritorio/oab'),lexApi('/api/escritorio/recepcao')]);
 const work=results[0],connections=results[1],reception=results[2],messages=[];
 // tema: assunto do aviso. O Início mostra publicações, conversas e prazos em lugar próprio e não repete.
 const say=(text,tone,actions,needsYou=false,tema='')=>messages.push({text,tone:tone||'info',actions:actions||[],needsYou:needsYou===true,tema});
 const n=(q,um,varios)=>q+' '+(q===1?um:varios);
 say(n(active.length,'processo ativo','processos ativos')+', '+official.length+' '+(official.length===1?'conferido':'conferidos')+' no tribunal.','info',[],false,'carteira');
 if(pending.length)say(n(pending.length,'processo ainda não foi conferido no tribunal','processos ainda não foram conferidos no tribunal')+'. Nome, partes e prazo desses cadastros podem estar errados.','warn',[{label:'Ver processos',onclick:'lexProcessos()'}],true,'carteira');
 let pjeOk=false,djenOk=false;
 if(connections.status==='fulfilled'){
   const pje=connections.value?.pje||{},oabs=Array.isArray(connections.value?.oabs)?connections.value.oabs:[];
   pjeOk=pje.configurado===true;
   djenOk=oabs.length>0;
   if(pjeOk)say('PJe e eproc ligados: '+(Array.isArray(pje.tribunais)&&pje.tribunais.length?pje.tribunais.join(', '):'tribunal configurado')+'.','ok',[{label:'Atualizar no tribunal',onclick:"lexAskLex('atualize meus processos')"}],false,'conexao');
   else say('O LEX não está ligado aos tribunais. As publicações chegam pelo Diário.','warn',[{label:'Ver os tribunais',onclick:'lexOab()'}],true,'conexao');
   if(djenOk)say('Diário de Justiça ligado a '+n(oabs.length,'OAB','OABs')+'.','ok',[],false,'conexao');
   else say('Nenhuma OAB ligada. O LEX não está lendo o Diário de Justiça.','warn',[{label:'Ligar OAB',onclick:'lexOab()'}],true,'conexao');
 }else failures.push('as ligações com os tribunais');
 let running=0,waiting=0;
 if(work.status==='fulfilled'){
   const desk=work.value?.prazos||{},confirmed=list(desk.correndo),toReview=list(desk.cunhar);
   const late=confirmed.filter(x=>Number(x?.days_to_due)<0),today_=confirmed.filter(x=>Number(x?.days_to_due)===0);
   if(late.length)say(n(late.length,'prazo confirmado venceu','prazos confirmados venceram')+'. Confira no tribunal se foi cumprido e dê baixa.','late',[{label:'Resolver agora',onclick:'lexPrazosVencidos()'}],true,'prazo');
   if(today_.length)say(n(today_.length,'prazo vence hoje','prazos vencem hoje')+'.','urgent',[{label:'Ver prazos',onclick:"lexSetPrazoTab('hoje')"}],true,'prazo');
   if(confirmed.length)say(n(confirmed.length,'prazo confirmado em acompanhamento','prazos confirmados em acompanhamento')+'.','info',[{label:'Ver prazos',onclick:'lexPrazos()'}],false,'prazo');
   // Publicações esperando decisão: de processo cadastrado sem prazo confirmado e de processo não cadastrado.
   const pend=desk.intimacoes&&Number.isFinite(Number(desk.intimacoes.total))?Number(desk.intimacoes.total):toReview.length,orf=Number(desk.intimacoes?.orfas)||0,urg=Number(desk.intimacoes?.urgentes)||0;
   if(desk.intimacoes?.erro)say('Não consegui ler as publicações do Diário ('+desk.intimacoes.erro+'). Isso não quer dizer que não houve publicação.','warn',[{label:'Ver publicações',onclick:'lexPublicacoes()'}],true,'publicacao');
   else if(pend)say(n(pend,'publicação espera','publicações esperam')+' você'+(orf?', '+orf+' de processo não cadastrado':'')+(urg?', '+n(urg,'urgente','urgentes'):'')+'. Só vira prazo depois da sua confirmação.',urg?'urgent':'soon',[{label:'Ver publicações',onclick:'lexPublicacoes()'}],true,'publicacao');
   const tasks=list(work.value?.tarefas);
   const review=tasks.filter(t=>t?.status==='aguardando_revisao').length;
   waiting=tasks.filter(t=>['aguardando_revisao','aguardando_dados','aguardando_documento_nitido','aguardando_configuracao','falhou'].includes(t?.status)).length;
   running=tasks.filter(t=>!['concluida','falhou','cancelada'].includes(t?.status)).length-waiting;
   if(review)say(n(review,'trabalho pronto para a sua revisão','trabalhos prontos para a sua revisão')+'.','ok',[{label:'Revisar',onclick:'lexTarefas()'}],true,'tarefa');
   const otherWaiting=waiting-review;
   if(otherWaiting>0)say(n(otherWaiting,'tarefa parou e precisa de você','tarefas pararam e precisam de você')+'.','warn',[{label:'Ver tarefas',onclick:'lexTarefas()'}],true,'tarefa');
   if(desk.erro)failures.push('os prazos');
 }else failures.push('as tarefas e os prazos');
 let conversas=null;
 if(reception.status==='fulfilled'){
   conversas=list(reception.value?.contatos||reception.value?.itens||reception.value?.recepcao).filter(r=>r?.status!=='arquivado');
   if(conversas.length)say(n(conversas.length,'conversa de cliente espera resposta','conversas de clientes esperam resposta')+'.','info',[{label:'Abrir',onclick:"lexChannel('all')"}],true,'conversa');
 }else failures.push('as conversas');
 const status=(running>0?n(running,'tarefa em andamento','tarefas em andamento'):'Nenhuma tarefa em andamento')+', '+(waiting>0?waiting+(waiting===1?' espera você':' esperam você'):'nada espera você');
 return{messages,failures,pjeOk,djenOk,active,official,pending,running,waiting,status,trabalho:work.status==='fulfilled'?work.value:null,conversas};
}
window.lexBriefing=briefing;
// ---------- Início ----------
// Na frente, os três trabalhos do LEX: auditar a peça, contar o prazo e calcular a dívida. Depois, o
// que chegou (publicações, WhatsApp e Telegram), os prazos e o que falta resolver.
const ico=(nome,t)=>typeof lexIcone==='function'?lexIcone(nome,t):'';
const SP={timeZone:'America/Sao_Paulo'};
function saudacao(agora=new Date()){
 const h=Number(new Intl.DateTimeFormat('pt-BR',{...SP,hour:'2-digit',hourCycle:'h23'}).format(agora)),ola=h<5?'Boa noite':h<12?'Bom dia':h<18?'Boa tarde':'Boa noite';
 const nome=typeof window.lexNomeDaConta==='function'?window.lexNomeDaConta():'';
 return ola+(nome?', '+nome:'');
}
function hojePorExtenso(agora=new Date()){const t=new Intl.DateTimeFormat('pt-BR',{...SP,weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(agora);return t.charAt(0).toUpperCase()+t.slice(1)}
const TRABALHOS=[['anexar','Novo pedido com documentos','Junte contratos, parcelamentos ou autos e diga o que quer','lexPedido(\'\')'],['peticao','Auditar uma peça','Fatos, pedidos e citações conferidos antes do protocolo','lexAuditarInicio()'],['prazos','Calcular um prazo','A data final, com a conta à mostra','lexContaPrazo()'],['pericia','Calcular uma dívida','Índices oficiais e memorial de cálculo','abrirPlanilhaDividaModal()']];
// No Início, o que o LEX não calcula aparece com nome: "sem data" escondia o prazo em horas.
const LADO_ALERTA={prazo_em_horas:'prazo em horas',cumprir_ja:'cumprir já',prazo_com_data:'data marcada',ato_com_data:'data marcada',prazo_em_meses:'prazo em meses'};
function ladoDaPublicacao(i){
 const agora=['prazo_em_horas','cumprir_ja'].includes(i.alerta),nome=LADO_ALERTA[i.alerta];
 if(agora||(nome&&!i.prazo_proposto))return'<strong>'+nome+(i.data_marcada&&!agora?' '+esc(diaMes(i.data_marcada)):'')+'</strong>';
 return i.prazo_proposto?'vence '+esc(diaMes(i.prazo_proposto)):'sem data';
}
function avisoDeAgora(pub){
 const n=Number.isFinite(pub?.agora)?pub.agora:list(pub?.pendentes).filter(i=>list(i?.alertas).some(a=>a==='prazo_em_horas'||a==='cumprir_ja')).length;
 return n?'<div class="lex-pub-estado falta"><span>'+(n===1?'Uma publicação tem':n+' publicações têm')+' prazo em horas ou ordem para cumprir já. Leia agora.</span><button type="button" class="lex-btn" onclick="lexPublicacoes()">Ler</button></div>':'';
}
// "0 publicações" só vale quando o Diário foi lido. Sem leitura, o Início diz que não foi lido.
function publicacoesDoInicio(pub){
 if(!pub)return{numero:'?',rotulo:'publicações',conta:null,emDia:false,aviso:''};
 const total=Number(pub.total)||0,l=pub.leitura,oabs=list(l?.oabs),nunca=oabs.filter(o=>!o.ultima&&!o.lida_hoje),atras=oabs.filter(o=>o.ultima&&!o.lida_hoje);
 if(!l||l.erro||!oabs.length||nunca.length){
  const texto=l&&!l.erro&&!oabs.length?'Nenhuma OAB ligada: o LEX não está lendo o Diário.':nunca.length?'O Diário ainda não foi lido para a OAB '+nunca.map(o=>o.oab).join(', ')+'.':'Não consegui conferir se o Diário foi lido.';
  return{numero:total?String(total):'–',rotulo:'Diário não lido',conta:total||null,emDia:false,aviso:texto+' Confira as intimações à mão.'};
 }
 if(atras.length)return{numero:String(total),rotulo:'até '+diaMes(new Intl.DateTimeFormat('en-CA',SP).format(new Date(atras.map(o=>o.ultima).sort()[0]))),conta:total,emDia:false,aviso:''};
 if(oabs.some(o=>o.parada))return{numero:String(total),rotulo:'leitura parada',conta:total,emDia:false,aviso:'O LEX parou de conseguir ler o Diário hoje. Confira as intimações à mão até voltar.'};
 return{numero:String(total),rotulo:'publicações',conta:total,emDia:true,aviso:l.aviso_sem_entrega_desde?'Os avisos do Diário não estão chegando ao Telegram nem ao WhatsApp. Acompanhe por Publicações.':''};
}
function diaMes(v){const m=String(v||'').match(/^(\d{4})-(\d{2})-(\d{2})/);return m?m[3]+'/'+m[2]:String(v||'').slice(0,5)}
function restaHtml(d){return d<0?'<span class="lex-vencido">vencido</span>':'<span class="lex-resta'+(d<=2?' perto':'')+'">'+(d===0?'hoje':d===1?'falta 1 dia':'faltam '+d+' dias')+'</span>'}
function prazosDoInicio(trabalho){
 // "todos" são os prazos confirmados; "correndo" traz só os de até 5 dias (servidor antigo).
 const desk=trabalho?.prazos||{},linhas=list(Array.isArray(desk.todos)?desk.todos:desk.correndo).map(x=>({...x,dias:Number(x?.days_to_due)})).filter(x=>Number.isFinite(x.dias)).sort((a,b)=>a.dias-b.dias);
 const venceu=linhas.filter(x=>x.dias<0).length,resumo=linhas.length?[linhas.length-venceu?(linhas.length-venceu)+' correndo':'',venceu?venceu+(venceu===1?' vencido':' vencidos'):''].filter(Boolean).join(', '):'';
 const html=linhas.slice(0,4).map(x=>{const p=procs().find(y=>String(y.id)===String(x.case_id));return'<button type="button" class="lex-pz" onclick="lexOpenProc(\''+esc(String(x.case_id))+'\')"><span class="dia">'+esc(diaMes(x.prazo))+'</span><span class="ato">'+esc(p?safeCaseLabel(p):x.nome||x.numero||'Processo')+'</span><span class="caso">'+esc([p?.numero||x.numero,p?.tribunal].filter(Boolean).join(' · '))+'</span>'+restaHtml(x.dias)+'</button>'}).join('');
 return{resumo,html:html||'<p class="lex-vazio">Nenhum prazo confirmado.</p>'};
}
// O que fazer, no Início: as próximas datas e quantos esperam em cada grupo. Tocar abre o grupo.
function fazerDoInicio(pub){
 if(!pub?.grupos)return'';
 const t=pub.totais||{},c=pub.correr||{},prox=list(pub.grupos.tempo).filter(x=>x.data).slice(0,3);
 const linha=x=>'<button type="button" class="lex-pz" onclick="lexIrFazer(\'tempo\')"><span class="dia">'+esc(diaMes(x.data))+'</span><span class="ato">'+esc(x.titulo)+'</span><span class="caso">'+esc([x.cliente,x.hora].filter(Boolean).join(' · '))+'</span>'+restaHtml(x.dias_ate)+'</button>';
 const outros=[['abrir',(c.pericias||0)+(c.audiencias||0)?((c.pericias||0)+(c.audiencias||0))+' sem o dia marcado':'Ver no processo'],['conferir','Conferir se foi cumprido'],['dinheiro','Dinheiro a receber']].filter(([g])=>t[g]);
 return prox.map(linha).join('')+(outros.length?'<div class="lex-inicio-grupos">'+outros.map(([g,n])=>'<button type="button" class="lex-btn" onclick="lexIrFazer(\''+g+'\')">'+esc(n)+' <b>'+t[g]+'</b></button>').join('')+'</div>':'');
}
window.lexIrFazer=g=>{window.lexFazerGrupo?.(g);window.lexPubPor?window.lexPubPor('fazer'):window.lexPublicacoes()};
async function inicio(){
 const host=document.getElementById('content');if(!host)return;
 window.lexNavMarca?.('home');
 document.body.classList.add('lex-commercial','lex2-core');
 const titulo=document.getElementById('page-title');if(titulo)titulo.textContent='Início';
 host.innerHTML='<main class="lex-screen lex-inicio">'+(typeof lexTopo==='function'?lexTopo():'')
  +'<div class="lex-page-head"><div><h1>'+esc(saudacao())+'</h1><p>'+esc(hojePorExtenso())+'</p></div><form class="lex-busca-lado" onsubmit="event.preventDefault();lexBuscar(this.querySelector(\'input\').value)">'+ico('buscar',18)+'<input type="search" placeholder="Processo, cliente ou OAB" aria-label="Buscar processo, cliente ou OAB"></form></div>'
  +'<div class="lex-inicio-agora" data-l="agora" role="status"></div>'
  +'<form class="lex-pedir" onsubmit="event.preventDefault();lexPedir(this.querySelector(\'input\').value)"><input type="text" autocomplete="off" placeholder="Peça ao LEX" aria-label="Peça ao LEX"><div class="acoes"><button type="button" class="lex-btn" onclick="lexPedido(\'\',{instrucao:this.form.querySelector(\'input\').value})">Anexar documentos</button><button type="submit" class="lex-btn principal" aria-label="Enviar">'+ico('enviar',19)+'</button></div></form>'
  +'<div class="lex-trabalhos">'+TRABALHOS.map(([ic,t,d,a])=>'<button type="button" onclick="'+a+'">'+ico(ic,22)+'<span><b>'+t+'</b><small>'+d+'</small></span></button>').join('')+'</div>'
  +'<section class="lex-secao" data-s="pedidos" hidden></section>'
  +'<div class="lex-numeros"><button type="button" onclick="lexPublicacoes()"><b data-n="publicacoes">…</b><span data-r="publicacoes">publicações</span></button><button type="button" onclick="lexChannel(\'whatsapp\')"><b data-n="whatsapp">…</b><span>clientes no WhatsApp</span></button><button type="button" onclick="lexChannel(\'telegram\')"><b data-n="telegram">…</b><span>clientes no Telegram</span></button></div>'
  +'<div class="lex-inicio-falha" role="status"></div>'
  +'<section class="lex-secao" data-s="fazer" hidden><header><h2>O que fazer</h2><button type="button" onclick="lexIrFazer(\'tempo\')">Ver tudo</button></header><div data-l="fazer"></div></section>'
  +'<section class="lex-secao"><header><h2>Prazos confirmados</h2><button type="button" onclick="lexPrazos()"><span data-r="prazos">Ver todos</span></button></header><div data-l="prazos"><p class="lex-vazio">Lendo os prazos…</p></div></section>'
  +'<section class="lex-secao"><header><h2>Setores</h2><button type="button" onclick="lexAgentes()">Ver os agentes</button></header><div data-setores-grade></div></section>'
  +'<div class="lex-duas"><section class="lex-secao lex-so-largo"><header><h2>Publicações</h2><button type="button" onclick="lexPublicacoes()">Ver todas</button></header><div data-l="publicacoes"><p class="lex-vazio">Lendo as publicações…</p></div></section>'
  +'<section class="lex-secao lex-so-largo"><header><h2>Conversas</h2><button type="button" onclick="lexChannel(\'all\')">Ver todas</button></header><div data-l="conversas"><p class="lex-vazio">Lendo as conversas…</p></div></section></div>'
  +'<section class="lex-secao" data-s="avisos" hidden><header><h2>Falta resolver</h2></header><div data-l="avisos"></div></section>'
  +dock()+'</main>';
 const tela=host.firstElementChild,q=x=>tela.querySelector(x),por=(x,h)=>{const e=q(x);if(e)e.innerHTML=h};
 window.lexSetoresGrade?.(q('[data-setores-grade]'));window.lexPedidosDoInicio?.(q('[data-s="pedidos"]'));
 const vaga='<p class="lex-vazio">Não consegui ler agora. Isso não quer dizer que não há nada.</p>';
 // Cada parte entra na tela quando fica pronta: uma leitura demorada não segura as outras no "…".
 const bP=briefing(),pubP=lexApi('/api/escritorio/providencias').then(d=>{if(!d?.grupos)throw new Error('sem painel');return{...d,total:d.publicacoes}}).catch(()=>lexApi('/api/escritorio/intimacoes').catch(()=>null));
 const comPub=async()=>{
  const pub=await pubP;if(!tela.isConnected)return null;
  const fz=fazerDoInicio(pub);if(fz){q('[data-s="fazer"]').hidden=false;por('[data-l="fazer"]',fz);const s=q('[data-l="publicacoes"]')?.closest('section');if(s)s.hidden=true}
  // Publicações: a contagem só aparece quando o servidor respondeu.
  const pubs=publicacoesDoInicio(pub);
  por('[data-n="publicacoes"]',esc(pubs.numero));por('[data-r="publicacoes"]',esc(pubs.rotulo));
  // Prazo em horas ou ordem imediata não espera a pessoa abrir as publicações: vai no alto do Início.
  por('[data-l="agora"]',avisoDeAgora(pub)+(pubs.aviso?'<div class="lex-pub-estado falta"><span>'+esc(pubs.aviso)+'</span><button type="button" class="lex-btn" onclick="lexPublicacoes()">Ver</button></div>':''));
  const emDia=pubs.emDia;
  por('[data-l="publicacoes"]',!pub?vaga:list(pub.pendentes).slice(0,3).map(i=>'<button type="button" class="lex-linha" onclick="lexPublicacoes()"><div class="cima"><b>'+esc(i.processo||i.cnj_formatado||'Processo não cadastrado')+'</b><span class="lado">'+ladoDaPublicacao(i)+'</span></div><small>'+esc([i.tipo,i.tribunal,i.oab?'OAB '+i.oab:null].filter(Boolean).join(' · '))+'</small></button>').join('')
   ||'<p class="lex-vazio">'+(emDia?'Diário lido hoje. Nenhuma publicação espera você.':'Nenhuma publicação gravada, mas o Diário ainda não foi lido hoje.')+'</p>');
  return pubs;
 };
 const comB=async()=>{
  const b=await bP;if(!tela.isConnected)return null;
  if(b.failures.length)por('.lex-inicio-falha','<div class="lex-pub-estado falta"><span>Não consegui ler '+esc(b.failures.join(', '))+'. Falta de dado não quer dizer falta de pendência.</span><button type="button" class="lex-btn" onclick="lexHome()">Tentar de novo</button></div>');
  const pz=b.trabalho&&!b.trabalho.prazos?.erro?prazosDoInicio(b.trabalho):{resumo:'',html:vaga};
  por('[data-l="prazos"]',pz.html);if(pz.resumo)por('[data-r="prazos"]',esc(pz.resumo));
  // IA parada: diz o que espera e o que continua, na primeira tela.
  const ia=b.trabalho?.ia_estado||(b.trabalho?.ia_configurada===false?'sem_chave':'disponivel'),porque={teto_atingido:'o gasto do mês chegou ao limite',sem_credito:'acabou o crédito',sem_chave:'não está ligada no servidor'}[ia];
  if(porque&&!b.failures.length)por('.lex-inicio-falha','<div class="lex-pub-estado falta"><span>A IA está parada: '+esc(porque)+'. Análise e redação esperam. Conferência da peça, prazos, dívida, publicações e mensagens funcionam.</span></div>');
  const conv=b.conversas;
  for(const canal of ['whatsapp','telegram'])por('[data-n="'+canal+'"]',conv?String(conv.filter(r=>(r.origem||'whatsapp')===canal).length):'?');
  por('[data-l="conversas"]',!conv?vaga:conv.slice(0,3).map(r=>'<button type="button" class="lex-linha" onclick="lexAbrirConversa(\''+esc(String(r.origem||'whatsapp'))+'\',\''+esc(String(r.id||r.numero||''))+'\')"><div class="cima"><b>'+esc(r.nome||'Contato')+'</b><span class="lado">'+ico(r.origem==='telegram'?'telegram':'whatsapp',15)+'</span></div><small>'+esc(r.ultima_mensagem||'Sem mensagem')+'</small></button>').join('')||'<p class="lex-vazio">Nenhum cliente espera resposta.</p>');
  // O que falta resolver, sem repetir o que já está acima. O resto está na conversa com o LEX.
  const falta=b.messages.filter(m=>m.needsYou&&m.actions.length&&!['publicacao','conversa'].includes(m.tema)),s=q('[data-s="avisos"]');
  if(s&&falta.length){s.hidden=false;por('[data-l="avisos"]',falta.slice(0,4).map(m=>'<div class="lex-linha lex-falta"><span>'+esc(m.text)+'</span><button type="button" class="lex-btn" onclick="'+esc(m.actions[0].onclick)+'">'+esc(m.actions[0].label)+'</button></div>').join('')+(falta.length>4?'<button type="button" class="lex-linha" onclick="lexChat(\'\')"><small>Mais '+(falta.length-4)+' na conversa com o LEX</small></button>':''))}
  return{b,conv};
 };
 const [pubs,resto]=await Promise.all([comPub(),comB()]);
 if(!pubs||!resto||!tela.isConnected)return;
 const {b,conv}=resto;
 window.lexContas?.({publicacoes:pubs.conta,conversas:conv?conv.length:null,prazos:Array.isArray(b.trabalho?.prazos?.todos)?b.trabalho.prazos.todos.length:null});
}
function patch(){window.lexHome=inicio;window.renderPainel=inicio}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>setTimeout(patch,0),{once:true});else setTimeout(patch,0);
})();
