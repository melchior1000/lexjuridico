/* LEX — a conversa do titular com o LEX (Telegram e WhatsApp) dentro da tela Conversas, os dois lados.
 * Atualiza sozinha enquanto está aberta. Só leitura: escrever continua no aplicativo ou em "Falar com o LEX". */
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
  fechar();lista=null;if(!admin())return;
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
    return sep+'<div class="lex-channel-bubble '+(m.de==='titular'?'out':'in')+'"><small>'+(m.de==='titular'?'Você':'LEX')+'</small>'+(m.arquivo?'<div class="lex-anexo-msg">'+ico('peticao',18)+'<span>'+esc(m.arquivo.nome)+'</span></div>':'')+(m.texto?'<p>'+esc(m.texto)+'</p>':'')+'<time>'+esc(hora(m.em))+'</time></div>';
  }).join('');
}
function rodape(){
  const pe=$('.lex-minha-pe');if(!pe||!aberta)return;
  const t=lista?.bot,url=aberta.canal==='telegram'?w.lexEnderecoTelegram?.(t):'';
  pe.innerHTML=(aberta.falha?'<p role="status">Sem ligação com o LEX agora. A tela tenta de novo sozinha.</p>':aberta.canal==='telegram'&&t?.lendo===false?'<p role="status">A leitura do Telegram está parada agora.</p>':lista?.ligado?.[aberta.canal]===false?'<p role="status">O '+NOME[aberta.canal]+' está desligado. Mensagem nova não chega por ele.</p>':'')
    +'<div>'+(url?'<a class="lex-btn principal" target="_blank" rel="noopener" href="'+esc(url)+'">Abrir no Telegram</a>':'')+'<button type="button" class="lex-btn" onclick="lexChat(\'\')">Falar com o LEX aqui</button></div>';
  const a=pe.querySelector('a');if(a)a.onclick=ev=>w.lexAbrirTelegram?w.lexAbrirTelegram(ev,t.bot):true;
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
  rodape();w.lexRolagem?.(0);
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
