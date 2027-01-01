'use strict';

function createTelegramPoller({
  token, requestJson, adapter, records, logger=console,
  setTimer=setTimeout, clearTimer=clearTimeout,
  cursorKey='lex_telegram_poll_cursor_v1', baseDelayMs=3000, maxDelayMs=60000,
  takeoverWebhook=false, stopWaitMs=3000,
  notify=null, falhasKey='lex_telegram_nao_atendidas_v1',
  backlogMax=500, backlogMaxAgeMs=24*60*60*1000, now=()=>Date.now(),
  cursorMaxAgeMs=6*24*60*60*1000
}={}) {
  if(typeof requestJson!=='function') throw new Error('telegramPoller: requestJson obrigatorio');
  if(typeof adapter!=='function') throw new Error('telegramPoller: adapter obrigatorio');
  if(!records || typeof records.read!=='function' || typeof records.change!=='function') throw new Error('telegramPoller: records obrigatorio');

  let running=false, timer=null, inFlight=false, inFlightDone=null, resolveInFlight=null;
  let ownerCheckNeeded=true;
  let failures=0, lastUpdateId=0, cursorLoaded=false, generation=0, conflictSince=0, conflictReported=false, cursorPersistWarned=false;
  let cursorInitialized=false, backlog=null;
  // Quando o último aviso andou (ms). O Telegram troca a numeração ao acaso depois de uma semana sem
  // mensagem (core.telegram.org/bots/api, objeto Update): o número novo pode ser MENOR que o cursor
  // guardado e, comparado com ele, toda mensagem nova parecia velha e era descartada para sempre.
  // Depois de seis dias parado, o cursor não serve mais: lê a fila sem ele e recomeça do que vier.
  let cursorAt=0, renewing=false;
  // Prova de vida: última consulta respondida pelo Telegram e última mensagem que chegou (não some quando o cursor velho é largado).
  let lastReadAt=0, lastMessageAt=0;
  // Mensagem que falhou no atendimento: antes sobrava só uma linha no registro do servidor, e quem mandou ficava sem saber.
  // O LEX não repete sozinho (a ordem pode ter sido cumprida pela metade, e repetir mandaria duas mensagens ao cliente):
  // ele anota e avisa o titular, insistindo até o aviso sair. Guarda só hora, tipo e primeiro nome, nunca o texto.
  let naoAtendidas=null;
  const descrever=m=>{
    const b=m?.callback_query,x=b?.message||m||{},de=String((b||m)?.from?.first_name||m?.chat?.first_name||'').slice(0,40);
    const tipo=b?'toque em botão':m?.document?'documento':m?.photo?'foto':m?.voice||m?.audio?'áudio':'mensagem';
    const quando=new Date(b||!(Number(x.date)>0)?now():Number(x.date)*1000);
    return tipo+(de?' de '+de:'')+', '+quando.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
  };
  async function anotarFalha(msg){
    if(!notify)return;
    const item=descrever(msg);naoAtendidas=[...(naoAtendidas||[]),item].slice(-50);
    await records.change(falhasKey,cur=>({itens:[...(Array.isArray(cur?.itens)?cur.itens:[]),item].slice(-50)})).catch(e=>logger.warn?.('[Telegram] falha de atendimento nao gravada:',e.message));
  }
  async function avisarFalhas(){
    if(!notify)return;
    if(naoAtendidas===null){const r=await records.read(falhasKey).catch(()=>undefined);if(r===undefined)return;naoAtendidas=Array.isArray(r?.value?.itens)?r.value.itens:[]}
    if(!naoAtendidas.length)return;
    const lista=naoAtendidas,n=lista.length;
    const texto='Atenção: recebi e não consegui atender '+(n===1?'uma mensagem':n+' mensagens')+' no Telegram:\n'+lista.slice(-10).map(x=>'- '+x).join('\n')+'\nMande de novo. Se era uma ordem, confira antes se ela já foi cumprida.';
    if(!await Promise.resolve(notify(texto)).catch(()=>false))return; // não saiu: tenta na próxima volta
    naoAtendidas=[];
    await records.change(falhasKey,cur=>({itens:(Array.isArray(cur?.itens)?cur.itens:[]).slice(n)})).catch(e=>logger.warn?.('[Telegram] lista de falhas nao limpa:',e.message));
  }
  const readOk=()=>{ if(!lastReadAt) logger.log?.('[Telegram] leitura ligada: o Telegram respondeu e o LEX esta ouvindo.'); lastReadAt=now(); };
  const cursorStale=()=>lastUpdateId>0 && cursorAt>0 && now()-cursorAt>=cursorMaxAgeMs;
  // callback_query: toque nos botões que o LEX põe embaixo das perguntas.
  const allowed='&allowed_updates='+encodeURIComponent('["message","channel_post","callback_query"]');

  const api=method=>'https://api.telegram.org/bot'+token+'/'+method;
  const schedule=delay=>{
    if(!running) return;
    if(timer) clearTimer(timer);
    timer=setTimer(()=>{ timer=null; return tick().catch(e=>logger.warn?.('[Telegram] poll tick falhou:',e.message)); },delay);
  };
  const retryDelay=()=>Math.min(maxDelayMs,baseDelayMs*Math.pow(2,Math.min(failures,5)));
  const terminalStatus=e=>[401,403,404].includes(Number(e?.status));
  const alive=gen=>running && gen===generation;

  // O cursor só anda DEPOIS de atender a mensagem (antes andava antes: deploy no meio do
  // atendimento perdia a mensagem). Anda na memória primeiro; se o banco recusar a gravação
  // (ex.: 402 do Supabase), a recepção segue com o cursor em memória — antes o erro voltava ao
  // laço e a mesma mensagem era reentregue a cada ciclo. O getUpdates seguinte (offset) já
  // confirma a entrega no próprio Telegram.
  async function saveCursor(updateId) {
    const fresh=renewing;renewing=false;
    lastUpdateId=fresh?(Number(updateId)||0):Math.max(lastUpdateId,Number(updateId)||0);
    cursorAt=now();
    try {
      await records.change(cursorKey,current=>({
        update_id:fresh?(Number(updateId)||0):Math.max(Number(current?.update_id)||0,Number(updateId)||0),
        atualizado_em:new Date(now()).toISOString()
      }));
      cursorPersistWarned=false;
    } catch(e) {
      if(!cursorPersistWarned){ cursorPersistWarned=true; logger.warn?.('[Telegram] cursor nao gravado no banco; seguindo com o cursor em memoria:',e.message); }
    }
  }

  // Ligado com o banco fora do ar, o LEX não sabe de que mensagem continuar. Antes ficava mudo. Agora espia a fila SEM confirmar
  // nada (sem offset, o Telegram continua guardando as mensagens, por até 24 horas) e quem escreveu fica sabendo. Quando o banco
  // volta, elas são atendidas normalmente.
  let semBanco=null,espiouEm=0,avisadoAte=0;
  async function ouvirSemBanco(){
    if(!semBanco||now()-espiouEm<60*1000)return;
    espiouEm=now();
    try{
      const r=await requestJson(api('getUpdates')+'?limit=100&timeout=0'+allowed,{timeoutMs:10000});
      const novas=(Array.isArray(r?.result)?r.result:[]).filter(u=>(Number(u?.update_id)||0)>avisadoAte).map(u=>({id:Number(u.update_id),msg:u.callback_query?{...u.callback_query.message,from:u.callback_query.from}:u.message})).filter(u=>u.msg);
      if(novas.length&&await semBanco(novas.map(u=>u.msg))!==false)avisadoAte=Math.max(...novas.map(u=>u.id));
    }catch(e){logger.warn?.('[Telegram] fila nao espiada sem o banco:',e.message)}
  }

  async function loadCursor() {
    if(cursorLoaded) return;
    let row;
    try { row=await records.read(cursorKey); } catch(e) { await ouvirSemBanco(); throw e; }
    lastUpdateId=Number(row?.value?.update_id)||0;
    cursorAt=Date.parse(row?.value?.atualizado_em||'')||0; lastMessageAt=cursorAt;
    cursorLoaded=true;
  }
  // Cursor parado há seis dias ou mais: larga o número antigo (na memória e na próxima gravação).
  function dropStaleCursor() {
    if(!cursorStale()) return;
    logger.warn?.('[Telegram] nenhuma mensagem ha mais de seis dias: recomeco a leitura sem o numero antigo.');
    lastUpdateId=0; cursorInitialized=false; renewing=true; cursorAt=0;
  }

  // Sem cursor salvo (instalação nova ou cursor perdido): antes pedia offset=-1, marcava a
  // última mensagem como lida e descartava a fila sem atender — o titular escrevia com o
  // servidor parado e ficava sem resposta. Agora lê a fila e atende o que é recente: só as
  // mensagens das últimas 24 h e, delas, as backlogMax mais novas (sem enxurrada antiga).
  async function initializeCursor(gen) {
    dropStaleCursor();
    if(lastUpdateId>0 || cursorInitialized || !alive(gen)) return;
    const all=[];let offset=0;
    for(let page=0;page<5;page++){
      const r=await requestJson(api('getUpdates')+'?offset='+offset+'&limit=100&timeout=0'+allowed,{timeoutMs:10000});
      if(!alive(gen)) return;
      if(!r?.ok) throw new Error('getUpdates inicial nao confirmado');
      readOk();
      const res=Array.isArray(r.result)?r.result:[];
      all.push(...res);
      if(res.length<100) break;
      offset=(Number(res[res.length-1]?.update_id)||0)+1;
    }
    cursorInitialized=true;
    if(!all.length) return;
    const limite=(now()-backlogMaxAgeMs)/1000;
    const recentes=all.filter(u=>{
      const d=Number((u?.message||u?.channel_post||u?.callback_query?.message)?.date);
      return !(d>0) || d>=limite; // sem data não dá para julgar a idade: atende
    }).slice(-Math.max(0,backlogMax));
    const ultimo=Number(all[all.length-1]?.update_id)||0;
    const ate=recentes.length?(Number(recentes[0].update_id)||1)-1:ultimo;
    if(ate>0) await saveCursor(ate); // descarta só as antigas
    if(!alive(gen)) return;
    backlog=recentes;
    if(all.length>recentes.length) logger.warn?.('[Telegram] partida sem cursor: '+(all.length-recentes.length)+' mensagem(ns) antiga(s) na fila nao atendida(s); '+recentes.length+' recente(s) sera(o) atendida(s).');
  }

  async function webhookActive() {
    const info=await requestJson(api('getWebhookInfo'),{timeoutMs:10000});
    if(!info?.ok) throw new Error('getWebhookInfo nao confirmado');
    return !!String(info.result?.url||'').trim();
  }

  async function ensurePollingOwner(gen) {
    if(!await webhookActive()) return true;
    if(!alive(gen)) return false;
    if(!takeoverWebhook) return false;
    const removed=await requestJson(api('deleteWebhook')+'?drop_pending_updates=true',{timeoutMs:10000});
    if(!alive(gen)) return false;
    if(!removed?.ok) throw new Error('deleteWebhook nao confirmado');
    if(await webhookActive()) throw new Error('webhook permaneceu ativo apos deleteWebhook');
    if(!alive(gen)) return false;
    logger.warn?.('[Telegram] webhook anterior removido; polling assumiu recepcao.');
    return true;
  }

  async function tick() {
    if(!running || inFlight) return;
    const gen=generation;
    inFlight=true;
    inFlightDone=new Promise(resolve=>{ resolveInFlight=resolve; });
    try {
      await loadCursor();
      if(!alive(gen)) return;
      // getWebhookInfo só na partida e depois de 409 (antes era a cada ciclo: chamada à toa).
      if(ownerCheckNeeded) {
        if(!await ensurePollingOwner(gen)) {
          if(!alive(gen)) return;
          logger.warn?.('[Telegram] webhook ativo; polling getUpdates desativado.');
          running=false; generation++; return;
        }
        ownerCheckNeeded=false;
      }
      if(!alive(gen)) return;
      await initializeCursor(gen);
      if(!alive(gen)) return;
      let updates;
      if(backlog){ updates=backlog; backlog=null; }
      else {
        const data=await requestJson(api('getUpdates')+'?offset='+(lastUpdateId+1)+'&timeout=30'+allowed,{timeoutMs:40000});
        if(!alive(gen)) return;
        if(!data?.ok) throw new Error('getUpdates nao confirmado');
        readOk();
        updates=data.result||[];
      }
      for(const update of updates) {
        if(!alive(gen)) return;
        const id=Number(update?.update_id)||0;
        if(!id || id<=lastUpdateId) continue;
        const msg=update.message||update.channel_post||(update.callback_query?{callback_query:update.callback_query}:null);
        if(msg) {
          lastMessageAt=now(); logger.log?.('[Telegram] mensagem recebida.'); // sem texto nem remetente
          try { await adapter(msg); }
          catch(adapterErr) { logger.warn?.('[Telegram] mensagem '+id+' nao foi atendida (falha no adaptador):',adapterErr.message); await anotarFalha(msg); }
        }
        // Atendida (ou falhou no adaptador, que não se repete para não travar a fila): só agora
        // o cursor anda. Se o processo morrer no meio do atendimento, a próxima instância recebe a
        // mensagem de novo (a recepção de clientes tem trava por message_id).
        await saveCursor(id);
        if(!alive(gen)) return;
      }
      failures=0;conflictSince=0;conflictReported=false;
      await avisarFalhas();
      schedule(baseDelayMs);
    } catch(e) {
      failures++;
      if(terminalStatus(e)) {
        running=false; generation++;
        logger.warn?.('[Telegram] polling desativado por erro terminal HTTP '+Number(e.status)+'.');
        return;
      }
      const is409=Number(e?.status)===409 || /409|conflict/i.test(String(e?.message||''));
      if(is409) ownerCheckNeeded=true;
      if(is409){
        // Troca de versão no Render causa 409 por alguns segundos (duas instâncias). Passando de
        // 5 minutos, é outro programa lendo o mesmo bot: diz isso uma vez, com a solução.
        const now=Date.now();
        if(!conflictSince)conflictSince=now;
        if(now-conflictSince>5*60*1000&&!conflictReported){
          conflictReported=true;
          logger.error?.('[Telegram] 409 há mais de 5 minutos: outro programa está lendo este mesmo bot (outro deploy, cópia local ou webhook). Desligue o outro ou gere um token novo no BotFather e troque TELEGRAM_TOKEN no Render.');
        }else if(!conflictReported)logger.warn?.('[Telegram] 409 Conflict: outro consumidor/webhook pode estar ativo; revalidando com backoff.');
      }
      else{
        // Outro erro interrompe a sequência de 409: a contagem recomeça do zero.
        conflictSince=0;conflictReported=false;
        logger.warn?.('[Telegram] polling indisponivel; nova tentativa com backoff:',e.message);
      }
      // 429: o Telegram diz quanto esperar (retry_after, em segundos); tentar antes só renova o bloqueio.
      const pedido=Number(e?.retryAfter)>0?Math.min(Number(e.retryAfter)*1000,60*60*1000):0;
      schedule(Math.max(retryDelay(),pedido));
    } finally {
      inFlight=false;
      const done=resolveInFlight; resolveInFlight=null;
      if(done) done();
      inFlightDone=null;
    }
  }

  async function start() {
    if(running) return {ok:true,already_running:true};
    if(!token) return {ok:false,disabled:true,reason:'token_ausente'};
    running=true;conflictSince=0;conflictReported=false;ownerCheckNeeded=true;
    const gen=++generation;
    try {
      await loadCursor();
      if(!alive(gen)) return {ok:false,stopped:true};
      if(!await ensurePollingOwner(gen)) {
        if(!alive(gen)) return {ok:false,stopped:true};
        running=false; generation++;
        logger.warn?.('[Telegram] webhook ativo; polling nao iniciado.');
        return {ok:false,webhook:true};
      }
      ownerCheckNeeded=false;
      if(!alive(gen)) return {ok:false,stopped:true};
      await initializeCursor(gen);
      if(!alive(gen)) return {ok:false,stopped:true};
      schedule(0);
      return {ok:true};
    } catch(e) {
      failures++;
      if(terminalStatus(e)) {
        running=false; generation++;
        logger.warn?.('[Telegram] polling nao iniciado por erro terminal HTTP '+Number(e.status)+'.');
        return {ok:false,terminal:true,status:Number(e.status)};
      }
      logger.warn?.('[Telegram] inicializacao do polling falhou; tentando novamente com backoff:',e.message);
      ownerCheckNeeded=true;
      const pedido=Number(e?.retryAfter)>0?Math.min(Number(e.retryAfter)*1000,60*60*1000):0;
      schedule(Math.max(retryDelay(),pedido));
      return {ok:false,retrying:true,error:e.message};
    }
  }

  async function stop() {
    running=false; generation++;
    if(timer) clearTimer(timer);
    timer=null;
    // A consulta longa ao Telegram dura até 40 s; o desligamento espera no máximo stopWaitMs
    // (o tick em voo já foi invalidado pela geração e não chama o adaptador depois).
    const pending=inFlightDone;
    if(pending) {
      let t=null;
      await Promise.race([pending,new Promise(resolve=>{ t=setTimeout(resolve,stopWaitMs); t.unref?.(); })]);
      if(t) clearTimeout(t);
    }
  }

  return {start,stop,semBanco:fn=>{semBanco=fn},state:()=>({running,inFlight,failures,lastUpdateId,cursorLoaded,generation,ultima_mensagem_em:lastMessageAt?new Date(lastMessageAt).toISOString():null,ultima_leitura_em:lastReadAt?new Date(lastReadAt).toISOString():null})};
}
module.exports={createTelegramPoller};
