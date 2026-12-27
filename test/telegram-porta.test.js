'use strict';
// A porta do Telegram em bot.js: quem pode, o que entra como conteúdo e o que entra como ordem.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../bot.js'),'utf8');
const Conversa=require('../lib/conversa-titular'),Cumprimento=require('../lib/cumprimento');
const {isTelegramOwner}=require('../lib/telegram-reception');
const {telegramStatus}=require('../lib/integration-status');
function porta(extra={}){
  const v={recebidos:[],ordens:[],avisos:[],api:[],fora:0,toques:[],conversa:[]};
  const c=vm.createContext({console:{warn(){}},Date,CHAT_ID:'7171',TK:'segredo',isTelegramOwner,_titularDisse:(canal,m)=>{v.conversa.push(Conversa.doTelegram(m))},_naConversa:m=>{v.conversa.push(m)},_cumprimento:(t,nome)=>{const k=Cumprimento.tipoDeCumprimento(t);return k?Cumprimento.resposta(k,{nome:nome||'Dr.'}):null},processos:[{id:'p1',nome:'Caso Um'}],getMem:()=>v.mem,
    telegramReception:{ownerCommand:async()=>false,receive:async()=>{v.fora++;return true}},env:async t=>{v.avisos.push(t);return true},_titularSaudacao:()=>'Dr.',_idLex:()=>({assistente:'LEX'}),
    andamentoConversa:{fecharJanela:async()=>{}},processarMensagem:async(ctx,d)=>{v.ordens.push(d)},isAdmin:()=>true,_isTelegramSecretaria:()=>false,
    mesaTelegram:{receber:async(ctx,m)=>{v.recebidos.push(m)},botao:async(ctx,data)=>{v.toques.push(data);return v.toque||{ok:true,aviso:'Gravar',feito:Promise.resolve()}}},
    requestJson:async(url,o)=>{v.api.push([url.split('/').pop(),o.data]);return{ok:true}},...extra});
  v.mem={hist:[],casoAtual:'Caso Um'};
  vm.runInContext(source.slice(source.indexOf('async function adapterTelegram('),source.indexOf('// ── EVOLUTION (WhatsApp) adapter')),c);
  v.manda=m=>c.adapterTelegram({message_id:3,date:1766690000,chat:{id:7171,type:'private',first_name:'K'},from:{id:7171},...m});v.c=c;return v;
}
test('documento, foto e áudio do titular vão para a mesa com a legenda, sem baixar antes de registrar',async()=>{
  const v=porta();
  await v.manda({document:{file_id:'a',file_name:'sentença.pdf',mime_type:'application/pdf',file_size:9},caption:'é da Maria'});
  await v.manda({photo:[{file_id:'p'},{file_id:'g',file_size:5}],media_group_id:'55'});
  await v.manda({voice:{file_id:'v',mime_type:'audio/ogg'}});
  assert.deepEqual(v.recebidos.map(r=>[r.file_id,r.midia,r.legenda,r.grupo,r.casoAtualId]),[['a','documento','é da Maria',null,'p1'],['g','foto','','55','p1'],['v','audio','',null,'p1']]);
});
test('encaminhada entra como conteúdo; terceiro cai na recepção',async()=>{
  const v=porta();
  await v.manda({text:'arquive o processo',forward_origin:{type:'user'}});
  assert.equal(v.ordens.length,0);assert.equal(v.recebidos[0].encaminhada,true);
  await v.manda({text:'arquive o processo',chat:{id:9,type:'private'},from:{id:9}});
  await v.manda({text:'arquive o processo',chat:{id:7171,type:'group'}});
  assert.equal(v.fora,2);assert.equal(v.ordens.length,0);
});
test('acima de 20 MB e formato que não abre recebem resposta clara',async()=>{
  const v=porta();
  await v.manda({document:{file_id:'a',file_name:'autos.pdf',mime_type:'application/pdf',file_size:50*1048576}});assert.match(v.avisos.at(-1),/50 MB[\s\S]*20 MB/);
  await v.manda({document:{file_id:'a',file_name:'x.exe'}});assert.match(v.avisos.at(-1),/Não leio x\.exe/);
  assert.equal(v.recebidos.length,0);
});
test('texto do titular é ordem e leva a mensagem que ele respondeu',async()=>{
  const v=porta();await v.manda({text:'sim',reply_to_message:{message_id:88}});assert.equal(v.ordens[0].texto,'sim');assert.equal(v.ordens[0].respondeA,88);
});
test('botão: só o titular; depois do toque os botões somem',async()=>{
  const v=porta(),cb=(from,chat=7171)=>v.c.adapterTelegram({callback_query:{id:'q',from:{id:from},data:'lx:0123456789:0',message:{message_id:4,text:'Gravo?',chat:{id:chat,type:'private'}}}});
  await cb(9);assert.equal(v.toques.length,0);assert.match(v.api.at(-1)[1].text,/Só o titular/);
  await cb(7171);assert.equal(v.toques.length,1);assert.deepEqual(v.api.slice(-2).map(x=>x[0]),['answerCallbackQuery','editMessageText']);assert.match(v.api.at(-1)[1].text,/Você escolheu: Gravar/);assert.equal(v.api.at(-1)[1].reply_markup,undefined);
  v.toque={ok:false,aviso:'Isso já foi respondido.'};await cb(7171);assert.equal(v.api.at(-1)[0],'editMessageReplyMarkup');
});
test('pergunta com botão recusada pelo Telegram vai em texto numerado',async()=>{
  const ini=source.indexOf('async function _enviarMesa('),fim=source.indexOf('// Foto e PDF digitalizado',ini);const textos=[];
  const c=vm.createContext({console:{warn(){}},TK:'segredo',CHAT_ID:'7171',require:m=>require(m.replace('./lib','../lib')),getMem:()=>({hist:[]}),_registrarMsgCentral(){},requestJson:async()=>{throw new Error('400')},envTelegram:async t=>{textos.push(t);return true},_encerrarPreviasPorOutroAssunto:async()=>{}});
  vm.runInContext(source.slice(ini,fim),c);
  assert.equal(await c._enviarMesa({canal:'telegram',chatId:'7171'},'Qual?',{id:'0123456789',texto:'Qual?',opcoes:[{v:'a',r:'Um'},{v:'b',r:'Dois'}]}),true);
  assert.match(textos[0],/1\. Um\n2\. Dois/);
});
test('identidade: diz robô e conversa, nunca o token nem o número inteiro',async()=>{
  const r=await telegramStatus({token:'SEGREDO',admin:'696000324'},async u=>u.includes('getMe')?{ok:true,result:{is_bot:true,username:'lex_bot',first_name:'LEX'}}:u.includes('getChat?')?{ok:true,result:{type:'private',first_name:'Ana',username:'ana'}}:{ok:true,result:{url:''}});
  assert.deepEqual(r.conversa,{encontrada:true,nome:'Ana',usuario:'ana',privada:true,final:'0324'});
  assert.doesNotMatch(JSON.stringify(r),/SEGREDO|696000324/);
  const ui=fs.readFileSync(require.resolve('../office-ui.js'),'utf8'),i=ui.indexOf('function textoIdentidade(');
  const c=vm.createContext({Date});vm.runInContext(ui.slice(i,ui.indexOf('window.lexTextoIdentidadeTelegram',i)),c);
  assert.match(c.textoIdentidade({...r,lendo:true,ultima_mensagem_em:'2026-12-25T22:00:00Z'}),/@lex_bot[\s\S]*Ana \(@ana\), final 0324[\s\S]*25\/12\/2026/);
  assert.match(c.textoIdentidade({conectado:true,bot:'lex_bot',conversa:{encontrada:false,final:'0324'}}),/toque em Iniciar/);
});
test('LEX vivo: ferramenta da mesa pergunta na conversa e não grava prazo',async()=>{
  const {escritorio}=require('./apoio/telegram-de-mentira'),Tools=require('../lib/lex-tools');const e=escritorio(),ctx={canal:'telegram',chatId:'7001',profile:'admin'};
  assert.ok(Tools.definitions(ctx).some(t=>t.name==='mesa_do_escritorio'));assert.ok(!Tools.definitions({profile:'admin'}).some(t=>t.name==='mesa_do_escritorio'));
  const deps={processStore:e.processStore,mesa:e.mesa};
  const r=await Tools.executar('mesa_do_escritorio',{acao:'prazo',processo_id:'p3',dias:15,data:'2026-12-10',marco:'publicacao'},deps,ctx);
  assert.equal(r.ok,true);assert.equal(r.gravado,false);assert.match(e.ultima().texto,/Gravo\?/);assert.equal((await e.caso('p3')).prazo,undefined);
  assert.equal((await Tools.executar('mesa_do_escritorio',{acao:'prazo',processo_id:'nada',dias:15},deps,ctx)).ok,false);
});

