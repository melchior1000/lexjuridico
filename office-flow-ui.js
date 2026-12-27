(function(){
'use strict';
const esc=v=>(globalThis.lexFixText||String)(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function state(){try{return await lexApi('/api/trabalho')}catch{return null}}
function processes(){try{return typeof getProcs==='function'?(getProcs()||[]):[]}catch{return[]}}
function processOptions(filter){return processes().filter(p=>!filter||filter(p)).slice(0,300).map(p=>'<option value="'+esc(p.id)+'">'+esc((p.numero||'sem número')+' · '+(p.nome||p.partes||'Processo'))+'</option>').join('')}
function injectLexActions(){
  if(document.getElementById('lex-office-actions'))return;
  const host=document.querySelector('.lex-chat')||document.querySelector('.lex-screen main')||document.querySelector('.lex-screen');if(!host)return;
  const panel=document.createElement('div');panel.id='lex-office-actions';panel.className='lex-panel lex-office-actions';
  panel.innerHTML='<h2>Pedir ao escritório</h2><p class="lex-move-help">O LEX faz o trabalho e entrega para a sua revisão.</p><div class="lex-move-form"><select id="lex-action-process"><option value="">Selecione o processo</option>'+processOptions()+'</select><select id="lex-action-type"><option value="peticao">Petição</option><option value="analise">Análise</option><option value="contestacao">Contestação</option><option value="recurso">Recurso</option><option value="pericia">Perícia</option><option value="quesitos">Quesitos</option><option value="revisao">Revisão</option></select><input id="lex-action-instruction" placeholder="Ex.: redija a inicial com os documentos do cadastro"><button onclick="lexCreateOfficeTask()">Pedir</button></div><div id="lex-action-status" class="lex-empty"></div>';
  host.appendChild(panel);
}
window.lexCreateOfficeTask=async function(){
  const processo_id=document.getElementById('lex-action-process')?.value,tipo=document.getElementById('lex-action-type')?.value,instrucao=document.getElementById('lex-action-instruction')?.value?.trim(),out=document.getElementById('lex-action-status');
  if(!processo_id||!tipo||!instrucao){if(out)out.textContent='Escolha o processo e o tipo e descreva o pedido.';return}
  if(out)out.textContent='Enviando…';
  try{const r=await lexApi('/api/tarefas',{method:'POST',body:JSON.stringify({processo_id,tipo,instrucao,request_id:'ui-'+Date.now()})});if(out)out.textContent='Tarefa '+String(r?.tarefa?.id||'').slice(0,8)+' enviada. Acompanhe em Tarefas.';}
  catch(e){if(out)out.textContent=e?.message||'Não foi possível criar a tarefa.'}
};
function injectReviewReturn(data){
  if(document.getElementById('lex-review-return'))return;
  const tasks=(data?.tarefas||[]).filter(t=>t.status==='aguardando_revisao');if(!tasks.length)return;
  const host=document.querySelector('.lex-screen');if(!host)return;
  const panel=document.createElement('div');panel.id='lex-review-return';panel.className='lex-panel';
  panel.innerHTML='<h2>Devolver para correção</h2><p class="lex-move-help">A minuta volta para quem escreveu, com o motivo da correção.</p><div class="lex-move-form"><select id="lex-return-task"><option value="">Escolha a minuta</option>'+tasks.map(t=>'<option value="'+esc(t.id)+'">'+esc((t.processo_nome||t.processo_id||'Processo')+' · '+t.tipo)+'</option>').join('')+'</select><input id="lex-return-reason" placeholder="Ex.: corrigir pedido e conferir documento D3"><button onclick="lexReturnTask()">Devolver</button></div><div id="lex-return-status" class="lex-empty"></div>';
  host.appendChild(panel);
}
window.lexReturnTask=async function(){
  const id=document.getElementById('lex-return-task')?.value,motivo=document.getElementById('lex-return-reason')?.value?.trim(),out=document.getElementById('lex-return-status');
  if(!id||!motivo){if(out)out.textContent='Escolha a minuta e informe o motivo da correção.';return}
  if(out)out.textContent='Devolvendo…';
  try{const r=await lexApi('/api/tarefas/devolver',{method:'POST',body:JSON.stringify({id,motivo})});if(out)out.textContent='Devolvida para '+(r.setor||'o setor produtor')+'. A nova versão volta para a sua revisão.';setTimeout(()=>window.lexTarefas?.(),500);}
  catch(e){if(out)out.textContent=e?.message||'Não foi possível devolver a entrega.'}
};
function wrap(name,{actions=false,review=false}={}){
  const old=window[name];if(typeof old!=='function'||old.__officeFlow)return;
  const fn=async function(){const result=await old.apply(this,arguments);if(actions)injectLexActions();if(review)injectReviewReturn(await state());return result};
  fn.__officeFlow=true;window[name]=fn;
}
function boot(){wrap('lexChat',{actions:true});wrap('lexTarefas',{review:true})}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>setTimeout(boot,0));else setTimeout(boot,0);
})();
