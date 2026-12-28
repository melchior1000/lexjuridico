// O que fazer: a primeira aba de Publicações. Em vez de 500 publicações, a tela mostra o que aconteceu,
// para quem, o próximo passo e até quando, com a ação pronta num toque. A segunda aba junta os processos
// da mesma pessoa. Quem lê o texto é a regra do servidor (lib/providencias.js), sem IA: a tela diz isso.
(function(){
'use strict';
const esc=v=>(globalThis.lexFixText||String)(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const $=(s,r=document)=>r.querySelector(s),simples=v=>String(v||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
const api=(u,b)=>lexApi(u,b?{method:'POST',body:JSON.stringify(b)}:undefined);
const n=(q,um,varios)=>q+' '+(q===1?um:varios);
const NOMES={tempo:'Dá tempo',abrir:'Ver no processo',conferir:'Conferir',dinheiro:'Dinheiro',tribunal:'Aguardando',ciencia:'Só aviso'};
const DICAS={
  tempo:'O que ainda tem data pela frente, a mais próxima em cima.',
  abrir:'O Diário avisou, mas não trouxe o dia ou o teor. Abra no tribunal.',
  conferir:'A data já passou ou o texto não diz prazo. Marque o que foi cumprido.',
  dinheiro:'RPV, precatório, acordo e cálculo.',
  tribunal:'A vez é do juiz ou da outra parte.',
  ciencia:'Nada a fazer aqui. Pode marcar tudo de uma vez.'
};
const PASSO=40;
let D=null,grupo='tempo',busca='',limite=PASSO,escolhendo=false,marcados=new Set(),filtro='',vigia=null,ultima=null;
const SEM=new Intl.DateTimeFormat('pt-BR',{weekday:'long',timeZone:'UTC'}),DIA=new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'2-digit',timeZone:'UTC'});
const dt=d=>new Date(d+'T12:00:00Z'),br=d=>DIA.format(dt(d))+(d.slice(0,4)===String(D?.hoje||'').slice(0,4)?'':'/'+d.slice(0,4));
const falta=d=>d<0?(d===-1?'foi ontem':'há '+-d+' dias'):d===0?'hoje':d===1?'amanhã':'em '+d+' dias';
const TIPO={prazo:'Prazo',recurso:'Recurso',pericia:'Perícia',audiencia:'Audiência',sessao:'Julgamento',data:'Data'};

function tituloDaData(x){
  if(!x.data)return'';
  const t=x.data_tipo==='prazo'||x.data_tipo==='recurso'?(x.passou?'Venceu':'Vence')+' '+br(x.data):TIPO[x.data_tipo]+' '+br(x.data)+(x.hora?', '+x.hora:'');
  return t+(x.dias?' ('+x.dias+' dias'+(x.pela_lei?', pela regra geral':'')+')':'');
}
function acaoPrincipal(x){
  if(x.mensagem&&!x.avisado&&x.grupo!=='conferir')return['avisar','Avisar cliente'];
  if(x.correr)return['dia','Anotar o dia'];
  if(x.grupo==='abrir')return x.link?['tribunal','Abrir no tribunal']:['ler','Ver o resumo'];
  if(x.grupo==='conferir'&&x.passou)return['feito','Foi cumprido'];
  if(x.data&&!x.passou&&['prazo','recurso'].includes(x.data_tipo))return['prazo','Confirmar prazo'];
  if(x.grupo==='tribunal'||x.grupo==='ciencia')return['feito','Li'];
  return['ler','Ver o resumo'];
}
function explicar(l){
  if(!l)return '';
  const partes=[l.resumo,l.destino&&'Destinatário indicado — '+l.destino,l.prazo&&'Prazo no trecho — '+l.prazo,
    l.outras&&'Há outros trechos relevantes. Leia a íntegra.',l.atraso>1&&'Entrada no LEX '+l.atraso+' dias após a disponibilização. Confira nos autos.'];
  return '<div class="lex-fz-resumo"><b>Leitura preliminar</b>'+partes.filter(Boolean).map(t=>'<p>'+esc(t)+'</p>').join('')+
    (l.fonte?'<details><summary style="min-height:48px;line-height:48px;cursor:pointer">Trecho da publicação</summary><p>'+esc(l.fonte)+'</p></details>':'')+'</div>';
}
function cartao(x){
  const [ac,rot]=acaoPrincipal(x),k=esc(x.k),avisos=[x.outro_passou&&'Outro prazo do mesmo texto era '+br(x.outro_passou)+': confira se foi cumprido',x.varios&&!x.outro_passou&&'Há mais de um prazo no texto',x.outra_parte&&'O prazo parece ser da outra parte',x.ids.length>1&&n(x.ids.length,'publicação','publicações')+' neste processo'].filter(Boolean);
  const quando=tituloDaData(x);
  return'<article class="lex-fz'+(x.passou?' passou':'')+'" data-k="'+k+'">'
    +(escolhendo?'<label class="lex-fz-marca"><input type="checkbox" data-fz="marcar"'+(marcados.has(x.k)?' checked':'')+' aria-label="Escolher '+esc(x.cliente||x.numero)+'"></label>':'')
    +'<div class="lex-fz-corpo"><button type="button" class="lex-fz-ler" data-fz="ler"><b>'+esc(x.caso||x.cliente||'Cliente a identificar')+(x.proprio?' <i>caso do escritório</i>':'')+'</b><span>'+esc(x.titulo)+'</span><small>'+esc([quando,x.tribunal,x.numero].filter(Boolean).join(' · '))+'</small></button>'
     +explicar(x.leitura)
    +'<p class="lex-fz-passo">'+esc(x.passo)+'.</p>'
    +(avisos.length?'<p class="lex-fz-nota">'+esc(avisos.join('. '))+'.</p>':'')+(x.avisado?'<p class="lex-fz-nota ok">Cliente avisado em '+esc(br(String(x.avisado).slice(0,10)))+'.</p>':'')
    +(escolhendo?'':'<div class="lex-diario-acoes"><button type="button" data-fz="'+ac+'">'+rot+'</button>'+(ac==='dia'&&x.link?'<button type="button" class="ghost" data-fz="tribunal">Abrir no tribunal</button>':'')+(ac==='ler'?'':'<button type="button" class="ghost" data-fz="ler">Ver o resumo</button>')+(x.anotado?'<button type="button" class="ghost" data-fz="dia">Mudar o dia</button>':'')+(x.grupo!=='tribunal'&&x.grupo!=='ciencia'&&ac!=='feito'?'<button type="button" class="ghost" data-fz="feito">Já resolvi</button>':'')+'</div>')+'</div></article>';
}
function lista(){
  const q=simples(busca),dig=busca.replace(/\D/g,'');
  // Com busca, procura em todos os grupos; sem busca, mostra o grupo aberto.
  const base=q?Object.keys(NOMES).flatMap(g=>D.grupos[g]||[]):D.grupos[grupo]||[];
  return base.filter(x=>(!filtro||q||x.regra===filtro)&&(!q||simples([x.cliente,x.titulo,x.tribunal,x.numero].join(' ')).includes(q)||(dig.length>4&&String(x.cnj||'').includes(dig))));
}
function listaHtml(){
  const l=lista();if(!l.length)return'<p class="lex-vazio">'+(busca?'Nada encontrado para “'+esc(busca)+'”.':'Nada aqui.')+'</p>';
  let antes=null,html='';
  for(const x of l.slice(0,limite)){
    const cab=busca?NOMES[x.grupo]:x.data?x.data:x.correr?'correr':'sem';
    if(cab!==antes){antes=cab;const total=l.filter(y=>(busca?NOMES[y.grupo]:y.data?y.data:y.correr?'correr':'sem')===cab).length;
      html+='<h2 class="lex-fz-dia'+(x.passou&&!busca?' passou':'')+'">'+(busca?esc(cab):x.data?esc(SEM.format(dt(x.data)).replace(/^./,c=>c.toUpperCase())+', '+br(x.data))+' <span>'+falta(x.dias_ate)+'</span>':x.correr?'Falta ver o dia no processo':'Sem data')+'<em>'+total+'</em></h2>'}
    html+=cartao(x);
  }
  return html+(l.length>limite?'<div class="lex-mais-lista"><button type="button" data-fz="mais">Mostrar mais '+Math.min(PASSO,l.length-limite)+'</button><span>'+limite+' de '+l.length+'</span></div>':'');
}
function desenhar(){
  const box=$('#lex-fz-lista');if(!box||!D)return;
  const chips=Object.keys(NOMES).map(g=>'<button type="button" role="tab" aria-selected="'+(g===grupo&&!busca)+'" class="'+(g===grupo&&!busca?'on':'')+'" data-grupo="'+g+'">'+NOMES[g]+' <b>'+(D.grupos[g]?.length||0)+'</b></button>').join('');
  $('#lex-fz-grupos').innerHTML=chips;
  const c=D.correr||{},sem=(c.pericias||0)+(c.audiencias||0);
  $('#lex-fz-topo').innerHTML=(busca?'':nomeAviso())+(sem&&grupo!=='abrir'&&!busca?'<div class="lex-pub-estado falta"><span>'+[c.pericias?n(c.pericias,'perícia','perícias'):'',c.audiencias?n(c.audiencias,'audiência','audiências'):''].filter(Boolean).join(' e ')+'. Falta ver o dia no processo: o Diário não trouxe. Quem falta à perícia pode perder o processo.</span><button type="button" class="lex-btn" data-grupo="abrir">Ver</button></div>':'');
  const l=lista(),podeLote=grupo==='ciencia'||grupo==='conferir'||grupo==='tribunal';
  $('#lex-fz-dica').innerHTML=busca?'':'<p>'+DICAS[grupo]+'</p>'+(grupo==='ciencia'&&l.length?'<button type="button" class="lex-btn" data-lote="todas">Marcar '+n(l.length,'aviso como lido','avisos como lidos')+'</button>':podeLote&&l.length>1?'<button type="button" class="lex-btn" data-lote="escolher">'+(escolhendo?'Parar de escolher':'Marcar vários')+'</button>':'');
  box.innerHTML=listaHtml();barra();vigiar();
}
function barra(){
  let b=$('.lex-fz-barra');const q=marcados.size;
  if(!escolhendo){if(b&&!b.dataset.desfazer)b.remove();return}
  if(!b){b=document.createElement('div');b.className='lex-fz-barra';b.setAttribute('role','status');document.body.appendChild(b)}
  delete b.dataset.desfazer;b.innerHTML='<span>'+(q?n(q,'escolhido','escolhidos'):'Toque nos que foram cumpridos')+'</span><button type="button" class="lex-btn principal" data-lote="marcar"'+(q?'':' disabled')+'>Marcar</button>';
}
function vigiar(){
  vigia?.disconnect?.();vigia=null;const b=$('#lex-fz-lista [data-fz="mais"]');
  if(!b||typeof IntersectionObserver!=='function')return;
  vigia=new IntersectionObserver(es=>{if(es.some(e=>e.isIntersecting)){vigia?.disconnect?.();limite+=PASSO;desenhar()}},{rootMargin:'500px 0px'});vigia.observe(b);
}
const achar=k=>Object.values(D?.grupos||{}).flat().find(x=>x.k===k);
function tirar(ks){for(const g of Object.keys(D.grupos))D.grupos[g]=D.grupos[g].filter(x=>!ks.has(x.k))}
// Com uma folha aberta, o aviso entra na folha: atrás dela o "Desfazer" não dava para tocar.
function avisar(texto,desfazer,folha){
  $('.lex-fz-barra')?.remove();const b=document.createElement('div');b.className='lex-fz-barra';b.setAttribute('role','status');b.dataset.desfazer='1';
  b.innerHTML='<span>'+esc(texto)+'</span>'+(desfazer?'<button type="button" class="lex-btn" data-desfazer>Desfazer</button>':'');(folha?.isConnected?folha:document.body).appendChild(b);
  b.querySelector('[data-desfazer]')?.addEventListener('click',async e=>{e.target.disabled=true;try{await desfazer();b.remove()}catch(err){b.querySelector('span').textContent=err?.message||'Não consegui desfazer.';e.target.disabled=false}});
  clearTimeout(ultima);ultima=setTimeout(()=>{if(b.dataset.desfazer)b.remove()},12000);
}
// Tira da lista na hora e grava; se o servidor recusar, volta como estava.
async function marcar(xs,acao){
  const ids=xs.flatMap(x=>x.ids),antes=structuredClone(D.grupos);
  escolhendo=false;marcados.clear();tirar(new Set(xs.map(x=>x.k)));D.correr=contarCorrer();desenhar();
  try{
    const feitas=[];
    for(let i=0;i<ids.length;i+=400)feitas.push(...((await api('/api/escritorio/providencias/marcar',{ids:ids.slice(i,i+400),acao})).feitas||[]));
    avisar(n(xs.length,'processo marcado','processos marcados')+'.',async()=>{for(let i=0;i<feitas.length;i+=400)await api('/api/escritorio/providencias/desfazer',{ids:feitas.slice(i,i+400)});await window.lexFazerAbrir(true)});
    window.lexAtualizarContas?.();
  }catch(err){D.grupos=antes;D.correr=contarCorrer();desenhar();avisar((err?.message||'O servidor não confirmou')+'. Nada foi marcado.')}
}
const contarCorrer=()=>({pericias:D.grupos.abrir.filter(x=>x.regra==='pericia_sem_data').length,audiencias:D.grupos.abrir.filter(x=>x.regra==='audiencia_sem_data').length});

// ---- Avisar o cliente: rascunho com os dados da publicação; quem manda é a pessoa, no WhatsApp dela. ----
const foneBonito=v=>{const d=String(v||'').replace(/\D/g,'').replace(/^55(?=\d{10,11}$)/,'');return d.length>=10?'('+d.slice(0,2)+') '+d.slice(2,-4)+'-'+d.slice(-4):d};
function folhaAviso(x){
  const s=window.lexSheet('Avisar '+(x.cliente||'o cliente'));
  s.body.innerHTML='<p class="lex-sheet-lead">Rascunho com os dados da publicação. Leia, ajuste e mande pelo seu WhatsApp. O LEX não envia sozinho.</p>'
    +(x.incompleta?'<p class="lex-diario-alerta">Falta completar o que está entre colchetes: o Diário não trouxe.</p>':'')
    +'<label class="lex-diario-campo">Mensagem<textarea rows="8" data-av="texto">'+esc(x.mensagem)+'</textarea></label>'
    +'<label class="lex-diario-campo">WhatsApp do cliente<input type="tel" inputmode="tel" data-av="fone" value="'+esc(foneBonito(x.telefone))+'" placeholder="(38) 90000-0000"></label>'
    +'<p class="lex-sheet-msg" role="status" aria-live="polite"></p><button type="button" class="lex-sheet-main" data-av="abrir">Abrir no WhatsApp</button><div class="lex-diario-acoes"><button type="button" class="ghost" data-av="copiar">Copiar</button><button type="button" class="ghost" data-av="ja">Já avisei</button></div>';
  const q=a=>s.body.querySelector('[data-av="'+a+'"]'),msg=s.body.querySelector('.lex-sheet-msg');
  const anotar=async()=>{try{await api('/api/escritorio/providencias/avisado',{ids:x.ids});x.avisado=new Date().toISOString();for(const y of Object.values(D?.grupos||{}).flat())if(y.ids.some(i=>x.ids.includes(i)))y.avisado=x.avisado;desenhar()}catch(err){msg.textContent=(err?.message||'Não consegui anotar')+'.'}};
  q('abrir').addEventListener('click',async()=>{
    const d=q('fone').value.replace(/\D/g,'').replace(/^55(?=\d{10,11}$)/,''),texto=q('texto').value.trim();
    if(/\[[^\]]+\]/.test(texto)){msg.className='lex-sheet-msg lex-sheet-err';msg.textContent='Complete o que está entre colchetes antes de mandar.';q('texto').focus();return}
    if(!/^\d{10,11}$/.test(d)){msg.className='lex-sheet-msg lex-sheet-err';msg.textContent='Digite o WhatsApp com o DDD.';q('fone').focus();return}
    window.open('https://wa.me/55'+d+'?text='+encodeURIComponent(texto),'_blank','noopener');
    if(d!==String(x.telefone||'').replace(/^55(?=\d{10,11}$)/,'')&&x.cliente){try{await api('/api/contatos',{nome:x.cliente,telefone:d});for(const y of Object.values(D.grupos).flat())if(y.cliente_chave===x.cliente_chave)y.telefone=d}catch{/* o número fica só nesta mensagem */}}
    msg.className='lex-sheet-msg';msg.textContent='Mandou? Toque em Já avisei para anotar no processo.';
  });
  q('copiar').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(q('texto').value);msg.textContent='Copiado.'}catch{q('texto').select();msg.textContent='Selecionei o texto. Copie pelo menu do aparelho.'}});
  q('ja').addEventListener('click',async()=>{await anotar();if(x.avisado)s.close()});
}
// ---- O dia que o Diário não trouxe: anota aqui o que viu no processo, e o aviso ao cliente já sai pronto. ----
function folhaDia(x){
  const nome=x.evento_do_dia==='audiencia'?'audiência':'perícia',s=window.lexSheet('Dia da '+nome);
  s.body.innerHTML='<p class="lex-sheet-lead"><b>'+esc(x.cliente||'')+'</b><br>'+esc([x.numero,x.tribunal].filter(Boolean).join(' · '))+'</p><p class="lex-sheet-lead">Veja no processo o evento da '+nome+' e anote aqui. O aviso ao cliente fica pronto para você mandar.</p>'
    +(x.link||x.numero?'<div class="lex-diario-acoes">'+(x.link?'<button type="button" class="ghost" data-dia="tribunal">Abrir no tribunal</button>':'')+'<button type="button" class="ghost" data-dia="numero">Copiar o número</button></div>':'')
    +'<label class="lex-diario-campo">Dia<input type="date" data-dia="data" value="'+esc(x.anotado?x.data:'')+'"></label><label class="lex-diario-campo">Hora<input type="time" data-dia="hora" value="'+esc(x.anotado?x.hora||'':'')+'"></label><label class="lex-diario-campo">Local<textarea rows="3" data-dia="local" placeholder="Endereço que está no processo">'+esc(x.anotado?x.local||'':'')+'</textarea></label>'
    +'<p class="lex-sheet-msg" role="status" aria-live="polite"></p><button type="button" class="lex-sheet-main" data-dia="gravar">Guardar e ver o aviso</button>'+(x.anotado?'<div class="lex-diario-acoes"><button type="button" class="ghost" data-dia="apagar">Apagar o dia anotado</button></div>':'');
  const q=a=>s.body.querySelector('[data-dia="'+a+'"]'),msg=s.body.querySelector('.lex-sheet-msg'),id=x.id_do_dia||x.ids[0];
  q('tribunal')?.addEventListener('click',()=>window.open(x.link,'_blank','noopener'));
  q('numero')?.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(x.numero||'');msg.textContent='Número copiado.'}catch{msg.textContent=x.numero||''}});
  const gravar=async(corpo,b)=>{b.disabled=true;msg.className='lex-sheet-msg';try{
    await api('/api/escritorio/providencias/dia',{ids:[id],...corpo});await ler(true);s.close();
    const novo=Object.values(D.grupos).flat().find(y=>y.id_do_dia===id);if(corpo.data){grupo=novo?.grupo||'tempo'}desenhar();
    if(novo?.mensagem&&!novo.passou)folhaAviso(novo);else avisar(corpo.data?'Dia anotado.':'Dia apagado.');
  }catch(err){b.disabled=false;msg.className='lex-sheet-msg lex-sheet-err';msg.textContent=(err?.message||'Não consegui guardar')+'.'}};
  q('gravar').addEventListener('click',e=>{const data=q('data').value;if(!data){msg.className='lex-sheet-msg lex-sheet-err';msg.textContent='Escolha o dia.';q('data').focus();return}gravar({data,hora:q('hora').value,local:q('local').value.trim()},e.currentTarget)});
  q('apagar')?.addEventListener('click',e=>gravar({data:null},e.currentTarget));
}
// ---- Ler por inteiro ----
async function folhaLer(x){
  const s=window.lexSheet(x.cliente||x.numero||'Publicação');s.el.classList.add('larga');s.body.innerHTML='<p class="lex-vazio">Abrindo a publicação…</p>';let i=0;
  const mostrar=async()=>{
    let r;try{r=await api('/api/escritorio/providencias/ler?id='+encodeURIComponent(x.ids[i]))}catch(err){s.body.innerHTML='<p class="lex-sheet-err">'+esc(err?.message||'Não consegui abrir')+'</p>';return}
    if(!s.body.isConnected)return;const p=r.item,v=r.providencia,prazo=(v.data&&['prazo','recurso'].includes(v.data_tipo));
    s.body.innerHTML='<div class="lex-diario-folha"><section class="lex-diario-texto" aria-label="Texto da publicação"><b>'+esc(p.cnj_formatado||'')+'</b><small>'+esc([p.tribunal,p.vara,p.classe].filter(Boolean).join(' · '))+'</small><small>'+esc(p.tipo)+', disponibilizada em '+esc(p.disponibilizada_em?br(p.disponibilizada_em):'')+(p.publicada_em?', publicada em '+esc(br(p.publicada_em)):'')+'</small>'+(typeof window.lexDiarioHoras==='function'?window.lexDiarioHoras(p):'')+'<p>'+esc(p.texto||'O Diário não trouxe o texto.')+'</p></section>'
      +'<section class="lex-diario-decisao">'+explicar(p.leitura)+'<div class="lex-fz-resumo"><b>'+esc(v.titulo)+'</b><span>'+esc(v.passo)+'.</span>'+(v.data?'<span>'+esc(tituloDaData({...v,data:v.data}))+'</span>':'')+'<small>Leitura automática, por regra. Confira no texto.</small></div>'
      +(x.ids.length>1?'<div class="lex-diario-acoes"><button type="button" class="ghost" data-l="outra">Outra publicação deste processo ('+(i+1)+' de '+x.ids.length+')</button></div>':'')
      +(!x.soLer&&(prazo||p.prazo_proposto||v.grupo!=='ciencia')?'<button type="button" class="lex-sheet-main" data-l="prazo">Confirmar prazo</button>':'')
      +'<div class="lex-diario-acoes">'+(p.link?'<button type="button" class="ghost" data-l="tribunal">Abrir no tribunal</button>':'')+(x.mensagem?'<button type="button" class="ghost" data-l="avisar">Avisar cliente</button>':'')+(x.soLer?'':'<button type="button" class="ghost" data-l="feito">Já resolvi</button><button type="button" class="ghost" data-l="aviso">Nada a fazer</button>')+'<button type="button" class="ghost" data-l="copiar">Copiar o número</button></div><p class="lex-sheet-msg" role="status"></p></section></div>';
    const em=(a,f)=>s.body.querySelector('[data-l="'+a+'"]')?.addEventListener('click',f);
    em('outra',()=>{i=(i+1)%x.ids.length;mostrar()});em('tribunal',()=>window.open(p.link,'_blank','noopener'));
    em('avisar',()=>{s.close();folhaAviso(x)});em('feito',()=>{s.close();marcar([x],'tratada_fora')});em('aviso',()=>{s.close();marcar([x],'sem_prazo')});
    em('copiar',async()=>{try{await navigator.clipboard.writeText(p.cnj_formatado||'');s.body.querySelector('.lex-sheet-msg').textContent='Número copiado.'}catch{}});
    em('prazo',()=>{s.close();confirmarPrazo(x,p,v)});
  };
  await mostrar();
}
// ---- Resumo do processo: o recado que uma secretária passaria, sempre na mesma ordem. ----
const diaBr=d=>/^\d{4}-\d{2}-\d{2}/.test(String(d||''))?d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4):'';
const origem=l=>l.fonte?'Diário de '+diaBr(l.fonte.data):l.lei||'';
const secaoHtml=(s,toque)=>'<section class="lex-rs-sec" data-rs="'+s.id+'"><h3>'+esc(s.titulo)+'</h3>'+s.linhas.map(l=>'<p'+(l.falta?' class="falta"':'')+'>'+esc(l.texto)+(origem(l)?' '+(toque&&l.fonte?'<button type="button" data-fonte="'+esc(l.fonte.id)+'" aria-label="Ler a publicação de '+esc(diaBr(l.fonte.data))+'">'+esc(origem(l))+'</button>':'<cite>'+esc(origem(l))+'</cite>'):'')+'</p>').join('')+'</section>';
function imprimir(r){
  let b=document.getElementById('lex-impressao');if(!b){b=document.createElement('div');b.id='lex-impressao';document.body.appendChild(b)}
  b.innerHTML='<h1>Resumo do processo</h1><p class="num">'+esc([r.numero,r.cliente].filter(Boolean).join(' · '))+'</p>'+r.secoes.map(s=>secaoHtml(s,false)).join('')+'<p class="nota">'+esc(r.nota)+' Feito em '+esc(diaBr(r.feito_em))+'. LEX, assistente jurídico: não substitui as funções do advogado.</p>';
  const antes=document.title;document.title='Resumo '+(r.numero||'do processo');document.body.classList.add('lex-imprimindo');
  const fim=()=>{document.body.classList.remove('lex-imprimindo');document.title=antes;removeEventListener('afterprint',fim)};addEventListener('afterprint',fim);
  window.print();
}
async function folhaResumo(x){
  const s=window.lexSheet(x.cliente||x.numero||'Resumo do processo');s.el.classList.add('larga');s.body.innerHTML='<p class="lex-vazio">Montando o resumo…</p>';
  let r;try{r=await api('/api/escritorio/providencias/resumo?'+(x.cnj?'cnj='+encodeURIComponent(x.cnj):'id='+encodeURIComponent(x.ids?.[0]||'')))}catch(err){s.body.innerHTML='<p class="lex-sheet-err">'+esc(err?.message||'Não consegui montar o resumo')+'</p>';return}
  if(!s.body.isConnected)return;
  const cartao=x.k?x:Object.values(D?.grupos||{}).flat().find(y=>y.cnj&&y.cnj===r.cnj&&y.grupo!=='ciencia')||null,[ac,rot]=cartao?acaoPrincipal(cartao):[],ids=r.publicacoes.map(p=>p.id);
  const aviso=r.aviso?{...(cartao||{}),ids:[r.aviso_id],cliente:r.cliente,mensagem:r.aviso,incompleta:/\[[^\]]+\]/.test(r.aviso),telefone:cartao?.telefone||x.telefone||null}:null;
  s.body.innerHTML='<div class="lex-rs"><p class="lex-rs-num">'+esc(r.numero||'')+'</p>'+r.secoes.map(q=>secaoHtml(q,true)).join('')
    +(aviso?'<section class="lex-rs-sec" data-rs="aviso"><h3>Aviso ao cliente</h3><p class="lex-rs-aviso">'+esc(r.aviso)+'</p><p class="falta">Rascunho. Só sai quando você mandar.</p></section>':'')
    +'<p class="lex-fz-regra">'+esc(r.nota)+'</p></div><div class="lex-rs-pe">'
    +(cartao&&ac!=='ler'&&ac!=='avisar'?'<button type="button" class="lex-sheet-main" data-r="acao">'+esc(rot)+'</button>':aviso?'<button type="button" class="lex-sheet-main" data-r="avisar">Avisar cliente</button>':'<button type="button" class="lex-sheet-main" data-r="ler">Ler a publicação</button>')
    +'<div class="lex-diario-acoes">'+(aviso&&cartao&&ac!=='avisar'&&ac!=='ler'?'<button type="button" class="ghost" data-r="avisar">Avisar cliente</button>':'')+((cartao&&ac!=='ler')||aviso?'<button type="button" class="ghost" data-r="ler">Ler a publicação</button>':'')+'<button type="button" class="ghost" data-r="copiar">Copiar resumo</button><button type="button" class="ghost" data-r="pdf">PDF ou imprimir</button>'+(r.link?'<button type="button" class="ghost" data-r="tribunal">Abrir no tribunal</button>':'')+(r.processo_id&&!x.daFicha?'<button type="button" class="ghost" data-r="ficha">Abrir a ficha</button>':'')+'</div><p class="lex-sheet-msg" role="status"></p></div>';
  const msg=s.body.querySelector('.lex-sheet-msg'),ler=id=>{const i=ids.indexOf(id);s.close();folhaLer({...(cartao||{}),cliente:r.cliente||x.cliente,numero:r.numero,ids:i>0?[...ids.slice(i),...ids.slice(0,i)]:ids,soLer:!cartao})};
  s.body.addEventListener('click',async e=>{
    const f=e.target.closest('[data-fonte]');if(f){ler(f.dataset.fonte);return}
    const b=e.target.closest('[data-r]');if(!b)return;const a=b.dataset.r;
    if(a==='ler')ler(cartao?.ids?.[0]||ids[0]);
    if(a==='avisar'){s.close();folhaAviso(aviso)}
    if(a==='pdf')imprimir(r);
    if(a==='tribunal')window.open(r.link,'_blank','noopener');
    if(a==='ficha'){s.close();window.lexOpenProc?.(r.processo_id)}
    if(a==='copiar'){try{await navigator.clipboard.writeText(r.texto);msg.textContent='Resumo copiado.'}catch{msg.textContent='Não consegui copiar neste aparelho.'}}
    if(a==='acao'){s.close();fazer(ac,cartao)}
  });
}
window.lexResumoProcesso=async(numero,extra={})=>{const c=String(numero||'').replace(/\D/g,'').slice(0,20);if(!D)await ler(false).catch(()=>{});return folhaResumo({cnj:c,numero,...extra})};
// Confirmar prazo usa a folha de sempre. Processo sem ficha ganha a dele antes, no mesmo toque.
async function confirmarPrazo(x,p,v){
  if(!p){try{const r=await api('/api/escritorio/providencias/ler?id='+encodeURIComponent(x.ids[0]));p=r.item;v=r.providencia}catch(err){avisar(err?.message||'Não consegui abrir a publicação.');return}}
  const data=p.prazo_proposto||(v?.data&&['prazo','recurso'].includes(v.data_tipo)?v.data:null);
  window.lexDiarioFolhaPrazo?.({...p,processo:p.processo||x.cliente,prazo_proposto:data,dias_prazo:p.dias_prazo||v?.dias||null},async(i,iso)=>{
    if(!x.processo_id&&x.cnj){const c=await api('/api/escritorio/carteira/diario',{cnjs:[x.cnj]});x.processo_id=c.processo_id||'novo'}
    await api('/api/escritorio/prazos/cunhar',{djen_id:i.djen_id,due_at:iso,regime:i.regime||'manual',suggestion_source_hash:i.sugestao_hash||null,observacao:'Confirmado em O que fazer'});
    if(x.ids.length>1)x.ids=x.ids.filter(y=>y!==i.djen_id);else tirar(new Set([x.k]));
    desenhar();avisar('Prazo confirmado: '+br(iso)+'. Está em Prazos.');
    // A folha fecha já; a carteira se atualiza por trás.
    if(typeof verificarESincronizar==='function')Promise.resolve(verificarESincronizar()).catch(()=>{});
  });
}
// ---- Telas ----
const topoHtml=()=>'<p class="lex-fz-regra">Leitura automática do Diário, por regra, sem IA. Confira no texto antes de decidir.</p>';
window.lexFazerHtml=()=>'<div id="lex-fz-topo"></div><div class="lex-fz-grupos" id="lex-fz-grupos" role="tablist" aria-label="O que fazer"></div>'
  +'<div class="lex-search lex-busca-fixa"><span>'+(typeof lexIcone==='function'?lexIcone('buscar',18):'')+'</span><input id="lex-fz-q" type="search" autocomplete="off" value="'+esc(busca)+'" placeholder="Cliente ou número" aria-label="Cliente ou número"></div>'
  +'<div class="lex-fz-dica" id="lex-fz-dica"></div><div id="lex-fz-lista"><p class="lex-vazio">Lendo as publicações…</p></div>'+topoHtml();
