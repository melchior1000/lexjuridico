'use strict';
// Recebimento de documento de ponta a ponta com arquivos de verdade: PDF com texto, PDF digitalizado,
// Word e foto, pelo Telegram, pelo WhatsApp e pela leitura usada na tela. Conteúdo todo inventado.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const JSZip=require('jszip');
const {source}=require('./runtime');
const canal=require('../lib/documento-canal');
const {escritorio:mesaDeMentira}=require('./apoio/telegram-de-mentira');
const Documentos=require('../lib/documentos-processo');

function numero(seq){const s=String(seq).padStart(7,'0'),r=98n-BigInt(s+'2026'+'813'+'0001'+'00')%97n;return s+'-'+String(r).padStart(2,'0')+'.2026.8.13.0001'}
const N1=numero(1000101),N2=numero(1000102);
const PROCESSOS=[{id:'p1',nome:'Cliente Modelo Um x Banco Exemplo',numero:N1,status:'ATIVO'},{id:'p2',nome:'Cliente Modelo Dois x Loja Exemplo',numero:N2,status:'ATIVO'}];
const linhas=n=>['Processo '+n,'Cliente Modelo Um, autor, vem contestar os encargos cobrados pelo Banco Exemplo.','O contrato previa taxa menor que a aplicada nas parcelas de janeiro a junho.','Pede a revisao do contrato, a devolucao do valor pago a mais e a condenacao em custas.','Nestes termos, pede deferimento. Texto inventado para teste.'];

function pdf(objs){let out='%PDF-1.4\n';const pos=[];objs.forEach((o,i)=>{pos.push(Buffer.byteLength(out,'latin1'));out+=(i+1)+' 0 obj\n'+o+'\nendobj\n'});const x=Buffer.byteLength(out,'latin1');
  out+='xref\n0 '+(objs.length+1)+'\n0000000000 65535 f \n'+pos.map(p=>String(p).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+(objs.length+1)+' /Root 1 0 R >>\nstartxref\n'+x+'\n%%EOF';return Buffer.from(out,'latin1')}
const fluxo=s=>'<< /Length '+s.length+' >>\nstream\n'+s+'\nendstream';
const pdfTexto=t=>pdf(['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',fluxo('BT /F1 11 Tf 50 780 Td 16 TL '+t.map(l=>'('+l.replace(/[()\\]/g,'\\$&')+') Tj T*').join(' ')+' ET'),'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']);
const pdfDigitalizado=()=>pdf(['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /XObject << /Im1 5 0 R >> >> >>',fluxo('q 595 0 0 842 0 0 cm /Im1 Do Q'),'<< /Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 4 >>\nstream\n@@@@\nendstream']);
async function word(t){const z=new JSZip();z.file('[Content_Types].xml','<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  z.file('word/document.xml','<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+t.map(l=>'<w:p><w:r><w:t>'+l+'</w:t></w:r></w:p>').join('')+'</w:body></w:document>');return z.generateAsync({type:'nodebuffer'})}
const FOTO=Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==','base64');
const DOCX='application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// O caminho de verdade do bot.js: entrada do Telegram e do WhatsApp até a mesa e a resposta ao advogado.
function escritorio({arquivos={},buscar}={}){
  const e=mesaDeMentira({credito:false,leitoresReais:true,processos:structuredClone(PROCESSOS),arquivos:new Map(Object.entries(arquivos))}),enviados=[];
  const c=vm.createContext({console:{log(){},warn(){},error(){}},Buffer,encodeURIComponent,String,Number,Math,URL,process:{env:{LEX_OPERATOR_WHATSAPP:'5500000000001'}},documentoCanal:canal,processos:PROCESSOS,mesaTelegram:e.mesa,
    getMem:()=>({hist:[]}),andamentoConversa:{fecharJanela:async()=>{}},EVO_INST:'LEX',EVO_URL:'https://evo.invalid',EVO_KEY:'x',CHAT_ID:'123',
    env:async t=>{enviados.push(t);return true},isTelegramOwner:()=>true,telegramReception:{ownerCommand:async()=>false},
    claimWhatsappEvent:async()=>true,isWhatsappOperator:()=>true,handleWhatsappOperatorCommand:async()=>false,evolutionEndpoint:(u,p)=>u+'/'+p,requestJson:buscar||(async()=>({})),_lexConversaAtiva:()=>false});
  const corte=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)));
  vm.runInContext(corte('async function adapterTelegram(','// ── EVOLUTION (WhatsApp) adapter')+corte('async function adapterEvolution(','\n// ═'),c);
  // Mesmo repasse de processarMensagem para o operador.
  let n=0;c.processarMensagem=async(ctx,d)=>{const a=d.arquivo||d.imagem;return a?e.mesa.receber({...ctx,perfil:'admin'},{message_id:ctx.eventId||'w'+(++n),nome:a.nome,mime:a.mime,midia:d.imagem?'foto':'documento',legenda:a.legenda,buffer:a.buffer,file_id:a.origem_id}):enviados.push('texto:'+d.texto)};
  const ultima=()=>e.mensagens.at(-1)?.texto||enviados.at(-1);
  return{e,enviados,ultima,guardados:async()=>(await e.records.list('lex_documento:')),
    telegram:async o=>{await c.adapterTelegram({chat:{id:123,type:'private'},from:{id:123},message_id:++n,...o});await e.mesa.ocioso()},
    whatsapp:async(message,id='m'+(++n))=>{await c.adapterEvolution({data:{key:{id,remoteJid:'5500000000001@s.whatsapp.net'},message}});await e.mesa.ocioso()}};
}
const tg=(nome,mime,id='a')=>({document:{file_id:id,file_name:nome,mime_type:mime,file_size:1000}});

