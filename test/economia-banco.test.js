'use strict';
// 30/12/2026: a franquia grátis do banco acabou e o LEX parou calado. Cada teste daqui falharia na versão daquele dia.
const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {createEconomiaBanco,ciclo,CHAVE}=require('../lib/economia-banco');
const {createPublicacoesVivas,pelaMemoria}=require('../lib/publicacoes-vivas');
const {createSupabaseRequest,COLUNAS_PADRAO}=require('../lib/supabase');
const {RecordStore}=require('../lib/record-store');
const T=require('../lib/djen-tratamento');
const M=require('../lib/djen-monitor');

// ---- banco falso que entende os filtros usados ----
const cond=(r,k,s)=>{const v=r[k];if(s.startsWith('not.'))return!cond(r,k,s.slice(4));if(s.startsWith('is.'))return String(v)===s.slice(3);
  if(s.startsWith('eq.'))return String(v)===s.slice(3);if(s.startsWith('gte.'))return String(v||'')>=s.slice(4);if(s.startsWith('lt.'))return String(v||'')<s.slice(3);
  if(s.startsWith('in.('))return s.slice(4,-1).split(',').includes(String(v));throw new Error('filtro '+s)};
const partir=s=>{const o=[];let n=0,a='';for(const c of s){if(c==='('||c==='[')n++;if(c===')')n--;if(c===','&&!n){o.push(a);a=''}else a+=c}o.push(a);return o};
const logica=(r,e)=>{const m=/^(and|or)\((.*)\)$/.exec(e);if(m)return partir(m[2])[m[1]==='and'?'every':'some'](x=>logica(r,x));const i=e.indexOf('.');return cond(r,e.slice(0,i),e.slice(i+1))};
function banco(inicial={}){
  const t={djen_comunicacoes:[],configuracoes:[],...inicial},pedidos=[];let relogio=Date.parse('2027-01-04T12:00:00Z'),cair=null;
  const MOD=['select','order','limit','offset','on_conflict'];
  async function req(m,tab,dado,q={}){
    pedidos.push({m,tab,q:{...q}});const f=cair?.(m,tab,q);if(f)return f;
    const passa=r=>Object.entries(q).every(([k,v])=>MOD.includes(k)?true:k==='or'?logica(r,'or'+v):cond(r,k,String(v)));
    const l=t[tab]||(t[tab]=[]),chave=tab==='configuracoes'?'chave':'djen_id';let saida;
    if(m==='GET'){saida=l.filter(passa);for(const o of String(q.order||'').split(',').filter(Boolean).reverse()){const[c,d]=o.split('.');saida.sort((a,b)=>(String(a[c])<String(b[c])?-1:String(a[c])>String(b[c])?1:0)*(d==='desc'?-1:1))}
      const off=Number(q.offset)||0;saida=saida.slice(off,off+(Number(q.limit)||1e9))}
    else if(m==='POST'){saida=(Array.isArray(dado)?dado:[dado]).map(x=>{const i=l.findIndex(r=>r[chave]===x[chave]);if(i>=0){Object.assign(l[i],x);return l[i]}const n={atualizado_em:new Date(relogio).toISOString(),prazo_cunhado:false,...x};l.push(n);return n})}
    else if(m==='PATCH'){saida=l.filter(passa);saida.forEach(r=>Object.assign(r,dado))}
    else{saida=l.filter(passa);t[tab]=l.filter(r=>!passa(r))}
    return{ok:true,status:200,body:structuredClone(saida)};
  }
  return{t,req,pedidos,hora:x=>{if(x)relogio=x;return relogio},falhar:f=>{cair=f}};
}
const pub=(id,mais={})=>({djen_id:String(id),status:'casada',processo_id:'1',prazo_cunhado:false,data_disponibilizacao:'2026-12-30',cnj:'50000000020268130001',tribunal:'TJMG',tipo:'Intimação',texto:'Fica intimada a parte para se manifestar em 5 dias.',
  numero_oab:'100001',uf_oab:'MG',motivo_cancelamento:null,request_id:'r1',atualizado_em:'2026-12-30T10:00:00.000Z',...mais});
