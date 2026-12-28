/* LEX — troca sozinho para a versão nova.
 * A tela que ficou aberta no celular continuava com o programa antigo depois de cada publicação (visto em
 * 27/12/2026: o servidor já era o novo e a tela, não). Aqui ela pergunta qual é a versão no ar (versao.json) e
 * recarrega na mesma tela quando ninguém está usando; se houver algo em andamento, mostra um botão e espera.
 * Só nessa troca, na mesma aba e em até um minuto, a pessoa que já tinha entrado continua dentro. Abrir ou
 * recarregar o LEX por conta própria segue pedindo a senha, como sempre. */
(function(){
'use strict';
const w=window,d=document;
const minha=(/[?&]v=(\w+)/.exec(d.querySelector('script[src^="office-ui.js"]')?.getAttribute('src')||'')||[])[1]||'';
const PARADO=45000,ENTRE=60000,CHAVE='lex_versao_tentada',TROCA='lex_versao_troca',PRAZO=60000;
let nova='',olhou=0,toque=Date.now(),enviando=0,lendo=false;

const dentro=()=>{try{return typeof usuarioAtivo!=='undefined'&&!!usuarioAtivo}catch{return false}};
const naEntrada=()=>{const e=d.getElementById('login-screen');return !!e&&getComputedStyle(e).display!=='none'};
let retomando=false;
try{const em=Number(sessionStorage.getItem(TROCA));sessionStorage.removeItem(TROCA);retomando=em>0&&Math.abs(Date.now()-em)<PRAZO}catch{/* sem armazenamento: pede a senha */}
// Enquanto a página nova monta, a entrada não aparece à toa. index.html tira a classe ao terminar.
if(retomando){d.documentElement.classList.add('lex-retomando');const e=d.createElement('style');e.textContent='html.lex-retomando #login-screen{display:none!important}';d.head.append(e)}
if(/[?&]versao=/.test(w.location.search||''))w.history.replaceState(null,'',w.location.pathname+w.location.hash);

// Envio em andamento (arquivo subindo, ordem ao LEX) não pode ser cortado no meio.
const pedir=w.fetch;
if(typeof pedir==='function')w.fetch=function(u,o){
  const envia=!/^(GET|HEAD)$/i.test(o?.method||u?.method||'GET'),r=pedir.apply(this,arguments);
  if(envia&&r?.finally){enviando++;const fim=()=>{enviando--};r.then(fim,fim)}
  return r;
};
const visivel=e=>!!(e&&(e.offsetParent!==null||getComputedStyle(e).position==='fixed'));
function ocupado(voltou){
  if(enviando>0||d.getElementById('lex-pending'))return true;
  if(naEntrada())return !!d.getElementById('login-senha')?.value;
  if(d.querySelector('.lex-sheet,.modal-overlay.open'))return true;
  // Campo vazio com o cursor só conta enquanto a pessoa está ali, não quando ela acabou de voltar.
  const f=d.activeElement;if(!voltou&&f&&(f.isContentEditable||/^(TEXTAREA|SELECT)$/.test(f.tagName)||f.tagName==='INPUT'&&!/^(button|submit|checkbox|radio)$/.test(f.type)))return true;
  for(const e of d.querySelectorAll('input,textarea')){
    if(e.type==='file'){if(e.files?.length)return true;continue}
    if(/^(hidden|button|submit|checkbox|radio|range)$/.test(e.type)||!visivel(e))continue;
    if(e.value&&e.value!==e.defaultValue)return true;
  }
  return false;
}
const jaTentou=()=>{try{return sessionStorage.getItem(CHAVE)===nova}catch{return false}};
function trocar(){
  const repetida=jaTentou();try{sessionStorage.setItem(CHAVE,nova);if(dentro())sessionStorage.setItem(TROCA,String(Date.now()))}catch{}
  // Se recarregar não bastou, o navegador guardou a página antiga: pede com endereço diferente.
  if(repetida)w.location.replace(w.location.pathname+'?versao='+encodeURIComponent(nova)+w.location.hash);else w.location.reload();
}
function faixa(){
  if(d.getElementById('lex-versao-nova'))return;
  if(naEntrada())return; // a entrada não muda
  const x=d.createElement('div'),t=d.createElement('span'),b=d.createElement('button');
  x.id='lex-versao-nova';x.setAttribute('role','status');t.textContent='Saiu uma versão nova do LEX.';
  b.type='button';b.textContent='Atualizar';b.onclick=()=>{
    if(ocupado()&&!b.dataset.certeza){b.dataset.certeza='1';t.textContent='Há algo escrito ou sendo enviado nesta tela. Termine antes, ou atualize e perca isso.';b.textContent='Atualizar assim mesmo';return}
    trocar();
  };
  x.append(t,b);d.body.append(x);
}
// voltou: a pessoa acabou de voltar para o LEX, é a melhor hora de trocar.
function resolver(voltou){
  if(!nova||d.hidden)return;
  if(!jaTentou()&&!ocupado(voltou)&&(voltou||Date.now()-toque>PARADO))return trocar();
  faixa();
}
async function olhar(voltou=false){
  if(!minha||d.hidden||lendo)return;
  if(nova)return resolver(voltou);
  if(Date.now()-olhou<(voltou?3000:ENTRE))return;
  olhou=Date.now();lendo=true;
  try{const r=await pedir.call(w,'versao.json?t='+Date.now(),{cache:'no-store'});const v=r.ok?String((await r.json())?.v||''):'';if(/^\w{6,20}$/.test(v)&&v!==minha)nova=v}
  catch{/* sem internet: pergunta de novo depois */}
  finally{lendo=false}
  resolver(voltou);
}
d.addEventListener('visibilitychange',()=>{if(!d.hidden)olhar(true)});
w.addEventListener('pageshow',e=>{if(e.persisted)olhar(true)});
['touchstart','click','keydown'].forEach(n=>d.addEventListener(n,()=>{toque=Date.now();if(!nova)olhar()},{passive:true,capture:true}));
setInterval(()=>olhar(),15000);
setTimeout(()=>olhar(true),1500);
w.lexVersao={minha,olhar,ocupado,retomar(){const r=retomando;retomando=false;return r},get nova(){return nova}};
})();
