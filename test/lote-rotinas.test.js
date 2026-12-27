'use strict';
// Lote de rotinas (23/12/2026): resumo diário, descarte LGPD, lembretes, arquivo morto, datas
// de andamento, Telegram na partida, pedaços de PDF e recuperação de tarefas.
// Cada teste descreve o comportamento CORRETO; no código antigo (ramo revisao-base) eles falham.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const BOT=fs.readFileSync(path.join(__dirname,'..','bot.js'),'utf8');

// Recorta uma função de bot.js pelo nome (devolve '' se não existe — código antigo).
function extrair(nome,src=BOT){
  const m=new RegExp('(?:async\\s+)?function\\s+'+nome+'\\s*\\(').exec(src);
  if(!m)return '';
  let i=m.index+m[0].length-1,depth=0;
  for(;i<src.length;i++){if(src[i]==='(')depth++;else if(src[i]===')'){depth--;if(!depth)break;}}
  i=src.indexOf('{',i);
  depth=0;
  for(let k=i;k<src.length;k++){
    const c=src[k];
    if(c==='\''||c==='"'||c==='`'){const q=c;k++;while(k<src.length&&src[k]!==q){if(src[k]==='\\')k++;k++;}continue;}
    if(c==='/'&&src[k+1]==='/'){k=src.indexOf('\n',k);continue;}
    if(c==='/'&&src[k+1]==='*'){k=src.indexOf('*/',k)+1;continue;}
    if(c==='{')depth++;
    else if(c==='}'){depth--;if(!depth)return src.slice(m.index,k+1);}
  }
  throw new Error('não recortei '+nome);
}
// Relógio falso para o código rodado em vm.
function relogio(iso){
  let atual=Date.parse(iso);
  class FD extends Date{constructor(...a){if(a.length)super(...a);else super(atual);}static now(){return atual;}}
  return {Date:FD,set:v=>{atual=Date.parse(v);}};
}
function memStore(){
  const mem=new Map();
  return {mem,
    read:async k=>mem.has(k)?{value:structuredClone(mem.get(k))}:null,
    change:async(k,fn)=>{const v=await fn(mem.has(k)?structuredClone(mem.get(k)):null);if(v!==undefined)mem.set(k,structuredClone(v));return v===undefined?(mem.has(k)?structuredClone(mem.get(k)):undefined):v;}};
}
const silencio={log(){},warn(){},error(){}};

// ───────────────────────── 1. "Bom dia" fora de hora ─────────────────────────
function cicloAlertas(clock,send){
  const {NotificationDigest}=require('../lib/notification-digest');
  const lib=require('../lib/notification-digest');
  const store=memStore();
  const timers=[];
  const ctx=vm.createContext({Date:clock.Date,console:silencio,CHAT_ID:'CHAT',processos:[],
    notificationDigest:new NotificationDigest(store,send),dentroJanelaManha:lib.dentroJanelaManha,
    setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length;}});
  const ini=BOT.indexOf('const HORARIOS_NORMAIS');
  const fim=BOT.indexOf('\nsetTimeout(',ini);
  vm.runInContext(extrair('horaBrasilia')+'\n'+BOT.slice(ini,fim).replace(/^const /gm,'var ')+'\n;this.__boot='+BOT.slice(fim+1).match(/^setTimeout\((\w+), ?2\*60\*1000\);/)[1]+';',ctx);
  return {ctx,store,timers};
}

test('1. partida às 00h32 (deploy) não manda o resumo; às 8h o resumo do dia sai',async()=>{
  const clock=relogio('2026-12-23T03:32:00Z'); // 00:32 em Brasília
  const enviados=[];
  const {ctx}=cicloAlertas(clock,async t=>{enviados.push(t);return true;});
  await ctx.notificationDigest.enqueue('Intimação nova no processo X','CHAT');
  await ctx.__boot();
  assert.equal(enviados.length,0,'00h32 não é hora de resumo');
  clock.set('2026-12-23T11:00:00Z'); // 08:00
  await ctx._executarCicloAlertas();
  assert.equal(enviados.length,1);
  assert.match(enviados[0],/Resumo do escritório[\s\S]*Intimação nova/);
});

