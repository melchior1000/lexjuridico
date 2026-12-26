'use strict';
// Documento que o advogado manda pelo Telegram ou pelo WhatsApp.
//
// arquivoDaEvolution: acha o arquivo dentro da mensagem do WhatsApp. A Evolution entrega o conteúdo em
// data.message.base64 (webhook com base64 ligado); o LEX só olhava dentro de documentMessage e na raiz,
// então todo arquivo do advogado caía em "Configure base64: true" mesmo com tudo configurado. Sem o
// conteúdo na mensagem, pede à própria Evolution pelo identificador da mensagem.
// Ler, achar o caso e levar ao setor (com ou sem IA) é da mesa do escritório (lib/mesa-telegram.js).
const MAX_BYTES=100*1024*1024;

function conteudoDaMensagem(body){
  const data=body?.data||body||{},m=data.message||{};
  const doc=m.documentMessage||m.documentWithCaptionMessage?.message?.documentMessage,img=m.imageMessage,audio=m.audioMessage;
  const parte=doc||img||audio;
  if(!parte)return null;
  const base64=[m.base64,parte.base64,parte.audioBase64,data.base64,body?.base64].find(x=>typeof x==='string'&&x.length>8)||'';
  const mime=String(parte.mimetype||(img?'image/jpeg':audio?'audio/ogg':'application/octet-stream'));
  return{tipo:doc?'documento':img?'imagem':'audio',base64,mime,nome:doc?(doc.fileName||doc.title||'documento'+(/pdf/.test(mime)?'.pdf':'')):img?'foto.jpg':'audio.ogg',legenda:String(parte.caption||'').trim(),key:data.key||null};
}
async function arquivoDaEvolution(body,{buscar}={}){
  const c=conteudoDaMensagem(body);
  if(!c)return null;
  let b64=c.base64;
  if(!b64&&typeof buscar==='function'&&c.key?.id){try{const r=await buscar(c.key);if(typeof r?.base64==='string')b64=r.base64}catch{b64=''}}
  const buffer=b64?Buffer.from(b64.replace(/^data:[^,]*,/,''),'base64'):null;
  const{base64,...resto}=c;void base64;
  return{...resto,buffer:buffer&&buffer.length&&buffer.length<=MAX_BYTES?buffer:null,grandeDemais:!!buffer&&buffer.length>MAX_BYTES};
}

module.exports={conteudoDaMensagem,arquivoDaEvolution};
