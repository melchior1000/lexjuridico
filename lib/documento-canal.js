'use strict';
// Documento que o advogado manda pelo Telegram ou pelo WhatsApp.
//
// arquivoDaEvolution: acha o arquivo dentro da mensagem do WhatsApp. A Evolution entrega o conteúdo em
// data.message.base64 (webhook com base64 ligado); o LEX só olhava dentro de documentMessage e na raiz,
// então todo arquivo do advogado caía em "Configure base64: true" mesmo com tudo configurado. Sem o
// conteúdo na mensagem, pede à própria Evolution pelo identificador da mensagem.
//
// receberSemIa: o que dá para fazer sem IA (sem crédito, sem chave ou falha da IA): ler o texto do PDF
// ou do Word, achar o processo pelo número e guardar o texto na ficha. O que não foi lido é dito.
const crypto=require('node:crypto');
const Documentos=require('./documentos-processo');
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

const porqueSemIa=motivo=>({teto:'o gasto de IA do mês chegou ao limite',sem_credito:'a conta de IA está sem crédito',sem_chave:'a IA não está ligada neste servidor',falha:'a IA não respondeu agora'}[motivo]||'a IA está pausada');
async function receberSemIa({nome,mime,buffer,legenda,origem,processos,records,motivo,lerDocx,pdfParser}={}){
  const leitura=await Documentos.lerTexto({nome,mimeType:mime,buffer,lerDocx,pdfParser}),pausa=porqueSemIa(motivo);
  const imagem=/^image\//.test(String(mime||''))||/\.(png|jpe?g|webp)$/i.test(String(nome||''));
  if(!leitura.ok){
    if(imagem)return{ok:false,leitura,texto:'Recebi a foto, mas não li o que está escrito nela. A leitura de foto usa a IA, e '+pausa+'. Se tiver o PDF ou o Word do documento, mande: esses eu leio sem IA.'};
    const digitalizado=/digitalizado/.test(leitura.motivo||'');
    return{ok:false,leitura,texto:'Recebi '+nome+', mas não consegui ler. '+(digitalizado?'É um PDF digitalizado (foto do papel), sem texto dentro. Ler imagem depende da IA, e '+pausa+'. Mande o Word ou o PDF gerado direto do editor.':leitura.motivo)};
  }
  const achados=Documentos.processosCitados((legenda||'')+'\n'+nome+'\n'+leitura.texto,processos);
  const lido='Recebi '+nome+' e li '+(leitura.paginas?leitura.paginas+(leitura.paginas===1?' página':' páginas'):'o texto todo')+'.',depois='A análise está parada porque '+pausa+'. Prazo, publicação e busca de processo continuam funcionando.';
  if(achados.length===1){
    const p=achados[0],sha256=crypto.createHash('sha256').update(buffer).digest('hex');
    let guardado=null;try{guardado=await Documentos.guardar(records,{processo_id:p.id,nome,mimeType:mime,sha256,origem,leitura})}catch{guardado=null}
    return{ok:true,leitura,processo:p,guardado:!!guardado,texto:lido+' Ele cita o processo '+(p.nome||p.numero)+(p.nome&&p.numero?', '+p.numero:'')+'. '+(guardado?'Guardei o texto na ficha desse processo.':'Não consegui guardar o texto. Mande de novo daqui a pouco.')+' '+depois};
  }
  const qual=achados.length?'Ele cita '+achados.length+' processos seus: '+achados.slice(0,3).map(p=>p.nome||p.numero).join('; ')+'. Não guardei. Abra o processo certo no LEX e anexe por lá.':'Não achei nele o número de nenhum processo seu, então não guardei. Abra o processo no LEX e anexe por lá.';
  return{ok:true,leitura,processo:null,guardado:false,texto:lido+' '+qual+' '+depois};
}
module.exports={conteudoDaMensagem,arquivoDaEvolution,receberSemIa,porqueSemIa};