test('1. partida dentro da janela da manhã (07h55) manda o resumo que ainda não saiu, uma vez só',async()=>{
  const clock=relogio('2026-12-23T10:55:00Z'); // 07:55
  const enviados=[];
  const {ctx}=cicloAlertas(clock,async t=>{enviados.push(t);return true;});
  await ctx.notificationDigest.enqueue('Prazo novo','CHAT');
  await ctx.__boot();
  assert.equal(enviados.length,1);
  // Outro reinício na mesma janela, sem aviso novo: não repete.
  await ctx.__boot();
  assert.equal(enviados.length,1);
});

test('1. janelas de horário do resumo (lib)',()=>{
  const {dentroJanelaManha,dentroJanelaNotificacao}=require('../lib/notification-digest');
  assert.equal(typeof dentroJanelaManha,'function');
  assert.equal(dentroJanelaManha(new Date('2026-12-23T10:50:00Z')),true);  // 07:50
  assert.equal(dentroJanelaManha(new Date('2026-12-23T11:10:00Z')),true);  // 08:10
  assert.equal(dentroJanelaManha(new Date('2026-12-23T11:11:00Z')),false); // 08:11
  assert.equal(dentroJanelaManha(new Date('2026-12-23T03:00:00Z')),false); // 00:00
  assert.equal(dentroJanelaNotificacao(new Date('2026-12-23T15:00:00Z')),true); // 12:00
  assert.equal(dentroJanelaNotificacao(new Date('2026-12-23T20:00:00Z')),true); // 17:00
  assert.equal(dentroJanelaNotificacao(new Date('2026-12-23T22:00:00Z')),false);
});

// ─────────────────── 2. Falha de envio do resumo apaga o dia ───────────────────
test('2. Telegram recusou o resumo das 7h50: ele sai inteiro na próxima janela, com os avisos',async()=>{
  const {NotificationDigest}=require('../lib/notification-digest');
  const store=memStore();let recusar=true;const enviados=[];let tentativas=0;
  const d=new NotificationDigest(store,async t=>{tentativas++;if(recusar)return false;enviados.push(t);return true;});
  await d.enqueue('Intimação nova no processo X (prazo 5 dias)','CHAT');
  const r1=await d.flush('CHAT',[],{now:new Date('2026-12-23T10:50:00Z')});
  assert.equal(r1.enviado,false);
  recusar=false;
  await d.flush('CHAT',[],{now:new Date('2026-12-23T10:55:00Z')}); // mesma janela: espera a próxima
  assert.equal(tentativas,1);
  await d.flush('CHAT',[],{now:new Date('2026-12-23T14:50:00Z')}); // 11:50
  assert.equal(enviados.length,1,'nova tentativa na janela seguinte');
  assert.match(enviados[0],/Resumo do escritório[\s\S]*Intimação nova/);
  assert.equal(store.mem.get('lex_notifications').events.length,0,'aviso entregue sai da fila');
  await d.flush('CHAT',[],{now:new Date('2026-12-23T19:50:00Z')});
  assert.equal(enviados.length,1,'não repete o que já saiu');
});

test('2. resultado incerto (timeout): uma nova tentativa no máximo, numa janela seguinte',async()=>{
  const {NotificationDigest}=require('../lib/notification-digest');
  const store=memStore();let tentativas=0;
  const d=new NotificationDigest(store,async()=>{tentativas++;throw new Error('timeout');});
  await d.enqueue('Aviso A','CHAT');
  await d.flush('CHAT',[],{now:new Date('2026-12-23T10:50:00Z')});
  await d.flush('CHAT',[],{now:new Date('2026-12-23T10:55:00Z')});
  assert.equal(tentativas,1,'na mesma janela não repete');
  await d.flush('CHAT',[],{now:new Date('2026-12-23T14:50:00Z')});
  assert.equal(tentativas,2,'uma nova tentativa');
  await d.flush('CHAT',[],{now:new Date('2026-12-23T19:50:00Z')});
  assert.equal(tentativas,2,'não passa de uma nova tentativa');
});

