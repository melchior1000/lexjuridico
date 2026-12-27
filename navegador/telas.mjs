// Percorre os caminhos do dia a dia num navegador de verdade, no celular e no computador, nos dois
// modos, com um escritório inventado. Uso: node navegador/telas.mjs <pasta das fotos> [pasta da versão no ar]
// Nada sai do teste: o servidor do LEX é respondido por dados.mjs e qualquer outro endereço é barrado.
import {mkdirSync,writeFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {abrirChrome,novaPagina,servir} from './navegador.mjs';
import {novoServidor,processos} from './dados.mjs';
const raiz=join(dirname(fileURLToPath(import.meta.url)),'..'),fotos=process.argv[2]||'fotos',noAr=process.argv[3];
mkdirSync(fotos,{recursive:true});
const TAM={celular:{largura:390,altura:844,celular:true},computador:{largura:1366,altura:768}};
const linhas=[];let falhas=0;
const nota=(ok,onde,o,detalhe='')=>{if(!ok)falhas++;linhas.push((ok?'PASSOU ':'FALHOU ')+onde+' | '+o+(detalhe?' | '+detalhe:''));console.log(linhas.at(-1))};
const exigir=(c,t)=>{if(!c)throw new Error(t)};
writeFileSync(join(fotos,'peticao-modelo.pdf'),'%PDF-1.4\n% arquivo inventado para o teste\n');

// Medidas da tela aberta: nada passando da largura, letra pequena, contraste, alvo de toque e emoji.
const MEDIR=`(()=>{
  const vis=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&+s.opacity>0.05};
  const cor=c=>{const k=document.createElement('canvas').getContext('2d',{willReadFrequently:true});k.fillStyle=c;k.fillRect(0,0,1,1);const d=k.getImageData(0,0,1,1).data;return[d[0],d[1],d[2],d[3]/255]};
  const lum=([r,g,b])=>{const f=x=>(x/=255)<=.03928?x/12.92:((x+.055)/1.055)**2.4;return .2126*f(r)+.7152*f(g)+.0722*f(b)};
  const fundo=e=>{const pilha=[];for(let x=e;x;x=x.parentElement){const s=getComputedStyle(x);if(s.backgroundImage!=='none'&&/gradient|url/.test(s.backgroundImage))return null;const c=cor(s.backgroundColor);if(c[3]>0){pilha.push(c);if(c[3]>=.99)break}}let b=[255,255,255];for(const c of pilha.reverse())b=b.map((v,i)=>v*(1-c[3])+c[i]*c[3]);return b};
  const L=innerWidth,fora=[],letra=[],contraste=[],alvo=[],emoji=[];
  const raizes=[document.getElementById('content'),document.getElementById('sidebar'),document.querySelector('.lex-sheet'),document.querySelector('.modal-overlay.open')].filter(e=>e&&vis(e));
  const nome=e=>(e.innerText||e.getAttribute('aria-label')||e.className||e.tagName).toString().replace(/\\s+/g,' ').trim().slice(0,46);
  const rola=e=>{for(let x=e.parentElement;x&&x!==document.body;x=x.parentElement){if(/auto|scroll/.test(getComputedStyle(x).overflowX)&&x.scrollWidth>x.clientWidth+1)return true}return false};
  for(const r of raizes){
    for(const e of r.querySelectorAll('*')){if(!vis(e))continue;const b=e.getBoundingClientRect(),q=e.matches('input')?e.parentElement.getBoundingClientRect():b;if((b.right>L+1||b.left<-1)&&!rola(e)&&!e.closest('svg'))fora.push(nome(e));
      if(L<500&&e.matches('button,a[href],select,summary,input:not([type=hidden]):not([type=file]):not([type=checkbox])')&&(Math.max(b.height,Math.min(q.height,60))<40||b.width<28))alvo.push(nome(e)+' '+Math.round(b.width)+'x'+Math.round(b.height))}
    const t=document.createTreeWalker(r,NodeFilter.SHOW_TEXT);
    for(let n=t.nextNode();n;n=t.nextNode()){const v=n.nodeValue.trim(),e=n.parentElement;if(!v||!e||!vis(e)||e.closest('option,script,style,svg'))continue;const s=getComputedStyle(e),px=parseFloat(s.fontSize);if(px===0)continue;
      if(px<11)letra.push(v.slice(0,30)+' '+px+'px');
      if(/[\\u{1F000}-\\u{1FAFF}\\u{2600}-\\u{26FF}]/u.test(v))emoji.push(v.slice(0,40));
      const b=fundo(e);if(!b)continue;const c=cor(s.color),f=c.slice(0,3).map((x,i)=>x*c[3]+b[i]*(1-c[3])),a=lum(f),d=lum(b),k=(Math.max(a,d)+.05)/(Math.min(a,d)+.05);if(k<(px>=24||(px>=18.6&&+s.fontWeight>=700)?3:4.5)&&!e.closest('[disabled]'))contraste.push(v.slice(0,30)+' '+k.toFixed(1))}
  }
  const u=a=>[...new Set(a)].slice(0,8);
  return JSON.stringify({larga:document.documentElement.scrollWidth>L+1,fora:u(fora),letra:u(letra),contraste:u(contraste),alvo:u(alvo),emoji:u(emoji)});
})()`;
async function medir(p,onde,tela){
  const m=JSON.parse(await p.js(MEDIR)),r=[];
  if(m.larga)r.push('a página rola para o lado');
  for(const [k,t] of [['fora','passa da borda'],['letra','letra pequena'],['contraste','contraste baixo'],['alvo','botão pequeno'],['emoji','emoji']])if(m[k].length)r.push(t+': '+m[k].join('; '));
  nota(!r.length,onde,'aparência: '+tela,r.join(' || '));
}

async function entrar(p,base,modo){
  await p.ir(base+'/index.html');
  await p.js('localStorage.setItem("lex_commercial_theme",'+JSON.stringify(modo==='claro'?'day':'night')+');localStorage.setItem("lex_tema",'+JSON.stringify(modo==='claro'?'dia':'noite')+');localStorage.setItem("lex_tour_concluido_v1","1")');
  await p.ir(base+'/index.html');
  await p.escrever('#login-email','ana@exemplo.invalid');await p.escrever('#login-senha','senha-inventada');
  await p.tocar('#btn-login');
  await p.ate('document.getElementById("login-screen").style.display==="none"',9000,'entrar com a conta');
  await p.ate('!document.getElementById("lex-abertura")',9000,'a abertura terminar');
}
// Menu: barra de baixo no celular, menu lateral no computador.
const abrir=(p,nome)=>p.tocar(p.celular?'.lex-dock button':'#sidebar .nav-btn',nome);

const chrome=await abrirChrome(),site=await servir(raiz);
async function caminhos(aparelho,modo){
  const onde=aparelho+', modo '+modo,srv=novoServidor(),p=await novaPagina(chrome,{...TAM[aparelho],servidor:srv});
  await p.c('Page.setInterceptFileChooserDialog',{enabled:true});
  let escolha=null;chrome.ouvir(m=>{if(m.method==='Page.fileChooserOpened')escolha=m.params});
  const foto=async n=>writeFileSync(join(fotos,aparelho+'-'+modo+'-'+n+'.png'),Buffer.from(await p.foto(),'base64'));
  const passo=async(o,f)=>{const antes=p.erros.length;try{await f();const e=p.erros.slice(antes);nota(!e.length,onde,o,e.length?'erro na página: '+e.slice(0,3).join(' // '):'')}catch(e){nota(false,onde,o,e.message+(p.erros.length>antes?' // '+p.erros.slice(antes,antes+2).join(' // '):''));await foto('falha-'+o.slice(0,24).replace(/\W+/g,'-'))}};
  await passo('entrar e abrir no Início',async()=>{await entrar(p,site.url,modo);await p.ver('Ana');await p.ver('Auditar uma peça');await p.ate('document.querySelectorAll(".lex-inicio .lex-pz").length>=4',9000,'prazos no Início');exigir(await p.js('document.body.classList.contains("lex-day")')===(modo==='claro'),'modo errado ao abrir')});
  await p.espera(300);await foto('1-inicio');await medir(p,onde,'Início');
  await passo('Início: aviso do que falta conferir, números de verdade e o que fazer',async()=>{await p.ver('1 processo ainda não foi conferido no tribunal');await p.ver('prazo em horas ou ordem para cumprir já');const n=await p.js('document.querySelector("[data-n=publicacoes]").innerText');exigir(Number(n)>60,'número de publicações: '+n);if(!p.celular)await p.ate('document.querySelector("#sidebar [data-conta=publicacoes]").innerText==='+JSON.stringify(n),9000,'contagem no menu');await p.ver('O que fazer');await p.ver('Perícia marcada');await p.ver('sem o dia marcado')});
  await passo('auditar a petição a partir do Início',async()=>{
    await p.tocar('.lex-trabalhos button','Auditar uma peça');
    const fim=Date.now()+5000;while(!escolha&&Date.now()<fim)await p.espera(50);exigir(escolha,'a escolha do arquivo não abriu');
    await p.c('DOM.setFileInputFiles',{files:[join(process.cwd(),fotos,'peticao-modelo.pdf')],backendNodeId:escolha.backendNodeId});
    await p.ver('Confirma?');await p.tocar('.lex2-says-actions button','É do');
    await p.ver('Auditoria: peticao-modelo.pdf',20000);await p.ver('Pedido sem fundamento');await p.ver('Nada foi protocolado');
    const pedido=srv.ped.filter(x=>x[1]==='/api/vivo/conversar');exigir(pedido.length===1&&/Audite esta peça/.test(pedido[0][2].mensagem)&&pedido[0][2].processo_id==='p1','a auditoria foi pedida uma vez, no processo certo');
  });
  await p.espera(200);await foto('2-auditoria');await medir(p,onde,'auditoria');
  await passo('calcular prazo com a conta à mostra',async()=>{
    await abrir(p,'Prazos');await p.tocar('.lex-page-head button','Calcular prazo');await p.por('.lex-conta-form [name=data]','2026-12-17');await p.por('.lex-conta-form [name=tribunal]','TJMG');await p.tocar('.lex-conta-form button','Calcular');
    await p.ver('10/02/2027');await p.ver('CPC, art. 220');await p.ver('Primeiro dia da contagem');
  });
  await p.espera(200);await foto('3-conta-de-prazo');await medir(p,onde,'conta de prazo');
  await passo('fechar a conta e ver os prazos, com o vencido marcado',async()=>{await p.js('document.querySelector(".lex-sheet [aria-label^=Fechar],.lex-sheet header button").click()');await p.ate('!document.querySelector(".lex-sheet")',4000,'folha fechar');exigir(await p.js('document.querySelectorAll("#lex-prazo-lista .lex-vencido").length')===1,'um prazo vencido');await p.tocar('.lex-tabs button','Vencidos');await p.ate('document.querySelectorAll("#lex-prazo-lista .lex-pz").length===1',4000,'filtro de vencidos');await p.tocar('.lex-tabs button','Todos')});
  await p.espera(200);await foto('4-prazos');await medir(p,onde,'Prazos');
  await passo('o que fazer: grupos, data mais próxima em cima e próximo passo',async()=>{await abrir(p,'Publicações');await p.ver('Diário lido hoje');await p.ver('Falta ver o dia no processo');await p.ver('Avisar o cliente do dia, da hora');await p.ver('Leitura automática do Diário, por regra, sem IA');exigir(await p.js('document.querySelector(".lex-fz .lex-fz-ler span").innerText==="Perícia marcada"'),'a perícia vem primeiro')});
  await passo('aviso rápido não cobre botão nem segura o toque',async()=>{exigir(await p.js('(()=>{toast("Aviso de teste");const t=document.getElementById("toast").getBoundingClientRect(),b=[...document.querySelectorAll(".lex-fz button")].map(x=>x.getBoundingClientRect()).filter(r=>r.height&&r.top<innerHeight);const cobre=innerWidth<769&&b.some(r=>r.left<t.right&&r.right>t.left&&r.top<t.bottom&&r.bottom>t.top);return !cobre&&getComputedStyle(document.getElementById("toast")).pointerEvents==="none"})()'),'aviso por cima do botão')});
  await p.espera(200);await foto('5a-o-que-fazer');await medir(p,onde,'O que fazer');
  await passo('avisar o cliente: rascunho pronto, nada sai sozinho, e fica anotado',async()=>{
    await p.js('window.open=u=>{window._zap=u}');await p.tocar('.lex-fz button','Avisar cliente');await p.ver('O LEX não envia sozinho');await p.ver('WhatsApp do cliente');await p.espera(200);await foto('5b-avisar-cliente');await medir(p,onde,'avisar cliente');
    await p.tocar('.lex-sheet [data-av="abrir"]');await p.ver('Digite o WhatsApp com o DDD');exigir(!(await p.js('window._zap')),'sem telefone não abre');
    await p.por('.lex-sheet [data-av="fone"]','(38) 90000-0000');await p.tocar('.lex-sheet [data-av="abrir"]');await p.ver('Toque em Já avisei');exigir(/^https:\/\/wa\.me\/5538900000000\?text=/.test(await p.js('window._zap')),'abre a conversa certa');
    exigir(!srv.ped.some(x=>/recepcao\/comando|mensagens\/enviar/.test(x[1])&&x[0]==='POST'),'o LEX não manda nada');await p.tocar('.lex-sheet [data-av="ja"]');await p.ver('Cliente avisado em')});
  await passo('resumo do processo: a última publicação, as seis partes, o texto e o aviso',async()=>{await p.tocar('.lex-fz-ler');for(const t of ['Última publicação','Esta foi a última publicação no Diário','O que é','Onde está','O que fazer','Se não fizer','Depois','Custas','Aviso ao cliente','Não substitui a certidão'])await p.ver(t);await p.ver('Sala de Perícias');await p.espera(200);await foto('5c-resumo');await medir(p,onde,'resumo do processo');
    await p.js('document.querySelector(".lex-sheet [data-fonte]").click()');await p.ver('Confira no texto');await p.espera(150);await foto('5c2-ler-publicacao');await medir(p,onde,'ler publicação');await p.tocar('.lex-sheet-x')});
  await passo('dia que o Diário não trouxe: anotar e receber o aviso pronto',async()=>{await p.tocar('.lex-fz-grupos button','Ver no processo');await p.tocar('.lex-fz button','Anotar o dia');await p.ver('Veja no processo');await p.espera(150);await foto('5c3-anotar-o-dia');await medir(p,onde,'anotar o dia');await p.tocar('.lex-sheet [data-dia="gravar"]');await p.ver('Escolha o dia');await p.por('.lex-sheet [data-dia="data"]','2027-01-20');await p.por('.lex-sheet [data-dia="hora"]','09:30');await p.por('.lex-sheet [data-dia="local"]','Rua Modelo, 10');await p.tocar('.lex-sheet [data-dia="gravar"]');await p.ver('O LEX não envia sozinho');exigir(/20\/01\/2027/.test(await p.js('[...document.querySelectorAll(".lex-sheet textarea")].map(x=>x.value).join(" ")')),'aviso com o dia anotado');await p.tocar('.lex-sheet-x')});
  await passo('marcar vários como cumpridos e desfazer',async()=>{
    await p.tocar('.lex-fz-grupos button','Conferir');await p.ver('Marque o que foi cumprido');await p.espera(150);await foto('5d-conferir');await medir(p,onde,'Conferir');const antes=await p.js('document.querySelector("[data-grupo=conferir] b").innerText');
    await p.tocar('[data-lote="escolher"]');await p.tocar('.lex-fz:nth-of-type(1) input');await p.tocar('.lex-fz:nth-of-type(2) input');await p.ver('2 escolhidos');await foto('5e-marcar-varios');await p.tocar('.lex-fz-barra button','Marcar');await p.ver('2 processos marcados');
    exigir(Number(await p.js('document.querySelector("[data-grupo=conferir] b").innerText'))===Number(antes)-2,'saíram da lista');await p.tocar('.lex-fz-barra button','Desfazer');await p.ate('document.querySelector("[data-grupo=conferir] b").innerText==='+JSON.stringify(antes),6000,'voltar como estava')});
  await passo('só aviso: some tudo num toque, com desfazer',async()=>{await p.tocar('.lex-fz-grupos button','Só aviso');await p.tocar('[data-lote="todas"]');await p.ver('Desfazer');await p.ate('document.querySelector("[data-grupo=ciencia] b").innerText==="0"',6000,'lista vazia')});
  await passo('confirmar prazo de processo sem ficha cria a ficha dele antes',async()=>{await p.tocar('.lex-fz-grupos button','Dá tempo');await p.tocar('.lex-fz button','Confirmar prazo');await p.ver('Último dia do prazo');await p.por('[data-diario-data]','2027-02-01');await p.tocar('[data-diario-ok]');await p.ver('Prazo confirmado: 01/02');const x=srv.ped.map(y=>y[1]);exigir(x.lastIndexOf('/api/escritorio/carteira/diario')>=0&&x.lastIndexOf('/api/escritorio/carteira/diario')<x.lastIndexOf('/api/escritorio/prazos/cunhar'),'primeiro a ficha, depois o prazo')});
  await passo('clientes: processos da mesma pessoa juntos e o que falta',async()=>{await p.js('scrollTo(0,0)');await p.tocar('.lex-abas button','Clientes');await p.ver('ainda não têm ficha');await p.ver('Falta: telefone, CPF');await p.espera(200);await foto('5f-clientes');await medir(p,onde,'Clientes');await p.js('[...document.querySelectorAll("[data-cl-k]")].find(b=>/[2-9] processos/.test(b.innerText)).click()');await p.ver('Guardar telefone');await p.espera(200);await foto('5g-ficha-do-cliente');await medir(p,onde,'ficha do cliente');await p.tocar('.lex-sheet-x')});
  await passo('buscar um caso mostra todos os processos dele, cada um com o seu número',async()=>{
    const procurar=async v=>{await p.js('(()=>{const e=document.querySelector("#lex-cl-q");e.value='+JSON.stringify(v)+';e.dispatchEvent(new Event("input",{bubbles:true}))})()');await p.espera(350)},cartoes=()=>p.js('document.querySelectorAll("#lex-cl-lista [data-cl-k]").length');
    await p.js('scrollTo(0,0)');await procurar('madeireira modelo');await p.ver('Monitória + Execução');await p.ver('Obrigação de Fazer');await p.ver('Número incompleto');await p.ver('Falta o número do processo');exigir(await cartoes()===1,'um caso só');
    exigir(await p.js('document.querySelectorAll(".lex-cl-dentro .lex-cl-proc").length')===6,'os seis processos do caso');const achou=await p.js('document.querySelector(".lex-cl-dentro").innerText');exigir(/3000202-\d\d\.2024/.test(achou),'número completo que o Diário trouxe');
    await p.espera(200);await foto('5i-busca-do-caso');await medir(p,onde,'busca do caso');
    await procurar('3000202');exigir(await cartoes()===1,'número sem pontuação');await procurar(achou.match(/3000202-\d\d\.2024[\d.]+/)[0]);exigir(await cartoes()===1,'número com pontuação');await procurar('obrigacao de fazer');exigir(await cartoes()>=1,'sem acento');
    await procurar('OAB/MG 100.001');await p.ver('vêm da OAB 100001/MG');exigir(await cartoes()>10,'a OAB traz a carteira');await procurar('zzzz nada');await p.ver('Não achei esse nome ou número');await procurar('')});
  await passo('processo em segredo de justiça: sem iniciais no lugar do nome, e o escritório diz de quem é',async()=>{
    const procurar=async v=>{await p.js('(()=>{const e=document.querySelector("#lex-cl-q");e.value='+JSON.stringify(v)+';e.dispatchEvent(new Event("input",{bubbles:true}))})()');await p.espera(350)};
    await p.js('scrollTo(0,0)');await p.ver('Processos achados no Diário desde');await procurar('3000505');await p.ver('Segredo de justiça · nome a informar');await p.ver('Falta: nome do cliente');await p.espera(200);await foto('5j-segredo');await medir(p,onde,'segredo de justiça');
    await p.tocar('#lex-cl-lista [data-cl-k]');await p.ver('Diga de quem é');await p.por('[data-fc="nome"]','Luzia Modelo Souza');await p.espera(150);await foto('5k-dizer-o-nome');await medir(p,onde,'dizer o nome');await p.tocar('[data-fc="nomear"]');await p.ver('Nome guardado: Luzia Modelo Souza');
    await procurar('lusia sousa');await p.ver('Luzia Modelo Souza');await procurar('')});
  await passo('achados pelo nome do advogado: a pessoa diz o que é nosso, e só então vira ficha',async()=>{
    await p.js('scrollTo(0,0)');await p.ver('3 processos saíram com o nome do advogado');await p.tocar('[data-nomes="abrir"]');await p.ver('Pode ser outra inscrição dele ou alguém com o mesmo nome');await p.ver('OAB 200002/ES');await p.ver('OAB 300003/SP');await p.espera(200);await foto('5l-sao-nossos');await medir(p,onde,'São nossos?');
    await p.tocar('.lex-sheet .lex-cl-proc [data-nm="nao"]','Não é nosso');await p.ver('processo saiu da lista');await p.tocar('.lex-fz-barra button','Desfazer');await p.ate('document.querySelectorAll(".lex-sheet .lex-cl-proc").length===3',6000,'voltou para a lista');
    await p.tocar('.lex-sheet button','Os 2 são nossos');await p.ver('2 fichas criadas');await p.ate('document.querySelectorAll(".lex-sheet .lex-cl-proc").length===1',6000,'sobrou o homônimo');await p.tocar('.lex-sheet-x');await p.ver('É nosso?')});
  await passo('criar as fichas de uma vez e desfazer',async()=>{await p.js('scrollTo(0,0)');await p.tocar('[data-cl="criar"]');await p.ver('nenhum é repetido');await p.espera(150);await foto('5h-criar-fichas');await medir(p,onde,'criar fichas');await p.tocar('.lex-sheet-main','Criar');await p.ver('fichas criadas');await p.tocar('[data-cl="desfazer"]');await p.ver('fichas retiradas');await p.ver('ainda não têm ficha')});
  await passo('publicações por advogado e OAB',async()=>{await p.js('scrollTo(0,0)');await p.tocar('.lex-abas button','Por advogado');await p.ver('ANA MODELO');await p.ver('Há prazo em HORAS nesta intimação');await p.ver('BRUNO MODELO');await p.tocar('.lex-abas button','Por OAB');await p.ver('OAB 200002/DF');await p.ver('Processo não cadastrado')});
  await passo('publicações só com prazo, e a volta para todas',async()=>{await p.tocar('.lex-pub-ver button','Com prazo');await p.ver('Há prazo em HORAS nesta intimação');exigir(!/não achou prazo no texto/.test(await p.js('document.body.innerText')),'só as que têm prazo');await p.tocar('.lex-pub-ver button','Esperando você');await p.ver('Processo não cadastrado')});
  await p.espera(200);await foto('5-publicacoes');await medir(p,onde,'Publicações');
  await passo('confirmar prazo da publicação, com a data à vista',async()=>{await p.tocar('.lex-diario-acoes button','Confirmar prazo');await p.ver('Último dia do prazo');exigir(/HORAS/.test(await p.js('document.querySelector(".lex-diario-folha").innerText')),'a urgente vem primeiro, com o aviso');await p.tocar('[data-diario-ok]');await p.ver('Escolha a data do último dia do prazo');await p.por('[data-diario-data]','2027-02-01');await p.tocar('[data-diario-ok]');await p.espera(300);if(await p.js('!!document.querySelector("[data-diario-ok]")'))await p.tocar('[data-diario-ok]');await p.ate('!document.querySelector("[data-diario-ok]")',6000,'gravar o prazo');exigir(srv.ped.some(x=>x[1]==='/api/escritorio/prazos/cunhar'),'o prazo foi ao servidor')});
  await passo('conversas: WhatsApp ligado, Telegram desligado, sem enviar nada',async()=>{await abrir(p,'Conversas');await p.ver('Saiu alguma decisão');await p.ate('/ligado/.test(document.querySelector("#lex-canal-whatsapp").innerText)&&/desligado/.test(document.querySelector("#lex-canal-telegram").innerText)',9000,'estado dos canais')});
  await passo('conversas: com o Telegram ligado, um toque leva à conversa do titular com o LEX',async()=>{srv.canais.telegram={conectado:true,bot:'Lex_Modelo_Bot',lendo:true,ultima_mensagem_em:'2026-12-27T08:00:00Z'};await p.js('lexCanaisEstado.em=0;lexChannel("all")');await p.ate('document.querySelector("#lex-canal-minha a")?.href==="https://t.me/Lex_Modelo_Bot?start=lex"',9000,'botão do Telegram');await p.ver('Última mensagem sua');await p.espera(200);await foto('6b-telegram-ligado');await medir(p,onde,'Conversas, Telegram ligado');srv.canais.telegram={conectado:false};await p.js('lexCanaisEstado.em=0;lexChannel("all")');await p.ate('/desligado/.test(document.querySelector("#lex-canal-telegram").innerText)',9000,'Telegram desligado')});
  await p.espera(200);await foto('6-conversas');await medir(p,onde,'Conversas');
  await passo('abrir uma conversa',async()=>{await p.js('lexSelectChannelContact("whatsapp","5500000000001")');await p.ver('mesmo processo?'.replace('mesmo','meu'));exigir(!srv.ped.some(x=>/mensagens\/enviar|recepcao\/comando/.test(x[1])&&x[0]==='POST'),'nenhuma mensagem enviada')});
  await p.espera(200);await foto('7-conversa-aberta');await medir(p,onde,'conversa aberta');
  await passo('processos por cliente e ficha do processo',async()=>{if(p.celular){await p.js('scrollTo(0,0)');await p.tocar('.lex-top-actions button','Todas as telas');await p.ver('Todas as telas');await foto('8-todas-as-telas');await medir(p,onde,'Todas as telas');await p.tocar('.lex2-mais button','Processos')}else await abrir(p,'Processos');await p.tocar('.lex-proc-group .head','Demais clientes');await p.ver('Fazenda Modelo Três');await foto('9-processos');await medir(p,onde,'Processos');await p.js('lexOpenProc("p1")');await p.ver('Falar com o LEX');await p.ver('Decisão publicada')});
  await p.espera(200);await foto('10-ficha-do-processo');await medir(p,onde,'ficha do processo');
  await passo('procuração e declaração pela ficha, com o que ficou em branco à vista',async()=>{await p.tocar('.lex-dossier-primary button','Procuração e declaração');await p.ver('Baixar a procuração');await p.escrever('.lex-papeis [name=profissao]','lavradora');await foto('10b-procuracao');await medir(p,onde,'procuração e declaração');await p.tocar('.lex-papeis button','Baixar a procuração');await p.ver('Em branco:');await p.tocar('.lex-papeis button','Baixar a declaração');await p.ver('declaracao_de_hipossuficiencia');await p.js('document.querySelector(".lex-sheet .lex-sheet-x").click()')});
  await passo('perguntar sobre o processo e receber a resposta',async()=>{await p.tocar('.lex-dossier-primary button','Falar com o LEX');await p.escrever('#lex-chat-input','Como está este processo?');await p.tocar('.lex2-command button[type=submit]');await p.ver('vista à parte autora')});
  await p.espera(200);await foto('11-lex');await medir(p,onde,'conversa com o LEX');
  await passo('calcular dívida e ver o memorial',async()=>{
    await abrir(p,'Início');await p.tocar('.lex-trabalhos button','Calcular uma dívida');await p.ate('document.getElementById("divida-principal-inicial")?.offsetParent',5000,'planilha abrir');
    await p.por('#divida-data-origem','2025-01-15');await p.por('#divida-principal-inicial','10.000,00');await p.tocar('#planilha-divida-modal button','Calcular');await p.ver('Prescrição não é verificada aqui');
  });
  await p.espera(300);await p.js('document.getElementById("divida-resultado")?.scrollIntoView()');await foto('12-divida');await medir(p,onde,'cálculo de dívida');
  await p.js('document.getElementById("planilha-divida-modal")?.classList.remove("open")');
  await passo('servidor fora do ar: a tela diz e não finge que está vazio',async()=>{srv.falhar.add('/api/');await p.js('lexHome()');await p.ver('Não consegui ler');exigir(!/Nenhum prazo confirmado|Nenhuma publicação espera/.test(await p.texto()),'não pode dizer que não há prazo');await p.js('lexPublicacoes()');await p.ver('Isso não quer dizer que não houve publicação');await p.js('lexPubPor("fazer")');await p.ver('Isso não quer dizer que não há nada a fazer')});
  await p.espera(200);await foto('13-sem-servidor');await medir(p,onde,'servidor fora do ar');
  srv.falhar.clear();
  await passo('trocar o modo muda só as cores',async()=>{await p.js('lexHome()');await p.ate('document.querySelectorAll(".lex-inicio .lex-pz").length>=4',9000,'Início');const med='JSON.stringify([...document.querySelectorAll(".lex-inicio *")].map(e=>{const r=e.getBoundingClientRect();return[r.x,r.y,r.width,r.height].map(Math.round)}))',a=await p.js(med),cor=await p.js('getComputedStyle(document.getElementById("content")).backgroundColor');await p.js('lexToggleTheme()');await p.espera(200);await p.ate('document.querySelectorAll(".lex-inicio .lex-pz").length>=4',9000,'Início no outro modo');await p.espera(300);const b=await p.js(med),cor2=await p.js('getComputedStyle(document.getElementById("content")).backgroundColor');exigir(cor!==cor2,'a cor não mudou');exigir(a===b,'alguma coisa mudou de lugar');await p.js('lexToggleTheme()')});
  await passo('setores no Início: os nove, com a quantidade de cada um',async()=>{
    await p.js('lexHome()');await p.ate('document.querySelectorAll(".lex-inicio .lex-st-grade button").length===9',6000,'nove setores');await p.js('document.querySelector(".lex-st-grade").scrollIntoView({block:"center"})');await p.espera(250);await foto('20-inicio-setores');
    exigir(/Prazos,? 150/.test(await p.js('[...document.querySelectorAll(".lex-st-grade button")].map(b=>b.getAttribute("aria-label")).join("|")')),'150 em Prazos');});
  await passo('tela nova abre no alto, mesmo com a anterior rolada',async()=>{await p.js('lexHome()');await p.espera(400);await p.js('lexRolagem(600)');exigir(await p.js('lexRolagem()')>100,'a página rolou: '+await p.js('[...document.querySelectorAll("html,body,#main,#content,.lex-screen")].map(e=>e.tagName+"."+e.id+" "+e.scrollHeight+"/"+e.clientHeight+" "+getComputedStyle(e).overflowY).join(" | ")'));await p.js('lexPrazos()');await p.espera(200);exigir(await p.js('lexRolagem()')===0,'Prazos no alto')});
  await passo('setores abrem no alto de Todas as telas, sem caixa cortada',async()=>{
    await p.js('lexMais()');await p.ate('document.querySelectorAll(".lex2-settings .lex-st-grade button").length===9',6000,'nove setores');exigir(await p.js('document.querySelector(".lex-st-grade").getBoundingClientRect().bottom<innerHeight'),'os setores cabem na primeira vista');exigir(await p.js('!document.querySelector(".lex2-tools-details,.lex2-specialists")'),'a caixa antiga saiu');await p.js('lexRolagem(0)');await p.espera(200);await foto('21-todas-as-telas');await medir(p,onde,'Todas as telas com os setores')});
  await passo('lista dos setores: o que cada um faz e o que pesa agora',async()=>{await p.js('lexSetores()');await p.ver('Perícia marcada, quesitos, laudo e cálculo');await p.ver('sem o dia no Diário');await p.ver('2 conversas esperam resposta');await p.ver('1 trabalho para revisar');await p.js('lexRolagem(0)');await p.espera(200);await foto('22-setores');await medir(p,onde,'Setores')});
  await passo('abrir Perícia: os casos do setor, a data mais próxima em cima, e filtrar',async()=>{
    await p.tocar('.lex-st-lista button','Perícia');await p.ver('90 casos');await p.ver('Perícia marcada');exigir(/Perícia marcada/.test(await p.js('document.querySelector(".lex-st-caso").innerText')),'com data primeiro');await p.js('lexRolagem(0)');await p.espera(250);await foto('23-setor-pericia');await medir(p,onde,'setor Perícia');
    await p.tocar('[data-st-filtro]','Perícia marcada');await p.ver('5 de 90 casos');await p.tocar('[data-st-filtro]','Todos');await p.ver('90 casos')});
  await passo('setor com milhares de casos abre em partes, desce sozinho e busca por nome ou número',async()=>{
    const t0=Date.now();await p.js('lexSetor("processos")');await p.ate('document.querySelectorAll(".lex-st-caso").length===40',6000,'primeira parte');const ms=Date.now()-t0;exigir(ms<3000,'abriu em '+ms+' ms');await p.espera(200);await foto('24-setor-processos');
    await p.js('lexRolagem(1e6)');await p.ate('document.querySelectorAll(".lex-st-caso").length>=80',6000,'segunda parte');
    await p.escrever('#lex-st-q','inventada 1777');await p.ate('document.querySelectorAll(".lex-st-caso").length===1',5000,'achou pelo nome');await p.js('document.querySelector("#lex-st-q").value=""');await p.escrever('#lex-st-q','4001777');await p.ate('document.querySelectorAll(".lex-st-caso").length===1&&/1777/.test(document.querySelector(".lex-st-caso b").innerText)',5000,'achou pelo número')});
  await passo('mandar um caso para outro setor e abrir a ficha',async()=>{
    await p.tocar('.lex-st-caso .mais');await p.ver('Mandar para outro setor');await p.espera(200);await foto('25-mudar-de-setor');await medir(p,onde,'mudar de setor');await p.tocar('.lex-sheet [data-para="pericia"]');await p.ate('!document.querySelector(".lex-sheet")',5000,'folha fechar');await p.js('lexSetor("pericia")');await p.ver('91 casos');
    await p.js('lexSetor("processos")');await p.ate('document.querySelectorAll(".lex-st-caso").length===40',6000,'lista');await p.escrever('#lex-st-q','cliente modelo quatro');await p.ate('document.querySelectorAll(".lex-st-caso").length===1',5000,'um caso');await p.tocar('.lex-st-caso .abrir');await p.ate('!document.querySelector(".lex-setores")',5000,'a ficha abrir');await p.ver('Cliente Modelo Quatro');exigir(await p.js('lexRolagem()')===0,'a ficha abre no alto');await p.js('document.querySelector(".lex-shell-back").click()');await p.ate('document.querySelector(".lex-setores h1")?.innerText==="Processos"&&document.querySelectorAll(".lex-st-caso").length===1',5000,'voltar da ficha mantém o setor e a busca')});
  await passo('voltar da ficha devolve ao lugar da lista',async()=>{await p.js('lexSetor("processos")');await p.ate('document.querySelectorAll(".lex-st-caso").length===40',6000,'lista');await p.escrever('#lex-st-q','cliente modelo');await p.ate('document.querySelectorAll(".lex-st-caso").length<10',5000,'poucos');await p.js('lexRolagem(300)');const antes=await p.js('lexRolagem()');await p.js('document.querySelector(".lex-st-caso .abrir").click()');await p.ate('!document.querySelector(".lex-setores")',5000,'ficha');await p.js('document.querySelector(".lex-shell-back").click()');await p.ate('document.querySelectorAll(".lex-setores .lex-st-caso").length>0',5000,'lista de volta');exigir(Math.abs(await p.js('lexRolagem()')-antes)<4,'mesmo lugar: '+antes)});
  await passo('voltar da ficha para o mesmo setor',async()=>{await p.js('lexSetor("prazos")');await p.ver('150 casos');await p.js('lexSetores()');await p.js('lexBack()');await p.ate('document.querySelector(".lex-setores h1")?.innerText==="Prazos"&&document.querySelectorAll(".lex-st-caso").length===40',5000,'voltou ao setor')});
  await passo('agentes: com a IA parada, a tela diz quem espera; tocar mostra como pedir',async()=>{
    srv.ia='sem_credito';await p.js('lexAgentes()');await p.ver('A IA está parada: acabou o crédito');await p.ver('Trabalham sozinhos');exigir(await p.js('document.querySelectorAll(".lex-st-lista.agentes button").length')===15,'os quinze agentes');await p.js('lexRolagem(0)');await p.espera(200);await foto('26-agentes');await medir(p,onde,'Agentes');
    await p.tocar('.lex-st-lista.agentes button','Redação');await p.ver('Parado agora');await p.ver('Como pedir');await p.espera(200);await foto('27-agente');await medir(p,onde,'um agente');await p.tocar('.lex-sheet [data-p]','Faz a contestação');await p.ate('document.getElementById("lex-chat-input")?.value==="Faz a contestação do João"',5000,'a frase no campo, sem enviar');srv.ia='disponivel'});
  await passo('sem servidor, os setores dizem que não leram, em vez de mostrar zero',async()=>{srv.falhar.add('/api/escritorio/setores');await p.js('lexSetores()');await p.ver('Não consegui ler agora');srv.falhar.clear();await p.tocar('[data-st]','Tentar de novo');await p.ver('Perícia marcada, quesitos')});
  await passo('Diário e tribunais: diz como lê e o que falta em cada tribunal, sem nome de variável',async()=>{
    await p.js('(()=>{const t=document.getElementById("toast");if(t){t.className="";t.style.display="none";setTimeout(()=>t.style.display="",6000)}})()');
    await p.js('lexOab()');await p.ver('pela OAB, pelo número de cada processo e pelo nome do advogado');await p.ver('Só com autorização do tribunal');const t=await p.texto();
    exigir(!/PJE_|MNI|servidor/.test(t),'nome técnico na tela');exigir(!/não dá ciência/.test(t),'promessa de ciência');exigir(await p.js('document.querySelectorAll(".lex-trib").length')===6&&await p.js('document.querySelectorAll("[data-trib=ligar]").length')===1,'só o liberado liga');
    await p.js('scrollTo(0,0)');await p.espera(200);await foto('14-tribunais');await medir(p,onde,'Diário e tribunais');});
  await passo('o advogado liga o tribunal: senha errada não guarda, certa liga, para e apaga',async()=>{
    await p.tocar('[data-trib=ligar]');await p.ver('Quem preenche é o próprio advogado');await p.espera(200);await foto('15-ligar-tribunal');await medir(p,onde,'ligar o tribunal');
    await p.escrever('#lex-trib-cpf','52998224725');await p.escrever('#lex-trib-senha','errada');await p.tocar('.lex-sheet .lex-oab-go');await p.ver('Marque a autorização');await p.js('document.getElementById("lex-trib-sim").click()');await p.tocar('.lex-sheet .lex-oab-go');
    await p.ver('não aceitou o CPF ou a senha');exigir(await p.js('document.getElementById("lex-trib-senha").value')==='','a senha sai do campo');
    await p.escrever('#lex-trib-senha','senha-de-mentira');await p.tocar('.lex-sheet .lex-oab-go');await p.ver('Ligado: TJDFT');await p.ver('2 intimações esperam');exigir(!/52998224725|529\.982|senha-de-mentira/.test(await p.js('document.documentElement.outerHTML')),'CPF ou senha na tela');
    await p.js('document.querySelector("[data-trib=parar]").scrollIntoView({block:"center"})');await p.espera(200);await foto('16-tribunal-ligado');await medir(p,onde,'tribunal ligado');
    await p.tocar('[data-trib=parar]');await p.ver('Parado por você');await p.tocar('[data-trib=apagar]');await p.ver('Toque de novo para apagar');await p.tocar('[data-trib=apagar]');await p.ver('Pronto para o advogado ligar');});
  // Todas as outras telas abrem, com título e caminho de volta, sem erro.
  const rotas=JSON.parse(await p.js('JSON.stringify(lexNav.rotas.map(r=>r.id))'));
  for(const r of [...rotas,'_equipe','_oab'])await passo('abrir a tela '+r,async()=>{await p.js(r==='_equipe'?'lexEquipe()':r==='_oab'?'lexOab()':'ir('+JSON.stringify(r)+')');await p.espera(450);const t=await p.js('document.getElementById("content").innerText');exigir(t.trim().length>20,'tela vazia');exigir(!/undefined|NaN|\[object/.test(t),'texto quebrado: '+(t.match(/.{0,30}(undefined|NaN|\[object).{0,30}/)||[''])[0]);if(p.celular)exigir(await p.js('!!document.querySelector(".lex-dock")&&!!document.querySelector(".lex-top")'),'sem cabeçalho ou barra');exigir(await p.js('document.documentElement.scrollWidth<=innerWidth+1'),'rola para o lado');if(['peticao','pericia','juris','trabalho','agenda','escritorio','recibos','autuacao','calendario','estatisticas','recepcao','_equipe','_oab'].includes(r)){await foto('tela-'+r);if(['trabalho','escritorio','recibos','_equipe','_oab'].includes(r))await medir(p,onde,'tela '+r)}});
  // ---------- Pedido com documentos: perícia bancária e análise tributária, do começo ao fim ----------
  const DOCS={'contrato-modelo.pdf':'CÉDULA DE CRÉDITO BANCÁRIO Nº 000123\nEmitente: Pessoa Inventada. Credor: Banco Exemplo S.A. Data de emissão: 10/03/2024\nValor total financiado: R$ 50.000,00  Número de parcelas: 48  Valor da parcela: R$ 1.850,00\nTaxa de juros: 2,10% ao mês e 28,32% ao ano. Custo Efetivo Total (CET): 2,65% a.m. / 36,87% a.a.\nTarifa de cadastro R$ 850,00.','extrato-modelo.txt':'EXTRATO BANCÁRIO da conta inventada. Saldo anterior 100,00. Lançamentos do mês e débito da parcela.','parcelamento-modelo.txt':'DEMONSTRATIVO DE CONSOLIDAÇÃO DO PARCELAMENTO\nNúmero da negociação: 1234567  Data de adesão: 05/02/2023\nPrincipal R$ 100.000,00  Multa R$ 20.000,00  Juros R$ 35.500,00  Encargo legal R$ 31.100,00\nValor total consolidado: R$ 186.600,00  Quantidade de parcelas: 60  Valor da parcela básica: R$ 3.110,00  Parcelas pagas: 14','foto-modelo.jpg':'imagem inventada','pacote-modelo.zip':'zip'};
  // O contrato vai em PDF de verdade, lido pelo mesmo leitor do servidor.
  const pdf=t=>{const l=t.split(/\n|  +/).map(x=>[...x].map(c=>c==='('||c===')'||c==='\\'?'\\'+c:c.charCodeAt(0)>126?'\\'+c.charCodeAt(0).toString(8).padStart(3,'0'):c).join('')),fluxo='BT /F1 11 Tf 50 780 Td 16 TL '+l.map(x=>'('+x+') Tj T*').join(' ')+' ET';
    const o=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>','<< /Length '+fluxo.length+' >>\nstream\n'+fluxo+'\nendstream','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
    let r='%PDF-1.4\n';const pos=o.map((x,i)=>{const n=r.length;r+=(i+1)+' 0 obj\n'+x+'\nendobj\n';return n}),x=r.length;return Buffer.from(r+'xref\n0 6\n0000000000 65535 f \n'+pos.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+x+'\n%%EOF\n','latin1')};
  for(const [n,t] of Object.entries(DOCS))writeFileSync(join(fotos,n),n.endsWith('.pdf')?pdf(t):t);
  const juntar=async(sel,...nomes)=>{escolha=null;await p.tocar(sel);const fim=Date.now()+5000;while(!escolha&&Date.now()<fim)await p.espera(50);exigir(escolha,'a escolha dos arquivos não abriu');exigir(escolha.mode==='selectMultiple','aceita vários arquivos');await p.c('DOM.setFileInputFiles',{files:nomes.map(n=>join(process.cwd(),fotos,n)),backendNodeId:escolha.backendNodeId})};
  await passo('novo pedido pelo Início: três documentos de uma vez, sem processo, e o que falta à vista',async()=>{
    srv.ia='sem_credito';await p.js('lexHome()');await p.tocar('.lex-trabalhos button','Novo pedido com documentos');await p.ver('O que você precisa');await p.espera(200);await foto('30-novo-pedido');await medir(p,onde,'novo pedido');
    await juntar('[data-pd="juntar"]','contrato-modelo.pdf','extrato-modelo.txt','pacote-modelo.zip');await p.ate('document.querySelectorAll(".lex-pd-docs .ok").length===2',9000,'dois documentos lidos');await p.ver('Não abro arquivo compactado');await p.ver('Contrato bancário · 1 página');await p.ver('A IA está parada agora');
    await p.ver('Parcela pela taxa do contrato');await p.tocar('[data-pd="soltar"]');await p.tocar('[data-pd="nao-tenho"]');await p.ver('Você disse que não tem');await p.js('document.querySelector("[data-pd-docs]").scrollIntoView({block:"start"})');await p.espera(200);await foto('31-documentos-juntos');await medir(p,onde,'documentos juntos')});
  await passo('mandar sem crédito na IA: o pedido fica na fila e a conta já aparece com memorial',async()=>{
    await p.tocar('[data-pd="mandar"]');await p.ver('Diga o que o LEX deve fazer.');await p.tocar('[data-pd="ideia"]','Confira se os juros');exigir(/Confira se os juros/.test(await p.js('document.querySelector("#lex-pd-texto").value')),'a frase entrou');await p.escrever('#lex-pd-quem','Pessoa Inventada do Teste');await p.espera(200);await foto('32-instrucao');await p.tocar('[data-pd="mandar"]');
    await p.ver('Esperando a IA');await p.ver('Na fila: começa sozinha quando a IA voltar');await p.ver('Pela taxa escrita, a parcela seria R$ 1.663,44');await p.js('lexRolagem(0)');await p.espera(250);await foto('33-pedido-na-fila');await medir(p,onde,'pedido na fila');
    await p.tocar('.lex-pd-lev .conta.atencao summary');await p.ver('Prova de consistência');await p.js('document.querySelector(".lex-pd-lev .conta.atencao").scrollIntoView({block:"start"})');await p.espera(200);await foto('34-memorial');await medir(p,onde,'memorial de cálculo')});
  await passo('a IA volta: o pedido começa sozinho, chega para revisão e é aprovado',async()=>{
    srv.entrega='RESUMO EXECUTIVO\nParecer inventado para o teste, sobre o contrato (D1).\nOBJETO E QUESITOS\nConferir a parcela cobrada.\nDOCUMENTOS ANALISADOS\nD1, contrato. D2, extrato.\nMETODOLOGIA\nTabela Price.\nANÁLISE TÉCNICA\nA taxa consta do contrato (D1) e do levantamento (C9).\nMEMORIAL DE CÁLCULO\nFontes: documentos D1 e C9. Critérios: taxa do contrato. Metodologia: fórmula Price, ordem das operações no levantamento. Provas de consistência: conferência do saldo final.\nRESPOSTAS AOS QUESITOS\nQuesito 1: respondido.\nCONCLUSÃO\nVer o levantamento.\nANEXOS\nContrato.';
    srv.ia='disponivel';await srv.recuperar();await p.js('lexPedidos()');await p.ver('Pronto para você conferir');await p.espera(200);await foto('35-meus-pedidos');await medir(p,onde,'meus pedidos');await p.tocar('.lex-pd-linha','Perícia bancária');await p.ver('Parecer inventado para o teste');await p.js('lexRolagem(0)');await p.espera(200);await foto('36-pronto');await medir(p,onde,'pedido pronto');
    await p.tocar('[data-pd="aprovar"]');await p.ver('Entrega conferida')});
  await passo('análise tributária: pede a certidão antes de começar, aceita "não tenho" e, se faltar dado, pergunta',async()=>{
    srv.entrega=null;srv.triagem={cabivel:false,motivos:'Falta saber se alguma parcela foi paga fora do acordo.',faltantes:['Comprovantes pagos fora do acordo']};
    await p.tocar('[data-pd="novo"]');await p.ver('O que você precisa');await p.tocar('[data-pd="tipo"]','Análise tributária');await juntar('[data-pd="juntar"]','parcelamento-modelo.txt','foto-modelo.jpg');await p.ate('document.querySelectorAll(".lex-pd-docs li").length===2&&!document.querySelector(".lex-pd-docs .lendo")',9000,'dois arquivos');await p.ver('Preciso dele para');
    await p.escrever('#lex-pd-texto','Veja se o parcelamento foi calculado certo');await p.tocar('[data-pd="mandar"]');await p.ver('Antes de mandar, falta');await p.espera(200);await foto('37-falta-documento');await medir(p,onde,'falta documento');await p.tocar('.lex-pd-lista .falta [data-pd="nao-tenho"]');await p.ver('Você disse que não tem');await p.tocar('[data-pd="mandar"]');
    await p.ver('Falta informação sua',15000);await p.ver('Comprovantes pagos fora do acordo');await p.ver('fecham com o consolidado');await p.js('lexRolagem(0)');await p.espera(200);await foto('38-falta-voce');await medir(p,onde,'falta você');
    srv.triagem=null;await p.tocar('[data-pd="seguir"]');await p.ver('ANÁLISE TRIBUTÁRIA INVENTADA',15000)});
  await passo('conversa: escolher vários arquivos no anexo leva ao pedido; o Início mostra os que esperam',async()=>{
    await p.js('lexChat("")');await juntar('#lex-attach-button','contrato-modelo.pdf','extrato-modelo.txt');await p.ver('O que você precisa');await p.ate('document.querySelectorAll(".lex-pd-docs .ok").length===2',9000,'dois documentos');await p.js('lexHome()');await p.ver('Seus pedidos');await p.js('document.querySelector("[data-s=pedidos]").scrollIntoView({block:"center"})');await p.espera(250);await foto('39-inicio-pedidos');await medir(p,onde,'Início com pedidos')});
  await passo('perícia e agente Tributário levam ao pedido',async()=>{await p.js('ir("pericia")');await p.ver('Contratos, extratos e planilhas do banco');await p.js('lexAgentes()');await p.tocar('[data-st-agente]','Tributário');await p.tocar('.lex-sheet [data-pedido]');await p.ate('document.querySelector("[data-t=tributaria]")?.getAttribute("aria-checked")==="true"',5000,'tributária escolhida')});
  await p.fechar();
}
// A entrada e a abertura têm de ser iguais às que estão no ar, ponto a ponto.
async function entradaIgual(){
  if(!noAr)return;const velho=await servir(noAr);
  for(const [ap,t] of Object.entries(TAM))for(const estado of ['entrada','abertura']){
    const imgs=[];for(const base of [velho.url,site.url]){
      const p=await novaPagina(chrome,{...t,servidor:novoServidor()});await p.ir(base+'/index.html');
      await p.espera(700);
      // Abertura parada no último quadro: sem os relógios dela, para comparar o desenho e não o instante.
      if(estado==='abertura')await p.js('document.getElementById("login-screen").style.display="none";window.setTimeout=()=>0;lexAbertura();document.querySelectorAll("#lex-abertura li").forEach(e=>e.classList.add("on","ok"));document.querySelector("#lex-abertura .barra span").style.width="100%"');
      await p.js('(()=>{const s=document.createElement("style");s.textContent="*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}";document.head.append(s)})()');await p.espera(100);
      imgs.push(await p.foto());await p.fechar();}
    writeFileSync(join(fotos,ap+'-'+estado+'-no-ar.png'),Buffer.from(imgs[0],'base64'));writeFileSync(join(fotos,ap+'-'+estado+'-nova.png'),Buffer.from(imgs[1],'base64'));
    const c=await novaPagina(chrome,{...t,servidor:novoServidor()});
    const dif=await c.js(`(async()=>{const px=async b=>{const i=new Image();i.src='data:image/png;base64,'+b;await i.decode();const k=document.createElement('canvas');k.width=i.width;k.height=i.height;const g=k.getContext('2d');g.drawImage(i,0,0);return g.getImageData(0,0,i.width,i.height).data};const[a,b]=[await px(${JSON.stringify(imgs[0])}),await px(${JSON.stringify(imgs[1])})];if(a.length!==b.length)return -1;let n=0;for(let i=0;i<a.length;i+=4)if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>6)n++;return n})()`);
    await c.fechar();nota(dif===0,ap,'tela de '+estado+' igual à que está no ar',dif===0?'':dif+' pontos diferentes');
  }
  velho.fechar();
}
// Carteira cheia: 1.000 processos no celular. Abre rápido, desce até o fim sozinha e acha pela busca.
async function carteiraCheia(){
  const onde='celular, 1.000 processos',srv=novoServidor({diario:1000}),p=await novaPagina(chrome,{...TAM.celular,servidor:srv});
  try{
    await entrar(p,site.url,'escuro');const t0=Date.now();await p.js('lexPubPor("fazer")');await p.ate('document.querySelectorAll(".lex-fz").length===40',9000,'primeira leva');const ms=Date.now()-t0;
    nota(ms<6000,onde,'abre a primeira tela',ms+' ms');
    const total=await p.js('Number(document.querySelector("[data-grupo=tempo] b").innerText)'),t1=Date.now();
    while(await p.js('document.querySelectorAll(".lex-fz").length')<total&&Date.now()-t1<20000){await p.js('document.querySelector("#lex-fz-lista [data-fz=mais]")?.scrollIntoView({block:"end"})');await p.espera(60)}
    nota(await p.js('document.querySelectorAll(".lex-fz").length')===total&&total>300,onde,'desce até o fim sem trocar de página',total+' cartões em '+(Date.now()-t1)+' ms');
    await p.js('scrollTo(0,0)');const alvo=await p.js('lexFazerDados().then(d=>d.grupos.conferir[200].numero)');await p.por('#lex-fz-q',alvo);await p.ate('document.querySelectorAll(".lex-fz").length>=1&&document.querySelectorAll(".lex-fz").length<4',4000,'achar pelo número');nota(true,onde,'acha pelo número em qualquer grupo');
    nota(!p.erros.length,onde,'sem erro na página',p.erros.slice(0,3).join(' // '));
  }catch(e){nota(false,onde,'carteira cheia',e.message)}
  await p.fechar();
}
try{await entradaIgual();await carteiraCheia();for(const a of Object.keys(TAM))for(const m of ['escuro','claro'])await caminhos(a,m)}
catch(e){nota(false,'teste','rodar até o fim',e.stack.split('\n').slice(0,3).join(' '))}
finally{chrome.fechar();site.fechar()}
if(process.env.FOTOS_NO_LOG){const c=await abrirChrome().catch(()=>null);if(c){const {readdirSync,readFileSync}=await import('node:fs'),p=await novaPagina(c,{largura:400,altura:400,servidor:novoServidor()});for(const f of readdirSync(fotos).filter(f=>f.endsWith('.png'))){const j=await p.js('(async()=>{const i=new Image();i.src="data:image/png;base64,'+readFileSync(join(fotos,f)).toString('base64')+'";await i.decode();const k=document.createElement("canvas");k.width=i.width;k.height=i.height;k.getContext("2d").drawImage(i,0,0);return k.toDataURL("image/webp",.82).split(",")[1]})()');console.log('FOTO '+f+' '+j)}c.fechar()}}
writeFileSync(join(fotos,'resultado.txt'),linhas.join('\n')+'\n');
console.log('\n'+(linhas.length-falhas)+' passaram, '+falhas+' falharam. Telas conferidas com '+processos.length+' processos inventados.');
process.exit(falhas?1:0);
