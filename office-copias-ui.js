// Cópias de segurança feitas pelo servidor: quando foi a última, quantos processos tem e voltar a uma delas.
// Entra no alto da tela "Cópia de segurança" (abrirCentroDados). O servidor só mostra ao administrador.
(function(){
'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const quando=iso=>{const d=new Date(iso);return Number.isNaN(d.getTime())?'':new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(d).replace(',',' às')};
const n=q=>Number(q||0).toLocaleString('pt-BR')+(q===1?' processo':' processos');
let lista=[],todas=false;
const caixa=h=>'<section style="background:var(--surface2);border:1px solid var(--border2);border-radius:10px;padding:14px;margin-bottom:14px"><h3 style="font-size:13px;font-weight:700;margin:0 0 8px">Cópias feitas pelo LEX</h3>'+h+'</section>';
function desenhar(el,erro){
  if(!lista.length){el.innerHTML=caixa('<p style="font-size:12px;margin:0">'+(erro?'A cópia de hoje falhou: '+esc(erro)+'. O LEX tenta de novo a cada hora.':'Nenhuma cópia ainda. A primeira sai poucos minutos depois que o servidor liga.')+'</p>');return}
  const ver=todas?lista:lista.slice(0,3);
  el.innerHTML=caixa((erro?'<p style="font-size:12px;margin:0 0 8px;color:var(--red)">A cópia de hoje falhou: '+esc(erro)+'. O LEX tenta de novo a cada hora.</p>':'')
    +ver.map(c=>'<div style="display:flex;gap:10px;align-items:center;justify-content:space-between;padding:8px 0;border-top:1px solid var(--border2)"><span style="font-size:13px">'+esc(quando(c.criado_em))+'<br><small style="color:var(--text3)">'+esc(n(c.total)+(c.motivo&&c.motivo!=='cópia do dia'?', '+c.motivo:''))+'</small></span><button type="button" class="lex-btn" data-copia="'+esc(c.chave)+'">Voltar a esta</button></div>').join('')
    +(lista.length>3&&!todas?'<button type="button" class="lex-btn" data-todas="1">Ver as '+lista.length+'</button>':''));
}
async function voltar(el,chave){
  const c=lista.find(x=>x.chave===chave);if(!c)return;
  if(!confirm('Voltar o cadastro para como estava em '+quando(c.criado_em)+', com '+n(c.total)+'?\n\nO que foi mudado depois disso sai da tela. Antes de trocar, o LEX guarda como está agora, e você pode voltar.'))return;
  el.querySelectorAll('button').forEach(b=>{b.disabled=true});
  try{
    const r=await lexApi('/api/escritorio/copias',{method:'POST',body:JSON.stringify({chave,confirmo:true})});
    if(typeof verificarESincronizar==='function')await verificarESincronizar();
    if(typeof toast==='function')toast('Cadastro de volta, com '+n(r.total)+'.','ok');
  }catch(e){if(typeof toast==='function')toast('Não voltou: '+(e?.message||'falha no servidor')+'. Nada foi trocado.','erro')}
  await window.lexCopias(el);
}
window.lexCopias=async function(el){
  if(!el)return;
  if(!el.dataset.ligado){el.dataset.ligado='1';el.addEventListener('click',e=>{const b=e.target.closest?.('button');if(!b)return;if(b.dataset.todas){todas=true;desenhar(el)}else if(b.dataset.copia)voltar(el,b.dataset.copia)})}
  try{const d=await lexApi('/api/escritorio/copias');lista=Array.isArray(d?.copias)?d.copias:[];desenhar(el,d?.erro)}
  catch(e){el.innerHTML=/administrador/.test(e?.message||'')?'':caixa('<p style="font-size:12px;margin:0">Não consegui ver as cópias agora: '+esc(e?.message||'servidor indisponível')+'.</p>')}
};
})();