test('2. aviso avulso recusado depois do resumo é tentado de novo na janela seguinte',async()=>{
  const {NotificationDigest}=require('../lib/notification-digest');
  const store=memStore();let recusar=false;const enviados=[];
  const d=new NotificationDigest(store,async t=>{if(recusar)return false;enviados.push(t);return true;});
  await d.enqueue('Primeiro aviso','CHAT');
  await d.flush('CHAT',[],{now:new Date('2026-12-23T11:00:00Z')});
  recusar=true;await d.enqueue('Aviso das 10h','CHAT');
  await d.flush('CHAT',[],{now:new Date('2026-12-23T14:50:00Z')});
  recusar=false;
  await d.flush('CHAT',[],{now:new Date('2026-12-23T19:50:00Z')});
  assert.equal(enviados.length,2);
  assert.match(enviados[1],/^Aviso das 10h/);
});

test('2. envTelegram distingue recusa certa (HTTP do Telegram) de resultado incerto (rede/tempo) e o resumo usa isso',async()=>{
  const fonte=extrair('envTelegram');
  const rodar=async erro=>{
    const ctx=vm.createContext({console:silencio,TK:'tk',CHAT_ID:'1',_encerrarPreviasPorOutroAssunto:async()=>0,
      requestJson:async()=>{throw erro;}});
    vm.runInContext(fonte,ctx);
    return ctx.envTelegram('oi',null,'1',{detalhe:true});
  };
  const recusa=Object.assign(new Error('Provedor respondeu HTTP 400'),{status:400});
  assert.deepEqual(JSON.parse(JSON.stringify(await rodar(recusa))),{ok:false,incerto:false});
  assert.deepEqual(JSON.parse(JSON.stringify(await rodar(new Error('Tempo de resposta da integracao excedido')))),{ok:false,incerto:true});
  assert.match(BOT,/new NotificationDigest\(recordStore,\([^)]*\)=>envTelegram\([^)]*\{detalhe:true\}\)\)/);
  // O invólucro que registra o envio repassa o pedido de detalhe.
  assert.match(BOT,/envTelegram = async function\(texto, tId, chatId, opts\)/);
});

// ───────────────── 3 e 4. Descarte LGPD e lembretes de acompanhamento ─────────────────
const DIA=86400000;
function followup(clientes,{upsertOk=()=>true}={}){
  const tabela=new Map(clientes.map(c=>[String(c.chat_id),structuredClone(c)]));
  const log=[];
  const ctx={
    console:silencio,CHAT_ID:'1',
    sbGet:async(t,f)=>{if(t!=='clientes_pendentes')return[];if(f&&f.chat_id)return tabela.has(String(f.chat_id))?[structuredClone(tabela.get(String(f.chat_id)))]:[];return [...tabela.values()].map(v=>structuredClone(v));},
    sbUpsert:async(t,d)=>{const ok=upsertOk(t,d);log.push('UPSERT '+t+(ok?'':' (recusado)'));if(ok&&t==='clientes_pendentes')tabela.set(String(d.chat_id),structuredClone(d));return ok?{ok:true,status:201}:{ok:false,status:402};},
    sbDelete:async(t,f)=>{log.push('DELETE '+t+' '+f.chat_id);tabela.delete(String(f.chat_id));return {ok:true,status:204};},
    envTelegram:async t=>{log.push('Telegram: '+t);return true;},
    whatsappAutomaticAllowed:async()=>true,
    _lembreteAutomatico:async(c,t)=>{log.push('LEMBRETE '+c.chat_id+': '+t.slice(0,20));return true;},
    _agoraIso:()=>new Date().toISOString()
  };
  vm.createContext(ctx);
  const protegidos=(BOT.match(/\nconst (_STATUS_CLIENTE_PROTEGIDO = [^\n]+)/)||[])[1];
  vm.runInContext((protegidos?'var '+protegidos+'\n':'')+['_salvarPerfilCliente','_arquivarClienteMorto','_marcarEAvisar','_executarFollowupClientesPendentes'].map(n=>extrair(n)).join('\n')+'\nvar _followupClientesEmCurso=false;',ctx);
  // Erro dentro da rodada é engolido pelo try/catch dela: o teste o expõe.
  ctx.console={...silencio,warn:(...a)=>{if(/\[followup\] erro/.test(String(a[0])))log.push('ERRO '+a.slice(1).join(' '));}};
  return {ctx,log,tabela};
}