function vivo(rows){
  const b=banco({djen_comunicacoes:rows}),econ=createEconomiaBanco({now:()=>b.hora(),vivas:()=>req.publicacoes});b.req.jsonFields=true;
  const req=econ.proteger(b.req);req.publicacoes=createPublicacoesVivas(req,{now:()=>b.hora()});
  return{...b,b,req,econ,cheias:()=>b.pedidos.filter(p=>p.q.or).length};
}

test('lista de publicações: baixa inteira uma vez; depois só pergunta o que mudou',async()=>{
  const v=vivo([pub(1),pub(2),pub(3,{status:'ignorada',data_disponibilizacao:'2025-06-01'})]);
  assert.deepEqual((await v.req.publicacoes.abertas()).map(r=>r.djen_id),['1','2']);
  for(let i=0;i<20;i++){v.hora(v.hora()+5*60*1000);await v.req.publicacoes.abertas()}
  assert.equal(v.cheias(),1,'antes eram 21 listas inteiras');
  assert.ok(v.pedidos.slice(1).every(p=>p.q.select==='djen_id,atualizado_em'),'no meio, só a pergunta leve');
});

test('toda gravação aparece na leitura seguinte: nova, tratada, confirmada, cancelada e apagada',async()=>{
  const v=vivo([pub(1),pub(2)]),ids=async()=>(await v.req.publicacoes.abertas()).map(r=>r.djen_id);
  await ids();v.hora(v.hora()+60*60*1000);
  await M.upsertCommunication(v.req,pub(9,{status:'nova',atualizado_em:'2020-01-01T00:00:00Z'}));assert.deepEqual(await ids(),['1','2','9']);
  // Sem mexer em atualizado_em, como a volta de fichas faz.
  await v.req('PATCH','djen_comunicacoes',{prazo_cunhado:true},{djen_id:'eq.1'});assert.deepEqual(await ids(),['2','9']);
  await v.req('PATCH','djen_comunicacoes',{status:'cancelada'},{djen_id:'in.(2,9)'});assert.deepEqual(await ids(),[]);
  assert.equal(v.cheias(),1);
  await v.req('PATCH','djen_comunicacoes',{status:'orfa'},{cnj:'eq.50000000020268130001'});assert.deepEqual(await ids(),['1','2','9'],'órfã aparece sempre, como na leitura antiga');
});

test('gravação sem dizer a linha derruba a memória e a lista vem inteira de novo',async()=>{
  const v=vivo([pub(1),pub(2)]);await v.req.publicacoes.abertas();
  await v.req('PATCH','djen_comunicacoes',{status:'ignorada'},{cnj:'eq.50000000020268130001'});
  assert.deepEqual(await v.req.publicacoes.abertas(),[]);assert.equal(v.cheias(),2);
});

test('mudança feita por outro servidor aparece; a que não deixa marca aparece em até 12 horas',async()=>{
  const v=vivo([pub(1)]);await v.req.publicacoes.abertas();v.hora(v.hora()+3600e3);
  v.t.djen_comunicacoes.push(pub(5,{atualizado_em:new Date(v.hora()).toISOString()}));
  assert.equal((await v.req.publicacoes.abertas()).length,2);
  v.t.djen_comunicacoes.push(pub(6));assert.equal((await v.req.publicacoes.abertas()).length,2);
  v.hora(v.hora()+12*3600e3);assert.equal((await v.req.publicacoes.abertas()).length,3);
});

