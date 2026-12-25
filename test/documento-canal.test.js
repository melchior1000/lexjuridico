'use strict';
// Recebimento de documento de ponta a ponta com arquivos de verdade: PDF com texto, PDF digitalizado,
// Word e foto, pelo Telegram, pelo WhatsApp e pela leitura usada na tela. Conteúdo todo inventado.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const JSZip=require('jszip');
const {source}=require('./runtime');
const canal=require('../lib/documento-canal');
const Documentos=require('../lib/documentos-processo');
const {cnjDigits}=require('../lib/pje-sync');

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
const registros=()=>{const m=new Map();return{m,change:async(k,f)=>{const v=f(m.get(k));m.set(k,v);return v}}};
const DOCX='application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// O caminho de verdade do bot.js: entrada do Telegram e do WhatsApp até a resposta ao advogado.
function escritorio({env={LEX_AI_NO_CREDIT:'1'},arquivos={},buscar}={}){
  const enviados=[],recordStore=registros(),mem={hist:[]};
  const c=vm.createContext({console:{log(){},warn(){},error(){}},Buffer,encodeURIComponent,String,Number,Math,URL,process:{env:{LEX_OPERATOR_WHATSAPP:'5500000000001',...env}},documentoCanal:canal,recordStore,processos:PROCESSOS,
    aiAvailable:()=>env.LEX_AI_NO_CREDIT!=='1'&&env.SEM_CHAVE!=='1',salvarMemoria(){},logAtividade(){},EVO_INST:'LEX',EVO_URL:'https://evo.invalid',EVO_KEY:'x',CHAT_ID:'123',
    env:async t=>{enviados.push(t);return true},isTelegramOwner:()=>true,telegramReception:{ownerCommand:async()=>false},baixarTelegram:async id=>{if(!arquivos[id])throw new Error('Arquivo inacessível');return arquivos[id]},
    claimWhatsappEvent:async()=>true,isWhatsappOperator:()=>true,handleWhatsappOperatorCommand:async()=>false,evolutionEndpoint:(u,p)=>u+'/'+p,requestJson:buscar||(async()=>({})),_lexConversaAtiva:()=>false});
  const corte=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)));
  vm.runInContext(corte('function _motivoSemIa(','\n// ═'),c);
  vm.runInContext(corte('async function adapterTelegram(','// ── EVOLUTION (WhatsApp) adapter')+corte('async function adapterEvolution(','\n// ═'),c);
  c.processarMensagem=async(ctx,d)=>d.arquivo?c._processarArquivo(ctx,mem,d.arquivo):d.imagem?c._processarImagem(ctx,mem,d.imagem):enviados.push('texto:'+d.texto);
  return{c,enviados,guardados:recordStore.m,
    telegram:o=>c.adapterTelegram({chat:{id:123,type:'private'},from:{id:123},message_id:1,...o}),
    whatsapp:message=>c.adapterEvolution({data:{key:{id:'m1',remoteJid:'5500000000001@s.whatsapp.net'},message}})};
}
const tg=(nome,mime,id='a')=>({document:{file_id:id,file_name:nome,mime_type:mime,file_size:1000}});