test('3. LGPD: cliente que falou há 2 horas não é apagado só porque o 1º contato tem 31 dias',async()=>{
  const agora=Date.now();
  const f=followup([{chat_id:'5538999990000',canal:'whatsapp',nome:'Maria',status:'coletando_pessoais',
    data_primeiro_contato:new Date(agora-31*DIA).toISOString(),ultimo_contato:new Date(agora-2*3600000).toISOString(),
    perguntou_fechamento:true,lembrete_24h_enviado:true,lembrete_48h_enviado:true}]);
  await f.ctx._executarFollowupClientesPendentes();
  assert.equal(f.log.filter(l=>l.startsWith('DELETE')||l.startsWith('ERRO')).length,0,f.log.join('\n'));
  assert.ok(f.tabela.has('5538999990000'));
});

test('3. LGPD: cliente pronto para petição nunca é apagado, mesmo parado há 40 dias',async()=>{
  const velho=new Date(Date.now()-40*DIA).toISOString();
  const f=followup([{chat_id:'2',canal:'telegram',nome:'João',status:'pronto_peticao',data_primeiro_contato:velho,ultimo_contato:velho,perguntou_fechamento:true,admin_notificado_sumico_72h:true,lembrete_docs_10d_enviado:true,lembrete_24h_enviado:true,lembrete_48h_enviado:true}]);
  await f.ctx._executarFollowupClientesPendentes();
  assert.equal(f.log.filter(l=>l.startsWith('DELETE')||l.startsWith('ERRO')).length,0,f.log.join('\n'));
});

test('3. LGPD: só apaga depois de gravar no arquivo morto; arquivo morto recusado = não apaga',async()=>{
  const velho=new Date(Date.now()-40*DIA).toISOString();
  const cli={chat_id:'3',canal:'telegram',nome:'Ana',status:'iniciando',data_primeiro_contato:velho,ultimo_contato:velho};
  const recusa=followup([cli],{upsertOk:t=>t!=='arquivo_morto_indice'});
  await recusa.ctx._executarFollowupClientesPendentes();
  assert.equal(recusa.log.filter(l=>l.startsWith('DELETE')||l.startsWith('ERRO')).length,0,recusa.log.join('\n'));
  assert.ok(recusa.tabela.has('3'));
  const ok=followup([cli]);
  await ok.ctx._executarFollowupClientesPendentes();
  const iArq=ok.log.indexOf('UPSERT arquivo_morto_indice'),iDel=ok.log.indexOf('DELETE clientes_pendentes 3');
  assert.ok(iArq>=0&&iDel>iArq,ok.log.join('\n'));
  assert.ok(!ok.tabela.has('3'));
});

test('4. _salvarPerfilCliente devolve false quando o banco recusa (sbUpsert não lança)',async()=>{
  const ctx=vm.createContext({console:silencio,sbUpsert:async()=>({ok:false,status:402,body:{message:'quota exceeded'}})});
  vm.runInContext(extrair('_salvarPerfilCliente'),ctx);
  assert.equal(await ctx._salvarPerfilCliente({chat_id:'1'}),false);
  const ok=vm.createContext({console:silencio,sbUpsert:async()=>({ok:true,status:201})});
  vm.runInContext(extrair('_salvarPerfilCliente'),ok);
  assert.equal(await ok._salvarPerfilCliente({chat_id:'1'}),true);
});