test('banco fora: a lista falha, nunca devolve a velha; e a marca do que mudou não se perde',async()=>{
  const v=vivo([pub(1),pub(2)]);await v.req.publicacoes.abertas();v.hora(v.hora()+3600e3);
  await v.b.req('PATCH','djen_comunicacoes',{status:'cancelada'},{djen_id:'eq.1'});v.req.publicacoes.observar('PATCH','djen_comunicacoes',{}, {djen_id:'eq.1'});
  v.falhar(()=>({ok:false,status:503,body:null}));await assert.rejects(v.req.publicacoes.abertas(),/503/);
  const deps={sbReq:v.req,records:{read:async()=>null}};await assert.rejects(T.listarPendentes(deps,{now:new Date(v.hora())}),/503/);
  v.falhar(null);assert.deepEqual((await v.req.publicacoes.abertas()).map(r=>r.djen_id),['2']);
});

test('gravação no meio de uma leitura não fica escondida',async()=>{
  const v=vivo([pub(1)]);await v.req.publicacoes.abertas();v.hora(v.hora()+3600e3);
  const a=v.req.publicacoes.abertas(),g=v.req('PATCH','djen_comunicacoes',{status:'cancelada'},{djen_id:'eq.1'});
  await g;const b=await v.req.publicacoes.abertas();await a;assert.deepEqual(b,[]);
});

test('quem recebe a lista pode mexer nela sem estragar a dos outros',async()=>{
  const v=vivo([pub(1,{prazo_sugestao:{dias:5}})]);const l=await v.req.publicacoes.abertas();l[0].prazo_sugestao.dias=99;l[0].status='x';
  assert.equal((await v.req.publicacoes.abertas())[0].prazo_sugestao.dias,5);
});

test('telas e avisos dão o mesmo resultado com e sem a memória',async()=>{
  const now=new Date('2027-01-04T12:00:00Z'),rows=[pub(1),pub(2,{status:'orfa'}),pub(3,{status:'nova',data_disponibilizacao:'2026-12-20'}),pub(4,{prazo_cunhado:true}),pub(5,{status:'cancelada',motivo_cancelamento:'x'}),
    pub(6,{status:'ignorada',data_disponibilizacao:'2025-10-01',request_id:T.HISTORICO}),pub(7,{data_disponibilizacao:'2025-10-01',request_id:T.HISTORICO}),pub(8,{data_disponibilizacao:'2025-10-01'}),pub(9,{status:'nova',data_disponibilizacao:'2025-10-01',request_id:T.HISTORICO}),pub(10,{data_disponibilizacao:'2026-06-01'})];
  const ler=async req=>{const deps={sbReq:req,records:{read:async()=>null}};return JSON.stringify({p:await T.listarPendentes(deps,{now}),q:await T.listarPendentes(deps,{now,janelaDias:120}),r:await T.listarRecentes(deps,{now}),m:(await M.listPendingMint(req)).map(r=>r.djen_id)})};
  const com=vivo(structuredClone(rows)),sem=banco({djen_comunicacoes:structuredClone(rows)});
  assert.equal(await ler(com.req),await ler(sem.req));assert.equal(com.cheias(),1);
  assert.match(await ler(sem.req),/"djen_id":"7"/,'a antiga com data continua na lista');
});

test('banco que não aceita o pedido da memória (400): lê do jeito antigo; outra falha não vira lista vazia',async()=>{
  const v=vivo([pub(1)]);v.falhar((m,t,q)=>/data_disponibilizacao\.gte/.test(q.or||'')?{ok:false,status:400,body:null}:null);
  assert.equal(await pelaMemoria(v.req,x=>x.abertas()),undefined);
  assert.equal((await T.listarPendentes({sbReq:v.req,records:{read:async()=>null}},{now:new Date(v.hora())})).total,1);
});

