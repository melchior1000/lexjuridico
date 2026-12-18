'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createChannelCommandOutbox,PREFIX}=require('../lib/channel-command-outbox');

function records(){
  const map=new Map();
  return{
    async read(key){return map.has(key)?{value:structuredClone(map.get(key)),stamp:new Date().toISOString()}:null},
    async change(key,fn){
      const old=map.has(key)?structuredClone(map.get(key)):null;
      const next=await fn(old);
      if(next!==undefined)map.set(key,structuredClone(next));
      return next===undefined?old:structuredClone(next);
    },
    async list(prefix){return[...map.entries()].filter(([k])=>k.startsWith(prefix)).map(([,v])=>structuredClone(v))},
    map
  };
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));

test('ordem vira previa e não envia antes da confirmação humana',async()=>{
  const rec=records(),deliveries=[],events=[];
  const out=createChannelCommandOutbox({
    records:rec,
    compose:async job=>'Olá, falo com você amanhã.',
    deliverDetailed:async input=>{deliveries.push(input);return{ok:true,state:'confirmado',provider_id:'msg-1'}},
    receptionStore:{appendEvent:async e=>{events.push(e);return e}},
    log:()=>{}
  });
  const job=await out.enqueue({origem:'whatsapp',id:'5561999999999',nome:'Cliente',comando:'Diga a ele que falo amanhã',historico:[]});
  assert.equal(job.status,'pendente');
  await flush();
  let saved=await out.read(job.id);
  assert.equal(saved.status,'aguardando_confirmacao');
  assert.equal(saved.texto_final,'Olá, falo com você amanhã.');
  assert.equal(deliveries.length,0);

  await out.confirm(job.id,{texto:'Olá. Falo com você amanhã.'});
  await flush();
  saved=await out.read(job.id);
  assert.equal(saved.status,'enviado');
  assert.equal(saved.provider_id,'msg-1');
  assert.deepEqual(deliveries,[{origem:'whatsapp',id:'5561999999999',texto:'Olá. Falo com você amanhã.'}]);
  assert.equal(events.length,1);
  assert.equal(events[0].direcao,'saida_operador');
});

test('erro real do provedor fica persistido no job',async()=>{
  const rec=records();
  const out=createChannelCommandOutbox({
    records:rec,
    compose:async()=> 'Mensagem pronta',
    deliverDetailed:async()=>({ok:false,state:'aguardando_pareamento',error:'Evolution indisponível: aguardando_pareamento.'}),
    receptionStore:{appendEvent:async()=>{}},
    log:()=>{}
  });
  const job=await out.enqueue({origem:'whatsapp',id:'5561988888888',comando:'Responda'});
  await flush();
  await out.confirm(job.id);
  await flush();
  const saved=await out.read(job.id);
  assert.equal(saved.status,'falhou');
  assert.equal(saved.provider_state,'aguardando_pareamento');
  assert.match(saved.last_error,/aguardando_pareamento/);
});

test('reinício no meio do POST não reenvia automaticamente resultado ambíguo',async()=>{
  const rec=records();
  const out=createChannelCommandOutbox({
    records:rec,compose:async()=> 'x',deliverDetailed:async()=>({ok:true}),receptionStore:{appendEvent:async()=>{}},log:()=>{},staleMs:1
  });
  const id='ambiguous';
  await rec.change(PREFIX+id,()=>({id,origem:'whatsapp',contato_id:'5561999999999',status:'enviando',atualizado_em:'2020-01-01T00:00:00.000Z'}));
  await out.recover();
  const saved=await out.read(id);
  assert.equal(saved.status,'falhou');
  assert.match(saved.last_error,/resultado pode ser indeterminado/);
});

test('cancelamento antes do envio impede entrega',async()=>{
  const rec=records(),deliveries=[];
  const out=createChannelCommandOutbox({
    records:rec,compose:async()=> 'Mensagem pronta',deliverDetailed:async x=>{deliveries.push(x);return{ok:true}},receptionStore:{appendEvent:async()=>{}},log:()=>{}
  });
  const job=await out.enqueue({origem:'telegram',id:'12345',comando:'Diga oi'});
  await flush();
  await out.cancel(job.id);
  await flush();
  const saved=await out.read(job.id);
  assert.equal(saved.status,'cancelado');
  assert.equal(deliveries.length,0);
});