test('4. lembrete de 24 h: com o banco recusando a marca, o cliente não recebe o lembrete a cada hora',async()=>{
  const antes=new Date(Date.now()-25*3600000).toISOString();
  const cli={chat_id:'5538999990001',canal:'whatsapp',nome:'Rui',status:'coletando_pessoais',data_primeiro_contato:antes,ultimo_contato:antes,atualizado_em:antes};
  const recusa=followup([cli],{upsertOk:()=>false});
  for(let i=0;i<3;i++)await recusa.ctx._executarFollowupClientesPendentes();
  assert.equal(recusa.log.filter(l=>l.startsWith('LEMBRETE')||l.startsWith('ERRO')).length,0,recusa.log.join('\n'));
  const ok=followup([cli]);
  for(let i=0;i<3;i++)await ok.ctx._executarFollowupClientesPendentes();
  assert.equal(ok.log.filter(l=>l.startsWith('LEMBRETE')).length,1,'com o banco gravando, sai uma vez');
  assert.equal(ok.tabela.get('5538999990001').lembrete_24h_enviado,true);
});

test('4. lembrete que não saiu (WhatsApp recusou) não fica marcado como enviado',async()=>{
  const antes=new Date(Date.now()-25*3600000).toISOString();
  const f=followup([{chat_id:'5538999990002',canal:'whatsapp',nome:'Lia',status:'coletando_pessoais',data_primeiro_contato:antes,ultimo_contato:antes,atualizado_em:antes}]);
  f.ctx._lembreteAutomatico=async()=>false;
  await f.ctx._executarFollowupClientesPendentes();
  assert.notEqual(f.tabela.get('5538999990002').lembrete_24h_enviado,true);
});

// ───────────────────────── 5. Arquivo morto › Limpar ─────────────────────────
test('5. Limpar arquivo morto: só apaga quem foi arquivado; conta só exclusão confirmada; devolve as falhas',async()=>{
  const {setup}=require('./runtime');
  const velho=new Date(Date.now()-40*DIA).toISOString();
  const rows=['a','b','c'].map(id=>({chat_id:id,nome:'Cliente '+id,status:'iniciando',ultimo_contato:velho}));
  const log=[];
  const rt=setup({
    sbGet:async t=>t==='clientes_pendentes'?structuredClone(rows):[],
    sbUpsert:async(t,d)=>{log.push('UPSERT '+t+' '+d.chat_id);return d.chat_id==='b'?{ok:false,status:402}:{ok:true,status:201};},
    sbDelete:async(t,f)=>{log.push('DELETE '+t+' '+f.chat_id);return f.chat_id==='c'?{ok:false,status:500}:{ok:true,status:204};}
  });
  const helper=extrair('_arquivarClienteMorto');
  if(helper)vm.runInContext(helper,rt.context);
  const r=await rt.request('/api/arquivo-morto/limpar',rt.token('admin'),{tipo:'inativos'},'POST');
  const body=JSON.parse(r.body);
  assert.equal(body.removidos,1,r.body);
  assert.ok(!log.includes('DELETE clientes_pendentes b'),'sem cópia no arquivo morto, não apaga');
  assert.deepEqual((body.falhas||[]).map(f=>f.chat_id).sort(),['b','c']);
  assert.equal(body.ok,false);
});

// ───────────────────────── 6. Datas de andamento em UTC ─────────────────────────
test('6. baixa de prazo às 22h30 de Brasília grava o andamento com a data de Brasília',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-23T01:30:00.000Z')}); // 22/12 22:30 em Brasília
  const {officeRoutes}=require('../lib/office-routes');
  let rows=[{id:'p1',nome:'Maria x Banco',numero:'5000000-00.2026.8.13.0001',status:'ATIVO',andamentos:[],prazoReal:'2027-01-10'}];
  const ps={async read(){return{processes:structuredClone(rows),version:1};},
    async mutate(fn){const next=structuredClone(rows),value=await fn(next);rows=next;return{value,processes:structuredClone(rows),version:2};}};
  const baixa=async body=>{let status=0;await officeRoutes({url:'/api/escritorio/prazos/cumprido',method:'POST'},{writeHead:s=>{status=s;},end(){}},
    {headers:{},authenticate:()=>'advogado',body:async()=>body,processStore:ps,courtReadingIntegrityKey:'0123456789abcdef0123456789abcdef'});return status;};
  assert.equal(await baixa({processo_id:'p1',acao:'marcar'}),200);
  assert.equal(rows[0].andamentos[0].data,'2026-12-22');
  assert.equal(await baixa({processo_id:'p1',acao:'desfazer'}),200);
  assert.equal(rows[0].andamentos[0].data,'2026-12-22');
});

