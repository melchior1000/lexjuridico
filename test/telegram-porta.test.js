'use strict';
// A porta do Telegram em bot.js: quem pode, o que entra como conteúdo e o que entra como ordem.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../bot.js'),'utf8');
const {isTelegramOwner}=require('../lib/telegram-reception');
const {telegramStatus}=require('../lib/integration-status');
function porta(extra={}){
  const v={recebidos:[],ordens:[],avisos:[],api:[],fora:0,toques:[]};
  const c=vm.createContext({console:{warn(){}},Date,CHAT_ID:'7171',TK:'segredo',isTelegramOwner,processos:[{id:'p1',nome:'Caso Um'}],getMem:()=>v.mem,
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
  await v.manda({document:{file_id:'a',file_name:'autos.pdf',mime_type:'application/pdf',file_size:50*1048576}});assert.match(v.avisos.at(-1),/50 MB.*20 MB/);
  await v.manda({document:{file_id:'a',file_name:'x.exe'}});assert.match(v.avisos.at(-1),/Formato não suportado/);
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
