(function(){
'use strict';
// O ＋ da conversa: a pessoa solta o arquivo e o LEX diz o que leu e o que dá para fazer com ele.
// Documento: o servidor lê o texto (PDF com texto, Word, .txt) e guarda no processo.
// Sem processo escolhido: o LEX procura o número dentro do documento e pergunta de qual é.
// Planilha: mostra o resumo do que leu e só importa no botão.
const MAX_BYTES=18*1024*1024,MAX_PLANILHA=8*1024*1024;
const AUDITAR='Audite esta peça antes do protocolo';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function selectedProcess(){return String(document.getElementById('lex-chat-process')?.value||'').trim()}
function conversation(){return document.getElementById('lex-conversation')}
function guardarNoHistorico(message,selected){
  try{const key='lex_chat_history_'+(selected?'process_'+selected:'general'),old=JSON.parse(sessionStorage.getItem(key)||'[]'),next=(Array.isArray(old)?old:[]).concat([{role:'assistant',content:message}]).slice(-20);sessionStorage.setItem(key,JSON.stringify(next))}catch{}
}
// botoes: [{texto, acao, principal}] — acao é função; nada vindo de arquivo vira código.
function append(message,selected,botoes,{historico=true}={}){
  if(historico)guardarNoHistorico(message,selected);
  const box=conversation();if(!box||selectedProcess()!==selected)return null;
  const el=document.createElement('div');el.className='lex-msg bot';
  const texto=document.createElement('div');texto.style.whiteSpace='pre-wrap';texto.textContent=message;el.appendChild(texto);
  if(botoes?.length){
    const linha=document.createElement('div');linha.className='lex2-says-actions';
    for(const b of botoes){const x=document.createElement('button');x.type='button';x.textContent=b.texto;if(b.principal)x.className='principal';x.addEventListener('click',()=>b.acao(linha));linha.appendChild(x)}
    el.appendChild(linha);
  }
  box.appendChild(el);box.scrollTop=box.scrollHeight;return el;
}
function toBase64(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(new Error('Não foi possível ler o arquivo.'));reader.onload=()=>{const value=String(reader.result||''),i=value.indexOf(',');resolve(i>=0?value.slice(i+1):value)};reader.readAsDataURL(file)})}
function perguntar(texto){const input=document.getElementById('lex-chat-input');if(!input||typeof window.lexSendChat!=='function')return;input.value=texto;window.lexSendChat({preventDefault(){}})}
const ehPlanilha=file=>/\.(xlsx|csv)$/i.test(file?.name||'');
const numero=n=>Number(n||0).toLocaleString('pt-BR');
// '*' = pedida no Início, antes de se saber o processo: vale para o processo que a peça indicar.
// Auditoria pedida antes do anexo: assim que a peça chega, o LEX começa sem pedir de novo.
let auditarAoAnexar='';
async function sendFile(file){
  const processo_id=selectedProcess();
  if(!file)return;
  if(file.size<=0){append('O arquivo está vazio.',processo_id);return}
  if(ehPlanilha(file))return enviarPlanilha(file,processo_id);
  if(file.size>MAX_BYTES){append('Arquivo acima de 18 MB. Envie uma versão menor.',processo_id);return}
  const button=document.getElementById('lex-attach-button');if(button)button.disabled=true;
  const espera=append('Lendo '+file.name+'…',processo_id,null,{historico:false});
  try{
    const base64=await toBase64(file);
    const result=await lexApi('/api/entrada-processual',{method:'POST',timeoutMs:120000,body:JSON.stringify({...(processo_id?{processo_id}:{}),nome:file.name,mimeType:file.type||'application/octet-stream',tamanho:file.size,base64,origem:'lex_chat'})});
    espera?.remove();
    if(result?.precisa_processo)return escolherProcesso(file,result);
    mostrarLeitura(file,result,processo_id);
  }catch(error){espera?.remove();append(error?.message||'Não foi possível receber o documento.',processo_id)}finally{if(button)button.disabled=false}
}
function escolherProcesso(file,result){
  const lista=(result.candidatos||[]).map(c=>({texto:'É do '+(c.nome||'processo')+(c.numero?' · '+c.numero:''),principal:true,acao:()=>enviarPara(file,c.id)}));
  lista.push({texto:lista.length?'É de outro processo':'Escolher o processo',acao:()=>{pendente=file;window.lexToggleProcessPicker?.(true)}});
  if(typeof window.lexPedido==='function')lista.push({texto:'Ainda não tem processo',acao:()=>window.lexPedido('outro',{arquivos:[file]})});
  append(lista.length>1?'Li '+file.name+'. O número que está nele é de um processo seu. Confirma?':'De qual processo é '+file.name+'? Não achei nele o número de nenhum processo seu.','',lista,{historico:false});
}
// O arquivo fica na mão enquanto a pessoa escolhe o processo; escolhido, segue sozinho.
let pendente=null;
function enviarPara(file,id){if(typeof window.lexChat==='function')window.lexChat(String(id));setTimeout(()=>{if(selectedProcess()===String(id))sendFile(file)},0)}
function processoEscolhido(id){if(!pendente||!id)return;const f=pendente;pendente=null;setTimeout(()=>{if(selectedProcess()===String(id))sendFile(f)},0)}
function mostrarLeitura(file,result,processo_id){
  const status=result?.resultado?.status||result?.status||'',l=result?.leitura||null;
  const labels={novo_andamento:'Há um andamento novo.',provavel_duplicado:'Este arquivo já estava no processo.',provavel_antigo:'A data parece anterior ao último andamento; confira.'};
  const partes=[];
  if(l?.ok)partes.push('Li '+file.name+(l.paginas?' ('+numero(l.paginas)+(l.paginas===1?' página)':' páginas)'):'')+' e guardei no processo.');
  else partes.push('Guardei o registro de '+file.name+', mas não li o conteúdo. '+(l?.motivo||''));
  if(labels[status])partes.push(labels[status]);
  if(result?.aviso)partes.push(result.aviso);
  const auto=l?.ok&&(auditarAoAnexar===processo_id||auditarAoAnexar==='*')&&!result?.aviso;auditarAoAnexar='';
  append(partes.join('\n'),processo_id,l?.ok&&!auto?[
    {texto:'Auditar antes do protocolo',principal:true,acao:()=>perguntar(AUDITAR)},
    {texto:'Resumir',acao:()=>perguntar('Resuma o documento que acabei de anexar.')},
    {texto:'Pedidos e prazos',acao:()=>perguntar('Quais são os pedidos e os prazos que aparecem no documento que acabei de anexar?')}
  ]:null);
  if(auto)perguntar(AUDITAR);
}
async function enviarPlanilha(file,selected){
  if(file.size>MAX_PLANILHA){append('Planilha acima de 8 MB. Divida em partes menores.',selected);return}
  const espera=append('Lendo a planilha '+file.name+'…',selected,null,{historico:false});
  try{
    const d=await lexApi('/api/escritorio/carteira/planilha',{method:'POST',timeoutMs:120000,body:JSON.stringify({nome:file.name,base64:await toBase64(file)})});
    espera?.remove();
    const novos=Number(d?.resumo?.novos||0);
    const decidir=async(linha,acao)=>{linha.querySelectorAll('button').forEach(b=>{b.disabled=true});
      try{const r=await lexApi('/api/escritorio/carteira/planilha/'+acao,{method:'POST',timeoutMs:120000,body:JSON.stringify({id:d.id})});linha.remove();append(r.texto||'Feito.',selected);if(acao==='importar'){try{if(typeof carregarDoServidor==='function')await carregarDoServidor()}catch{}}}
      catch(e){linha.querySelectorAll('button').forEach(b=>{b.disabled=false});append(e.message||'Não consegui agora. Nada foi gravado.',selected)}};
    append(d.texto||'Li a planilha.',selected,d.id&&novos>0&&!d.ja_importada&&!d.em_andamento?[
      {texto:'Importar '+numero(novos)+(novos===1?' processo':' processos'),principal:true,acao:l=>decidir(l,'importar')},
      {texto:'Não importar',acao:l=>decidir(l,'descartar')}]:null);
  }catch(e){espera?.remove();append(e?.message||'Não consegui ler a planilha.',selected)}
}
// Acompanha a tarefa aberta pela conversa e entrega o relatório ali mesmo.
const CHAVE_TAREFA='lex_tarefa_conversa_';
const FEITO=new Set(['aguardando_revisao','concluida','aguardando_dados','aguardando_configuracao','aguardando_documento_nitido','falhou']);
async function acompanhar(id,selected,{retomada=false}={}){
  if(!/^[a-f0-9]{32}$/.test(String(id||'')))return;
  try{sessionStorage.setItem(CHAVE_TAREFA+selected,id)}catch{}
  const box=conversation();if(!box||selectedProcess()!==selected)return;
  document.getElementById('lex-tarefa-conversa')?.remove();
  const el=document.createElement('div');el.className='lex-msg bot lex2-relatorio';el.id='lex-tarefa-conversa';
  el.innerHTML='<p class="lex2-relatorio-estado" role="status">'+(retomada?'Abrindo a auditoria…':'Lendo a peça…')+'</p>';
  box.appendChild(el);box.scrollTop=box.scrollHeight;
  const estado=t=>{const p=el.querySelector('.lex2-relatorio-estado');if(p)p.textContent=t};
  const inicio=Date.now();let falhas=0;
  while(el.isConnected&&selectedProcess()===selected){
    let t=null;
    try{t=(await lexApi('/api/tarefas?id='+id,{timeoutMs:20000}))?.tarefa;falhas=0}catch(e){if(++falhas>=5){estado('Não consegui acompanhar agora: '+(e.message||'sem conexão')+'. A tarefa continua no servidor e aparece em Tarefas.');return}}
    if(t&&FEITO.has(t.status)){mostrarRelatorio(el,t,selected);return}
    if(t)estado(t.status==='na_fila'?'Na fila. Começa assim que houver vaga.':'Auditando a peça: fatos, pedidos, citações e o que falta conferir…');
    if(Date.now()-inicio>15*60*1000){estado('Está demorando mais do que o normal. A tarefa continua no servidor; o resultado aparece em Tarefas.');return}
    await new Promise(r=>setTimeout(r,Date.now()-inicio>60000?8000:3000));
  }
}
function mostrarRelatorio(el,t,selected){
  const pronto=['aguardando_revisao','concluida'].includes(t.status),itens=t.conferencia?.itens||[];
  const analise=String(t.resultado||'').replace(/^CONFERÊNCIA DO LEX[\s\S]*?\n\n(?:[✓⚠○][^\n]*\n?)+/,'').trim();
  const marca={ok:'✓',atencao:'!',nao_conferido:'○'};
  el.innerHTML='<b class="lex2-relatorio-titulo"></b><ul class="lex2-relatorio-itens">'+itens.map(i=>'<li class="'+esc(i.situacao)+'"><i>'+(marca[i.situacao]||'○')+'</i><span><b>'+esc(i.item)+'</b> '+esc(i.detalhe)+'</span></li>').join('')+'</ul>'
    +(analise?'<div class="lex2-relatorio-texto">'+esc(analise)+'</div>':'')+'<p class="lex2-relatorio-nota"></p><div class="lex2-says-actions"></div>';
  el.querySelector('.lex2-relatorio-titulo').textContent=pronto?'Auditoria: '+(t.conferencia?.documento?.nome||'peça anexada'):t.status==='falhou'?'A auditoria não terminou':'Auditoria incompleta';
  el.querySelector('.lex2-relatorio-nota').textContent=(pronto?'':(t.pendencia||'')+' ')+'Nada foi protocolado. O que está com ○ não foi conferido.';
  const acoes=el.querySelector('.lex2-says-actions'),botao=(texto,acao,principal)=>{const b=document.createElement('button');b.type='button';b.textContent=texto;if(principal)b.className='principal';b.addEventListener('click',acao);acoes.appendChild(b)};
  if(t.resultado&&typeof window.lexDownloadTask==='function')botao('Baixar em Word',()=>window.lexDownloadTask(t.id),pronto);
  if(!pronto&&t.status!=='aguardando_dados')botao('Tentar de novo',async()=>{try{await lexApi('/api/tarefas/retomar',{method:'POST',body:JSON.stringify({id:t.id})});acompanhar(t.id,selected)}catch(e){append(e.message,selected)}},true);
  botao('Anexar versão corrigida',()=>pedirPeca(selected));
  if(typeof window.lexTarefas==='function')botao('Abrir em Tarefas',()=>window.lexTarefas(t.id));
  el.scrollIntoView?.({block:'start'});
}
function pedirPeca(selected){auditarAoAnexar=selected;document.getElementById('lex-chat-file')?.click()}
function retomar(selected){let id='';try{id=sessionStorage.getItem(CHAVE_TAREFA+String(selected||''))||''}catch{}if(id)acompanhar(id,String(selected||''),{retomada:true})}
// Atalho "Auditar peça": com processo aberto, um toque abre a escolha do arquivo e o resto é sozinho.
function auditarPeca(){const s=selectedProcess();if(!s){window.lexToggleProcessPicker?.(true);return}pedirPeca(s)}
function composerFor(input){return input?.closest('form')||input?.parentElement||null}
function install(){
  const input=document.getElementById('lex-chat-input'),composer=composerFor(input);
  if(!input||!composer||document.getElementById('lex-attach-button'))return false;
  const file=document.createElement('input');file.type='file';file.id='lex-chat-file';file.hidden=true;file.multiple=true;file.accept='.pdf,.doc,.docx,.png,.jpg,.jpeg,.webp,.txt,.xlsx,.csv';file.addEventListener('change',async()=>{const todos=[...file.files||[]];file.value='';if(todos.length>1&&typeof window.lexPedido==='function'){auditarAoAnexar='';return window.lexPedido('outro',{arquivos:todos,processo_id:selectedProcess()||null,instrucao:document.getElementById('lex-chat-input')?.value||''})}await sendFile(todos[0])});
  // Fechou a escolha sem arquivo: o próximo anexo não é auditado sem pedido.
  file.addEventListener('cancel',()=>{auditarAoAnexar=''});
  const btn=composer.querySelector('[data-lex-attachment]')||document.createElement('button');btn.type='button';btn.id='lex-attach-button';btn.classList.add('lex-attach-button');btn.setAttribute('aria-label','Anexar documento ou planilha');btn.title='Anexar documento ou planilha';btn.innerHTML=typeof lexIcone==='function'?lexIcone('anexar',20):'+';btn.addEventListener('click',()=>file.click());
  if(!btn.isConnected)input.parentElement.insertBefore(btn,input);composer.appendChild(file);return true;
}
function boot(){install();const observer=new MutationObserver(()=>install());observer.observe(document.body,{childList:true,subtree:true})}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
window.lexAttachProcessFile=sendFile;window.lexAuditarPeca=auditarPeca;window.lexPedirPeca=pedirPeca;window.lexAcompanharTarefa=acompanhar;window.lexRetomarTarefa=retomar;window.lexProcessoEscolhido=processoEscolhido;
})();