test('6. distribuição confirmada às 22h30 de Brasília grava o andamento com a data de Brasília',()=>{
  const W=require('../lib/workflow');
  const r=W.distribute({id:'p1',status:'PRONTO',andamentos:[]},{setor:'judicial',numero:'0001234-56.2026.8.13.0704'},'2026-12-23T01:30:00.000Z');
  assert.equal(r.andamentos[0].data,'2026-12-22');
});

// ───────────────────────── 7 e 8. Telegram ─────────────────────────
function telegramFake(fila){
  let confirmado=0;
  return async url=>{
    if(url.includes('getWebhookInfo'))return {ok:true,result:{url:''}};
    const off=Number(new URL(url).searchParams.get('offset'));
    const lim=Number(new URL(url).searchParams.get('limit'))||100;
    if(off===-1){confirmado=fila[fila.length-1].update_id;return {ok:true,result:[fila[fila.length-1]]};}
    if(off>0)confirmado=Math.max(confirmado,off-1);
    return {ok:true,result:fila.filter(u=>u.update_id>=off&&u.update_id>confirmado).slice(0,lim)};
  };
}

test('7. Telegram sem marcador salvo: atende o que estava na fila (recente), não descarta',async()=>{
  const {createTelegramPoller}=require('../lib/telegram-poller');
  const agora=Math.floor(Date.now()/1000);
  const fila=[
    {update_id:499,message:{message_id:1,date:agora-3*86400,text:'mensagem de 3 dias atrás',chat:{id:1}}},
    {update_id:500,message:{message_id:2,date:agora-600,text:'confirmo prazo 123 para 10/01/2027',chat:{id:1}}},
    {update_id:501,message:{message_id:3,date:agora-60,text:'quais meus prazos?',chat:{id:1}}}];
  const atendidas=[];let tick;
  const s=memStore();
  const p=createTelegramPoller({token:'t',requestJson:telegramFake(fila),adapter:async m=>atendidas.push(m.text),records:s,logger:silencio,setTimer:fn=>{tick=fn;return 1;},clearTimer(){}});
  await p.start();await tick();await p.stop();
  assert.deepEqual(atendidas,['confirmo prazo 123 para 10/01/2027','quais meus prazos?'],'antigas (> 24 h) ficam de fora');
  assert.equal(s.mem.get('lex_telegram_poll_cursor_v1').update_id,501);
});

// Regra mudou em 27/12/2026: o corte em 20 deixava mensagem recente do titular sem resposta.
test('7. Telegram sem marcador: atende todas as das últimas 24 horas',async()=>{
  const {createTelegramPoller}=require('../lib/telegram-poller');
  const agora=Math.floor(Date.now()/1000);
  const fila=Array.from({length:30},(_,i)=>({update_id:1000+i,message:{message_id:i,date:agora-300+i,text:'m'+i,chat:{id:1}}}));
  const atendidas=[];let tick;
  const p=createTelegramPoller({token:'t',requestJson:telegramFake(fila),adapter:async m=>atendidas.push(m.text),records:memStore(),logger:silencio,setTimer:fn=>{tick=fn;return 1;},clearTimer(){}});
  await p.start();await tick();await p.stop();
  assert.deepEqual(atendidas,fila.map(u=>u.message.text));
});

