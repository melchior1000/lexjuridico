'use strict';
// A conversa do titular com o LEX, guardada para a tela Conversas. Dados inventados.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {RecordStore}=require('../lib/record-store'),{banco}=require('./apoio/telegram-de-mentira');
const {criarConversa,daRecepcao,doTelegram,doWhatsapp,POR_PAGINA}=require('../lib/conversa-titular');
const Rotas=require('../lib/office-routes');
const fonte=fs.readFileSync(require.resolve('../bot.js'),'utf8');
const novo=(db=banco(),extra={})=>({db,records:new RecordStore(db.request),abrir(e={}){return criarConversa({records:this.records,esperaMs:1,...extra,...e})}});
const textos=d=>d.mensagens.map(m=>(m.de==='titular'?'V:':'L:')+(m.texto||m.arquivo?.nome));

test('os dois lados ficam no banco e voltam depois de reiniciar',async()=>{
  const b=novo(),c=b.abrir();
  assert.equal(c.registrar({canal:'telegram',de:'titular',id:'tg:1',texto:'Oi está aí',em:'2026-12-27T19:41:00Z'}),true);
  c.registrar({canal:'telegram',de:'lex',id:'tg:2',texto:'Oi, Ana. Estou aqui.',em:'2026-12-27T19:41:02Z'});
  c.registrar({canal:'telegram',de:'titular',id:'tg:3',arquivo:{nome:'contrato.pdf',tipo:'documento'},em:'2026-12-27T19:42:00Z'});
  // Antes mesmo de gravar, a tela já vê.
  assert.deepEqual(textos(await c.ler({canal:'telegram'})),['V:Oi está aí','L:Oi, Ana. Estou aqui.','V:contrato.pdf']);
  await c.fechar();
  const d=b.abrir();
  assert.deepEqual(textos(await d.ler({canal:'telegram'})),['V:Oi está aí','L:Oi, Ana. Estou aqui.','V:contrato.pdf']);
  assert.equal(d.registrar({canal:'telegram',de:'titular',id:'tg:3',texto:'de novo'}),false,'a mesma mensagem não entra duas vezes');
  const r=await d.resumo();assert.equal(r.canais.telegram.arquivo,'contrato.pdf');assert.equal(r.canais.whatsapp,null);
});
test('a tela pergunta se mudou, e só recebe de novo quando mudou',async()=>{
  const c=novo().abrir();c.registrar({canal:'telegram',de:'titular',id:'a',texto:'um'});
  const um=await c.ler({canal:'telegram'});assert.deepEqual(await c.ler({canal:'telegram',versao:um.versao}),{ok:true,canal:'telegram',igual:true,versao:um.versao});
  c.registrar({canal:'telegram',de:'lex',id:'b',texto:'dois'});assert.equal((await c.ler({canal:'telegram',versao:um.versao})).mensagens.length,2);
});
test('ler a conversa aberta não vai ao banco a cada olhada',async()=>{
  const db=banco();let n=0;const conta={request:async(...a)=>{n++;return db.request(...a)}};
  const c=criarConversa({records:new RecordStore(conta.request),esperaMs:1});c.registrar({canal:'telegram',de:'titular',id:'a',texto:'um'});await c.fechar();
  await c.ler({canal:'telegram'});await c.resumo();const antes=n;for(let i=0;i<50;i++){await c.ler({canal:'telegram'});await c.resumo()}
  assert.equal(n,antes);
});
test('conversa comprida vira páginas e nada se perde',async()=>{
  const b=novo(),c=b.abrir(),t=POR_PAGINA*2+30;
  for(let i=0;i<t;i++)c.registrar({canal:'telegram',de:i%2?'lex':'titular',id:'m'+i,texto:'n'+i,em:new Date(1.8e12+i*1000).toISOString()});
  await c.fechar();
  const d=b.abrir();let p=await d.ler({canal:'telegram'}),todas=p.mensagens;assert.equal(p.pagina,3);assert.equal(p.mensagens.length,30);
  while(p.anterior!=null){p=await d.ler({canal:'telegram',pagina:p.anterior});todas=[...p.mensagens,...todas]}
  assert.deepEqual(todas.map(m=>m.texto),Array.from({length:t},(_,i)=>'n'+i));
  await assert.rejects(d.ler({canal:'telegram',pagina:9}),/Página inválida/);await assert.rejects(d.ler({canal:'fax'}),/Canal inválido/);
});
test('banco fora do ar não perde a mensagem nem atrapalha a resposta',async()=>{
  const db=banco();let fora=true;const c=criarConversa({records:new RecordStore(async(...a)=>{if(fora)throw new Error('fora');return db.request(...a)}),esperaMs:1,novaTentativaMs:1});
  assert.equal(c.registrar({canal:'telegram',de:'titular',id:'a',texto:'um'}),true);await new Promise(r=>setTimeout(r,20));
  await assert.rejects(c.ler({canal:'telegram'}));
  fora=false;await new Promise(r=>setTimeout(r,20));await c.fechar();
  assert.deepEqual(textos(await criarConversa({records:new RecordStore(db.request)}).ler({canal:'telegram'})),['V:um']);
});
test('dois servidores ao mesmo tempo, na troca de versão, somam a mesma página',async()=>{
  const b=novo(),x=b.abrir(),y=b.abrir();await x.ler({canal:'telegram'});await y.ler({canal:'telegram'});
  x.registrar({canal:'telegram',de:'titular',id:'a',texto:'um',em:'2026-12-27T10:00:00Z'});await x.fechar();
  y.registrar({canal:'telegram',de:'titular',id:'b',texto:'dois',em:'2026-12-27T10:01:00Z'});await y.fechar();
  assert.deepEqual(textos(await b.abrir().ler({canal:'telegram'})),['V:um','V:dois']);
});
test('o registro antigo do titular na recepção vira o começo da conversa e sai da fila de clientes',async()=>{
  const b=novo(),row=(id,nome)=>({id,nome,canal:'telegram',status:'aguardando_advogado',ultima_mensagem:'Oi',atualizado_em:'2026-09-20T01:36:00Z',history:[{direcao:'entrada',texto:'Oi',criado_em:'2026-09-19T21:48:46Z'},{direcao:'saida_lex',texto:'Olá!',criado_em:'2026-09-19T21:48:47Z'}]});
  for(const r of [row('7171','Ana Dona'),row('9','Cliente Modelo')])await b.records.change('lex_recepcao_telegram_'+r.id,()=>r);
  const c=b.abrir({antigas:async k=>k==='telegram'?daRecepcao((await b.records.read('lex_recepcao_telegram_7171')).value):[]});
  c.registrar({canal:'telegram',de:'titular',id:'n',texto:'agora'});
  const d=await c.ler({canal:'telegram'});assert.equal(d.anterior,0);assert.deepEqual(textos(await c.ler({canal:'telegram',pagina:0})),['V:Oi','L:Olá!']);
  const pede=async(url,perfil='admin')=>{const out={};const res={writeHead(s){out.status=s},end(x){out.corpo=JSON.parse(x)}};
    await Rotas.officeRoutes({url,method:'GET',headers:{}},res,{headers:{},authenticate:()=>perfil,records:b.records,processStore:{read:async()=>({processes:[]})},body:async()=>({}),conversa:c,titularTelegram:()=>'7171'});return out};
  const lista=await pede('/api/escritorio/recepcao?status=aguardando_advogado');
  assert.deepEqual(lista.corpo.contatos.filter(x=>x.origem==='telegram').map(x=>x.id),['9']);
  assert.ok((await b.records.read('lex_recepcao_telegram_7171')).value,'o registro continua no banco');
  // Conversa particular: só o administrador.
  assert.equal((await pede('/api/escritorio/conversa','secretaria')).status,403);assert.equal((await pede('/api/escritorio/conversa','advogado')).status,403);
  assert.equal((await pede('/api/escritorio/conversa')).corpo.canais.telegram.texto,'agora');
  assert.deepEqual((await pede('/api/escritorio/conversa?canal=telegram')).corpo.mensagens.map(m=>m.texto),['agora']);
  assert.equal((await pede('/api/escritorio/conversa?canal=fax')).status,400);
});
test('mensagem do Telegram e do WhatsApp no mesmo formato',()=>{
  assert.deepEqual(doTelegram({message_id:5,date:1798400000,text:'arquive',forward_date:1}).texto,'Encaminhada: arquive');
  assert.equal(doTelegram({message_id:6,voice:{}}).arquivo.nome,'Áudio');
  const w=doWhatsapp({key:{id:'K'},messageTimestamp:1798400000,message:{documentWithCaptionMessage:{message:{documentMessage:{fileName:'contrato.pdf',caption:'perícia'}}}}});
  assert.deepEqual([w.id,w.texto,w.arquivo.nome,w.canal],['wa:K','perícia','contrato.pdf','whatsapp']);
  assert.equal(doWhatsapp({key:{id:'K'},message:{extendedTextMessage:{text:'oi'}}}).texto,'oi');
});
test('o que o LEX responde ao titular entra na conversa, e o que vai a outra pessoa não',async()=>{
  const i=fonte.indexOf('async function envTelegram('),guardou=[];let ok=true;
  const c=vm.createContext({console:{warn(){}},Buffer,TK:'segredo',CHAT_ID:'7171',_naConversa:m=>guardou.push(m),_encerrarPreviasPorOutroAssunto:async()=>{},requestJson:async()=>ok?{ok:true,result:{message_id:88}}:{ok:false,description:'recusado'}});
  vm.runInContext(fonte.slice(i,fonte.indexOf('async function baixarTelegram(',i)),c);
  await c.envTelegram('Oi',null,'7171');await c.envTelegram('Aviso');await c.envTelegram('para a secretária',null,'55');await c.envTelegramArq(Buffer.from('x'),'Laudo da perícia.docx',null,'7171');ok=false;await c.envTelegram('não saiu',null,'7171');
  assert.deepEqual(guardou.map(m=>m.texto||m.arquivo.nome),['Oi','Aviso','Laudo da perícia.docx']);assert.ok(guardou.every(m=>m.de==='lex'&&m.canal==='telegram'));
});
test('WhatsApp: a porta do titular guarda o que chega e responde ao cumprimento sem falar de crédito',()=>{
  const i=fonte.indexOf('async function adapterEvolution('),f=fonte.slice(i,i+3500);
  assert.match(f,/isWhatsappOperator[\s\S]*_titularDisse\('whatsapp',data\)[\s\S]*handleWhatsappOperatorCommand/);
  assert.match(f,/_cumprimento\(ownerText,data\.pushName\)/);assert.match(fonte,/conversaTitular\.fechar\(\)/);
});
test('cumprimento é a mensagem inteira; ordem com oi na frente continua ordem',()=>{
  const {tipoDeCumprimento:t,resposta}=require('../lib/cumprimento');
  for(const s of ['Oi está aí','Oi, tudo bem com você?','bom dia lex tudo bem?','você está aí?','recebeu minha mensagem?','valeu lex','/start lex','Vámos testar','só um teste','Fala comigo','me responde aí'])assert.ok(t(s),s);
  for(const s of ['oi, faz a contestação do João','vamos testar a tese do banco','testar o recurso','fala com o cliente','me responde o e-mail da COFCO','recebeu o alvará?','ok','sim','tudo bem','pode mandar','','👍'])assert.equal(t(s),null,s);
  assert.equal(resposta(t('Bom dia!'),{nome:'Ana'}).split('.')[0],'Bom dia, Ana');assert.match(resposta('quem',{assistente:'LEX'}),/Sou o LEX/);
});
