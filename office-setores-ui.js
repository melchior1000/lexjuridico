// Setores e agentes: chegar a um setor num toque, ver os casos dele e saber o que cada agente faz e como pedir.
// As contas e a lista vêm do servidor em partes (lib/setores-tela.js): abre igual com 20 ou com 5.000 fichas.
(function(){
'use strict';
const esc=v=>(globalThis.lexFixText||String)(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const $=(s,r=document)=>r.querySelector(s),ico=(n,t)=>typeof lexIcone==='function'?lexIcone(n,t):'',num=n=>Number(n||0).toLocaleString('pt-BR');
const br=d=>d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4);
const ICONE={recepcao:'recepcao',cadastro:'agenda',iniciais:'autuacao',processos:'processos',prazos:'prazos',pecas:'peticao',pericia:'pericia',revisao:'recibos',concluidos:'dados'};
// O que mais se faz em cada setor: leva à tela que já existe.
const ATALHOS={
  recepcao:[['Conversas que esperam resposta',"ir('recepcao')"]],
  cadastro:[['Casos novos',"ir('autuacao')"],['Clientes e contatos',"ir('agenda')"]],
  iniciais:[['O que falta para distribuir',"ir('preparacao')"]],
  processos:[['Ver por cliente',"ir('processos')"]],
  prazos:[['Prazos confirmados',"ir('prazos')"],['Calcular um prazo','lexContaPrazo()']],
  pecas:[['Fazer uma peça',"ir('peticao')"],['Auditar uma peça','lexAuditarInicio()']],
  pericia:[['Pedir perícia com documentos',"lexPedido('pericia_bancaria')"],['Calcular uma dívida','abrirPlanilhaDividaModal()']],
  revisao:[['Trabalhos para revisar',"ir('trabalho')"],['Auditar uma peça','lexAuditarInicio()']],
  concluidos:[]
};
const PORQUE_IA={teto_atingido:'o gasto do mês chegou ao limite',sem_credito:'acabou o crédito',sem_chave:'ela não está ligada no servidor'};
let lugar=0;
let V=null,vEm=0,lendo=null,S=null,atual='processos',busca='',filtro='',vigia=null,espera=null,vez=0;

const visao=(novo=false)=>!novo&&V&&Date.now()-vEm<60000?Promise.resolve(V):lendo||=lexApi('/api/escritorio/setores').then(d=>{if(!Array.isArray(d?.setores))throw new Error('servidor sem os setores');V=d;vEm=Date.now();return d}).finally(()=>{lendo=null});
const nomeDo=c=>V?.setores.find(s=>s.codigo===c)?.nome||c;
const falhou=(e,de)=>'<div class="lex-pub-estado falta"><span>Não consegui ler agora: '+esc(e?.message||'servidor indisponível')+'. Isso não quer dizer que não há nada.</span><button type="button" class="lex-btn" data-st="'+de+'">Tentar de novo</button></div>';
const avisoIA=ia=>PORQUE_IA[ia]?'<div class="lex-pub-estado falta"><span>A IA está parada: '+PORQUE_IA[ia]+'. Quem depende dela espera. Os outros funcionam.</span></div>':'';
function tela(titulo,corpo,rota,cabeca=''){
  const host=document.getElementById('content');if(!host)return null;document.body.classList.add('lex-commercial');
  host.innerHTML='<main class="lex-screen lex-setores">'+(typeof lexTopo==='function'?lexTopo({voltar:'lexBack()'}):'')+'<div class="lex-page-head"><div><h1>'+esc(titulo)+'</h1>'+cabeca+'</div></div>'+corpo+(typeof lexDock==='function'?lexDock('mais'):'')+'</main>';
  const t=document.getElementById('page-title');if(t)t.textContent=titulo;
  document.querySelectorAll('#sidebar .nav-btn').forEach(b=>{const on=b.dataset.route===rota;b.classList.toggle('active',on);if(on)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
  return host.firstElementChild;
}
const abas=on=>'<nav class="lex-abas" aria-label="Setores e agentes"><button type="button" class="'+(on==='setores'?'on':'')+'" onclick="lexSetores()">Setores</button><button type="button" class="'+(on==='agentes'?'on':'')+'" onclick="lexAgentes()">Agentes</button></nav>';

// Grade pequena, para o Início e para Todas as telas: nome, quantidade e um toque.
const gradeHtml=d=>'<div class="lex-st-grade">'+d.setores.map(s=>'<button type="button" onclick="lexSetor(\''+s.codigo+'\')" aria-label="'+esc(s.nome+', '+s.total+(s.total===1?' caso':' casos')+(s.nota?', '+s.nota:''))+'">'+ico(ICONE[s.codigo],18)+'<span>'+esc(s.nome)+'</span><b>'+num(s.total)+'</b>'+(s.espera?'<i>'+num(s.espera)+(s.espera===1?' espera':' esperam')+'</i>':'')+'</button>').join('')+'</div>';
window.lexSetoresGrade=async function(el){
  if(!el)return;el.innerHTML='<p class="lex-vazio">Lendo os setores…</p>';
  try{const d=await visao();if(el.isConnected)el.innerHTML=gradeHtml(d)}catch(e){if(el.isConnected)el.innerHTML=falhou(e,'grade')}
};

window.lexSetores=async function(){
  window.lexNavMarca?.('setores');
  const t=tela('Setores',abas('setores')+'<div data-st-corpo><p class="lex-vazio">Lendo os setores…</p></div>','setores'),c=t&&$('[data-st-corpo]',t);if(!c)return;
  try{const d=await visao(true);if(!c.isConnected)return;
    c.innerHTML='<div class="lex-st-lista">'+d.setores.map(s=>'<button type="button" onclick="lexSetor(\''+s.codigo+'\')">'+ico(ICONE[s.codigo],22)+'<span><b>'+esc(s.nome)+'</b><small>'+esc(s.faz)+'</small>'+(s.nota?'<small class="nota">'+esc(s.nota[0].toUpperCase()+s.nota.slice(1))+'</small>':'')+'</span><em>'+num(s.total)+'</em>'+ico('seta',16)+'</button>').join('')+'</div>';
  }catch(e){if(c.isConnected)c.innerHTML=falhou(e,'setores')}
};

// ---------- Um setor, com os casos dele ----------
const url=p=>'/api/escritorio/setores?'+new URLSearchParams({setor:atual,...(busca?{q:busca}:{}),...(filtro?{filtro}:{}),pagina:String(p)});
function casoHtml(x){
  const passou=x.data&&S&&x.data<S.hoje,quando=x.data?(passou?'foi em ':'')+br(x.data):'';
  return'<div class="lex-st-caso"><button type="button" class="abrir" onclick="lexOpenProc(\''+esc(x.id)+'\')"><b>'+esc(x.nome)+'</b>'+(x.motivo?'<span>'+esc(x.motivo)+(quando?' · <strong'+(passou?' class="passou"':'')+'>'+esc(quando)+'</strong>':'')+'</span>':x.caso?'<span>'+esc(x.caso)+'</span>':'')
    +'<small>'+esc([x.numero||'Sem número',x.tribunal,x.vara].filter(Boolean).join(' · '))+'</small>'+(x.ultima?'<small>'+(x.do_diario?'Última publicação em ':'Último andamento em ')+esc(br(x.ultima))+(x.ultima_texto?': '+esc(x.ultima_texto):'')+'</small>':'')
    +'</button><button type="button" class="mais" data-st-caso="'+esc(x.id)+'" aria-label="O que fazer com '+esc(x.nome)+'">'+ico('mais',22)+'</button></div>';
}
function pintar(){
  const c=$('[data-st-casos]');if(!c||!S)return;const s=S.setor,filtrado=busca||filtro;
  const res=$('[data-st-conta]');if(res)res.textContent=filtrado?num(S.achados)+' de '+num(S.total)+(S.total===1?' caso':' casos'):num(S.total)+(S.total===1?' caso':' casos');
  const f=$('[data-st-filtros]');if(f)f.innerHTML=S.filtros.length?'<div class="lex-fz-grupos">'+[{nome:'',total:S.total},...S.filtros].map(x=>'<button type="button" class="'+(filtro===x.nome?'on':'')+'" data-st-filtro="'+esc(x.nome)+'">'+esc(x.nome||'Todos')+' <b>'+num(x.total)+'</b></button>').join('')+'</div>':'';
  c.innerHTML=S.itens.map(casoHtml).join('')||'<p class="lex-vazio">'+(filtrado?'Nada encontrado neste setor.':'Nenhum caso em '+esc(s.nome)+' agora.')+'</p>';
  if(S.mais)c.insertAdjacentHTML('beforeend','<div class="lex-mais-lista"><button type="button" data-st-mais>Mostrar mais</button><span>'+num(S.itens.length)+' de '+num(S.achados)+'</span></div>');
  vigia?.disconnect?.();const b=$('[data-st-mais]',c);
  if(b&&typeof IntersectionObserver==='function'){vigia=new IntersectionObserver(es=>{if(es.some(e=>e.isIntersecting))carregarMais()},{rootMargin:'400px 0px'});vigia.observe(b)}
}
async function carregar(){
  const minha=++vez,c=$('[data-st-casos]');
  try{const d=await lexApi(url(1));if(minha!==vez||!c?.isConnected)return;S=d;pintar()}
  catch(e){if(minha===vez&&c?.isConnected){S=null;c.innerHTML=falhou(e,'casos')}}
}
async function carregarMais(){
  if(!S?.mais||S.lendo)return;S.lendo=true;const minha=vez,antes=S;
  try{const d=await lexApi(url(S.pagina+1));if(minha!==vez||S!==antes)return;const ja=new Set(S.itens.map(x=>x.id));S={...d,itens:[...S.itens,...d.itens.filter(x=>!ja.has(x.id))]};pintar()}
  catch(e){if(S===antes){S.lendo=false;const b=$('[data-st-mais]');if(b)b.textContent='Não consegui. Tentar de novo'}}
}
window.lexSetor=async function(codigo){
  // Sem código é volta (da ficha ou de outra tela): a lista, a busca e o lugar continuam como estavam.
  const guardada=!codigo&&S&&S.setor.codigo===atual?S:null,onde=lugar;if(codigo){busca='';filtro='';atual=codigo}S=guardada;lugar=0;
  window.lexNavMarca?.('setor');
  let s=null;try{s=(await visao()).setores.find(x=>x.codigo===atual)}catch{/* a lista ainda pode abrir */}
  const at=ATALHOS[atual]||[],ag=s?.agentes||[];
  const t=tela(s?.nome||'Setor',(at.length?'<div class="lex-st-atalhos">'+at.map(([r,a])=>'<button type="button" class="lex-btn" onclick="'+a+'">'+esc(r)+'</button>').join('')+'</div>':'')
    +'<div class="lex-search lex-busca-fixa"><span>'+ico('buscar',18)+'</span><input id="lex-st-q" type="search" autocomplete="off" value="'+esc(busca)+'" placeholder="Nome ou número neste setor" aria-label="Buscar neste setor"></div>'
    +'<div data-st-filtros></div><p class="lex-st-conta" data-st-conta role="status"></p><div data-st-casos><p class="lex-vazio">Lendo os casos…</p></div>'
    +(ag.length?'<section class="lex-secao"><header><h2>Quem trabalha aqui</h2></header><div class="lex-st-atalhos">'+ag.map(n=>'<button type="button" class="lex-btn" data-st-agente="'+esc(n)+'">'+esc(n)+'</button>').join('')+'</div></section>':''),
    'setores','<p>'+esc([s?.faz,s?.nota&&s.nota[0].toUpperCase()+s.nota.slice(1)+'.'].filter(Boolean).join(' '))+'</p>');
  if(!t)return;
  $('#lex-st-q',t).addEventListener('input',e=>{clearTimeout(espera);busca=e.target.value.trim();espera=setTimeout(carregar,220)});
  if(guardada){pintar();window.lexRolagem?.(onde);lugar=onde;return}
  await carregar();
};

// ---------- O que fazer com um caso ----------
const CHECK=[['documento_identidade','Identidade'],['comprovante_endereco','Endereço'],['procuracao','Procuração'],['contratos','Contratos']];
function folhaCaso(id){
  const x=S?.itens.find(i=>i.id===id);if(!x||typeof window.lexSheet!=='function')return;const s=window.lexSheet(x.nome),b=s.body;
  b.innerHTML='<p class="lex-sheet-lead">'+esc([x.numero||'Sem número','está em '+nomeDo(atual)].join(', '))+'.</p><div class="lex-st-atalhos"><button type="button" class="lex-btn" data-f="ficha">Abrir a ficha</button><button type="button" class="lex-btn" data-f="lex">Falar com o LEX</button></div>'
    +(atual==='cadastro'?'<h3>Conferir o cadastro</h3><p class="lex-sheet-lead">Sem pendência, o caso segue sozinho para Iniciais.</p><div class="lex-st-check">'+CHECK.map(([k,r])=>'<label>'+r+'<select data-c="'+k+'"><option value="ok">Está certo</option><option value="falta">Falta</option><option value="nao_se_aplica">Não se aplica</option></select></label>').join('')+'</div><button type="button" class="lex-sheet-main" data-f="conferir">Gravar a conferência</button>':'')
    +(atual==='iniciais'?'<h3>Já foi distribuído?</h3><div class="lex-st-check"><label>Onde<select data-d="setor"><option value="judicial">Na Justiça</option><option value="administrativo">Em órgão administrativo</option></select></label><label>Número confirmado<input data-d="numero" autocomplete="off" inputmode="numeric"></label></div><button type="button" class="lex-sheet-main" data-f="distribuir">Gravar o número</button>':'')
    +(x.destinos?.length?'<h3>'+(atual==='concluidos'?'Reabrir em':'Mandar para outro setor')+'</h3><input data-m autocomplete="off" maxlength="200" placeholder="Motivo, se quiser anotar" aria-label="Motivo"><div class="lex-st-destinos">'+x.destinos.map(d=>'<button type="button" class="lex-btn" data-para="'+d+'">'+esc(nomeDo(d))+'</button>').join('')+'</div><p class="lex-sheet-lead">Quando você escolhe o setor, o LEX não muda mais sozinho.</p>':'')
    +'<p class="lex-sheet-msg" role="status"></p>';
  const msg=b.querySelector('.lex-sheet-msg');
  const enviar=async(u,corpo,feito)=>{msg.className='lex-sheet-msg';msg.textContent='Gravando…';b.querySelectorAll('button').forEach(e=>{e.disabled=true});
    try{const r=await lexApi(u,{method:'POST',body:JSON.stringify({processo_id:id,...corpo})}),texto=feito(r);V=null;if(texto.fica){msg.textContent=texto.fica;b.querySelectorAll('button').forEach(e=>{e.disabled=false});return}s.close();window.toast?.(texto,'ok');V=null;await carregar()}
    catch(e){msg.className='lex-sheet-msg lex-sheet-err';msg.textContent=e?.message||'Não consegui gravar agora.';b.querySelectorAll('button').forEach(e=>{e.disabled=false})}};
  b.addEventListener('click',e=>{
    const f=e.target.closest('[data-f]')?.dataset.f,para=e.target.closest('[data-para]')?.dataset.para;
    if(f==='ficha'){s.close();window.lexOpenProc?.(id)}
    else if(f==='lex'){s.close();window.lexChat?.(id)}
    else if(f==='conferir')enviar('/api/escritorio/cadastro/conferir',{checklist:Object.fromEntries([...b.querySelectorAll('[data-c]')].map(i=>[i.dataset.c,i.value]))},r=>r.conferido?'Cadastro conferido. O caso está em '+nomeDo(r.setor||'iniciais')+'.':{fica:'Gravado. Ainda falta: '+([...(r.pendentes||[]).map(k=>(CHECK.find(c=>c[0]===k)||[k,k])[1].toLowerCase()),r.documentos_faltantes].filter(Boolean).join(', ')||'conferir')+'.'});
    else if(f==='distribuir'){const v=k=>b.querySelector('[data-d="'+k+'"]').value.trim();if(!v('numero')){msg.textContent='Escreva o número que já foi confirmado.';return}enviar('/api/escritorio/distribuir',{setor:v('setor'),numero:v('numero')},r=>'Número gravado. O caso está em '+nomeDo(r.setor||'processos')+'.')}
    else if(para)enviar('/api/escritorio/mover',{destino:para,motivo:b.querySelector('[data-m]').value.trim()||'Mudança feita na tela dos setores',...(atual==='concluidos'?{reabrir:true}:{})},()=>x.nome+' está em '+nomeDo(para)+'.');
  });
}

// ---------- Agentes ----------
const ESTADO=a=>a.fazendo?[a.fazendo+(a.fazendo===1?' pedido em andamento':' pedidos em andamento'),'on']:a.situacao==='ia_parada'?['Parado: sem IA','off']:a.situacao==='sem_tribunal'?['Tribunal não ligado','off']:a.sozinho&&!a.ia?['Trabalha sozinho','on']:['Pronto','on'];
const agenteHtml=a=>{const [t,c]=ESTADO(a);return'<button type="button" data-st-agente="'+esc(a.nome)+'"><span><b>'+esc(a.nome)+'</b><small>'+esc(a.faz)+'</small><small class="nota '+c+'">'+esc(t)+'</small></span>'+ico('seta',16)+'</button>'};
window.lexAgentes=async function(){
  window.lexNavMarca?.('agentes');
  const t=tela('Agentes',abas('agentes')+'<div data-st-corpo><p class="lex-vazio">Lendo os agentes…</p></div>','agentes'),c=t&&$('[data-st-corpo]',t);if(!c)return;
  try{const d=await visao(true);if(!c.isConnected)return;const pede=d.agentes.filter(a=>!a.sozinho),so=d.agentes.filter(a=>a.sozinho);
    c.innerHTML=avisoIA(d.ia)+'<p class="lex-st-conta">Você só faz o pedido: o LEX passa ao agente certo. Toque em um para ver como pedir.</p><div class="lex-st-lista agentes">'+pede.map(agenteHtml).join('')+'</div>'
      +'<section class="lex-secao"><header><h2>Trabalham sozinhos</h2></header></section><div class="lex-st-lista agentes">'+so.map(agenteHtml).join('')+'</div>';
  }catch(e){if(c.isConnected)c.innerHTML=falhou(e,'agentes')}
};
function pedir(texto){window.lexSelectChatProcess?.('');window.lexChat?.('');setTimeout(()=>{const i=document.getElementById('lex-chat-input');if(!i)return;i.value=texto;i.focus()},80)}
async function folhaAgente(nome){
  let d;try{d=await visao()}catch{return}const a=d.agentes.find(x=>x.nome===nome);if(!a||typeof window.lexSheet!=='function')return;
  const s=window.lexSheet(a.nome),onde=a.setores.map(c=>d.setores.find(x=>x.codigo===c)).filter(Boolean);
  s.body.innerHTML='<p class="lex-st-faz">'+esc(a.faz)+'</p>'
    +(a.situacao==='ia_parada'?'<div class="lex-pub-estado falta"><span>Parado agora: '+esc(PORQUE_IA[d.ia]||'a IA não está disponível')+'. Volta sozinho quando a IA voltar.</span></div>':a.situacao==='sem_tribunal'?'<div class="lex-pub-estado falta"><span>Ainda sem acesso ao tribunal. As publicações chegam pelo Diário.</span></div>':'')
    +(a.pedir.length?'<h3>Como pedir</h3><p class="lex-sheet-lead">Toque em uma frase, troque o nome e envie.</p><div class="lex-st-pedir">'+a.pedir.map(p=>'<button type="button" class="lex-btn" data-p="'+esc(p)+'">'+esc(p)+'</button>').join('')+'</div>':'')
    +(a.acao==='auditar'?'<button type="button" class="lex-sheet-main" data-a="lexAuditarInicio">Escolher a peça para conferir</button>':'')+(a.tela?'<button type="button" class="lex-sheet-main" data-ir="'+esc(a.tela)+'">Abrir o perfil do julgador</button>':'')+(a.pedido?'<button type="button" class="lex-sheet-main" data-pedido="'+esc(a.pedido)+'">Juntar documentos e pedir</button>':'')+(a.nome==='Pericial'?'<button type="button" class="lex-sheet-main" data-a="abrirPlanilhaDividaModal">Calcular uma dívida, sem IA</button>':'')
    +(a.sozinho?'<p class="lex-sheet-lead">Não precisa pedir: ele entra sozinho quando o trabalho chama.</p>':'')
    +(onde.length?'<h3>Setor</h3><div class="lex-st-atalhos">'+onde.map(x=>'<button type="button" class="lex-btn" data-s="'+x.codigo+'">'+esc(x.nome)+' <b>'+num(x.total)+'</b></button>').join('')+'</div>':'');
  s.body.addEventListener('click',e=>{const q=k=>e.target.closest('['+k+']')?.getAttribute(k),p=q('data-p'),f=q('data-a'),r=q('data-ir'),st=q('data-s'),pd=q('data-pedido');if(!p&&!f&&!r&&!st&&!pd)return;s.close();if(pd)return window.lexPedido?.(pd);if(p)pedir(p);else if(f)window[f]?.();else if(r)window.ir?.(r);else window.lexSetor(st)});
}

// Antes de o toque abrir a ficha, guarda onde a lista estava.
document.addEventListener('click',e=>{if(e.target.closest?.('.lex-st-caso .abrir'))lugar=window.lexRolagem?.()||0},true);
document.addEventListener('click',e=>{
  const de=k=>e.target.closest?.('['+k+']');let b;
  if(b=de('data-st')){const q=b.getAttribute('data-st');V=null;q==='setores'?window.lexSetores():q==='agentes'?window.lexAgentes():q==='grade'?window.lexSetoresGrade(b.closest('[data-setores-grade]')):carregar()}
  else if(b=de('data-st-agente'))folhaAgente(b.getAttribute('data-st-agente'));
  else if(b=de('data-st-caso'))folhaCaso(b.getAttribute('data-st-caso'));
  else if(b=de('data-st-filtro')){filtro=b.getAttribute('data-st-filtro');carregar()}
  else if(de('data-st-mais'))carregarMais();
});
})();