test('8. Telegram grava o marcador só depois de atender; reinício no meio do atendimento não perde a mensagem',async t=>{
  const {createTelegramPoller}=require('../lib/telegram-poller');
  const vivo=setInterval(()=>{},1000); // a espera do stop() usa relógio unref: mantém o teste vivo
  t.after(()=>clearInterval(vivo));
  const s=memStore();s.mem.set('lex_telegram_poll_cursor_v1',{update_id:100});
  const fila=[{update_id:101,message:{message_id:9,date:Math.floor(Date.now()/1000),text:'Faça a contestação do processo X',chat:{id:1}}}];
  const requestJson=async url=>{
    if(url.includes('getWebhookInfo'))return {ok:true,result:{url:''}};
    const off=Number(new URL(url).searchParams.get('offset'));
    return {ok:true,result:fila.filter(u=>u.update_id>=off)};
  };
  // Instância 1: o atendimento demora (chamada de IA) e chega o desligamento do deploy.
  let libera;const travada=new Promise(r=>{libera=r;});
  const cursorNoAtendimento=[];let tick1;
  const p1=createTelegramPoller({token:'x',requestJson,records:s,logger:silencio,stopWaitMs:20,
    setTimer:fn=>{tick1=fn;return 1;},clearTimer(){},
    adapter:async()=>{cursorNoAtendimento.push(s.mem.get('lex_telegram_poll_cursor_v1').update_id);await travada;}});
  await p1.start();
  const emVoo=tick1();
  while(!cursorNoAtendimento.length)await new Promise(r=>setImmediate(r));
  await p1.stop();
  assert.equal(cursorNoAtendimento[0],100,'o marcador não anda antes do atendimento');
  assert.equal(s.mem.get('lex_telegram_poll_cursor_v1').update_id,100,'processo encerrado no meio: marcador continua antes da mensagem');
  // Instância 2 (nova versão) sobe e atende.
  const atendidas=[];let tick2;
  const p2=createTelegramPoller({token:'x',requestJson,records:s,logger:silencio,setTimer:fn=>{tick2=fn;return 1;},clearTimer(){},adapter:async m=>atendidas.push(m.text)});
  await p2.start();await tick2();await p2.stop();
  assert.deepEqual(atendidas,['Faça a contestação do processo X']);
  assert.equal(s.mem.get('lex_telegram_poll_cursor_v1').update_id,101);
  libera();await emVoo;
});

// ───────────────────── 9. Pedaço de PDF que passa do tempo ─────────────────────
function chunks(analisarDoc){
  const ctx=vm.createContext({console:silencio,process:{env:{}},Buffer,
    CHUNK_RETRY_MAX:4,CHUNK_TIMEOUT_MS:180000,CHUNK_TOKENS_ESTIMADOS:1000,BACKOFF_BASE_MS:30000,PDF_STREAM_THRESHOLD_MB:50,
    _rateLimitHistorico:[],
    _dividirPDFEmChunks:async()=>[{chunkIdx:1,paginas:10},{chunkIdx:2,paginas:10}],
    _bufferDoChunk:c=>Buffer.from('c'+c.chunkIdx),_liberarChunk(){},_esperarSlotAnthropic:async()=>{},_registrarUsoTokens(){},
    _consolidarAnalises:a=>({parciais:a}),analisarDoc,
    // Espera de nova tentativa corre na hora; o relógio de 180 s do Promise.race nunca dispara aqui.
    setTimeout:(fn,ms)=>{if(ms<180000)Promise.resolve().then(fn);return 0;}});
  vm.runInContext(['_ehErroRateLimit','_erroChunkPodeRepetir','_analisarDocEmChunks'].map(n=>extrair(n)).join('\n'),ctx);
  return ctx;
}
test('9. pedaço de PDF que estourou o tempo (a IA pode ter cobrado) não é refeito',async()=>{
  const chamadas={};
  const ctx=chunks(async(b,_pdf,nome)=>{chamadas[nome]=(chamadas[nome]||0)+1;if(nome.includes('_p1'))throw new Error('Tempo de resposta excedido');return {ok:nome};});
  const r=await ctx._analisarDocEmChunks(Buffer.from('x'),true,'autos.pdf');
  assert.equal(chamadas['autos_p1.pdf'],1,'tempo esgotado não repete');
  assert.equal(r.parciais.filter(a=>a._erro).length,1);
});
test('9. erro de rede rápido (conexão caiu) é refeito',async()=>{
  const chamadas={};
  const ctx=chunks(async(b,_pdf,nome)=>{chamadas[nome]=(chamadas[nome]||0)+1;if(nome.includes('_p1')&&chamadas[nome]===1)throw Object.assign(new Error('read ECONNRESET'),{code:'ECONNRESET'});return {ok:nome};});
  const r=await ctx._analisarDocEmChunks(Buffer.from('x'),true,'autos.pdf');
  assert.equal(chamadas['autos_p1.pdf'],2);
  assert.equal(r.parciais.filter(a=>a._erro).length,0);
  assert.doesNotMatch(extrair('_analisarDocEmChunks'),/Promise\.race/,'sem corrida que não cancela a chamada');
});

