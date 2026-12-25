/* LEX — atalhos do Início, conta de prazo à mostra e o que o menu lateral informa.
 * Carregado depois das telas (office-ui.js) e antes do roteador (lex-nav.js). */
(function(){
  'use strict';
  const w=window,$=s=>document.querySelector(s);
  const esc=v=>(globalThis.lexFixText||String)(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const ico=(n,t)=>typeof w.lexIcone==='function'?w.lexIcone(n,t):'';

  // Nome de quem entrou: o da conta individual. No acesso compartilhado do administrador vale o
  // responsável do escritório; sem nenhum dos dois, a tela cumprimenta sem nome.
  function primeiroNome(v){const p=String(v||'').replace(/^\s*(dr\.?a?|dra\.?|doutora?)\s+/i,'').trim().split(/\s+/)[0]||'';return p&&p===p.toUpperCase()?p.charAt(0)+p.slice(1).toLowerCase():p}
  w.lexNomeDaConta=function(){
    let sessao=null;try{sessao=JSON.parse(localStorage.getItem('lex_sessao_v2')||'null')}catch{sessao=null}
    const conta=sessao?.perms?.conta?.nome;if(conta)return primeiroNome(conta);
    if(sessao?.perfil&&sessao.perfil!=='admin')return'';
    try{return primeiroNome(typeof w.getResponsavel==='function'?w.getResponsavel():'')}catch{return''}
  };

  // ---------- Atalhos do Início ----------
  w.lexPedir=function(texto){const t=String(texto||'').trim();if(t)w.lexAskLex?.(t);else w.lexChat?.('')};
  w.lexAnexarInicio=function(){w.lexChat?.('');setTimeout(()=>document.getElementById('lex-chat-file')?.click(),60)};
  // Um toque: abre a escolha do arquivo, o LEX acha o processo pelo número da peça e audita sozinho.
  w.lexAuditarInicio=function(){w.lexChat?.('');setTimeout(()=>w.lexPedirPeca?.('*'),60)};
  w.lexAbrirConversa=async function(origem,id){await w.lexChannel?.(origem==='telegram'?'telegram':'whatsapp');w.lexSelectChannelContact?.(origem,id)};
  // Busca: OAB leva às publicações dela; o resto procura na carteira.
  w.lexBuscar=function(texto){
    const t=String(texto||'').trim();
    if(/^(oab\s*)?([a-z]{2}\s*)?\d{3,7}\s*[\/\-]?\s*[a-z]{2}$/i.test(t)||/^oab\b/i.test(t))return w.lexPubOab?.(t.replace(/^oab\s*/i,''));
    w.lexFilterProc?.(t);w.lexProcessos?.();
    setTimeout(()=>{const i=document.getElementById('lex-q');i?.focus?.()},40);
  };

  // ---------- Conta de prazo ----------
  const TRIBUNAIS=['TJMG','TJDFT','TJGO','TJSP','TJRJ','TJTO','TJBA','TRF1','TRF6','TRT3','TRT10','TRT18','TST','STJ'];
  function contaHtml(c){
    return'<div class="lex-conta"><p class="lex-conta-fim"><span>Vence em</span><b>'+esc(c.vence_br)+'</b><small>'+esc(c.passos[3].semana)+', '+c.dias+' dias úteis'+(c.tribunal?', '+esc(c.tribunal):'')+'</small></p>'
      +(c.segura_br?'<p class="lex-conta-segura">Data segura: <b>'+esc(c.segura_br)+'</b>, sem contar as suspensões do tribunal. Na dúvida, fique com esta.</p>':'')
      +'<h3>Passo a passo</h3><ol>'+c.passos.map(p=>'<li><b>'+esc(p.data)+'</b><span>'+esc(p.titulo)+' <em>('+esc(p.semana)+')</em><small>'+esc(p.base)+'</small></span></li>').join('')+'</ol>'
      +(c.pulados.length?'<h3>Dias que não contam</h3><ul>'+c.pulados.map(p=>'<li><b>'+esc(p.quando)+'</b><span>'+esc(p.motivo)+'</span></li>').join('')+'</ul>':'')
      +'<details><summary>Ver os '+c.contados.length+' dias contados</summary><p>'+c.contados.map((d,i)=>(i+1)+'º '+esc(d)).join(' · ')+'</p></details>'
      +(c.avisos.length?'<h3>Confira antes de usar</h3><ul class="avisos">'+c.avisos.map(a=>'<li>'+esc(a)+'</li>').join('')+'</ul>':'')
      +'<p class="lex-sheet-lead">Esta conta não grava prazo. Para gravar, confirme em Publicações.</p><button type="button" class="lex-btn" data-conta-copiar>Copiar a conta</button></div>';
  }
  function contaTexto(c){return['Conta de prazo ('+c.regime.toUpperCase()+(c.tribunal?', '+c.tribunal:'')+')',...c.passos.map(p=>p.titulo+': '+p.data+' ('+p.semana+'). '+p.base+'.'),c.pulados.length?'Dias que não contam: '+c.pulados.map(p=>p.quando+', '+p.motivo).join('; ')+'.':'','Dias contados: '+c.contados.join(', ')+'.',c.segura_br?'Data segura: '+c.segura_br+'.':'',...c.avisos].filter(Boolean).join('\n')}
  w.lexContaPrazo=function(ini){
    if(typeof w.lexSheet!=='function')return;
    const v=ini||{},s=w.lexSheet('Calcular prazo');s.el.classList.add('larga');
    const op=(x,t)=>'<option value="'+x+'"'+(String(v.regime||'cpc')===x?' selected':'')+'>'+t+'</option>';
    s.body.innerHTML='<form class="lex-conta-form"><label>Data em que saiu no Diário<input type="date" name="data" required value="'+esc(String(v.data_disponibilizacao||'').slice(0,10))+'"></label>'
      +'<label>Dias de prazo<input type="number" name="dias" inputmode="numeric" min="1" max="365" required value="'+esc(v.dias||15)+'"></label>'
      +'<label>Regra<select name="regime">'+op('cpc','Cível, CPC')+op('clt','Trabalhista, CLT')+'</select></label>'
      +'<label>Tribunal<input name="tribunal" list="lex-tribunais" autocomplete="off" placeholder="Ex.: TJMG" value="'+esc(v.tribunal||'')+'"><datalist id="lex-tribunais">'+TRIBUNAIS.map(t=>'<option value="'+t+'">').join('')+'</datalist></label>'
      +'<button type="submit" class="lex-sheet-main">Calcular</button></form><p class="lex-sheet-msg" role="status"></p><div data-conta></div>';
    const form=s.body.querySelector('form'),msg=s.body.querySelector('.lex-sheet-msg'),saida=s.body.querySelector('[data-conta]');
    async function calcular(e){
      e?.preventDefault?.();const d=new FormData(form),b=form.querySelector('button');
      b.disabled=true;msg.className='lex-sheet-msg';msg.textContent='Contando…';saida.innerHTML='';
      try{
        const r=await w.lexApi('/api/escritorio/prazos/calcular',{method:'POST',body:JSON.stringify({data_disponibilizacao:d.get('data'),dias:Number(d.get('dias')),regime:d.get('regime'),tribunal:String(d.get('tribunal')||'').trim().toUpperCase()||null})});
        msg.textContent='';saida.innerHTML=contaHtml(r.conta);
        saida.querySelector('[data-conta-copiar]')?.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(contaTexto(r.conta));w.toast?.('Conta copiada.','ok')}catch{w.toast?.('Não consegui copiar.','erro')}});
        saida.scrollIntoView?.({block:'nearest'});
      }catch(err){msg.className='lex-sheet-msg lex-sheet-err';msg.textContent=err?.message||'Não consegui calcular agora.'}
      finally{b.disabled=false}
    }
    form.addEventListener('submit',calcular);if(v.calcular)calcular();
  };

  // ---------- Menu lateral: contagens e estado real dos canais ----------
  function por(rota,n){const e=$('#sidebar [data-conta="'+rota+'"]');if(e)e.textContent=n==null?'':n>0?String(n):''}
  w.lexContas=function(c){for(const k of ['publicacoes','conversas','prazos'])if(k in (c||{}))por(k,c[k]);canais()};
  // Depois de tratar uma publicação ou abrir as conversas, refaz as contagens (no máximo a cada 20 s).
  let ultima=0;
  w.lexAtualizarContas=async function(){
    if(Date.now()-ultima<20000)return;ultima=Date.now();
    const [t,r]=await Promise.allSettled([w.lexApi('/api/trabalho'),w.lexApi('/api/escritorio/recepcao')]);
    const c={};
    if(t.status==='fulfilled'){const p=t.value?.prazos||{};c.prazos=Array.isArray(p.todos)?p.todos.length:null;c.publicacoes=p.intimacoes&&!p.intimacoes.erro?Number(p.intimacoes.total)||0:null}
    if(r.status==='fulfilled')c.conversas=(r.value?.contatos||[]).filter(x=>x?.status!=='arquivado').length;
    w.lexContas(c);
  };
  async function canais(){
    if(typeof w.lexConferirCanais!=='function')return;
    const c=await w.lexConferirCanais();
    for(const id of ['whatsapp','telegram']){const e=$('#lex-lado-'+id);if(!e)continue;const v=c?.[id];e.className=v===true?'on':v===false?'off':'';e.textContent=v===true?'ligado':v===false?'desligado':'não conferido'}
  }
  w.lexCanaisDoMenu=canais;
})();
