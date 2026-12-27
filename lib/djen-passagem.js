'use strict';
// Leitura do Diário (DJEN) por São Paulo, sem chave para ninguém copiar.
//
// O DJEN recusa (403) quem chama de fora do Brasil, e o servidor do LEX roda nos EUA. As telas do
// LEX já ficam na Vercel, com função em São Paulo (vercel.json, gru1): api/djen/comunicacao.js
// repassa a leitura de lá. Para a passagem só atender ao LEX, cada pedido leva um recibo de uso
// único; a função pergunta ao próprio servidor do LEX se o recibo é dele e se é para aquele pedido
// (rota pública /api/djen/recibo, que só responde sim ou não). O recibo vence em 2 minutos.
//
// Alternativa antiga, ainda válida: DJEN_BASE + DJEN_GATEWAY_KEY nas duas pontas.
// Desligar a passagem: LEX_DJEN_DIRETO=1 no servidor.
const crypto=require('node:crypto');

const BASE_PASSAGEM='https://lexjuridico.vercel.app/api/djen';
// Endereço do servidor para a função perguntar. Tem que ser o mesmo de lex-servidor.js (o teste
// confere): mudou de hospedagem, muda nos dois.
const SERVIDOR_LEX='https://lex-juridico.onrender.com';
const CAMPOS=Object.freeze(['numeroOab','ufOab','nomeAdvogado','dataDisponibilizacaoInicio','dataDisponibilizacaoFim','pagina','itensPorPagina']);
// Só entra no pedido quando vem preenchido: assim as duas pontas se entendem mesmo com uma publicada antes da outra.
const OPCIONAIS=Object.freeze(['numeroProcesso']);
const FORMATO=/^[A-Za-z0-9_-]{43}$/;

// O pedido em forma única, para as duas pontas compararem a mesma coisa.
function pedidoCanonico(params){
  const ler=typeof params?.get==='function'?k=>params.get(k):k=>params?.[k];
  const parte=k=>k+'='+encodeURIComponent(String(ler(k)??'').trim());
  return[...CAMPOS.map(parte),...OPCIONAIS.filter(k=>String(ler(k)??'').trim()).map(parte)].join('&');
}
function reciboValido(v){return typeof v==='string'&&FORMATO.test(v)}

function createPassagem({base=BASE_PASSAGEM,validadeMs=2*60*1000,maximo=500,now=()=>Date.now()}={}){
  const abertos=new Map(); // recibo -> {pedido, vence}
  function limpar(){
    const t=now();
    for(const [k,v] of abertos)if(v.vence<=t)abertos.delete(k);
    while(abertos.size>=maximo)abertos.delete(abertos.keys().next().value);
  }
  function emitir(params){
    limpar();
    const recibo=crypto.randomBytes(32).toString('base64url');
    abertos.set(recibo,{pedido:pedidoCanonico(params),vence:now()+validadeMs});
    return recibo;
  }
  // Vale uma vez: errou o pedido ou venceu, o recibo também morre.
  function conferir(recibo,pedido){
    if(!reciboValido(recibo))return false;
    const achado=abertos.get(recibo);
    if(!achado)return false;
    abertos.delete(recibo);
    return achado.vence>now()&&achado.pedido===String(pedido||'');
  }
  return{base,emitir,conferir};
}
module.exports={BASE_PASSAGEM,SERVIDOR_LEX,CAMPOS,pedidoCanonico,reciboValido,createPassagem};
