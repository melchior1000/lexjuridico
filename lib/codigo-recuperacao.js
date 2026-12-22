'use strict';
// Código de recuperação (sem e-mail): ao entrar pela primeira vez, ao trocar a
// senha ou ao usar o código, o LEX mostra UMA VEZ um código novo para a pessoa
// guardar. Esqueceu a senha? Digita o código, cria outra senha e recebe outro
// código. Guardamos só o resumo embaralhado (scrypt), como a senha.
const crypto=require('node:crypto');

// Sem letras e números que se confundem (O/0, I/1/L).
const ALFABETO='ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function erro(msg,status=400){return Object.assign(new Error(msg),{status})}
function gerarCodigo(){
  let s='';
  for(let i=0;i<12;i++)s+=ALFABETO[crypto.randomInt(0,ALFABETO.length)];
  return s.slice(0,4)+'-'+s.slice(4,8)+'-'+s.slice(8);
}
function normalizar(codigo){return String(codigo||'').toUpperCase().replace(/[^A-Z0-9]/g,'')}
function embaralhar(codigo){
  const sal=crypto.randomBytes(16).toString('hex');
  return 'scrypt$'+sal+'$'+crypto.scryptSync(normalizar(codigo),sal,32).toString('hex');
}
function confere(codigo,guardado){
  const [tipo,sal,esperado]=String(guardado||'').split('$');
  if(tipo!=='scrypt'||!sal||!esperado)return false;
  const calc=crypto.scryptSync(normalizar(codigo),sal,32);
  const alvo=Buffer.from(esperado,'hex');
  return alvo.length===calc.length&&crypto.timingSafeEqual(alvo,calc);
}

function createCodigoRecuperacao({
  localizar,     // async alvo -> {chave,tipo:'conta'|'perfil',id?,perfil?} | null
  lerResumo,     // async destino -> resumo guardado ou null
  gravarResumo,  // async (destino,resumo) -> grava (lança se o banco não confirmar)
  aplicarSenha,  // async (destino,senha) -> grava a senha nova (lança se falhar)
  senhaForte=()=>null,
  now=()=>Date.now(),
  novoCodigo=gerarCodigo,
  maxTentativas=5,
  bloqueioMs=15*60*1000
}={}){
  for(const [n,f] of Object.entries({localizar,lerResumo,gravarResumo,aplicarSenha}))if(typeof f!=='function')throw new Error('codigo-recuperacao: falta '+n);
  const erros=new Map();  // chave do pedido -> {n,desde}
  const cortes=new Map(); // conta -> momento da troca (sessões antigas caem)

  // Gera, grava (só o resumo) e devolve o código para mostrar uma vez.
  async function emitir(destino){
    const codigo=novoCodigo();
    await gravarResumo(destino,embaralhar(codigo));
    return codigo;
  }
  async function temCodigo(destino){return !!(await lerResumo(destino))}

  function chaveDoPedido(alvo){return alvo&&alvo.perfil?'perfil:'+alvo.perfil:'email:'+String(alvo&&alvo.email||'').trim().toLowerCase()}
  function bloqueado(chave){
    const e=erros.get(chave);if(!e)return false;
    if(now()-e.desde>bloqueioMs){erros.delete(chave);return false}
    return e.n>=maxTentativas;
  }
  function contarErro(chave){
    const e=erros.get(chave);
    if(!e||now()-e.desde>bloqueioMs)erros.set(chave,{n:1,desde:now()});else e.n++;
  }

  async function recuperar(alvo,codigo,novaSenha){
    const chave=chaveDoPedido(alvo);
    if(bloqueado(chave))throw erro('Muitas tentativas com código errado. Aguarde 15 minutos e tente de novo.',429);
    const destino=await localizar(alvo);
    const resumo=destino?await lerResumo(destino):null;
    // Mesma resposta para acesso inexistente, sem código ou código errado.
    if(!destino||!resumo||!confere(codigo,resumo)){contarErro(chave);throw erro('Código de recuperação incorreto. Confira as letras e os números.',400)}
    // Senha fraca não conta como erro de código: a pessoa corrige e tenta de novo.
    const fraca=senhaForte(novaSenha);if(fraca)throw erro(fraca,400);
    await aplicarSenha(destino,String(novaSenha));
    erros.delete(chave);
    if(destino.tipo==='conta'&&destino.id)cortes.set(destino.id,now());
    // O código usado deixa de valer: entra um novo no lugar.
    const novo=await emitir(destino);
    return{ok:true,tipo:destino.tipo,codigoRecuperacao:novo};
  }

  // Token de conta emitido até a recuperação deixa de valer.
  function barradoConta(id,ts){const c=cortes.get(id);return c!==undefined&&Number(ts)<=c}

  return{emitir,temCodigo,recuperar,barradoConta};
}

module.exports={createCodigoRecuperacao,gerarCodigo,normalizar,embaralhar,confere,ALFABETO};
