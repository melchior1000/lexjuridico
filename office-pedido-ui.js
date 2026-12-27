// Pedido com documentos: um lugar só para juntar vários arquivos, dizer o que quer, mandar e acompanhar.
// Com ou sem processo. O que é regra (o que falta, as contas, a fila) vem do servidor (lib/pedidos.js).
(function(){
'use strict';
const esc=v=>(globalThis.lexFixText||String)(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const $=(s,r=document)=>r.querySelector(s),ico=(n,t)=>typeof lexIcone==='function'?lexIcone(n,t):'';
const plano=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const quando=v=>{const d=new Date(v||NaN);return Number.isNaN(d.getTime())?'':d.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).replace(',',' às')};
const MAX=18*1024*1024,ACEITA='.pdf,.docx,.txt,.xlsx,.csv,.png,.jpg,.jpeg,.webp,application/pdf,image/*';
const TIPOS=[['pericia_bancaria','Perícia bancária','Contratos, extratos e planilhas do banco'],['pericia','Outra perícia','Cálculos, laudos e outras provas técnicas'],['tributaria','Tributário','Parcelamentos, dívida ativa e autos de infração'],['peca','Petição ou recurso','Decisão ou peça a responder, e as provas'],['analise','Análise jurídica','O que os documentos provam, riscos e caminho'],['revisao','Conferir peça nossa','Erros e faltas antes do protocolo']];
const IDEIAS={
  pericia_bancaria:['Confira se os juros e as parcelas cobrados são os do contrato','Faça o laudo com memorial de cálculo','Diga o que dá para contestar neste contrato'],
  tributaria:['Diga se este parcelamento foi calculado certo e o que dá para contestar','Veja se há débito prescrito ou cobrado duas vezes','Explique por que o parcelamento foi rescindido e o que fazer'],
  pericia:['Responda aos quesitos juntados','Confira as contas deste laudo e aponte os erros','Refaça o cálculo com memorial'],
  peca:['Prepare a contestação','Prepare o recurso contra esta decisão','Prepare a petição inicial com estas provas'],
  analise:['Diga o que cada documento prova','Aponte os riscos e o melhor caminho','Diga o que falta para entrar com a ação'],
  revisao:['Aponte fato sem prova e pedido que falta','Confira as citações e os artigos'],
  outro:['Resuma estes documentos e diga o que eles provam','Compare os documentos e aponte o que não bate','Prepare uma petição com base nestes documentos']
};
const STATUS={rascunho:['Ainda não mandado','espera'],na_fila:['Na fila','anda'],executando:['O LEX está fazendo','anda'],aguardando_ia:['Esperando a IA','espera'],aguardando_dados:['Falta informação sua','voce'],aguardando_documento_nitido:['Falta documento legível','voce'],aguardando_configuracao:['A IA não está ligada','espera'],aguardando_revisao:['Pronto para você conferir','pronto'],concluida:['Concluído','pronto'],falhou:['Parou por um erro','voce']};
const CAPAS=[['azul','Capa azul','Laudo e parecer'],['verde','Capa verde','Filetes dourados'],['sem','Sem capa','Petição e recurso']];
const POSTA='/api/escritorio/pedidos';
const mandar=(acao,corpo={},ms=45000)=>lexApi(POSTA,{method:'POST',timeoutMs:ms,body:JSON.stringify({acao,...corpo})});
let R=null,F=[],relogio=null,guardar=null,salvando=null,aberto=null,subindo=false,vez=0;
// R: rascunho na tela {id,tipo (null = os documentos dizem),escolhido,instrucao,cliente,processo_id,processo_nome,dados}. F: arquivos ainda subindo ou que não entraram.
const novo=(tipo,o={})=>({id:null,tipo:TIPOS.some(t=>t[0]===tipo)?tipo:null,escolhido:TIPOS.some(t=>t[0]===tipo),instrucao:'',cliente:'',processo_id:null,processo_nome:null,capa:null,dados:null,...o});

function tela(titulo,corpo,rota,cabeca=''){
  const host=document.getElementById('content');if(!host)return null;document.body.classList.add('lex-commercial');clearTimeout(relogio);
  host.innerHTML='<main class="lex-screen lex-pedido">'+(typeof lexTopo==='function'?lexTopo({voltar:'lexBack()'}):'')+'<div class="lex-page-head"><div><h1>'+esc(titulo)+'</h1>'+cabeca+'</div></div>'+corpo+(typeof lexDock==='function'?lexDock('mais'):'')+'</main>';
  const t=document.getElementById('page-title');if(t)t.textContent=titulo;
  document.querySelectorAll('#sidebar .nav-btn').forEach(b=>{const on=b.dataset.route===rota;b.classList.toggle('active',on);if(on)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
  return host.firstElementChild;
}
const casa=()=>{try{return typeof window.podeConfig==='function'?!!window.podeConfig():false}catch{return false}};
const falhou=(e,de)=>'<div class="lex-pub-estado falta"><span>Não consegui ler agora: '+esc(e?.message||'servidor indisponível')+'. O que já foi guardado continua no servidor.</span><button type="button" class="lex-btn" data-pd="'+de+'">Tentar de novo</button></div>';

// ---------- Documentos ----------
const tamanho=n=>n>=1048576?(n/1048576).toLocaleString('pt-BR',{maximumFractionDigits:1})+' MB':Math.max(1,Math.round(n/1024))+' KB';
function docHtml(d,{tirar=true}={}){
  const lido=d.lido?[d.rotulo?d.rotulo[0].toUpperCase()+d.rotulo.slice(1):'Lido',d.paginas?d.paginas+(d.paginas===1?' página':' páginas'):'',d.cortado?'muito longo: o final não entrou':''].filter(Boolean).join(' · '):d.espera_ia?'É imagem. O LEX lê quando a IA estiver ligada':d.motivo||'Não consegui ler';
  return'<li class="'+(d.lido?'ok':'espera')+'"><span><b>'+esc(d.nome)+'</b><small>'+esc(lido)+'</small>'+(d.lido&&d.imagem&&!d.conferido?'<button type="button" class="lex-btn" data-pd="conferi" data-sha="'+esc(d.sha)+'">Os números conferem com o original</button>':'')+'</span>'+(tirar?'<button type="button" class="tirar" data-pd="tirar" data-sha="'+esc(d.sha)+'" aria-label="Tirar '+esc(d.nome)+'">'+ico('fechar',18)+'</button>':'')+'</li>';
}
const filaHtml=()=>F.map((f,i)=>'<li class="'+(f.erro?'erro':'lendo')+'"><span><b>'+esc(f.nome)+'</b><small>'+(f.erro?esc(f.erro):f.agora?'Lendo…':'Na vez')+'</small></span>'+(f.erro?'<button type="button" class="tirar" data-pd="soltar" data-i="'+i+'" aria-label="Fechar aviso de '+esc(f.nome)+'">'+ico('fechar',18)+'</button>':'')+'</li>').join('');
function faltaHtml(l,{mexer=true}={}){
  if(!l?.lista?.length)return'';
  return'<h3>O que este trabalho pede</h3><ul class="lex-pd-lista">'+l.lista.map(d=>'<li class="'+(d.tem?'ok':d.dispensado?'fora':d.essencial?'falta':'bom')+'"><span><b>'+esc(d.nome)+'</b><small>'+(d.tem?'Recebido':d.dispensado?'Você disse que não tem. Sigo sem ele':(d.essencial?'Preciso dele para ':'Ajuda a ')+esc(d.para))+'</small></span>'
    +(d.tem||!mexer?'':'<button type="button" class="lex-btn" data-pd="'+(d.dispensado?'tenho':'nao-tenho')+'" data-doc="'+esc(d.id)+'">'+(d.dispensado?'Vou juntar':'Não tenho')+'</button>')+'</li>').join('')+'</ul>';
}
const LEVAR='<div class="lex-st-atalhos"><button type="button" class="lex-btn" data-pd="levantamento">Baixar este levantamento em Word</button></div>';
function levantamentoHtml(l){
  if(!l?.documentos?.some(d=>d.achados.length||d.contas.length||d.avisos.length))return'';
  return'<div class="lex-pd-lev">'+l.documentos.filter(d=>d.achados.length||d.contas.length||d.avisos.length).map(d=>'<article><h3>'+esc(d.nome)+'</h3>'
    +d.contas.map(c=>'<div class="conta'+(c.atencao?' atencao':'')+'"><b>'+esc(c.titulo)+'</b><p>'+esc(c.resultado)+'</p><details><summary>Memorial de cálculo</summary><dl><dt>Fontes</dt>'+c.memorial.fontes.map(f=>'<dd>'+esc(f)+'</dd>').join('')+'<dt>Critérios</dt><dd>'+esc(c.memorial.criterios)+'</dd><dt>Metodologia</dt><dd>'+esc(c.memorial.metodologia)+'</dd><dt>Prova de consistência</dt><dd>'+esc(c.memorial.consistencia)+'</dd></dl></details></div>').join('')
    +d.avisos.map(a=>'<p class="aviso">'+esc(a)+'</p>').join('')
    +(d.achados.length?'<details'+(d.contas.length?'':' open')+'><summary>O que está escrito no documento</summary><dl class="achados">'+d.achados.map(a=>'<dt>'+esc(a.rotulo)+'</dt><dd>'+esc(a.valor)+(a.trecho?'<small>'+esc(a.trecho)+'</small>':'')+'</dd>').join('')+'</dl></details>':'')
    +(d.imagem?'<p class="aviso">Lido de imagem: confira os números com o original.</p>':'')+'</article>').join('')+'</div>';
}
function paraBase64(blob){return new Promise((ok,nao)=>{const r=new FileReader();r.onerror=()=>nao(new Error('Não consegui abrir o arquivo neste aparelho.'));r.onload=()=>{const v=String(r.result||''),i=v.indexOf(',');ok(i>=0?v.slice(i+1):v)};r.readAsDataURL(blob)})}
// Foto do celular vai menor, sem perder a leitura: 2.200 pontos no lado maior.
async function menor(file){
  if(!/^image\/(jpe?g|png|webp|heic|heif)$/i.test(file.type)||file.size<900000||typeof createImageBitmap!=='function')return file;
  try{const b=await createImageBitmap(file),k=Math.min(1,2200/Math.max(b.width,b.height)),c=document.createElement('canvas');c.width=Math.round(b.width*k);c.height=Math.round(b.height*k);c.getContext('2d').drawImage(b,0,0,c.width,c.height);
    const s=await new Promise(r=>c.toBlob(r,'image/jpeg',.86));return s&&s.size<file.size?new File([s],file.name.replace(/\.\w+$/,'')+'.jpg',{type:'image/jpeg'}):file}catch{return file}
}
async function receber(arquivos){
  const l=[...arquivos||[]];if(!l.length||!R)return;
  F=F.filter(f=>!f.erro);for(const file of l)F.push({file,nome:file.name||'documento',...(file.size>MAX?{erro:'Passa de 18 MB. Divida em partes.'}:file.size<=0?{erro:'O arquivo está vazio.'}:{})});
  pintarDocs();if(subindo)return;subindo=true;const dono=R;
  try{
    for(let f;f=F.find(x=>!x.erro);){
      f.agora=true;if(R===dono)pintarDocs();
      try{
        const id=await garantir(dono),bom=await menor(f.file),r=await mandar('anexar',{id,nome:bom.name||f.nome,mimeType:bom.type||'application/octet-stream',base64:await paraBase64(bom)},180000);
        dono.dados=r;F=F.filter(x=>x!==f);if(r.repetido)window.toast?.(r.repetido+' já estava no pedido.','ok');
      }catch(e){f.erro=e?.message||'Não entrou. Tente de novo.';f.agora=false}
      if(R===dono)pintarDocs();
    }
  }finally{subindo=false}
}
// O rascunho nasce no servidor no primeiro documento ou no envio, uma vez só.
function garantir(d){return d.id?Promise.resolve(d.id):d.criando||=mandar('criar',corpo(d)).then(r=>{d.id=r.pedido.id;d.dados=r;return d.id}).finally(()=>{d.criando=null})}
const corpo=d=>({...(d.escolhido?{tipo:d.tipo}:{}),instrucao:d.instrucao,cliente:d.processo_id?'':d.cliente,processo_id:d.processo_id||null,capa:d.capa||null});
const tituloEscrito=()=>{const n=$('#lex-pd-titulo')?.value.trim();return n===undefined||n===aberto.pedido.capa.titulo?null:{capa_titulo:n}};
const capaDoRascunho=()=>R.capa||(['pericia_bancaria','pericia','tributaria'].includes(R.tipo)?'azul':'sem');
const capasHtml=cor=>'<div class="lex-pd-capas" role="radiogroup" aria-label="Capa do documento">'+CAPAS.map(([k,n,d])=>'<button type="button" role="radio" aria-checked="'+(k===cor)+'" data-pd="capa" data-c="'+k+'"><i class="'+k+'" aria-hidden="true"></i><span><b>'+n+'</b><small>'+d+'</small></span></button>').join('')+'</div>';
function agendar(){clearTimeout(guardar);const d=R;guardar=setTimeout(()=>{if(d?.id)salvando=mandar('salvar',{id:d.id,...corpo(d)}).then(r=>{d.dados=r}).catch(()=>{})},900)}

function pintarDocs(){
  if(aberto){pintarAbertos();return}
  const c=$('[data-pd-docs]');if(!c||!R)return;const p=R.dados?.pedido,l=R.dados?.levantamento;
  c.innerHTML=(p?.docs?.length||F.length?'<ul class="lex-pd-docs">'+(p?.docs||[]).map(d=>docHtml(d)).join('')+filaHtml()+'</ul>':'');
  const b=$('[data-pd="juntar"]'),n=p?.docs?.length||0;if(b)b.textContent=n||F.length?'Anexar mais documentos':'Anexar documentos';
  const tem=$('[data-pd="mandar"]');if(tem)tem.disabled=!n&&!F.some(f=>!f.erro);
  // Ninguém escolheu o setor: vale o que os documentos mostraram, à vista para trocar.
  if(!R.escolhido&&p){const t=p.tipo==='outro'?null:p.tipo;if(t!==R.tipo){R.tipo=t;setor()}}
  const f=$('[data-pd-falta]');if(f)f.innerHTML=p?.docs?.length?faltaHtml(l):'';
  const v=$('[data-pd-lev]');if(v){const h=levantamentoHtml(l);v.innerHTML=h?'<section class="lex-secao"><header><h2>O que já dá para ver</h2></header><p class="lex-sheet-lead">Conta feita pelo programa, com o que está escrito nos documentos. Não depende da IA.</p>'+LEVAR+h+'</section>':''}
  const ia=$('[data-pd-ia]');if(ia)ia.innerHTML=R.dados&&!R.dados.ia?'<div class="lex-pub-estado falta"><span>A IA está parada agora. Pode mandar: o pedido fica guardado e a análise começa sozinha quando ela voltar.</span></div>':'';
}

// ---------- Novo pedido ----------
window.lexPedido=function(tipo,o={}){
  window.lexNavMarca?.('pedido');aberto=null;
  if(tipo||o.instrucao||o.arquivos||o.processo_id||!R||R.mandado||!R.id&&!F.length&&!R.instrucao&&!R.cliente){R=novo(tipo,{});F=[]}
  if(o.instrucao)R.instrucao=o.instrucao;
  if(o.processo_id){const p=processos().find(x=>String(x.id)===String(o.processo_id));if(p){R.processo_id=String(p.id);R.processo_nome=nomeDe(p)}}
  pintarNovo();if(o.arquivos)receber(o.arquivos);return true;
};
const processos=()=>{try{return typeof getProcs==='function'?getProcs()||[]:[]}catch{return[]}};
const nomeDe=p=>p.cliente||p.nome_oficial||p.nome||p.partes||'Processo';
function pintarNovo(){
  const t=tela('Novo pedido','<section class="lex-pd-area" data-pd-area><button type="button" class="lex-btn principal" data-pd="juntar">Anexar documentos</button><p>Fotos, arquivos do celular, PDF, Word ou planilha. Quantos quiser.</p></section><div data-pd-docs aria-live="polite"></div>'
    +'<section class="lex-secao"><header><h2>Para qual setor vai</h2></header><div class="lex-pd-setores" role="radiogroup" aria-label="Setor">'+TIPOS.map(([k,n])=>'<button type="button" role="radio" aria-checked="'+(R.tipo===k)+'" data-pd="tipo" data-t="'+k+'">'+n+'</button>').join('')+'</div><p class="lex-sheet-lead" data-pd-setor role="status"></p><div data-pd-falta></div></section>'
    +'<section class="lex-secao"><header><h2>Quer algo específico?</h2></header><textarea id="lex-pd-texto" rows="3" maxlength="12000" placeholder="Se não escrever, faço o trabalho completo do setor" aria-label="O que o LEX deve fazer">'+esc(R.instrucao)+'</textarea><div class="lex-st-pedir" data-pd-ideias></div></section>'
    +'<section class="lex-secao"><header><h2>De quem é</h2></header><div data-pd-quem></div></section>'
    +'<details class="lex-pd-opcao"><summary>Capa do Word</summary><div data-pd-capas>'+capasHtml(capaDoRascunho())+'</div></details>'
    +'<div data-pd-ia></div><p class="lex-sheet-msg" data-pd-msg role="status"></p><button type="button" class="lex-btn principal lex-pd-mandar" data-pd="mandar" disabled>Terminei de enviar</button><div class="lex-st-atalhos lex-pd-fim"><button type="button" class="lex-btn" data-pd="meus">Meus pedidos</button><button type="button" class="lex-btn" data-pd="descartar">Descartar este</button></div><div data-pd-lev></div>','pedidos','<p>Anexe os documentos e toque em “Terminei de enviar”. O resto o LEX faz.</p>');
  if(!t)return;setor();quem();pintarDocs();
  $('#lex-pd-texto',t).addEventListener('input',e=>{R.instrucao=e.target.value;limparAviso();agendar()});
  const a=$('[data-pd-area]',t);a.addEventListener('dragover',e=>{e.preventDefault();a.classList.add('sobre')});a.addEventListener('dragleave',()=>a.classList.remove('sobre'));a.addEventListener('drop',e=>{e.preventDefault();a.classList.remove('sobre');receber(e.dataTransfer?.files)});
}
function limparAviso(){const m=$('[data-pd-msg]');if(m)m.textContent=''}
function setor(){
  document.querySelectorAll('[data-pd="tipo"]').forEach(x=>x.setAttribute('aria-checked',String(x.dataset.t===R.tipo)));ideias();const cp=$('[data-pd-capas]');if(cp)cp.innerHTML=capasHtml(capaDoRascunho());
  const n=$('[data-pd-setor]'),t=TIPOS.find(x=>x[0]===R.tipo);if(n)n.textContent=R.escolhido?t[2]+'.':t?'Pelos documentos, é '+t[1].toLowerCase()+'. Toque em outro se não for.':'Se não escolher, eu separo pelo que os documentos são.';
}
function ideias(){const c=$('[data-pd-ideias]');if(c)c.innerHTML=(IDEIAS[R.tipo]||IDEIAS.outro).map(x=>'<button type="button" class="lex-btn" data-pd="ideia">'+esc(x)+'</button>').join('')}
function quem(){
  const c=$('[data-pd-quem]');if(!c)return;
  if(R.processo_id){c.innerHTML='<div class="lex-pd-quem"><span><b>'+esc(R.processo_nome||'Processo')+'</b><small>'+esc(processos().find(p=>String(p.id)===R.processo_id)?.numero||'Sem número')+'</small></span><button type="button" class="lex-btn" data-pd="sem-processo">Trocar</button></div>';return}
  c.innerHTML='<input id="lex-pd-quem" type="text" autocomplete="off" maxlength="160" value="'+esc(R.cliente)+'" placeholder="Nome do cliente ou número do processo" aria-label="Nome do cliente ou número do processo"><div data-pd-achados></div>';
  $('#lex-pd-quem',c).addEventListener('input',e=>{R.cliente=e.target.value;agendar();
    const q=plano(R.cliente).trim(),n=q.replace(/\D/g,''),ach=q.length<3?[]:processos().filter(p=>n.length>=5?String(p.numero||'').replace(/\D/g,'').includes(n):q.split(/\s+/).every(w=>plano([p.cliente,p.nome,p.nome_oficial,p.partes].join(' ')).includes(w))).slice(0,5);
    $('[data-pd-achados]',c).innerHTML=ach.map(p=>'<button type="button" class="lex-linha" data-pd="processo" data-id="'+esc(String(p.id))+'"><div class="cima"><b>'+esc(nomeDe(p))+'</b></div><small>'+esc([p.numero||'Sem número',p.tribunal].filter(Boolean).join(' · '))+'</small></button>').join('')+(q.length>=3?'<p class="lex-sheet-lead">'+(ach.length?'Toque no processo, se for dele. Se não, deixe só o nome.':'Não achei processo com esse nome. Vai só com o nome escrito.')+'</p>':'')});
}
// "Terminei de enviar": espera o que ainda sobe, passa os documentos um por um e só pergunta se algo não fechou.
async function enviar(b){
  const msg=$('[data-pd-msg]'),dono=R,diz=(t,erro)=>{if(msg){msg.className='lex-sheet-msg'+(erro?' lex-sheet-err':'');msg.textContent=t}};
  clearTimeout(guardar);b.disabled=true;
  try{
    if(F.some(f=>!f.erro)){diz('Terminando de receber os documentos…');for(let i=0;i<1200&&F.some(f=>!f.erro);i++)await new Promise(r=>setTimeout(r,250))}
    if(R!==dono||!b.isConnected)return;
    if(!R.dados?.pedido?.docs?.length){b.disabled=false;return diz('Anexe pelo menos um documento.',true)}
    diz('Conferindo os documentos, um por um…');await salvando;await mandar('salvar',{id:R.id,...corpo(R)});R.dados=await mandar('conferir',{id:R.id});if(R!==dono)return;pintarDocs();
    const v=R.dados.varredura,l=R.dados.levantamento;b.disabled=false;diz('');
    if(l.travam.length||v.avisos.length||v.processos.length||F.length||v.documentos.some(d=>d.obs.length))return enviouTodos(b);
    await comecar();
  }catch(e){b.disabled=false;diz(e?.message||'Não consegui mandar agora. O rascunho está guardado.',true)}
}
async function comecar(sem){
  const d=R,r=await mandar('mandar',{id:d.id,...corpo(d),...(sem?{sem_o_que_falta:true}:{})});
  if(r.falta_documento){d.dados=r;pintarDocs();return enviouTodos()}
  d.mandado=true;window.toast?.('Documentos conferidos. O LEX já está com o pedido.','ok');window.lexVerPedido(r.pedido.id,r);
}
const docVisto=d=>'<li class="'+(d.obs.length?'olhar':'ok')+'"><span><b>'+esc(d.nome)+'</b><small>'+esc([d.oque||(d.ok?'Lido':null),d.paginas?d.paginas+(d.paginas===1?' página':' páginas'):null].filter(Boolean).join(' · '))+'</small>'+d.obs.map(o=>'<small class="obs">'+esc(o[0].toUpperCase()+o.slice(1))+'.</small>').join('')+'</span></li>';
function enviouTodos(){
  const s=window.lexSheet?.('Enviou todos?');if(!s)return comecar();const v=R.dados.varredura,l=R.dados.levantamento,falta=l.travam;
  s.body.innerHTML='<div class="lex-pedido lex-pd-visto"><p class="lex-sheet-lead">'+(v.total===1?'Conferi 1 documento.':'Conferi '+v.total+' documentos, um por um.')+'</p>'
    +(falta.length?'<div class="lex-pub-estado falta"><span>Falta: '+esc(falta.map(d=>d.nome.toLowerCase()).join(' e '))+'. Preciso para '+esc(falta.map(d=>d.para).join(' e '))+'.</span></div>':'')
    +v.avisos.map(a=>'<div class="lex-pub-estado falta"><span>'+esc(a)+'</span></div>').join('')
    +v.processos.map(p=>'<div class="lex-pd-quem"><span><b>Cita um processo da carteira</b><small>'+esc(p.numero+' · '+p.nome)+'</small></span><button type="button" class="lex-btn" data-v="ligar" data-id="'+esc(p.id)+'">É deste</button></div>').join('')
    +'<ul class="lex-pd-docs">'+v.documentos.map(docVisto).join('')+F.map(f=>'<li class="erro"><span><b>'+esc(f.nome)+'</b><small>Não entrou. '+esc(f.erro||'')+'</small></span></li>').join('')+'</ul></div>'
    +'<button type="button" class="lex-sheet-main" data-v="'+(falta.length?'sem':'comecar')+'">'+(falta.length?'Não tenho, comece assim':'Sim, pode começar')+'</button><button type="button" class="lex-btn lex-pd-mais" data-v="mais">Anexar mais documentos</button><p class="lex-sheet-msg" role="status"></p>';
  s.body.addEventListener('click',async e=>{const b=e.target.closest('[data-v]');if(!b)return;const a=b.dataset.v,m=s.body.querySelector('.lex-sheet-msg');
    if(a==='mais'){s.close();return escolherArquivos()}
    b.disabled=true;m.textContent='';
    try{
      if(a==='ligar'){const p=processos().find(x=>String(x.id)===b.dataset.id),q=R.dados.varredura.processos.find(x=>x.id===b.dataset.id);R.processo_id=b.dataset.id;R.processo_nome=p?nomeDe(p):q?.nome;await mandar('salvar',{id:R.id,...corpo(R)});R.dados=await mandar('conferir',{id:R.id});s.close();quem();pintarDocs();return enviouTodos()}
      await comecar(a==='sem');s.close();
    }catch(x){b.disabled=false;m.className='lex-sheet-msg lex-sheet-err';m.textContent=x?.message||'Não consegui agora. O rascunho está guardado.'}});
}

// ---------- Acompanhar ----------
window.lexVerPedido=async function(id,pronto){
  const minha=++vez;if(id&&id!==aberto?.pedido?.id||!aberto){aberto=pronto||null;F=[]}else if(pronto)aberto=pronto;const alvo=id||aberto?.pedido?.id;if(!alvo)return window.lexPedidos();
  window.lexNavMarca?.('pedido-aberto');
  const t=tela('Pedido','<div data-pd-corpo><p class="lex-vazio">Abrindo o pedido…</p></div>','pedidos');if(!t)return;
  t.dataset.pedido=alvo;if(aberto)return pintarAberto();
  try{const d=await lexApi(POSTA+'?id='+encodeURIComponent(alvo));if(minha!==vez||!t.isConnected)return;if(!d.tarefa)return continuarRascunho(d);aberto=d;pintarAberto()}
  catch(e){const c=$('[data-pd-corpo]',t);if(c)c.innerHTML=falhou(e,'abrir')}
};
function continuarRascunho(d){const p=d.pedido;R=novo(p.tipo,{escolhido:p.escolhido,id:p.id,instrucao:p.instrucao,cliente:p.cliente,processo_id:p.processo_id,processo_nome:p.processo_nome,capa:p.capa?.escolhida||null,dados:d});F=[];aberto=null;pintarNovo()}
const faltasDe=v=>{const n=v.documentos.filter(d=>d.obs.length).length+v.avisos.length;return n?n+(n===1?' ponto para você olhar':' pontos para você olhar'):'Um por um, nada fora do lugar'};
function varreduraHtml(v){if(!v||!v.avisos.length&&!v.documentos.some(d=>d.obs.length))return'';return'<section class="lex-secao lex-pd-visto"><header><h2>O que a varredura achou</h2></header>'+v.avisos.map(a=>'<p class="aviso">'+esc(a)+'</p>').join('')+'<ul class="lex-pd-docs">'+v.documentos.filter(d=>d.obs.length).map(docVisto).join('')+'</ul></section>'}
function passos(d){
  const p=d.pedido,t=d.tarefa,s=t.status,l=d.levantamento,lidos=p.docs.filter(x=>x.lido).length,li=l.documentos.reduce((n,x)=>n+x.contas.length,0),fim=['aguardando_revisao','concluida'].includes(s);
  const analise={na_fila:['anda','Na fila. Começa em instantes'],executando:['anda','O LEX está trabalhando agora'],aguardando_ia:['espera','Na fila: começa sozinha quando a IA voltar'],aguardando_configuracao:['espera','A IA não está ligada no servidor'],falhou:['voce','Parou por um erro'],aguardando_dados:['voce','Parou: falta informação sua'],aguardando_documento_nitido:['voce','Parou: falta documento legível']}[s]||['ok','Pronta'+(t.atualizada_em?' em '+quando(t.atualizada_em):'')];
  return[['ok','Pedido guardado',quando(p.mandado_em)],...(d.varredura?[['ok','Varredura dos documentos',faltasDe(d.varredura)]]:[]),[lidos===p.docs.length?'ok':'espera','Documentos lidos',lidos+' de '+p.docs.length+(lidos<p.docs.length?'. As imagens esperam a IA':'')],['ok','Levantamento sem IA',li?li+(li===1?' conta feita':' contas feitas')+' com memorial':'Feito com o que está escrito'],[analise[0],'Análise do LEX',analise[1]],[s==='concluida'?'ok':fim?'voce':'depois','Sua conferência',s==='concluida'?'Conferido'+(t.revisado_em?' em '+quando(t.revisado_em):''):fim?'É a sua vez':'Depois da análise']];
}
function acaoHtml(d){
  const t=d.tarefa,s=t.status;
  if(s==='aguardando_ia')return'<div class="lex-pub-estado falta"><span>'+esc(t.pendencia||'A IA está parada.')+' O levantamento abaixo já está pronto.</span></div>';
  if(s==='aguardando_configuracao')return'<div class="lex-pub-estado falta"><span>'+esc(t.pendencia||'')+'</span><button type="button" class="lex-btn" data-pd="continuar">Tentar de novo</button></div>';
  if(['aguardando_dados','aguardando_documento_nitido','falhou'].includes(s))return'<section class="lex-secao lex-pd-voce"><header><h2>Falta você</h2></header><p>'+esc(t.pendencia||'Preciso de mais um dado para continuar.')+'</p>'+(t.faltantes.length?'<ul>'+t.faltantes.map(f=>'<li>'+esc(f)+'</li>').join('')+'</ul>':'')
    +'<textarea id="lex-pd-mais" rows="3" maxlength="4000" placeholder="Escreva o que falta, se for uma informação" aria-label="Resposta ao LEX"></textarea><div class="lex-st-atalhos"><button type="button" class="lex-btn" data-pd="juntar">Juntar documento</button><button type="button" class="lex-btn principal" data-pd="continuar">'+(s==='falhou'?'Tentar de novo':'Continuar')+'</button>'+(s==='falhou'?'':'<button type="button" class="lex-btn" data-pd="seguir">Seguir só com o que há</button>')+'</div></section>';
  if(s==='aguardando_revisao'||s==='concluida')return'<section class="lex-secao lex-pd-voce"><header><h2>'+(s==='concluida'?'Entrega conferida':'Pronto para você conferir')+'</h2></header>'+(t.pendencia&&s!=='concluida'?'<p>'+esc(t.pendencia)+'</p>':'')
    +'<div class="lex-pd-entrega" tabindex="0">'+esc(t.resultado||'')+'</div><h3>Capa do Word</h3>'+capasHtml(d.pedido.capa.cor)+(d.pedido.capa.cor==='sem'?'':'<label class="lex-pd-titulo">Título da capa<input id="lex-pd-titulo" type="text" maxlength="140" autocomplete="off" value="'+esc(d.pedido.capa.titulo)+'"></label>'+(casa()?'<button type="button" class="lex-btn lex-pd-casa" data-pd="casa">Nome do escritório na capa</button>':''))+'<div class="lex-st-atalhos"><button type="button" class="lex-btn" data-pd="word">Baixar em Word</button>'+(s==='concluida'?'':'<button type="button" class="lex-btn principal" data-pd="aprovar">Conferi e aprovo</button><button type="button" class="lex-btn" data-pd="corrigir">Pedir correção</button>')+'</div></section>';
  return'';
}
function pintarAberto(){
  const c=$('[data-pd-corpo]'),d=aberto;if(!c||!d?.tarefa)return;const p=d.pedido,s=d.tarefa.status,mexe=!['executando','concluida','aguardando_revisao'].includes(s);
  const h=$('.lex-pedido h1');if(h)h.textContent=p.titulo;
  c.innerHTML='<p class="lex-pd-estado '+(STATUS[s]?.[1]||'')+'" role="status">'+esc(STATUS[s]?.[0]||s)+'</p>'+acaoHtml(d)
    +'<ol class="lex-pd-passos">'+passos(d).map(([k,t,x])=>'<li class="'+k+'"><i></i><span><b>'+esc(t)+'</b><small>'+esc(x)+'</small></span></li>').join('')+'</ol>'
    +varreduraHtml(d.varredura)+(levantamentoHtml(d.levantamento)?'<section class="lex-secao"><header><h2>Levantamento sem IA</h2></header><p class="lex-sheet-lead">Só o que está escrito nos documentos, com a conta à mostra.</p>'+LEVAR+levantamentoHtml(d.levantamento)+'</section>':'')
    +'<section class="lex-secao"><header><h2>Documentos</h2></header><div data-pd-abertos></div>'+(mexe?'<div class="lex-st-atalhos"><button type="button" class="lex-btn" data-pd="juntar">Juntar mais documentos</button></div>':'')+faltaHtml(d.levantamento,{mexer:false})+'</section>'
    +'<section class="lex-secao"><header><h2>O que você pediu</h2></header><p class="lex-pd-ordem">'+esc(p.instrucao)+(p.complemento?'\n\n'+esc(p.complemento):'')+'</p>'+(p.processo_id?'<div class="lex-st-atalhos"><button type="button" class="lex-btn" data-pd="ficha">Abrir a ficha do processo</button></div>':'')+'</section>'
    +'<div class="lex-st-atalhos lex-pd-fim"><button type="button" class="lex-btn" data-pd="meus">Meus pedidos</button><button type="button" class="lex-btn" data-pd="novo">Novo pedido</button></div><p class="lex-sheet-lead">Nada é protocolado nem enviado sem você.</p>';
  pintarAbertos();acompanhar();
}
function pintarAbertos(){const c=$('[data-pd-abertos]'),s=aberto?.tarefa?.status;if(c)c.innerHTML='<ul class="lex-pd-docs">'+aberto.pedido.docs.map(d=>docHtml(d,{tirar:!['executando','concluida','aguardando_revisao'].includes(s)})).join('')+filaHtml()+'</ul>'}
// Atualiza sozinho enquanto há trabalho andando. Não mexe na tela se a pessoa está escrevendo.
function acompanhar(){
  clearTimeout(relogio);const s=aberto?.tarefa?.status,imagem=aberto?.pedido?.docs?.some(d=>d.espera_ia)&&aberto.ia;
  const ms=['na_fila','executando'].includes(s)||imagem?4000:s==='aguardando_ia'?60000:0;if(!ms)return;const id=aberto.pedido.id;
  relogio=setTimeout(async()=>{if($('.lex-pedido')?.dataset.pedido!==id)return;try{const d=await lexApi(POSTA+'?id='+id);if($('.lex-pedido')?.dataset.pedido!==id||subindo)return acompanhar();const mudou=d.tarefa?.status!==aberto.tarefa?.status||JSON.stringify(d.pedido.docs)!==JSON.stringify(aberto.pedido.docs);aberto=d;if(mudou)pintarAberto();else acompanhar()}catch{acompanhar()}},ms);
}
async function juntarNoAberto(arquivos){
  const l=[...arquivos||[]],id=aberto.pedido.id;F=l.map(file=>({file,nome:file.name||'documento',...(file.size>MAX?{erro:'Passa de 18 MB. Divida em partes.'}:{})}));pintarAbertos();subindo=true;let mudou=false;
  try{for(let f;f=F.find(x=>!x.erro);){f.agora=true;pintarAbertos();try{const bom=await menor(f.file);aberto=await mandar('anexar',{id,nome:bom.name||f.nome,mimeType:bom.type||'application/octet-stream',base64:await paraBase64(bom)},180000);mudou=true;F=F.filter(x=>x!==f)}catch(e){f.erro=e?.message||'Não entrou. Tente de novo.';f.agora=false}pintarAbertos()}}
  finally{subindo=false}
  if(mudou&&!F.length){const v=$('#lex-pd-mais')?.value||'';pintarAberto();const n=$('#lex-pd-mais');if(n)n.value=v;window.toast?.(['aguardando_ia','na_fila'].includes(aberto.tarefa.status)?'Documento guardado. Entra na análise.':'Documento guardado. Toque em Continuar.','ok')}
}
async function fazer(b,f,feito){b.disabled=true;try{const r=await f();feito?.(r)}catch(e){window.toast?.(e?.message||'Não consegui agora.','erro')}finally{if(b.isConnected)b.disabled=false}}
const recarregar=async()=>{aberto=await lexApi(POSTA+'?id='+aberto.pedido.id);pintarAberto()};

// ---------- Meus pedidos ----------
const linhaHtml=x=>'<button type="button" class="lex-linha lex-pd-linha" data-pd="ver" data-id="'+esc(x.id)+'"><div class="cima"><b>'+esc(x.titulo)+'</b><span class="lado '+(STATUS[x.status]?.[1]||'')+'">'+esc(STATUS[x.status]?.[0]||x.status)+'</span></div><small>'+esc([x.instrucao||'Sem instrução ainda',x.documentos+(x.documentos===1?' documento':' documentos'),quando(x.em)].join(' · '))+'</small></button>';
window.lexPedidos=async function(){
  window.lexNavMarca?.('pedidos');aberto=null;
  const t=tela('Pedidos','<button type="button" class="lex-btn principal lex-pd-mandar" data-pd="novo">Novo pedido</button><div data-pd-corpo><p class="lex-vazio">Lendo os pedidos…</p></div>','pedidos','<p>Trabalhos com documentos: o que você mandou e em que pé está.</p>');if(!t)return;const c=$('[data-pd-corpo]',t);
  try{const d=await lexApi(POSTA);if(c.isConnected)c.innerHTML=d.pedidos.map(linhaHtml).join('')||'<p class="lex-vazio">Nenhum pedido ainda. Junte os documentos e diga o que quer.</p>'}
  catch(e){if(c.isConnected)c.innerHTML=falhou(e,'meus')}
};
// No Início: os três mais novos que ainda andam ou esperam a pessoa.
window.lexPedidosDoInicio=async function(s){
  if(!s)return;try{const d=await lexApi(POSTA),l=d.pedidos.filter(x=>x.status!=='concluida').slice(0,3);if(!s.isConnected||!l.length)return;s.hidden=false;s.innerHTML='<header><h2>Seus pedidos</h2><button type="button" data-pd="meus">Ver todos</button></header>'+l.map(linhaHtml).join('')}catch{/* o Início segue sem esta parte */}
};

function escolherArquivos(){
  let i=document.getElementById('lex-pd-arquivos');if(!i){i=document.createElement('input');i.type='file';i.id='lex-pd-arquivos';i.multiple=true;i.accept=ACEITA;i.hidden=true;document.body.appendChild(i);i.addEventListener('change',()=>{const l=[...i.files];i.value='';if(aberto)juntarNoAberto(l);else receber(l)})}
  i.click();
}
document.addEventListener('click',e=>{
  const b=e.target.closest?.('[data-pd]');if(!b)return;const a=b.dataset.pd,sha=b.dataset.sha;
  if(a==='tipo'){if(R.tipo===b.dataset.t&&R.escolhido)return;R.tipo=b.dataset.t;R.escolhido=true;setor();if(R.id){const d=R;clearTimeout(guardar);salvando=mandar('salvar',{id:R.id,...corpo(R)}).then(r=>{d.dados=r;if(R===d)pintarDocs()}).catch(x=>window.toast?.(x.message,'erro'))}}
  else if(a==='capa'){
    if(!aberto){R.capa=b.dataset.c;b.parentElement.querySelectorAll('button').forEach(x=>x.setAttribute('aria-checked',String(x===b)));agendar();return}
    if(aberto.pedido.capa.cor!==b.dataset.c)fazer(b,()=>mandar('capa',{id:aberto.pedido.id,capa:b.dataset.c,...tituloEscrito()}),r=>{aberto=r;const y=scrollY;pintarAberto();scrollTo(0,y)})}
  else if(a==='levantamento')fazer(b,async()=>{if(!aberto){clearTimeout(guardar);await salvando;R.dados=await mandar('salvar',{id:R.id,...corpo(R)})}const p=(aberto||R.dados).pedido;await lexBaixarWord(POSTA+'?documento=levantamento&id='+encodeURIComponent(p.id),'Levantamento_de_documentos.docx')});
  else if(a==='juntar')escolherArquivos();
  else if(a==='soltar'){F.splice(Number(b.dataset.i),1);pintarDocs()}
  else if(a==='tirar')fazer(b,()=>mandar('retirar',{id:(aberto?.pedido||R).id,sha}),r=>{if(aberto){aberto=r;pintarAberto()}else{R.dados=r;pintarDocs()}});
  else if(a==='conferi')fazer(b,()=>mandar('conferi',{id:(aberto?.pedido||R).id,sha}),r=>{if(aberto){aberto=r;pintarAberto()}else{R.dados=r;pintarDocs()}});
  else if(a==='nao-tenho'||a==='tenho'){const at=new Set(R.dados.pedido.dispensados);a==='tenho'?at.delete(b.dataset.doc):at.add(b.dataset.doc);fazer(b,()=>mandar('salvar',{id:R.id,...corpo(R),dispensados:[...at]}),r=>{R.dados=r;pintarDocs();const m=$('[data-pd-msg]');if(m)m.textContent=''})}
  else if(a==='ideia'){const t=$('#lex-pd-texto');R.instrucao=[t.value.trim(),b.textContent].filter(Boolean).join('. ').replace(/\.\. /g,'. ');t.value=R.instrucao;b.remove();limparAviso();agendar()}
  else if(a==='processo'){const p=processos().find(x=>String(x.id)===b.dataset.id);if(p){R.processo_id=String(p.id);R.processo_nome=nomeDe(p);quem();agendar()}}
  else if(a==='sem-processo'){R.processo_id=null;R.processo_nome=null;R.cliente='';quem();agendar()}
  else if(a==='mandar')enviar(b);
  else if(a==='meus')window.lexPedidos();
  else if(a==='novo'){R=null;window.lexPedido()}
  else if(a==='descartar'){const id=R?.id;clearTimeout(guardar);R=null;F=[];if(id)mandar('apagar',{id}).catch(()=>{});window.toast?.('Rascunho descartado.','ok');window.lexPedidos()}
  else if(a==='ver')window.lexVerPedido(b.dataset.id);
  else if(a==='abrir')window.lexVerPedido($('.lex-pedido')?.dataset.pedido);
  else if(a==='ficha')window.lexOpenProc?.(aberto.pedido.processo_id);
  else if(a==='continuar'||a==='seguir')fazer(b,()=>mandar('continuar',{id:aberto.pedido.id,complemento:$('#lex-pd-mais')?.value||'',...(a==='seguir'?{seguir:true}:{})}),r=>{aberto=r;pintarAberto()});
  else if(a==='casa')window.ir?.('dados_escritorio');
  else if(a==='word')fazer(b,async()=>{const n=tituloEscrito();if(n)aberto=await mandar('capa',{id:aberto.pedido.id,...n});await lexDownloadTask(aberto.tarefa.id,aberto.pedido.capa.arquivo)});
  else if(a==='aprovar')fazer(b,()=>lexApi('/api/tarefas/revisar',{method:'POST',body:JSON.stringify({id:aberto.tarefa.id,sha256:aberto.tarefa.sha256})}),()=>recarregar().catch(()=>{}));
  else if(a==='corrigir')corrigir();
});
function corrigir(){
  const s=window.lexSheet?.('Pedir correção');if(!s)return;
  s.body.innerHTML='<p class="lex-sheet-lead">O LEX refaz com o que você escrever aqui.</p><textarea id="lex-pd-corr" rows="4" maxlength="4000" aria-label="O que corrigir"></textarea><button type="button" class="lex-sheet-main">Devolver ao LEX</button><p class="lex-sheet-msg" role="status"></p>';
  const b=s.body.querySelector('button'),m=s.body.querySelector('.lex-sheet-msg');
  b.addEventListener('click',async()=>{const motivo=s.body.querySelector('textarea').value.trim();if(!motivo){m.textContent='Escreva o que precisa mudar.';return}b.disabled=true;try{await lexApi('/api/tarefas/devolver',{method:'POST',body:JSON.stringify({id:aberto.tarefa.id,motivo})});s.close();await recarregar()}catch(e){b.disabled=false;m.textContent=e?.message||'Não consegui agora.'}});
}
})();
