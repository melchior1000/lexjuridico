'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const {criarConversa,doTelegram}=require('../lib/conversa-titular'),{criarTurno}=require('../lib/turno-conversa');
const {criarRetomada,autorizacao}=require('../lib/retomada-app'),{officeRoutes}=require('../lib/office-routes');
function banco(){
  const m=new Map();let fila=Promise.resolve();
  return{m,async read(k){return m.has(k)?{value:structuredClone(m.get(k))}:null},async list(){return[]},
    change(k,f){const p=fila.then(async()=>{const v=await f(m.has(k)?structuredClone(m.get(k)):null);if(v!==undefined)m.set(k,structuredClone(v));return m.get(k)});fila=p.catch(()=>{});return p}};
}
function cena(extra={}){
  const records=banco(),conversa=criarConversa({records,esperaMs:1}),mandados=[],feitos=[];let t=Date.parse('2026-12-28T12:00:00Z');
  conversa.registrar(doTelegram({message_id:1,text:'Bom dia',message_thread_id:9}));
  const r=criarRetomada({records,conversa,chatId:()=>'777',turno:criarTurno(),now:()=>t,mandarCodigo:async c=>{mandados.push(c);return true},
    continuar:async(ctx,texto)=>{feitos.push([ctx,texto]);return'respondeu'},...extra});
  return{records,conversa,r,mandados,feitos,andar:ms=>{t+=ms}};
}
const pedido=(chave,mais={})=>({texto:'Quais publicações chegaram hoje?',ultimo:'tg:1',request_id:crypto.randomUUID(),chave,...mais});
const recusa=s=>e=>{assert.equal(e.status,s,e.message);return true};
async function ligado(c){await c.r.pedirCodigo();return(await c.r.ligar(c.mandados.at(-1))).chave}