// ───────────────────── 10. Recuperação de tarefas ─────────────────────
test('10. recuperação de tarefas acha tarefa aberta antiga (fora das 100 mais recentes) e lê só os campos necessários',async()=>{
  const {TaskEngine}=require('../lib/task-engine');
  const agora=Date.parse('2026-12-23T12:00:00.000Z');
  const linhas=new Map();
  const add=(id,v,stamp)=>linhas.set('lex_task:'+id,{valor:{id,...v},atualizado_em:stamp});
  for(let i=0;i<150;i++)add(String(i).padStart(32,'0'),{status:'concluida',tipo:'analise',instrucao:'x'.repeat(5000),resultado:'y'.repeat(20000)},new Date(agora-i*60000).toISOString());
  const velha='f'.repeat(32);
  add(velha,{status:'na_fila',tipo:'analise',instrucao:'Analise o caso',processo_id:null,criada_em:'2026-12-20T10:00:00.000Z',tentativas:0},'2026-12-20T10:00:00.000Z');
  const ordem=()=>[...linhas.entries()].sort((a,b)=>b[1].atualizado_em.localeCompare(a[1].atualizado_em));
  const pedidos=[];
  const store={
    async read(k){const r=linhas.get(k);return r?{value:structuredClone(r.valor)}:null;},
    async list(prefix){pedidos.push('list');return ordem().filter(([k])=>k.startsWith(prefix)).slice(0,100).map(([,r])=>structuredClone(r.valor));},
    async listFields(prefix,fields,{status,limit=100}={}){
      pedidos.push({fields,status,limit});
      return ordem().filter(([k,r])=>k.startsWith(prefix)&&(!status||status.includes(r.valor.status))).slice(0,limit)
        .map(([k,r])=>Object.fromEntries([['chave',k],...fields.map(f=>[f,r.valor[f]==null?null:String(r.valor[f])])]));
    },
    async change(k,fn){const r=linhas.get(k);const v=await fn(r?structuredClone(r.valor):null);if(v!==undefined)linhas.set(k,{valor:v,atualizado_em:new Date(agora).toISOString()});return v;}
  };
  const engine=new TaskEngine({store,processes:async()=>[],now:()=>agora});
  const recuperadas=await engine.recoverStale();
  assert.deepEqual(recuperadas.map(t=>t.id),[velha]);
  assert.equal(recuperadas[0].instrucao,'Analise o caso','a tarefa recuperada vem inteira para executar');
  assert.ok(!pedidos.includes('list'),'não lê as tarefas inteiras');
  const filtrado=pedidos.find(p=>p.status);
  assert.deepEqual([...filtrado.status].sort(),['aguardando_ia','executando','na_fila']);
  assert.ok(!filtrado.fields.includes('resultado')&&!filtrado.fields.includes('instrucao'));
  // Pedido guardado à espera da IA volta para a fila inteiro quando ela está disponível, mesmo antigo.
  const guardado='e'.repeat(32);
  add(guardado,{status:'aguardando_ia',tipo:'analise',instrucao:'Pedido guardado',criada_em:'2026-12-19T10:00:00.000Z'},'2026-12-19T10:00:00.000Z');
  engine.available=()=>false;
  assert.ok(!(await engine.recoverStale()).some(t=>t.id===guardado),'sem IA, continua guardado');
  engine.available=()=>true;
  const volta=(await engine.recoverStale()).find(t=>t.id===guardado);
  assert.equal(volta?.status,'na_fila');assert.equal(volta.instrucao,'Pedido guardado');
});