async function ler(forcar){if(!D||forcar)D=await api('/api/escritorio/providencias');return D}
window.lexFazerDados=forcar=>ler(forcar);
window.lexFazerAbrir=async function(manter){
  if(!manter){limite=PASSO;escolhendo=false;marcados.clear();filtro=''}
  await ler(true);if(!$('#lex-fz-lista'))return D;
  if(!manter&&!busca&&!D.grupos[grupo]?.length)grupo=Object.keys(NOMES).find(g=>D.grupos[g]?.length)||'tempo';
  desenhar();return D;
};
window.lexFazerGrupo=g=>{if(NOMES[g])grupo=g};
document.addEventListener('input',e=>{
  if(e.target?.id==='lex-fz-q'){busca=e.target.value;limite=PASSO;desenhar()}
  if(e.target?.id==='lex-cl-q'){clBusca=e.target.value;clLimite=PASSO;clDesenhar()}
});
const fazer=(a,x)=>({dia:()=>folhaDia(x),ler:()=>folhaResumo(x),avisar:()=>folhaAviso(x),tribunal:()=>window.open(x.link,'_blank','noopener'),feito:()=>marcar([x],x.grupo==='ciencia'||x.grupo==='tribunal'?'sem_prazo':'tratada_fora'),prazo:()=>confirmarPrazo(x)})[a]?.();
document.addEventListener('click',e=>{
  const g=e.target.closest?.('[data-grupo]');
  if(g&&$('#lex-fz-lista')){grupo=g.dataset.grupo;busca='';const q=$('#lex-fz-q');if(q)q.value='';limite=PASSO;escolhendo=false;marcados.clear();desenhar();return}
  const lote=e.target.closest?.('[data-lote]');
  if(lote&&D){
    if(lote.dataset.lote==='todas')return marcar(lista(),'sem_prazo');
    if(lote.dataset.lote==='escolher'){escolhendo=!escolhendo;marcados.clear();desenhar();return}
    if(lote.dataset.lote==='marcar'){const xs=[...marcados].map(achar).filter(Boolean);if(xs.length)marcar(xs,'tratada_fora');return}
  }
  const b=e.target.closest?.('[data-fz]');if(!b||!D)return;
  if(b.dataset.fz==='mais'){limite+=PASSO;desenhar();return}
  const x=achar(b.closest('[data-k]')?.dataset.k);if(!x)return;
  if(b.dataset.fz==='marcar'){b.checked?marcados.add(x.k):marcados.delete(x.k);barra();return}
  if(!escolhendo||b.dataset.fz!=='ler')fazer(b.dataset.fz,x);
});
// ---- Clientes ----
let clBusca='',clLimite=PASSO;
window.lexClientesHtml=()=>'<div id="lex-cl-topo"></div><div class="lex-search lex-busca-fixa"><span>'+(typeof lexIcone==='function'?lexIcone('buscar',18):'')+'</span><input id="lex-cl-q" type="search" autocomplete="off" value="'+esc(clBusca)+'" placeholder="Nome, número ou OAB" aria-label="Nome, número do processo ou OAB"></div><div id="lex-cl-lista"><p class="lex-vazio">Juntando os processos de cada pessoa…</p></div>'+topoHtml();
window.lexClientesAbrir=async()=>{clLimite=PASSO;await ler(true);clDesenhar();return D};
// A busca olha tudo o que está à vista: nome do cliente e do caso, partes, nome da ficha, tribunal, vara e
// número, com ou sem pontuação e acento. O número da nossa OAB traz a carteira inteira.
const so09=v=>String(v||'').replace(/\D/g,''),letras=v=>simples(v).replace(/z/g,'s').replace(/y/g,'i').replace(/ph/g,'f').replace(/([a-z])\1+/g,'$1').replace(/[^a-z0-9]+/g,' ').trim(); // Neuzani e Neusani, Sousa e Souza, Matheus e Mateus: o ouvido não distingue

