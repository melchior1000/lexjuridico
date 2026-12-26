'use strict';

// Extrai somente texto que o operador declarou como mensagem exata.
// Sem IA, o LEX não tenta interpretar intenção livre nem inventa resposta.
function directReplyFromCommand(command){
  const raw=String(command||'').trim();
  if(!raw)return null;
  const colon=raw.match(/^(?:responda|responder|diga|mande|envie|enviar|fale)\b(?:\s+(?:a|ao|à)\s+\S+)?(?:\s+(?:exatamente|literalmente))?\s*:\s*([\s\S]+)$/i);
  if(colon?.[1]?.trim())return colon[1].trim();
  const quoted=raw.match(/^(?:responda|responder|diga|mande|envie|enviar|fale)\b[\s\S]{0,180}?[“"]([\s\S]+?)[”"]\s*$/i);
  if(quoted?.[1]?.trim())return quoted[1].trim();
  return null;
}

function noCreditMessage(){
  return 'A IA está sem crédito e não escreveu a mensagem. Para responder agora, dê o texto pronto. Exemplo: responda exatamente: recebi os documentos e retorno em seguida.';
}

module.exports={directReplyFromCommand,noCreditMessage};