test('PDF com texto: lê, acha o processo pelo número e guarda, pelos dois canais',async()=>{
  const b=pdfTexto(linhas(N1));
  const t=escritorio({arquivos:{a:b}});await t.telegram(tg('contestacao.pdf','application/pdf'));
  assert.match(t.ultima(),/do caso Cliente Modelo Um x Banco Exemplo|Cliente Modelo Um/);
  let g=await t.guardados();
  assert.equal(g.length,0,'sem saber o tipo, pergunta antes de guardar');
  t.e.ctx={...t.e.ctx,chatId:'123'};await t.e.toca('Só guardar no caso');g=await t.guardados();
  assert.equal(g.length,1);assert.equal(g[0].processo_id,'p1');assert.match(g[0].texto,/revisao do contrato/);
  const w=escritorio();await w.whatsapp({documentMessage:{fileName:'contestacao.pdf',mimetype:'application/pdf'},base64:b.toString('base64')});
  assert.match(w.ultima(),/Cliente Modelo Um/);
});
test('Word: lê pelos dois canais, com e sem legenda',async()=>{
  const b=await word(linhas(N2));
  const t=escritorio({arquivos:{a:b}});await t.telegram(tg('peticao.docx',DOCX));assert.match(t.ultima(),/Cliente Modelo Dois x Loja Exemplo/);
  const w=escritorio();await w.whatsapp({documentWithCaptionMessage:{message:{documentMessage:{fileName:'peticao.docx',mimetype:DOCX,caption:'segue'}}},base64:b.toString('base64')});
  assert.match(w.ultima(),/Cliente Modelo Dois x Loja Exemplo/);
});
test('PDF digitalizado e foto: não inventa, guarda na fila e diz por quê',async()=>{
  const d=pdfDigitalizado();
  const t=escritorio({arquivos:{a:d,f:FOTO}});await t.telegram(tg('digitalizado.pdf','application/pdf'));
  assert.match(t.ultima(),/Guardei digitalizado\.pdf\. É imagem, a IA está sem crédito/);
  await t.telegram({photo:[{file_id:'f'}]});assert.match(t.ultima(),/Guardei a foto/);assert.equal((await t.guardados()).length,0);assert.equal(await t.e.mesa.temEspera(),true);
  const w=escritorio();await w.whatsapp({imageMessage:{mimetype:'image/jpeg'},base64:FOTO.toString('base64')});assert.match(w.ultima(),/Guardei a foto/);
});
test('tela: a mesma leitura vale para os quatro arquivos',async()=>{
  const l=(nome,mimeType,buffer)=>Documentos.lerTexto({nome,mimeType,buffer});
  assert.equal((await l('a.pdf','application/pdf',pdfTexto(linhas(N1)))).ok,true);
  assert.equal((await l('a.docx',DOCX,await word(linhas(N1)))).ok,true);
  assert.match((await l('a.pdf','application/pdf',pdfDigitalizado())).motivo,/digitalizado/);
  assert.match((await l('a.jpg','image/jpeg',FOTO)).motivo,/É uma imagem/);
});
test('sem número, ou com dois processos seus: lê, guarda e pergunta',async()=>{
  const t=escritorio({arquivos:{a:await word(linhas('sem numero').map(l=>l.replace('Cliente Modelo Um','O autor'))),b:await word([...linhas(N1),'Apenso ao processo '+N2])}});
  await t.telegram(tg('a.docx',DOCX));assert.match(t.ultima(),/De qual caso é a\.docx/);
  await t.telegram(tg('b.docx',DOCX,'b'));assert.match(t.ultima(),/mais de um caso/);assert.equal((await t.guardados()).length,0);
});
test('WhatsApp: acha o conteúdo em message.base64, busca na Evolution quando falta e avisa se não veio',async()=>{
  const pdf64=pdfTexto(linhas(N1)).toString('base64'),pedidos=[];
  const w=escritorio({buscar:async(u,o)=>{pedidos.push([u,o.data.message.key.id]);return{base64:pdf64}}});
  await w.whatsapp({documentMessage:{fileName:'a.pdf',mimetype:'application/pdf'}},'m1');
  assert.deepEqual(pedidos,[['https://evo.invalid/chat/getBase64FromMediaMessage/LEX','m1']]);assert.match(w.ultima(),/Cliente Modelo Um/);
  const n=escritorio();await n.whatsapp({documentMessage:{fileName:'a.pdf',mimetype:'application/pdf'}});assert.match(n.enviados.at(-1),/a\.pdf, mas o arquivo não chegou até mim/);
  const {audioPayloadFromEvolution}=require('../lib/audio-transcription');
  assert.equal(audioPayloadFromEvolution({message:{audioMessage:{mimetype:'audio/ogg'},base64:Buffer.from('som inventado').toString('base64')}}).buffer.toString(),'som inventado');
});
test('Telegram: acima de 20 MB e formato que não lê são avisados antes de baixar; arquivo que sumiu também',async()=>{
  const t=escritorio();await t.telegram({document:{file_id:'a',file_name:'autos.pdf',mime_type:'application/pdf',file_size:30*1048576}});assert.match(t.enviados.at(-1),/30 MB\. O Telegram só me entrega até 20 MB/);
  await t.telegram({document:{file_id:'a',file_name:'x.heic',mime_type:'application/octet-stream',file_size:10}});assert.match(t.enviados.at(-1),/Não leio x\.heic/);
  await t.telegram(tg('sumiu.pdf','application/pdf','nada'));assert.match(t.ultima(),/Não consegui tratar sumiu\.pdf/);
});
