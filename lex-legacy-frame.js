/* Moldura das telas antigas (Clientes, Agenda, Casos novos, Estatísticas, ajustes...) dentro da
   interface nova: o mesmo cabeçalho com voltar, o título e a mesma barra de baixo das outras telas.
   Tira também os emojis de enfeite dos rótulos antigos; mensagem de cliente e documento ficam como são. */
(function(){
  'use strict';
  const w=window;
  const ENFEITE=/[\u{1F000}-\u{1FAFF}\u{2600}-\u{2712}\u{2716}-\u{27BF}\u{2B00}-\u{2BFF}\u{23E9}-\u{23FF}\u{231A}\u{231B}]\u{FE0F}?(?:\u{200D}[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]\u{FE0F}?)*/gu;
  const INTOCAVEL='#login-screen,#lex-abertura,textarea,script,style,[contenteditable],.lex-conversation,.lex-channel-console,[class*="msg"],[class*="bubble"],pre';
  // Só mexe em rótulo que continua com texto depois de limpo; ícone sozinho num botão fica.
  function limpar(raiz){
    if(!raiz||raiz.nodeType!==1||raiz.closest?.(INTOCAVEL))return;
    const it=document.createTreeWalker(raiz,NodeFilter.SHOW_TEXT);
    for(let n=it.nextNode();n;n=it.nextNode()){
      const v=n.nodeValue;ENFEITE.lastIndex=0;if(!ENFEITE.test(v)||n.parentElement?.closest(INTOCAVEL))continue;
      const novo=v.replace(ENFEITE,'').replace(/ {2,}/g,' ');
      if(novo.trim())n.nodeValue=novo.replace(/^ (?=\S)/,'');
      else if(n.parentElement&&n.parentElement.childNodes.length===1&&/^(span|i|b|div)$/i.test(n.parentElement.tagName)&&n.parentElement.parentElement?.textContent.replace(ENFEITE,'').trim())n.parentElement.hidden=true;
    }
  }
  let busy=false;
  function frame(){
    const host=document.getElementById('content');
    if(busy||!host||!document.body.classList.contains('lex-commercial'))return;
    if(host.querySelector('.lex-legacy-top')){host.classList.add('lex-legacy-framed');return}
    if(host.querySelector('.lex-screen,.lex-dock')){host.classList.remove('lex-legacy-framed');return}
    if(!host.textContent.trim())return;
    busy=true;
    try{
      const topo=document.createElement('div');
      topo.className='lex-legacy-top';
      const titulo=(document.getElementById('page-title')?.textContent||'').trim();
      // Tela que já abre com o próprio título não ganha outro.
      const temTitulo=!!host.querySelector('h1');
      topo.innerHTML=(typeof w.lexTopo==='function'?w.lexTopo({voltar:'lexMais()'}):'')+(titulo&&!temTitulo?'<div class="lex-page-head"><div><h1></h1></div></div>':'');
      const h=topo.querySelector('h1');if(h)h.textContent=titulo;
      host.prepend(topo);
      if(typeof w.lexDock==='function')host.insertAdjacentHTML('beforeend',w.lexDock(''));
      host.classList.add('lex-legacy-framed');
    }finally{busy=false}
  }
  function start(){
    const host=document.getElementById('content');
    if(!host)return setTimeout(start,300);
    new MutationObserver(frame).observe(host,{childList:true});
    new MutationObserver(ms=>{for(const m of ms)for(const n of m.addedNodes)if(n.nodeType===1)limpar(n);else if(n.nodeType===3)limpar(n.parentElement)}).observe(document.body,{childList:true,subtree:true});
    frame();limpar(document.getElementById('main'));
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