test('registro grande que não mudou não é baixado de novo; mudou, vem o novo',async()=>{
  const b=banco(),r=new RecordStore(b.req),grande={x:'a'.repeat(20000)};
  await r.change('g',()=>grande);b.pedidos.length=0;
  for(let i=0;i<5;i++)assert.equal((await r.read('g')).value.x.length,20000);
  assert.ok(b.pedidos.every(p=>p.q.select==='chave,atualizado_em'));
  const copia=await r.read('g');copia.value.x='estragada';assert.equal((await r.read('g')).value.x.length,20000);
  Object.assign(b.t.configuracoes[0],{valor:{x:'nova'},atualizado_em:'2027-02-01T00:00:00Z'});assert.equal((await r.read('g')).value.x,'nova');
  b.t.configuracoes[0].valor=grande;b.t.configuracoes[0].atualizado_em='2027-02-02T00:00:00Z';await r.read('g');b.t.configuracoes=[];b.t.configuracoes.length=0;assert.equal(await r.read('g'),null,'apagado é apagado');
});

test('gravar um registro devolve só a confirmação, e a cópia do cadastro inteiro nunca fica na memória',async()=>{
  const b=banco(),r=new RecordStore(b.req);await r.change('g',()=>({x:'a'.repeat(20000)}));await r.change('g',c=>({...c,y:1}));
  assert.ok(b.pedidos.filter(p=>p.m!=='GET').every(p=>p.q.select==='chave,atualizado_em'));assert.equal((await r.read('g')).value.y,1);
  await r.change('copia',()=>({dados:'z'.repeat(2e6)}));assert.equal(r.grandes.has('copia'),false);
});

// ---- pedido de verdade ao banco ----
function rede(resp){const vistos=[];return{vistos,https:{request(o,cb){const req=new EventEmitter();Object.assign(req,{setTimeout(){},write(){},destroy(){},end(){vistos.push(o);const r=new EventEmitter();r.statusCode=resp.status||200;r.rawHeaders=['a','b'];setImmediate(()=>{cb(r);r.emit('data',resp.body);r.emit('end')})}});return req}}}}
test('publicação nunca vem com o recibo original, só quando a prova é pedida; e o tamanho é contado',async()=>{
  const n=rede({body:'[{"é":1}]'}),medidas=[],req=createSupabaseRequest({url:'https://x.supabase.co',key:'k',https:n.https,tenantId:'',databaseMode:'rest',economia:{medir:x=>medidas.push(x),proteger:f=>f}});
  await req('GET','djen_comunicacoes',null,{limit:'1'});await req('GET','djen_comunicacoes',null,{limit:'1',select:'*'});await req('PATCH','djen_comunicacoes',{status:'orfa'},{djen_id:'eq.1'},{Prefer:'return=representation'});await req('GET','config',null,{limit:'1'});
  const s=n.vistos.map(o=>new URL('https://x'+o.path).searchParams.get('select'));
  assert.equal(s[0],COLUNAS_PADRAO.djen_comunicacoes);assert.doesNotMatch(s[0],/raw_receipt/);assert.equal(s[1],'*');assert.equal(s[2],s[0]);assert.equal(s[3],null);
  assert.equal(medidas[0].bytes,10+6);
  let pedido;await require('../lib/deadline-authorization').getCommunication(async(m,t,d,q)=>{pedido=q;return{ok:true,status:200,body:[{}]}},'1');assert.equal(pedido.select,'*');
});

test('banco recusou por franquia: para de insistir, e volta sozinho quando ele atende',async()=>{
  let t=Date.parse('2026-12-30T22:48:00Z'),n=0,status=402;const e=createEconomiaBanco({now:()=>t}),req=e.proteger(async()=>{n++;return{ok:status===200,status,body:[]}});
  await Promise.all([req('GET','x'),req('GET','x'),req('GET','x')]);const antes=n;for(let i=0;i<50;i++)assert.equal((await req('GET','x')).status,402);assert.equal(n,antes,'antes eram 270 pedidos por hora');
  for(let i=0;i<60*12;i++){t+=60e3;await req('GET','x')}assert.ok(n-antes<=76&&n-antes>=70,'uma tentativa a cada 10 minutos: '+(n-antes));
  status=200;t+=10*60e3;assert.equal((await req('GET','x')).ok,true);assert.equal(e.parado(),false);assert.equal((await req('GET','x')).ok,true);
});