test('sem ligar o aparelho com o código do Telegram, administrador nenhum escreve pelo titular',async()=>{
  const c=cena();
  await assert.rejects(c.r.enviar(pedido(undefined)),recusa(403));
  await assert.rejects(c.r.enviar(pedido('f'.repeat(64))),recusa(403));
  assert.equal(c.feitos.length,0);
  const chave=await ligado(c);
  assert.deepEqual(await c.r.enviar(pedido(chave)),{ok:true,respondeu:true});
  assert.equal(c.feitos[0][0].threadId,9,'responde no mesmo assunto do Telegram');assert.equal(c.feitos[0][0].chatId,'777');
  const ms=(await criarConversa({records:c.records}).ler({canal:'telegram'})).mensagens;
  assert.equal(ms.at(-1).origem,'app');assert.equal(ms.at(-1).de,'titular');
});
test('código: seis números, dez minutos, cinco tentativas, um uso e um pedido por minuto',async()=>{
  const c=cena({sortear:()=>'012345'});
  await c.r.pedirCodigo();await assert.rejects(c.r.pedirCodigo(),recusa(429));assert.equal(c.mandados.length,1);
  for(let i=0;i<5;i++)await assert.rejects(c.r.ligar('999999'),recusa(400));
  await assert.rejects(c.r.ligar('012345'),recusa(400));
  c.andar(61000);await c.r.pedirCodigo();c.andar(10*60000+1);await assert.rejects(c.r.ligar('012345'),recusa(400));
  await c.r.pedirCodigo();
  const dois=await Promise.allSettled([c.r.ligar('012345'),c.r.ligar('012345')]);
  assert.deepEqual(dois.map(x=>x.status).sort(),['fulfilled','rejected'],'o código serve uma vez só');
  await assert.rejects(c.r.ligar(''),recusa(400));
});
test('no banco ficam só resumos: nem o código nem a chave do aparelho; desligar vale na hora',async()=>{
  const c=cena({sortear:()=>'734512'}),chave=await ligado(c);
  const tudo=JSON.stringify([...c.records.m]);assert.ok(!tudo.includes(chave));assert.ok(!tudo.includes('734512'));
  assert.equal(await c.r.ligado(chave),true);await c.r.desligar(chave);assert.equal(await c.r.ligado(chave),false);
  await assert.rejects(c.r.enviar(pedido(chave)),recusa(403));
});
test('trocou o Telegram do titular no servidor: o aparelho antigo deixa de valer',async()=>{
  let dono='777';const c=cena({chatId:()=>dono}),chave=await ligado(c);dono='888';
  assert.equal(await c.r.ligado(chave),false);await assert.rejects(c.r.enviar(pedido(chave)),recusa(403));
});
test('autorização não passa pelo app; pergunta comum que começa com "pode" passa',async()=>{
  for(const s of ['/autorizo','/liberar 5 admin','sim','Ok!','pode','pode mandar','👍','1','o segundo?'.replace('o segundo?','2'),'CONFIRMO CIENCIA 123','aprovo a minuta do caso do João','confirmo o prazo da intimação 123','sem prazo 12345','!pode'])assert.ok(autorizacao(s),s);
  for(const s of ['Pode me dizer quais publicações chegaram hoje?','Manda a lista de prazos desta semana para mim','Como está o processo da Maria?','O segundo processo tem perícia marcada?'])assert.equal(autorizacao(s),null,s);
  assert.ok(autorizacao('Gravar 03/02/2027',[{opcoes:[{v:'g',r:'Gravar 03/02/2027'},{v:'nao',r:'Não gravar'}]}]),'opção de uma pergunta aberta');
  const c=cena(),chave=await ligado(c);await assert.rejects(c.r.enviar(pedido(chave,{texto:'pode mandar'})),recusa(409));assert.equal(c.feitos.length,0);
});
test('com mensagem a cliente esperando o sim, o app não mexe: a prévia continua valendo no Telegram',async()=>{
  const c=cena({esperandoSim:async()=>true}),chave=await ligado(c);
  await assert.rejects(c.r.enviar(pedido(chave)),recusa(409));assert.equal(c.feitos.length,0);
});
test('toque repetido, pedido refeito e conversa que andou não viram segunda ordem',async()=>{
  const c=cena(),chave=await ligado(c),p=pedido(chave);
  const s=await Promise.allSettled([c.r.enviar(p),c.r.enviar(p)]);assert.deepEqual(s.map(x=>x.status).sort(),['fulfilled','rejected']);assert.equal(c.feitos.length,1);
  await assert.rejects(c.r.enviar(pedido(chave)),recusa(409)); // ultimo ainda é tg:1
  await assert.rejects(c.r.enviar({...p,ultimo:'app:'+p.request_id}),recusa(409)); // mesmo request_id
  assert.equal(c.feitos.length,1);
});
test('destinatário e campos a mais são recusados',async()=>{
  const c=cena(),chave=await ligado(c);
  for(const x of [{chatId:'123'},{request_id:'1'},{texto:'  '},{texto:'a'.repeat(3001)}])await assert.rejects(c.r.enviar(pedido(chave,x)),recusa(400));
  assert.equal(c.feitos.length,0);
});
test('não saiu, sem resposta e falha no meio: cada um diz o que é',async()=>{
  let volta='nao_saiu';const c=cena({continuar:async()=>{if(volta==='quebra')throw new Error('x');return volta}}),chave=await ligado(c);
  const ult=async()=>(await c.conversa.ler({canal:'telegram'})).mensagens.at(-1).id;
  await assert.rejects(c.r.enviar(pedido(chave)),recusa(502));
  volta='sem_resposta';assert.deepEqual(await c.r.enviar(pedido(chave,{ultimo:await ult()})),{ok:true,respondeu:false});
  volta='quebra';await assert.rejects(c.r.enviar(pedido(chave,{ultimo:await ult()})),e=>e.status===undefined);
});
test('sem gravar a mensagem, nada sai para o Telegram',async()=>{
  const c=cena(),chave=await ligado(c);c.conversa.persistir=async()=>{throw new Error('banco fora')};
  await assert.rejects(c.r.enviar(pedido(chave)));assert.equal(c.feitos.length,0);
});
test('uma fala de cada vez, e a do Telegram nunca fica presa atrás da do app',async()=>{
  const turno=criarTurno(),ordem=[];let soltar;
  const longa=turno(()=>new Promise(r=>{soltar=r}).then(()=>ordem.push('app')));
  await assert.rejects(turno(async()=>ordem.push('outra'),{esperaMs:20,desiste:true}),recusa(409));
  await turno(async()=>ordem.push('telegram'),{esperaMs:20});assert.deepEqual(ordem,['telegram']);
  soltar();await longa;assert.deepEqual(ordem,['telegram','app']);
  let juntas=0,maior=0;const f=async()=>{juntas++;maior=Math.max(maior,juntas);await new Promise(r=>setTimeout(r,5));juntas--};
  await Promise.all([turno(f),turno(f),turno(f)]);assert.equal(maior,1);
});
test('rotas: secretária e equipe não entram; o código não volta na resposta',async()=>{
  const c=cena({sortear:()=>'456789'});
  const pedir=async(caminho,body,perfil='admin',method='POST')=>{let status,saida='';
    await officeRoutes({url:'/api/escritorio/conversa/'+caminho,method,headers:{}},{writeHead(s){status=s},end(x){saida=String(x||'')}},{headers:{},authenticate:()=>perfil,conta:()=>null,body:async()=>body,records:c.records,conversa:c.conversa,titularTelegram:()=>'777',retomada:c.r});
    return{status,d:JSON.parse(saida||'{}'),saida}};
  for(const p of ['secretaria','advogado'])for(const x of ['aparelho','continuar'])assert.equal((await pedir(x,{acao:'codigo'},p)).status,403);
  assert.equal((await pedir('continuar',{},'admin','GET')).status,405);assert.equal(c.mandados.length,0);
  const cod=await pedir('aparelho',{acao:'codigo'});assert.equal(cod.status,200);assert.ok(!cod.saida.includes('456789'));
  const {chave}=(await pedir('aparelho',{acao:'ligar',codigo:'456789'})).d;
  assert.equal((await pedir('aparelho',{acao:'conferir',chave})).d.ligado,true);
  assert.equal((await pedir('continuar',pedido(chave))).status,200);
  assert.equal((await pedir('aparelho',{acao:'outra'})).status,400);
});
test('no servidor: o código vai direto ao Telegram, sem entrar na conversa que outro administrador lê',()=>{
  const bot=fs.readFileSync(require.resolve('../bot.js'),'utf8'),i=bot.indexOf('async function _direto('),corpo=bot.slice(i,bot.indexOf('\n}\n',i));
  assert.ok(i>0);assert.doesNotMatch(corpo,/_naConversa|envTelegram|_registrarMsgCentral/);
  assert.match(bot,/mandarCodigo:c=>_direto\(/);assert.doesNotMatch(bot,/LEX_CONTA_TITULAR_TELEGRAM/);
});
