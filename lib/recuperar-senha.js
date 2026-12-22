'use strict';
// "Esqueceu a senha?" de verdade: código de 6 dígitos, de uso único, enviado ao
// e-mail cadastrado e válido por 15 minutos. Serve para as contas individuais
// (e-mail) e para o login do Administrador (e-mail de recuperação do servidor).
// Guarda só o resumo (hash) do código, em memória; um reinício só obriga a pedir outro.
const crypto=require('node:crypto');

const MSG_PEDIDO='Se houver uma conta com esse acesso, enviamos um código de 6 dígitos para o e-mail cadastrado. Ele vale por 15 minutos.';

function erro(msg,status=400){return Object.assign(new Error(msg),{status})}
function resumo(codigo,sal){return crypto.createHash('sha256').update(sal+'|'+String(codigo)).digest()}

function createRecuperacaoSenha({
  localizar,              // async alvo -> {chave,email,tipo:'conta'|'perfil',id?,perfil?} | null
  aplicar,                // async (destino,novaSenha) -> grava a senha nova (lança se falhar)
  enviarEmail,            // async {para,codigo,minutos} -> true quando o provedor aceitou
  emailConfigurado=()=>true,
  senhaForte=()=>null,
  now=()=>Date.now(),
  gerarCodigo=()=>String(crypto.randomInt(0,1000000)).padStart(6,'0'),
  validadeMs=15*60*1000,
  intervaloMs=60*1000,
  maxPorHora=5,
  maxTentativas=5
}={}){
  if(typeof localizar!=='function'||typeof aplicar!=='function'||typeof enviarEmail!=='function')throw new Error('recuperar-senha: dependências ausentes');
  const pedidos=new Map();   // chave -> {resumo,sal,expira,tentativas}
  const historico=new Map(); // chave -> [horários dos pedidos na última hora]
  const cortes=new Map();    // conta -> momento da troca (sessões antigas caem)

  async function pedir(alvo){
    // Checa o envio antes de procurar a conta: a resposta não revela se o e-mail existe.
    if(!emailConfigurado())throw erro('O envio de e-mail ainda não está configurado neste servidor do LEX. Fale com o suporte do LEX.',503);
    const destino=await localizar(alvo);
    if(!destino||!destino.email)return{ok:true,msg:MSG_PEDIDO};
    const t=now();
    const hist=(historico.get(destino.chave)||[]).filter(x=>t-x<3600*1000);
    if(hist.length&&t-hist[hist.length-1]<intervaloMs)throw erro('Aguarde 1 minuto antes de pedir outro código.',429);
    if(hist.length>=maxPorHora)throw erro('Muitos pedidos de código para este acesso. Tente de novo daqui a 1 hora.',429);
    const codigo=gerarCodigo();
    const sal=crypto.randomBytes(12).toString('hex');
    let aceito=false;
    try{aceito=await enviarEmail({para:destino.email,codigo,minutos:Math.round(validadeMs/60000)})===true}
    catch(e){throw erro('Não consegui enviar o e-mail com o código agora. Tente de novo em alguns minutos.',502)}
    if(!aceito)throw erro('Não consegui enviar o e-mail com o código agora. Tente de novo em alguns minutos.',502);
    hist.push(t);historico.set(destino.chave,hist);
    // Um código novo invalida o anterior.
    pedidos.set(destino.chave,{resumo:resumo(codigo,sal),sal,expira:t+validadeMs,tentativas:0});
    return{ok:true,msg:MSG_PEDIDO};
  }

  async function redefinir(alvo,codigoInformado,novaSenha){
    const destino=await localizar(alvo);
    const p=destino&&pedidos.get(destino.chave);
    const t=now();
    if(!p||p.expira<t){if(p)pedidos.delete(destino.chave);throw erro('Código inválido ou vencido. Peça um código novo.',400)}
    const informado=String(codigoInformado||'').replace(/\D/g,'');
    const certo=informado.length===6&&crypto.timingSafeEqual(resumo(informado,p.sal),p.resumo);
    if(!certo){
      p.tentativas++;
      if(p.tentativas>=maxTentativas){pedidos.delete(destino.chave);throw erro('Código bloqueado depois de várias tentativas erradas. Peça um código novo.',429)}
      throw erro('Código incorreto. Confira o e-mail e digite os 6 números.',400);
    }
    // Senha fraca não gasta o código: a pessoa corrige e tenta de novo.
    const fraca=senhaForte(novaSenha);if(fraca)throw erro(fraca,400);
    await aplicar(destino,String(novaSenha));
    pedidos.delete(destino.chave);
    if(destino.tipo==='conta'&&destino.id)cortes.set(destino.id,t);
    return{ok:true,tipo:destino.tipo};
  }

  // Token de conta emitido até a troca de senha deixa de valer.
  function barradoConta(id,ts){const c=cortes.get(id);return c!==undefined&&Number(ts)<=c}

  return{pedir,redefinir,barradoConta,MSG_PEDIDO};
}

module.exports={createRecuperacaoSenha,MSG_PEDIDO};