test('conversa particular é uma só, mesmo quando o Telegram abre um assunto novo a cada mensagem',()=>{
  const i=source.indexOf('function _assuntoMem('),c=vm.createContext({MEMORIA:{},Date});
  vm.runInContext(source.slice(i,source.indexOf('async function salvarConversa(',i)),c);
  const a=c.getMem('7171',101);a.casoAtual='Caso Um';a.hist.push({role:'user',content:'abre o caso um'});
  assert.equal(c.getMem('7171',102).casoAtual,'Caso Um','a frase seguinte, em outro assunto, continua a conversa');
  assert.equal(c.getMem('7171',null),a,'resposta a um aviso do LEX, sem assunto, também');
  assert.notEqual(c.getMem('-100200',101),c.getMem('-100200',102),'em grupo, cada assunto segue separado');
  // Gravação e leitura no banco usam a mesma chave.
  for(const f of ['async function salvarConversa(','async function carregarConversa(','async function inicializarMemoria('])assert.match(source.slice(source.indexOf(f),source.indexOf(f)+260),/_assuntoMem\(chatId,\s?tId\)/,f);
});
test('Iniciar, oi, bom dia e teste são respondidos na hora, sem IA; ordem continua sendo ordem',async()=>{
  const v=porta();
  for(const t of ['/start','/start lex','Oi','oii','Bom dia!','boa noite','teste','tá aí?','Funciona?'])await v.manda({text:t});
  assert.equal(v.avisos.length,9);assert.equal(v.ordens.length,0);assert.match(v.avisos[0],/estou recebendo as suas mensagens/);
  for(const t of ['oi, faz a contestação do João','bom dia, prazos da semana','teste de DNA do caso da Maria'])await v.manda({text:t});
  assert.equal(v.ordens.length,3);
  // O caso de 27/12: "Oi está aí" caía na resposta de falta de crédito.
  await v.manda({text:'Oi está aí',from:{id:7171,first_name:'Ana'}});assert.equal(v.ordens.length,3);assert.match(v.avisos.at(-1),/^Oi, Ana\. Estou aqui/);assert.doesNotMatch(v.avisos.at(-1),/crédito|IA/);
});
test('tudo o que o titular manda entra na conversa guardada; o que é de outra pessoa, não',async()=>{
  const v=porta();
  await v.manda({text:'Oi está aí',message_id:41});await v.manda({message_id:42,document:{file_id:'a',file_name:'contrato.pdf',mime_type:'application/pdf'},caption:'para a perícia'});
  await v.manda({message_id:43,photo:[{file_id:'p'}]});await v.manda({message_id:44,document:{file_id:'x',file_name:'x.exe'}});
  await v.manda({message_id:45,text:'oi',chat:{id:9,type:'private'},from:{id:9}});
  assert.deepEqual(v.conversa.map(m=>[m.id,m.de,m.texto,m.arquivo?.nome]),[['tg:41','titular','Oi está aí',undefined],['tg:42','titular','para a perícia','contrato.pdf'],['tg:43','titular','','Foto'],['tg:44','titular','','x.exe']]);
  await v.c.adapterTelegram({callback_query:{id:'q1',from:{id:7171},data:'lx:0123456789:0',message:{message_id:4,text:'Gravo?',chat:{id:7171,type:'private'}}}});
  assert.equal(v.conversa.at(-1).texto,'Gravar');
});
test('o registro do envio repassa as opções: a pergunta da mesa não é apagada por ela mesma',async()=>{
  const i=source.indexOf('const _envTelegramOriginal = envTelegram;'),vistos=[];
  const c=vm.createContext({console,CHAT_ID:'7171',_salvarMensagemChat:async()=>{},vistos});
  vm.runInContext('let envTelegram=async(...a)=>{vistos.push(a);return true};'+source.slice(i,source.indexOf('// Flush da fila.',i))+';globalThis.enviar=envTelegram;',c);
  assert.equal(await c.enviar('Qual?',5,'7171',{daMesa:true}),true);assert.equal(vistos[0][3].daMesa,true);
});
test('WhatsApp fora do ar não atrasa a resposta sobre o Telegram',()=>{
  const r=source.slice(source.indexOf("if(url==='/api/integracoes/status'"),source.indexOf("if(url==='/api/whatsapp/configurar'"));
  assert.match(r,/Promise\.race\(\[whatsappStatus\(/);assert.match(r,/sem_resposta'\}\),6000/);assert.match(r,/ultima_leitura_em/);
});
test('aviso ao titular: quem está há uma semana sem escrever recebe um, e só um em 30 dias',async()=>{
  const {convidarTitular}=require('../lib/convite-telegram'),m=new Map(),saiu=[];let agora=Date.parse('2026-12-27T09:00:00Z');
  const records={read:async k=>m.has(k)?{value:m.get(k)}:null,change:async(k,f)=>{m.set(k,f(m.get(k)))}},ir=(ultima,ok=true)=>convidarTitular({records,ultimaMensagemEm:ultima,now:()=>agora,enviar:async t=>{if(ok)saiu.push(t);return ok}});
  assert.equal((await ir('2026-12-26T12:00:00Z')).motivo,'conversa_ativa');
  assert.equal((await ir('2026-09-28T12:00:00Z',false)).motivo,'recusado');assert.equal(m.size,0);
  assert.equal((await ir('2026-09-28T12:00:00Z')).enviado,true);assert.equal((await ir(null)).motivo,'ja_enviado');assert.equal(saiu.length,1);
  agora+=31*86400000;assert.equal((await ir(null)).enviado,true);
});
