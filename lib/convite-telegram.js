'use strict';
// Aviso do LEX para o próprio titular, na conversa cadastrada: quem não escreve há uma semana recebe uma
// mensagem para tocar e cair na conversa certa, sem depender de link. No máximo uma a cada 30 dias.
const CHAVE='lex_telegram_convite_v1',DIA=86400000;
const TEXTO='O LEX está ouvindo você por aqui. Responda "oi" nesta conversa para testar: eu respondo na hora.\n\nDepois é só mandar o documento ou a ordem, do seu jeito.';
async function convidarTitular({records,enviar,ultimaMensagemEm=null,now=()=>Date.now(),log=()=>{}}={}){
  const falou=Date.parse(ultimaMensagemEm||'')||0;
  if(falou&&now()-falou<7*DIA)return{enviado:false,motivo:'conversa_ativa'};
  const antes=Date.parse((await records.read(CHAVE))?.value?.em||'')||0;
  if(antes&&now()-antes<30*DIA)return{enviado:false,motivo:'ja_enviado'};
  if(!await enviar(TEXTO)){log('[Telegram] aviso de teste ao titular nao foi aceito pelo Telegram.');return{enviado:false,motivo:'recusado'}}
  await records.change(CHAVE,()=>({em:new Date(now()).toISOString()}));
  log('[Telegram] aviso de teste entregue na conversa do titular.');
  return{enviado:true};
}
module.exports={convidarTitular,CHAVE,TEXTO};
