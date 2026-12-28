/* LEX — a conversa do titular com o LEX (Telegram e WhatsApp) dentro da tela Conversas, os dois lados.
 * Atualiza sozinha enquanto está aberta. No aparelho que o
 * titular ligou com o código do Telegram, dá para escrever por aqui a mesma conversa (lib/retomada-app.js). */
(function(){
'use strict';
const w=window,$=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ico=(n,t)=>typeof w.lexIcone==='function'?w.lexIcone(n,t):'';
const FUSO={timeZone:'America/Sao_Paulo'},NOME={telegram:'Telegram',whatsapp:'WhatsApp'};
const dia=d=>new Date(d).toLocaleDateString('pt-BR',{...FUSO,day:'2-digit',month:'2-digit',year:'numeric'});
const hora=d=>new Date(d).toLocaleTimeString('pt-BR',{...FUSO,hour:'2-digit',minute:'2-digit'});
const diaDito=(d,agora=Date.now())=>{const x=dia(d);return x===dia(agora)?'Hoje':x===dia(agora-86400000)?'Ontem':x};
const quando=d=>{const x=diaDito(d);return x==='Hoje'?hora(d):x==='Ontem'?'ontem, '+hora(d):x};
const admin=()=>{try{return typeof w.podeConfig==='function'?!!w.podeConfig():false}catch{return false}};
let lista=null,aberta=null,relogio=null,parado=0;

function linha(c,u){
  const texto=u?(u.de==='titular'?'Você: ':'LEX: ')+(u.texto||u.arquivo||''):'Nenhuma mensagem guardada ainda.';
  return '<button type="button" class="lex-channel-contact'+(aberta?.canal===c?' active':'')+'" data-minha="'+c+'"><span class="lex-channel-avatar">'+ico(c,19)+'</span><span class="lex-channel-contact-copy"><strong>'+NOME[c]+'</strong><small>'+esc(texto)+'</small></span><span class="lex-channel-contact-meta"><span>'+(u?esc(quando(u.em)):'')+'</span></span></button>';
}
// Linhas fixas no alto da lista. canais: quais mostrar; ligado: o que o servidor disse de cada canal.
function desenharLista(){
  const el=$('#lex-minhas');if(!el||!lista)return;
  const ver=['telegram','whatsapp'].filter(c=>(lista.canal==='all'||lista.canal===c)&&(lista.canais?.[c]||lista.ligado?.[c]===true||lista.canal===c));
  el.innerHTML=ver.length?'<h2>Você e o LEX</h2>'+ver.map(c=>linha(c,lista.canais?.[c])).join('')+'<h2>Clientes</h2>':'';
}
async function lerLista(){
  const d=await w.lexApi('/api/escritorio/conversa');
  if(lista&&JSON.stringify(d.canais)!==JSON.stringify(lista.canais)){lista.canais=d.canais;desenharLista()}
}
w.lexMinhas=async function(canal){
  fechar();lista=null;ligar();if(!admin())return;
  lista={canal,canais:null,ligado:null};
  const minha=lista;ligar();
  try{await lerLista()}catch{const el=$('#lex-minhas');if(el&&lista===minha)el.innerHTML='<p class="lex-vazio">Não consegui ler a sua conversa com o LEX agora. A tela tenta de novo sozinha.</p>'}
  desenharLista();
  try{const c=await w.lexConferirCanais?.();if(lista===minha&&c){lista.ligado={telegram:c.telegram,whatsapp:c.whatsapp};lista.bot=c.detalheTelegram;desenharLista();rodape()}}catch{}
};
function mensagensHtml(ms){
  let ultimo='';
  return ms.map(m=>{
    const d=diaDito(m.em),sep=d!==ultimo?'<div class="lex-dia"><span>'+esc(d)+'</span></div>':'';ultimo=d;
    return sep+'<div class="lex-channel-bubble '+(m.de==='titular'?'out':'in')+'"><small>'+(m.origem==='app'?'Você, pelo app':m.de==='titular'?'Você':'LEX')+'</small>'+(m.arquivo?'<div class="lex-anexo-msg">'+ico('peticao',18)+'<span>'+esc(m.arquivo.nome)+'</span></div>':'')+(m.texto?'<p>'+esc(m.texto)+'</p>':'')+'<time>'+esc(hora(m.em))+'</time></div>';
  }).join('');
}
// Este aparelho está ligado ao Telegram do titular? null: ainda não sei.
const GUARDA='lex_aparelho_titular',ROTA='/api/escritorio/conversa/';
const chave=()=>{try{return localStorage.getItem(GUARDA)||''}catch{return''}};
const aparelho=(acao,mais={})=>w.lexApi(ROTA+'aparelho',{method:'POST',body:JSON.stringify({acao,...mais})});
let ligado=null;
async function conferirAparelho(){
  if(ligado!==null)return;
  if(!chave()){ligado=false;return}
  try{ligado=(await aparelho('conferir',{chave:chave()})).ligado===true}catch{return}
  rodape();
}
const aviso=(f,t)=>{const x=f.querySelector('[role=status]');if(x)x.textContent=t};
function formLigar(){
  const f=document.createElement('form');f.className='lex-minha-form';
  f.innerHTML='<p>Para escrever por aqui, ligue este aparelho uma vez. Mandei um código de seis números para o seu Telegram.</p><div><input inputmode="numeric" autocomplete="one-time-code" maxlength="6" required aria-label="Código que chegou no Telegram" placeholder="Código"><button type="submit" class="lex-btn principal">Ligar</button></div><small role="status"></small>';
  f.onsubmit=async ev=>{
    ev.preventDefault();const b=f.querySelector('button');if(b.disabled)return;b.disabled=true;
    try{const d=await aparelho('ligar',{codigo:f.querySelector('input').value});try{localStorage.setItem(GUARDA,d.chave)}catch{}ligado=true;f.remove();rodape()}
    catch(e){aviso(f,e.message||'Não consegui ligar agora.');b.disabled=false}
  };
  return f;
}
function formEscrever(eu){
  const f=document.createElement('form');f.className='lex-minha-form';
  f.innerHTML='<div><textarea rows="2" maxlength="3000" required aria-label="Escrever ao LEX" placeholder="Escreva ao LEX"></textarea><button type="submit" class="lex-btn principal">Enviar</button></div><small role="status">Aparece também no seu Telegram. Autorizações valem só lá.</small>';
  const campo=f.querySelector('textarea'),b=f.querySelector('button');
  f.onsubmit=async ev=>{
    ev.preventDefault();const texto=campo.value.trim();if(b.disabled||!texto||aberta!==eu)return;
    const ultimo=eu.paginas.at(-1)?.mensagens.at(-1)?.id;
    if(!ultimo||eu.falha){aviso(f,'Espere a conversa carregar.');return}
    b.disabled=campo.disabled=true;aviso(f,'Enviando…');
    try{
      const d=await w.lexApi(ROTA+'continuar',{method:'POST',body:JSON.stringify({texto,ultimo,chave:chave(),request_id:w.crypto.randomUUID()}),timeoutMs:90000});
      campo.value='';aviso(f,d.respondeu?'':'O LEX recebeu. Se houver resposta, ela aparece aqui.');
    }catch(e){aviso(f,e.message||'Não consegui confirmar. Confira no Telegram antes de repetir.');if(e.status===403){ligado=false;try{localStorage.removeItem(GUARDA)}catch{}}}
    finally{b.disabled=campo.disabled=false;parado=0;eu.versao='';if(aberta===eu)await tique()} // sem versão: relê e desce até o que acabou de ser dito
  };
  return f;
}
function rodape(){
  const pe=$('.lex-minha-pe');if(!pe||!aberta)return;
  const eu=aberta,t=lista?.bot,tg=eu.canal==='telegram',url=tg?w.lexEnderecoTelegram?.(t):'',form=pe.querySelector('form');
  form?.remove(); // o que está escrito nele não se perde: volta abaixo
  pe.innerHTML=(eu.falha?'<p role="status">Sem ligação com o LEX agora. A tela tenta de novo sozinha.</p>':tg&&t?.lendo===false?'<p role="status">A leitura do Telegram está parada agora.</p>':lista?.ligado?.[eu.canal]===false?'<p role="status">O '+NOME[eu.canal]+' está desligado. Mensagem nova não chega por ele.</p>':'')
    +'<div>'+(url?'<a class="lex-btn principal" target="_blank" rel="noopener" href="'+esc(url)+'">Abrir no Telegram</a>':'')+(tg&&ligado===false&&!form?'<button type="button" class="lex-btn" data-ligar>Escrever por aqui</button>':'')+(tg&&ligado!==null?'':'<button type="button" class="lex-btn" onclick="lexChat(\'\')">Falar aqui</button>')+'</div>';
  if(form)pe.prepend(form);else if(tg&&ligado)pe.prepend(formEscrever(eu));
  const a=pe.querySelector('a');if(a)a.onclick=ev=>w.lexAbrirTelegram?w.lexAbrirTelegram(ev,t.bot):true;
  const l=pe.querySelector('[data-ligar]');
  if(l)l.onclick=async()=>{l.disabled=true;let e='';try{await aparelho('codigo')}catch(x){if(x.status!==429){l.disabled=false;l.textContent=x.message||'Tentar de novo';return}e=x.message}l.remove();const f=formLigar();if(e)aviso(f,e);pe.prepend(f);f.querySelector('input').focus?.()};
}
function desenhar({fim=false}={}){
  const box=$('#lex-minha-mensagens');if(!box||!aberta)return;
  const noFim=fim||box.scrollHeight-box.scrollTop-box.clientHeight<80,altura=box.scrollHeight,topo=box.scrollTop;
  const ms=aberta.paginas.flatMap(p=>p.mensagens);
  box.innerHTML=(aberta.anterior!=null?'<button type="button" class="lex-btn" data-anteriores>Ver mensagens anteriores</button>':'')+(ms.length?mensagensHtml(ms):'<p class="lex-vazio">Nenhuma mensagem guardada ainda. O que você escrever ao LEX aparece aqui.</p>');
  // Mensagem nova não tira a pessoa do ponto que ela está lendo; páginas antigas entram por cima sem pular.
  box.scrollTop=noFim?box.scrollHeight:aberta.subiu?topo+box.scrollHeight-altura:topo;aberta.subiu=false;
}
const pedir=(c,extra='')=>w.lexApi('/api/escritorio/conversa?canal='+c+extra);
w.lexAbrirMinha=async function(canal){
  w.lexCloseChannelContact?.();
  const chat=$('#lex-channel-chat');if(!chat||!NOME[canal])return;
  $('#lex-channel-console')?.classList.add('has-open-chat');
  const eu=aberta={canal,paginas:[],versao:'',anterior:null,falha:false};parado=0;desenharLista();
  chat.innerHTML='<header class="lex-channel-chat-head"><button class="lex-channel-back" onclick="lexCloseChannelContact()" aria-label="Voltar às conversas">'+ico('voltar',20)+'</button><span class="lex-channel-avatar">'+ico(canal,19)+'</span><div><strong>Você e o LEX</strong><small>'+NOME[canal]+'</small></div></header><div class="lex-channel-messages" id="lex-minha-mensagens"><p class="lex-vazio">Lendo a conversa…</p></div><div class="lex-minha-pe"></div>';
  rodape();w.lexRolagem?.(0);if(canal==='telegram')conferirAparelho().then(()=>{if(aberta===eu&&ligado===false&&!$('.lex-minha-pe [data-ligar]'))rodape()});
  try{const d=await pedir(canal);if(aberta!==eu)return;receber(d,true)}
  catch(e){if(aberta!==eu)return;const box=$('#lex-minha-mensagens');if(box)box.innerHTML='<p class="lex-vazio">Não consegui ler a conversa agora. A tela tenta de novo sozinha.</p>'}
};
function receber(d,fim){
  if(d.igual)return false;
  const i=aberta.paginas.findIndex(p=>p.n===d.pagina);
  if(i>=0)aberta.paginas[i].mensagens=d.mensagens;else aberta.paginas.push({n:d.pagina,mensagens:d.mensagens});
  if(aberta.paginas.length===1)aberta.anterior=d.anterior;
  aberta.versao=d.versao;desenhar({fim});return true;
}
async function anteriores(b){
  const eu=aberta;if(!eu||eu.anterior==null)return;b.disabled=true;b.textContent='Lendo…';
  try{const d=await pedir(eu.canal,'&pagina='+eu.anterior);if(aberta!==eu)return;eu.paginas.unshift({n:d.pagina,mensagens:d.mensagens});eu.anterior=d.anterior;eu.subiu=true;desenhar()}
  catch{b.disabled=false;b.textContent='Não consegui ler. Tentar de novo'}
}
// Enquanto a tela está à vista: a conversa aberta a cada 4 s, a lista a cada 8 s, os clientes a cada minuto.
let volta=0,ocupado=false;
async function tique(){
  if(!$('#lex-channel-console')){fechar();lista=null;if(relogio){clearInterval(relogio);relogio=null}return}
  if(document.hidden||ocupado)return;
  volta++;ocupado=true;
  try{
    if(aberta){
      // Dez minutos sem novidade: passa a olhar a cada 16 s.
      if(parado<150||volta%4===0){
        const eu=aberta,antes=eu.falha;
        try{
          const d=await pedir(eu.canal,eu.versao?'&versao='+encodeURIComponent(eu.versao):'');
          if(aberta===eu){
            const ult=eu.paginas.at(-1);
            // A página encheu entre uma olhada e outra: relê a anterior para não faltar nada no meio.
            if(!d.igual&&ult&&d.pagina>ult.n){const p=await pedir(eu.canal,'&pagina='+ult.n);if(aberta===eu)ult.mensagens=p.mensagens}
            if(aberta===eu){eu.falha=false;if(receber(d,!eu.versao)){parado=0}else parado++}
          }
        }catch{if(aberta===eu)eu.falha=true}
        if(aberta===eu&&antes!==eu.falha)rodape();
      }
    }
    if(!aberta&&volta%2===0)await w.lexRelerCliente?.();
    if(lista&&volta%2===0)await lerLista().catch(()=>{});
    if(volta%15===0&&!aberta)await w.lexAtualizarClientes?.();
  }finally{ocupado=false}
}
function ligar(){if(!relogio)relogio=setInterval(tique,4000)}
function fechar(){aberta=null;desenharLista()}
w.lexFecharMinha=fechar;
document.addEventListener?.('visibilitychange',()=>{if(!document.hidden&&relogio){parado=0;tique()}});
document.addEventListener?.('click',e=>{
  const c=e.target?.closest?.('[data-minha]');if(c){w.lexAbrirMinha(c.dataset.minha);return}
  const a=e.target?.closest?.('[data-anteriores]');if(a)anteriores(a);
});
})();