test('PDF com texto: lê, acha o processo pelo número e guarda, pelos dois canais',async()=>{
  const b=pdfTexto(linhas(N1));
  const e=escritorio({arquivos:{a:b}});await e.telegram(tg('contestacao.pdf','application/pdf'));
  assert.match(e.enviados.at(-1),/li 1 página\. Ele cita o processo Cliente Modelo Um x Banco Exemplo/);assert.match(e.enviados.at(-1),/Guardei o texto na ficha/);assert.match(e.enviados.at(-1),/sem crédito/);
  assert.equal(e.guardados.size,1);assert.match([...e.guardados.values()][0].texto,/revisao do contrato/);
  const w=escritorio();await w.whatsapp({documentMessage:{fileName:'contestacao.pdf',mimetype:'application/pdf'},base64:b.toString('base64')});
  assert.match(w.enviados.at(-1),/Guardei o texto na ficha/);assert.equal(w.guardados.size,1);
});
test('Word: lê e guarda, pelos dois canais, com e sem legenda',async()=>{
  const b=await word(linhas(N2));
  const e=escritorio({arquivos:{a:b}});await e.telegram(tg('peticao.docx',DOCX));
  assert.match(e.enviados.at(-1),/Cliente Modelo Dois x Loja Exemplo/);assert.equal(e.guardados.size,1);
  const w=escritorio();await w.whatsapp({documentWithCaptionMessage:{message:{documentMessage:{fileName:'peticao.docx',mimetype:DOCX,caption:'segue'}}},base64:b.toString('base64')});
  assert.match(w.enviados.at(-1),/li o texto todo/);assert.equal(w.guardados.size,1);
});
test('PDF digitalizado e foto: não inventa, diz o que falta e o que mandar',async()=>{
  const d=pdfDigitalizado();
  const e=escritorio({arquivos:{a:d,f:FOTO}});await e.telegram(tg('digitalizado.pdf','application/pdf'));
  assert.match(e.enviados.at(-1),/digitalizado/);assert.match(e.enviados.at(-1),/Word ou o PDF gerado direto do editor/);
  await e.telegram({photo:[{file_id:'f'}]});assert.match(e.enviados.at(-1),/Recebi a foto, mas não li/);assert.equal(e.guardados.size,0);
  const w=escritorio();await w.whatsapp({documentMessage:{fileName:'digitalizado.pdf',mimetype:'application/pdf'},base64:d.toString('base64')});assert.match(w.enviados.at(-1),/digitalizado/);
  await w.whatsapp({imageMessage:{mimetype:'image/jpeg'},base64:FOTO.toString('base64')});assert.match(w.enviados.at(-1),/Recebi a foto, mas não li/);assert.equal(w.guardados.size,0);
});
test('tela: a mesma leitura vale para os quatro arquivos',async()=>{
  const l=(nome,mimeType,buffer)=>Documentos.lerTexto({nome,mimeType,buffer});
  assert.equal((await l('a.pdf','application/pdf',pdfTexto(linhas(N1)))).ok,true);
  assert.equal((await l('a.docx',DOCX,await word(linhas(N1)))).ok,true);
  assert.match((await l('a.pdf','application/pdf',pdfDigitalizado())).motivo,/digitalizado/);
  assert.match((await l('a.jpg','image/jpeg',FOTO)).motivo,/É uma imagem/);
});
test('sem número, ou com dois processos seus: lê mas não escolhe sozinho',async()=>{
  const e=escritorio({arquivos:{a:await word(linhas('sem numero')),b:await word([...linhas(N1),'Apenso ao processo '+N2])}});
  await e.telegram(tg('a.docx',DOCX));assert.match(e.enviados.at(-1),/Não achei nele o número/);
  await e.telegram(tg('b.docx',DOCX,'b'));assert.match(e.enviados.at(-1),/cita 2 processos seus/);assert.equal(e.guardados.size,0);
});
test('WhatsApp: acha o conteúdo em message.base64, busca na Evolution quando falta e avisa se não veio',async()=>{
  const pdf64=pdfTexto(linhas(N1)).toString('base64'),pedidos=[];
  const w=escritorio({buscar:async(u,o)=>{pedidos.push([u,o.data.message.key.id]);return{base64:pdf64}}});
  await w.whatsapp({documentMessage:{fileName:'a.pdf',mimetype:'application/pdf'}});
  assert.deepEqual(pedidos,[['https://evo.invalid/chat/getBase64FromMediaMessage/LEX','m1']]);assert.match(w.enviados.at(-1),/Guardei o texto/);
  const n=escritorio();await n.whatsapp({documentMessage:{fileName:'a.pdf',mimetype:'application/pdf'}});assert.match(n.enviados.at(-1),/a\.pdf, mas o arquivo não chegou até mim/);
  const {audioPayloadFromEvolution}=require('../lib/audio-transcription');
  assert.equal(audioPayloadFromEvolution({message:{audioMessage:{mimetype:'audio/ogg'},base64:Buffer.from('som inventado').toString('base64')}}).buffer.toString(),'som inventado');
});
test('Telegram: acima de 20 MB e formato que não lê são avisados antes de baixar',async()=>{
  const e=escritorio();await e.telegram({document:{file_id:'a',file_name:'autos.pdf',mime_type:'application/pdf',file_size:30*1048576}});assert.match(e.enviados.at(-1),/30 MB\. O Telegram só me entrega até 20 MB/);
  await e.telegram({document:{file_id:'a',file_name:'x.heic',mime_type:'application/octet-stream',file_size:10}});assert.match(e.enviados.at(-1),/Não leio x\.heic/);
  await e.telegram(tg('sumiu.pdf','application/pdf','nada'));assert.match(e.enviados.at(-1),/sumiu\.pdf não chegou até mim/);
});
test('o motivo da pausa é o verdadeiro',()=>{
  assert.match(canal.porqueSemIa('teto'),/limite/);assert.match(canal.porqueSemIa('sem_chave'),/não está ligada/);assert.match(canal.porqueSemIa('falha'),/não respondeu/);assert.ok(cnjDigits(N1));
});