const palheiro=c=>c._t||(Object.defineProperty(c,'_t',{value:' '+letras([c.nome,c.busca,...c.processos.flatMap(p=>[p.nome,p.papel,p.tribunal,p.vara,p.classe])].join(' '))}),Object.defineProperty(c,'_n',{value:c.processos.map(p=>so09(p.cnj||p.numero))}),c._t);
const buscaOab=()=>{const d=so09(clBusca);return d.length>=4&&/^\s*(oab)?[\s/:nº.]*([a-z]{2})?[\s/]*[\d.]+[\s/-]*([a-z]{2})?\s*$/i.test(clBusca)?(D?.leitura?.oabs||[]).find(o=>Number(so09(o.oab))===Number(d))||null:null};
const clAchados=()=>{
  const l=D?.clientes||[],q=letras(clBusca);if(!q||buscaOab())return l;
  const d=so09(clBusca),soNumero=!/[a-z]/.test(q.replace(/\bx+\b/g,''));
  if(soNumero)return d.length<3?l:l.filter(c=>{palheiro(c);return c._n.some(x=>x.includes(d))});
  return l.filter(c=>{const t=palheiro(c);return q.split(' ').every(w=>t.includes(' '+w)||(w.length>3&&t.includes(w))||(/^\d{3,}$/.test(w)&&c._n.some(x=>x.includes(w))))});
};
// Uma linha por processo: o que é, o número inteiro e a última publicação. Número pela metade diz que falta.
const RUIM={incompleto:'Número incompleto',invalido:'Número não confere',falta:'Sem número',antigo:'Falta o número único'};
function linhaProc(p,i){
  const nome=[p.nome,p.papel].filter(Boolean).join(' · '),lado=p.data?esc(br(p.data))+(p.passou?' <span class="lex-vencido">passou</span>':''):p.ultima?'saiu '+esc(br(p.ultima)):'';
  const estado=RUIM[p.estado]||(p.confirmar?'A confirmar':'');
  return'<div class="lex-linha lex-cl-proc"><div class="cima"><b>'+esc(nome||p.titulo)+'</b><span class="lado">'+lado+'</span></div><span class="lex-cl-num">'+esc(p.numero||'Número a completar')+(estado&&p.numero?' <i>'+esc(estado.toLowerCase())+'</i>':'')+'</span><small>'+esc([nome?p.titulo:null,p.tribunal,p.vara&&p.vara!==p.tribunal?p.vara:null].filter(Boolean).join(' · '))+'</small><div class="lex-diario-acoes">'
    +(p.cnj&&(p.grupo||p.ultima)?'<button type="button" data-fc="ir" data-i="'+i+'">Ver o resumo</button>':'')+(p.processo_id?'<button type="button" class="ghost" data-fc="ficha" data-i="'+i+'">'+(RUIM[p.estado]?'Completar na ficha':'Abrir a ficha')+'</button>':'')+'</div></div>';
}
function abrirProc(c,p,acao){
  if(acao==='ficha')return window.lexOpenProc?.(p.processo_id);
  const x=Object.values(D.grupos).flat().find(y=>y.cnj===p.cnj&&y.grupo===p.grupo);folhaResumo(x||{cnj:p.cnj,numero:p.numero,cliente:c.nome,telefone:c.telefone});
}
function clDesenhar(){
  const box=$('#lex-cl-lista');if(!box||!D)return;const t=D.totais,l=clAchados();
  $('#lex-cl-topo').innerHTML=(clBusca?'':nomeAviso())+'<p class="lex-fz-conta"><b>'+n(t.clientes,'cliente','clientes')+'</b>'+(t.casos?' e '+n(t.casos,'caso do escritório','casos do escritório'):'')+', '+n(t.processos,'processo','processos')+'.'+(clBusca&&buscaOab()?' Todos os do Diário vêm da OAB '+esc(buscaOab().oab)+'.':'')+'</p>'+antigoHtml()
    +(t.sem_ficha?'<div class="lex-pub-estado falta"><span>'+n(t.sem_ficha,'processo do Diário ainda não tem ficha','processos do Diário ainda não têm ficha')+'. Com a ficha, prazo, documento e conversa ficam guardados no processo.</span><button type="button" class="lex-btn principal" data-cl="criar">Criar as fichas</button></div>'
     :D.criacao?'<div class="lex-pub-estado"><span>'+n(D.criacao.total,'ficha criada','fichas criadas')+' a partir do Diário em '+esc(br(String(D.criacao.em).slice(0,10)))+'.</span><button type="button" class="lex-btn" data-cl="desfazer">Desfazer</button></div>':'');
  const aberto=letras(clBusca)&&l.length<=3; // achou o caso: mostra os processos dele ali mesmo
  box.innerHTML=l.slice(0,clLimite).map(c=>{const p=c.processos.find(y=>y.grupo)||c.processos[0],ab=c.processos.reduce((s,y)=>s+y.abertos,0);
    return'<button type="button" class="lex-linha" data-cl-k="'+esc(c.chave)+'"><div class="cima"><b>'+esc(c.nome)+'</b><span class="lado">'+n(c.processos.length,'processo','processos')+'</span></div><small>'+esc((p.data?br(p.data)+': ':'')+p.titulo)+(ab>1?' e mais '+(ab-1):'')+'</small>'+(c.falta.length?'<small class="lex-cl-falta">Falta: '+esc(c.falta.join(', '))+'</small>':'')+'</button>'+(aberto?'<div class="lex-cl-dentro" data-cl-de="'+esc(c.chave)+'">'+c.processos.slice(0,30).map(linhaProc).join('')+'</div>':'')}).join('')||'<p class="lex-vazio">Não achei esse nome ou número entre os '+t.processos+' processos do LEX. Processo que não saiu no Diário só aparece depois de cadastrado.</p>';
  if(l.length>clLimite){box.insertAdjacentHTML('beforeend','<div class="lex-mais-lista"><button type="button" data-cl="mais">Mostrar mais</button><span>'+clLimite+' de '+l.length+'</span></div>');
    if(typeof IntersectionObserver==='function'){vigia?.disconnect?.();vigia=new IntersectionObserver(es=>{if(es.some(e=>e.isIntersecting)){vigia.disconnect();clLimite+=PASSO;clDesenhar()}},{rootMargin:'500px 0px'});vigia.observe(box.lastElementChild)}}
}
function fichaCliente(c){
  const s=window.lexSheet(c.nome);
  s.body.innerHTML=(c.homonimo?'<p class="lex-diario-alerta">O mesmo nome aparece em mais de um tribunal. O Diário não traz CPF: confira se é a mesma pessoa.</p>':'')
    +(c.segredo?'<p class="lex-diario-alerta">Processo em segredo de justiça: o Diário não mostra o nome do cliente. Diga de quem é, e o LEX passa a achar pelo nome.</p><label class="lex-diario-campo">Nome do cliente<input type="text" autocomplete="off" data-fc="nome" placeholder="Nome e sobrenome"></label><div class="lex-diario-acoes"><button type="button" data-fc="nomear">Guardar o nome</button></div>':c.proprio?'':'<label class="lex-diario-campo">WhatsApp<input type="tel" inputmode="tel" data-fc="fone" value="'+esc(foneBonito(c.telefone))+'" placeholder="(38) 90000-0000"></label><div class="lex-diario-acoes"><button type="button" class="ghost" data-fc="salvar">Guardar telefone</button></div>')
    +(c.falta.length?'<p class="lex-sheet-lead">Falta na ficha: '+esc(c.falta.join(', '))+'.</p>':'')
    +c.processos.map(linhaProc).join('')+'<p class="lex-sheet-msg" role="status"></p>';
  s.body.addEventListener('click',async e=>{
    const b=e.target.closest('[data-fc]');if(!b||b.tagName!=='BUTTON')return;const p=c.processos[Number(b.dataset.i)],msg=s.body.querySelector('.lex-sheet-msg');
    if(b.dataset.fc==='ir'||b.dataset.fc==='ficha'){s.close();return abrirProc(c,p,b.dataset.fc)}
    if(b.dataset.fc==='nomear'){b.disabled=true;msg.textContent='Guardando.';try{const r=await lexApi('/api/escritorio/carteira/diario',{method:'POST',body:JSON.stringify({acao:'nome',cnj:c.processos[0].cnj,nome:s.body.querySelector('[data-fc="nome"]').value})});s.close();await window.lexClientesAbrir();avisar('Nome guardado: '+r.cliente+'.')}catch(err){b.disabled=false;msg.textContent=(err?.message||'Não consegui guardar')+'.'}return}
    if(b.dataset.fc==='salvar'){const d=s.body.querySelector('[data-fc="fone"]').value.replace(/\D/g,'').replace(/^55(?=\d{10,11}$)/,'');if(!/^\d{10,11}$/.test(d)){msg.textContent='Digite com o DDD.';return}
      try{await api('/api/contatos',{nome:c.nome,telefone:d});c.telefone=d;c.falta=c.falta.filter(f=>f!=='telefone');for(const y of Object.values(D.grupos).flat())if(y.cliente_chave===c.chave)y.telefone=d;msg.textContent='Guardado.';clDesenhar()}catch(err){msg.textContent=(err?.message||'Não consegui guardar')+'.'}}
  });
}
// ---- Achados pelo nome do advogado: o LEX não sabe se é ele ou alguém com o mesmo nome. A pessoa diz. ----
function nomeAviso(){
  const c=D?.confirmar;if(!c)return'';if(c.erro)return'<div class="lex-pub-estado falta"><span>'+esc(c.erro)+'</span></div>';
  return c.total?'<div class="lex-pub-estado falta"><span>'+n(c.total,'processo saiu','processos saíram')+' com o nome do advogado e o LEX não conhece. '+(c.total===1?'É nosso?':'São nossos?')+'</span><button type="button" class="lex-btn" data-nomes="abrir">Conferir</button></div>':'';
}
function folhaNomes(){
  const s=window.lexSheet('São nossos?');s.el.classList.add('larga');let limite=PASSO;
  const mostrar=()=>{
    const l=D?.confirmar?.itens||[];if(!l.length){s.body.innerHTML='<p class="lex-vazio">Tudo conferido.</p>';return}
    // Junta pela inscrição que o Diário mostrou: confirmada uma, dá para confirmar as outras dela de uma vez.
    const por=new Map();for(const x of l){const k=[x.advogado||'Sem nome',x.inscricao?'OAB '+x.inscricao:'sem OAB'].join(', '),v=por.get(k)||[];v.push(x);por.set(k,v)}
    let q=0,html='<p class="lex-sheet-lead">O Diário mostrou o nome do advogado nestes processos. Pode ser outra inscrição dele ou alguém com o mesmo nome. O que for nosso ganha ficha.</p>';
    for(const [k,v] of por){
      if(q>=limite)break;
      html+='<h2 class="lex-fz-dia">'+esc(k)+'<em>'+v.length+'</em></h2>'+(v.length>1?'<div class="lex-diario-acoes"><button type="button" class="ghost" data-nm="nosso" data-c="'+esc(v.map(x=>x.cnj).join(','))+'">Os '+v.length+' são nossos</button><button type="button" class="ghost" data-nm="nao" data-c="'+esc(v.map(x=>x.cnj).join(','))+'">Nenhum é nosso</button></div>':'');
      for(const x of v){if(q++>=limite)break;
        html+='<div class="lex-linha lex-cl-proc"><div class="cima"><b>'+esc(x.partes||'Partes não informadas')+'</b><span class="lado">'+(x.data?esc(br(x.data)):'saiu '+esc(br(x.ultima)))+'</span></div><span class="lex-cl-num">'+esc(x.numero)+'</span><small>'+esc([x.data?x.titulo:null,x.tribunal,x.vara,x.classe].filter(Boolean).join(' · '))+'</small>'
          +'<div class="lex-diario-acoes"><button type="button" data-nm="nosso" data-c="'+esc(x.cnj)+'">É nosso</button><button type="button" class="ghost" data-nm="nao" data-c="'+esc(x.cnj)+'">Não é nosso</button><button type="button" class="ghost" data-nm="ler" data-id="'+esc(x.id)+'">Ler a publicação</button></div></div>'}
    }
    s.body.innerHTML=html+(l.length>limite?'<div class="lex-mais-lista"><button type="button" data-nm="mais">Mostrar mais</button><span>'+limite+' de '+l.length+'</span></div>':'')+'<p class="lex-sheet-msg" role="status" aria-live="polite"></p>';
  };
  mostrar();
  s.body.addEventListener('click',async e=>{
    const b=e.target.closest('[data-nm]');if(!b)return;const a=b.dataset.nm,msg=s.body.querySelector('.lex-sheet-msg');
    if(a==='mais'){limite+=PASSO;return mostrar()}
    if(a==='ler'){s.close();return folhaLer({ids:[b.dataset.id],soLer:true})}
    const cnjs=b.dataset.c.split(','),enviar=(l,decisao)=>api('/api/escritorio/carteira/diario',{acao:'confirmar_nome',cnjs:l,decisao});
    s.body.querySelectorAll('button').forEach(x=>x.disabled=true);msg.textContent=a==='nosso'?'Criando '+n(cnjs.length,'ficha','fichas')+'.':'Guardando.';
    try{
      let criados=0;for(let i=0;i<cnjs.length;i+=200)criados+=Number((await enviar(cnjs.slice(i,i+200),a)).criados||0);
      await ler(true);if($('#lex-fz-lista'))desenhar();if($('#lex-cl-lista'))clDesenhar();mostrar();
      avisar(a==='nosso'?n(criados,'ficha criada','fichas criadas')+'.':n(cnjs.length,'processo saiu da lista','processos saíram da lista')+'.',a==='nao'?async()=>{for(let i=0;i<cnjs.length;i+=200)await enviar(cnjs.slice(i,i+200),'voltar');await ler(true);if($('#lex-fz-lista'))desenhar();if($('#lex-cl-lista'))clDesenhar();mostrar()}:null,s.el);
      if(a==='nosso'&&typeof verificarESincronizar==='function')Promise.resolve(verificarESincronizar()).catch(()=>{});
    }catch(err){mostrar();const m=s.body.querySelector('.lex-sheet-msg');if(m){m.className='lex-sheet-msg lex-sheet-err';m.textContent=(err?.message||'O servidor não confirmou')+'. Nada mudou.'}}
  });
}
document.addEventListener('click',e=>{if(e.target.closest?.('[data-nomes="abrir"]')&&D)folhaNomes()});
function folhaCriar(){
  const t=D.totais,s=window.lexSheet('Criar as fichas');
  s.body.innerHTML='<p class="lex-sheet-lead">O LEX cria '+n(t.sem_ficha,'ficha','fichas')+' com número, cliente, vara e publicações do Diário. '+(t.cadastrados?n(t.cadastrados,'processo já cadastrado fica como está','processos já cadastrados ficam como estão')+' e nenhum é repetido. ':'')+'Telefone e CPF ficam marcados como faltando.</p><p class="lex-sheet-lead">Dá para desfazer: sai só a ficha em que ninguém mexeu.</p><p class="lex-sheet-msg" role="status"></p><button type="button" class="lex-sheet-main">Criar '+n(t.sem_ficha,'ficha','fichas')+'</button>';
  const b=s.body.querySelector('.lex-sheet-main'),msg=s.body.querySelector('.lex-sheet-msg');
  b.addEventListener('click',async()=>{b.disabled=true;msg.textContent='Criando. Pode levar um minuto.';try{const r=await lexApi('/api/escritorio/carteira/diario',{method:'POST',body:JSON.stringify({acao:'criar'}),timeoutMs:180000});s.close();await window.lexClientesAbrir();avisar(n(r.criados,'ficha criada','fichas criadas')+'.');try{if(typeof verificarESincronizar==='function')await verificarESincronizar()}catch{}}catch(err){b.disabled=false;msg.textContent=(err?.message||'O servidor não confirmou')+'. Confira a lista antes de tentar de novo.'}});
}
// Meses anteriores do Diário: enquanto lê, diz até onde chegou.
function antigoHtml(){
  const a=D?.antigo;
  // A carteira nunca pode parecer completa sem ser: diz desde quando o Diário foi lido.
  if(!a)return D?.desde?'<p class="lex-fz-conta">Processos achados no Diário desde '+esc(brAno(D.desde))+'. O que não saiu de lá para cá, ou corre em sigilo, só aparece se for cadastrado.</p>':'';
  if(['pedido','em_andamento','lido'].includes(a.status))return'<div class="lex-pub-estado"><span>Lendo os meses anteriores do Diário'+(a.lido_desde?': já chegou a '+esc(brAno(a.lido_desde)):'')+'. Os processos entram aqui quando terminar.</span></div>';
  if(a.status!=='feito')return'';
  return'<div class="lex-pub-estado'+(a.nao_lidas?' falta':'')+'"><span>O Diário foi lido desde '+esc(brAno(a.lido_desde))+(a.nao_lidas?', menos '+n(a.nao_lidas,'semana que ele não entregou','semanas que ele não entregou'):'')+'. Processo sem publicação nesse período, ou em sigilo, só aparece se for cadastrado.</span></div>';
}
const brAno=d=>String(d||'').slice(8,10)+'/'+String(d||'').slice(5,7)+'/'+String(d||'').slice(0,4);
document.addEventListener('click',async e=>{
  const dentro=e.target.closest?.('[data-cl-de] [data-fc]');if(dentro&&D){const x=D.clientes.find(y=>y.chave===dentro.closest('[data-cl-de]').dataset.clDe);if(x)abrirProc(x,x.processos[Number(dentro.dataset.i)],dentro.dataset.fc);return}
  const c=e.target.closest?.('[data-cl-k]');if(c&&D){const x=D.clientes.find(y=>y.chave===c.dataset.clK);if(x)fichaCliente(x);return}
  const b=e.target.closest?.('[data-cl]');if(!b||!D)return;
  if(b.dataset.cl==='mais'){clLimite+=PASSO;clDesenhar()}
  if(b.dataset.cl==='criar')folhaCriar();
  if(b.dataset.cl==='desfazer'){b.disabled=true;try{const r=await lexApi('/api/escritorio/carteira/diario',{method:'POST',body:JSON.stringify({acao:'desfazer'}),timeoutMs:180000});await window.lexClientesAbrir();avisar(n(r.removidos,'ficha retirada','fichas retiradas')+(r.mantidos?'. '+n(r.mantidos,'ficou, porque já tinha trabalho','ficaram, porque já tinham trabalho'):'')+'.')}catch(err){b.disabled=false;avisar(err?.message||'Não consegui desfazer.')}}
});
})();