test('mensagem já aprovada pelo titular sai com o texto aprovado, sem compositor, e exige quem aprovou',async()=>{
  const rec=records(),deliveries=[];
  let composed=0;
  const out=createChannelCommandOutbox({
    records:rec,
    compose:async()=>{composed++;return'NÃO DEVIA SER USADO'},
    deliverDetailed:async input=>{deliveries.push(input);return{ok:true,state:'confirmado',provider_id:'msg-9'}},
    receptionStore:{appendEvent:async()=>{}},
    log:()=>{}
  });
  await assert.rejects(out.enqueueApproved({origem:'whatsapp',id:'5561977776666',texto:'Olá'}),/aprovação registrada/);
  await assert.rejects(out.enqueueApproved({origem:'whatsapp',id:'61977776666',texto:'Olá',confirmado_por:'admin'}),/contato válidos/,'sem o 55 a fila não adivinha o número');
  const job=await out.enqueueApproved({origem:'whatsapp',id:'5561977776666',nome:'Maria',texto:'Olá, Maria! Saiu decisão no seu processo.',confirmado_por:'admin',request_id:'cliente-x-1',tipo:'mensagem_cliente'});
  assert.equal(job.status,'confirmado');assert.equal(job.contato_id,'5561977776666');assert.equal(job.confirmado_por,'admin');
  // Mesma ordem de novo: devolve a mesma, não cria outra.
  assert.equal((await out.enqueueApproved({origem:'whatsapp',id:'5561977776666',texto:'outra',confirmado_por:'admin',request_id:'cliente-x-1'})).texto_final,'Olá, Maria! Saiu decisão no seu processo.');
  // Outra mensagem para o mesmo contato enquanto a primeira está ativa: recusada.
  await assert.rejects(out.enqueueApproved({origem:'whatsapp',id:'5561977776666',texto:'segunda',confirmado_por:'admin',request_id:'cliente-x-2'}),/em andamento/);
  out.kick(job.id);await flush();await flush();
  const saved=await out.read(job.id);
  assert.equal(saved.status,'enviado');
  assert.deepEqual(deliveries,[{origem:'whatsapp',id:'5561977776666',texto:'Olá, Maria! Saiu decisão no seu processo.'}]);
  assert.equal(composed,0,'texto aprovado é o texto enviado');
});

test('mensagem que saiu não vira "falhou" se o histórico falhar ao gravar',async()=>{
  const rec=records();
  const out=createChannelCommandOutbox({
    records:rec,compose:async()=>'Mensagem pronta',
    deliverDetailed:async()=>({ok:true,state:'confirmado',provider_id:'msg-9'}),
    receptionStore:{appendEvent:async()=>{throw new Error('banco oscilou')}},
    log:()=>{}
  });
  const job=await out.enqueue({origem:'whatsapp',id:'5561977777777',comando:'Responda'});
  await flush();
  await out.confirm(job.id);
  await flush();await flush();
  const saved=await out.read(job.id);
  assert.equal(saved.status,'enviado');
  assert.equal(saved.provider_id,'msg-9');
});

test('Telegram sem ficha na Recepção não ganha registro vazio',async()=>{
  const rec=records();
  const out=createChannelCommandOutbox({
    records:rec,compose:async()=>'Mensagem pronta',
    deliverDetailed:async()=>({ok:true,state:'confirmado',provider_id:'t-1'}),
    receptionStore:{appendEvent:async()=>{}},log:()=>{}
  });
  const job=await out.enqueue({origem:'telegram',id:'123456',comando:'Responda'});
  await flush();await out.confirm(job.id);await flush();await flush();
  assert.equal((await out.read(job.id)).status,'enviado');
  assert.equal(rec.map.has('lex_recepcao_telegram_123456'),false);
});

test('prévia esquecida há mais de 24 h vence e não trava o contato',async()=>{
  const rec=records();
  const out=createChannelCommandOutbox({
    records:rec,compose:async()=>'Mensagem pronta',
    deliverDetailed:async()=>({ok:true,state:'confirmado'}),
    receptionStore:{appendEvent:async()=>{}},log:()=>{}
  });
  const velha=new Date(Date.now()-25*60*60*1000).toISOString();
  rec.map.set(PREFIX+'velha',{id:'velha',origem:'whatsapp',contato_id:'5561966666666',status:'aguardando_confirmacao',texto_final:'x',criado_em:velha,atualizado_em:velha});
  const aprovada=await out.enqueueApproved({origem:'whatsapp',id:'5561966666666',texto:'Seu processo andou.',confirmado_por:'titular'});
  assert.equal(aprovada.status,'confirmado');
  assert.equal((await out.read('velha')).status,'cancelado');
});

test('prévia recente continua bloqueando outra mensagem ao mesmo contato',async()=>{
  const rec=records();
  const out=createChannelCommandOutbox({
    records:rec,compose:async()=>'Mensagem pronta',
    deliverDetailed:async()=>({ok:true,state:'confirmado'}),
    receptionStore:{appendEvent:async()=>{}},log:()=>{}
  });
  const recente=new Date().toISOString();
  rec.map.set(PREFIX+'nova',{id:'nova',origem:'whatsapp',contato_id:'5561955555555',status:'aguardando_confirmacao',texto_final:'x',criado_em:recente,atualizado_em:recente});
  await assert.rejects(out.enqueueApproved({origem:'whatsapp',id:'5561955555555',texto:'Oi',confirmado_por:'titular'}),e=>e.status===409);
});