function vigia(over={}){
  const b=banco(),st={t:Date.parse('2027-01-05T13:00:00Z')},e=createEconomiaBanco({now:()=>st.t,franquia:1000,diaDaConta:2}),req=e.proteger(b.req),msgs=[],records=new RecordStore(req);
  const v=e.createVigia({records,notify:async x=>{msgs.push(x);return true},...over});return{b,st,e,req,msgs,records,v};
}
test('consumo: soma no banco, sobrevive a reinício, avisa uma vez por degrau e zera quando a conta vira',async()=>{
  const c=vigia();c.e.medir({table:'a',bytes:300});await c.v.tick();assert.equal(c.msgs.length,0);
  c.e.medir({table:'a',bytes:320});c.st.t+=31*60e3;await c.v.tick();assert.equal(c.msgs.length,1);assert.match(c.msgs[0],/62%/);assert.match(c.msgs[0],/02\/02/);
  c.st.t+=31*60e3;await c.v.tick();assert.equal(c.msgs.length,1);
  const e2=createEconomiaBanco({now:()=>c.st.t,franquia:1000,diaDaConta:2}),m2=[],v2=e2.createVigia({records:c.records,notify:async x=>{m2.push(x);return true}});
  e2.medir({table:'b',bytes:200});await v2.tick();assert.equal(e2.retrato().total,820);assert.equal(m2.length,1);assert.match(m2[0],/82%/);
  c.st.t=Date.parse('2027-02-02T13:00:00Z');e2.medir({table:'b',bytes:10});await v2.tick();assert.equal(e2.retrato().total,10);assert.equal(m2.length,1);
});
test('ritmo que não fecha o mês é avisado bem antes do limite',async()=>{
  const c=vigia();c.e.medir({table:'a',bytes:1});c.st.t+=864e5;c.e.medir({table:'a',bytes:220});c.st.t+=864e5;await c.v.tick();
  assert.equal(c.msgs.length,1);assert.match(c.msgs[0],/acaba em 10\/01/);
});
test('parado por franquia: o titular é avisado sem o banco, uma vez por dia, em hora de gente; e avisado da volta',async()=>{
  const voltou=[],leu=[],c=vigia({aoVoltar:async x=>voltou.push(x),semBanco:async x=>leu.push(x)});c.st.t=Date.parse('2026-12-31T05:00:00Z');
  c.b.falhar(()=>({ok:false,status:402,body:null}));await c.req('GET','configuracoes');await c.v.tick();
  c.st.t+=60*60e3;await c.v.tick();assert.equal(c.msgs.length,0,'3h da manhã não');
  c.st.t=Date.parse('2026-12-31T10:05:00Z');await c.v.tick();await c.v.tick();assert.equal(c.msgs.length,1);assert.match(c.msgs[0],/31\/12 às 02:00/);assert.match(c.msgs[0],/comunica\.pje\.jus\.br/);assert.match(c.msgs[0],/02\/01/);
  c.st.t+=864e5;await c.v.tick();assert.equal(c.msgs.length,2);assert.ok(leu.length>=4);
  c.b.falhar(null);c.st.t+=11*60e3;await c.req('GET','configuracoes');await c.v.tick();assert.equal(voltou.length,1);assert.match(c.msgs[2],/voltou a ler o banco/);await c.v.tick();assert.equal(c.msgs.length,3);
});
test('mês da conta: dia 2, virada de ano e mês curto',()=>{
  assert.deepEqual(ciclo('2026-12-31',2),{de:'2026-12-02',vira:'2027-01-02'});assert.deepEqual(ciclo('2027-01-01',2),{de:'2026-12-02',vira:'2027-01-02'});
  assert.deepEqual(ciclo('2027-01-02',2),{de:'2027-01-02',vira:'2027-02-02'});assert.deepEqual(ciclo('2027-02-28',31),{de:'2027-02-28',vira:'2027-03-31'});assert.equal(CHAVE,'lex_consumo_banco');
});

