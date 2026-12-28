// Endereço do servidor do LEX (a parte que fica ligada o tempo todo).
// Trocar de hospedagem (Render -> Railway, ou voltar) = mudar a linha de LEX_API_URL e o
// destino do repasse em vercel.json (um teste confere que os dois são iguais) e publicar.
window.LEX_API_URL = 'https://lex-juridico.onrender.com';
// Endereços antigos que algum aparelho possa ter guardado no campo "Servidor" da entrada:
// quando o servidor muda, o aparelho passa a usar o endereço novo sem precisar apagar nada.
window.LEX_SERVIDORES_ANTIGOS = [];

/* Segundo caminho até o servidor.
 * A tela fica num endereço e o servidor em outro; navegador, bloqueador ou rede que barra essa ligação
 * deixava a pessoa sem entrar ("Não foi possível conectar", 27/12/2026). Quando o pedido direto não sai,
 * a tela confere se o repasse do próprio endereço (vercel.json: /servidor/api/...) chega ao LEX e passa a
 * usá-lo. Só troca por falha de ligação; resposta do servidor, qualquer que seja, vale como está. */
(function(){
'use strict';
const w=window,API=String(w.LEX_API_URL||'').replace(/\/$/,''),REPASSE='/servidor',pedir=w.fetch;
if(!API||typeof pedir!=='function')return;
const direto=(u,o)=>pedir.call(w,u,o),desviar=u=>REPASSE+u.slice(API.length);
let reserva=false,conferindo=null,voltarEm=0;
const servidorResponde=async u=>{const c=new AbortController(),t=setTimeout(()=>c.abort(),8000);
  try{const r=await direto(u,{cache:'no-store',signal:c.signal});return r.ok&&/^\s*Lex OK/i.test(await r.text())}catch{return false}finally{clearTimeout(t)}};
// Um teste só por vez, mesmo com vários pedidos falhando juntos.
const temReserva=()=>conferindo||(conferindo=servidorResponde(REPASSE+'/api/ping').then(ok=>{if(ok){reserva=true;voltarEm=Date.now()+300000}return ok}).finally(()=>{conferindo=null}));
// De cinco em cinco minutos vê se o caminho direto voltou.
const tentarVoltar=()=>{if(Date.now()<voltarEm)return;voltarEm=Date.now()+300000;servidorResponde(API+'/api/ping').then(ok=>{if(ok)reserva=false})};
// Pedido que grava pode ter chegado antes de a ligação cair: não é repetido. Entrar pode repetir.
const podeRepetir=(u,o)=>/^(GET|HEAD)$/i.test(o?.method||'GET')||u===API+'/api/login';
w.fetch=async function(u,o){
  if(typeof u!=='string'||!u.startsWith(API+'/api/'))return direto(u,o);
  if(reserva){tentarVoltar();return direto(desviar(u),o)}
  try{return await direto(u,o)}
  catch(e){
    const ping=u===API+'/api/ping';
    if((e?.name==='AbortError'||e?.name==='TimeoutError'||o?.signal?.aborted)&&!ping)throw e;
    if(!await temReserva()||o?.signal?.aborted)throw e;
    if(podeRepetir(u,o))return direto(desviar(u),o);
    throw new TypeError('A ligação falhou no meio do pedido e o LEX já passou para o caminho reserva. Confira se ele foi feito antes de tentar de novo.');
  }
};
w.lexLigacao={get reserva(){return reserva}};
})();