test('Diário sem o banco: manda só o que ainda não era conhecido, uma vez, e tenta de novo se não foi entregue',async()=>{
  const {createDiarioSemBanco}=require('../lib/diario-sem-banco');let t=Date.parse('2026-12-31T13:00:00Z'),ok=false;const msgs=[],urls=[];
  const item=(id,texto)=>({id,numeroProcesso:'50000000020268130001',siglaTribunal:'TRF1',tipoComunicacao:'Intimação',dataDisponibilizacao:'2026-12-31',texto,destinatarioadvogados:[{advogado:{nome:'ANA MODELO',numero_oab:'100001',uf_oab:'MG'}}]});
  const d=createDiarioSemBanco({oabs:()=>[{oab:'100001',uf:'MG'}],conhecidas:()=>new Set(['1']),now:()=>new Date(t),notify:async x=>{msgs.push(x);return ok},
    clientOptions:{base:'https://gateway.example/api/v1',interRequestDelayMs:0,retries:0,fetchImpl:async u=>{urls.push(String(u));const items=[item('1','velha'),item('2','Manifeste-se em 15 dias.')];return{ok:true,status:200,headers:{get:()=>null},text:async()=>JSON.stringify({count:2,items})}}}});
  const desde=Date.parse('2026-12-30T22:48:00Z');
  assert.equal((await d.ler({desde})).ok,false);assert.match(msgs[0],/1 publicação que o LEX ainda não tinha/);assert.match(msgs[0],/TRF1/);assert.doesNotMatch(msgs[0],/velha/);assert.match(urls[0],/2026-12-30/);
  assert.equal((await d.ler({desde})).skipped,'cedo');ok=true;t+=6*60e3;assert.equal((await d.ler({desde})).novas,1);t+=61*60e3;assert.equal((await d.ler({desde})).novas,0);assert.equal(msgs.length,2);
  t=Date.parse('2027-01-01T05:00:00Z');assert.equal((await d.ler({desde})).skipped,'fora_horario');
});

test('lembrete de perícia sai mesmo com o banco fora, uma vez, e não se repete quando ele volta',async()=>{
  const {createLembreteCompromissos,KEY}=require('../lib/lembrete-compromissos');let t=Date.parse('2026-12-29T13:00:00Z');const msgs=[],b=banco();
  b.t.configuracoes.push({chave:KEY,atualizado_em:'2026-12-01T00:00:00Z',valor:{enviados:{},itens:{'x|pericia':{chave:'x|pericia',tipo:'pericia',data:'2027-01-07',hora:'11:12',local:'Sala 1',cliente:'ANA MODELO',numero:'1',tribunal:'TRF1',saiu:'2026-12-07',djen_id:'1'}}}});
  const l=createLembreteCompromissos({records:new RecordStore(b.req),sbReq:b.req,notify:async x=>{msgs.push(x);return true},now:()=>new Date(t)});
  await l.tick();assert.equal(msgs.length,0,'nove dias antes, ainda não');
  b.falhar(()=>({ok:false,status:402,body:null}));t=Date.parse('2026-12-31T13:00:00Z');await l.tick();await l.tick();
  assert.equal(msgs.length,1);assert.match(msgs[0],/Perícia em 7 dias, 07\/01 às 11:12/);assert.match(msgs[0],/banco do LEX está fora/);
  b.falhar(null);await l.tick();assert.equal(msgs.length,1);t=Date.parse('2027-01-06T13:00:00Z');await l.tick();assert.equal(msgs.length,2);assert.match(msgs[1],/amanhã/);
});
