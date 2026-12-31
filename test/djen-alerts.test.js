'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createDjenAlerts,KEY}=require('../lib/djen-alerts');

function memoryRecords(){
  const rows=new Map();
  return{rows,async read(k){return rows.has(k)?{value:rows.get(k)}:null},async change(k,fn){const v=await fn(rows.has(k)?structuredClone(rows.get(k)):null);rows.set(k,v);return v}};
}
// Banco falso: devolve as publicações gravadas, no formato {status,body} do Supabase.
function fakeDb(rows){
  const calls=[];
  const sbReq=async(method,table,body,query)=>{calls.push({method,table,query});const off=Number(query.offset||0),lim=Number(query.limit||rows.length);return{ok:true,status:200,body:rows.slice(off,off+lim)}};
  return{sbReq,calls};
}
const processStore={async read(){return{processes:[{id:'p1',nome:'Cliente Exemplo A — Cobrança'}]}}};
const pub=(id,extra={})=>({djen_id:id,status:'casada',processo_id:'p1',cnj:'50000011120268130704',tribunal:'TJMG',tipo:'Intimação',data_disponibilizacao:'2026-09-25',numero_oab:'123456',uf_oab:'MG',...extra});
const now=()=>new Date('2026-09-27T14:00:00Z');

test('primeira vez liga os avisos sem despejar o acervo antigo',async()=>{
  const records=memoryRecords(),sent=[];
  const db=fakeDb([pub('a'),pub('b')]);
  const alerts=createDjenAlerts({sbReq:db.sbReq,records,processStore,canais:{whatsapp:async t=>{sent.push(t);return true}},now});
  const out=await alerts.tick();
  assert.equal(out.ok,true);assert.equal(out.por_canal.whatsapp.primeira,true);
  assert.equal(sent.length,1);
  assert.match(sent[0],/Avisos do Diário \(DJEN\) ligados/);
  assert.match(sent[0],/2 publicaç/);
  assert.deepEqual(records.rows.get(KEY).canais.whatsapp.ids.sort(),['a','b']);
});

test('publicação nova depois disso vira aviso imediato com processo, tribunal e OAB',async()=>{
  const records=memoryRecords(),sent=[];
  records.rows.set(KEY,{canais:{whatsapp:{ids:['a']}}});
  const db=fakeDb([pub('a'),pub('b'),pub('c',{status:'orfa',processo_id:null,cnj:'07000033320268070001',tribunal:'TJDFT'})]);
  const alerts=createDjenAlerts({sbReq:db.sbReq,records,processStore,canais:{whatsapp:async t=>{sent.push(t);return true}},now});
  const out=await alerts.tick();
  assert.equal(out.novas,2);
  assert.equal(sent.length,1);
  const t=sent[0];
  assert.match(t,/2 intimaç(ão|ões)\/publicaç(ão|ões) nova/);
  assert.match(t,/Cliente Exemplo A — Cobrança/);
  assert.match(t,/5000001-11\.2026\.8\.13\.0704/);
  assert.match(t,/0700003-33\.2026\.8\.07\.0001 — não está cadastrado no LEX/);
  assert.match(t,/OAB 123456\/MG/);
  assert.match(t,/só vale depois da sua confirmação/);
  // A consulta pede só publicações já classificadas (casada/órfã) de uma janela recente.
  assert.equal(db.calls[0].table,'djen_comunicacoes');
  assert.equal(db.calls[0].query.status,'in.(casada,orfa,nova,cancelada)');
  assert.equal(db.calls[0].query.order,'data_disponibilizacao.asc,djen_id.asc');
  assert.match(db.calls[0].query.data_disponibilizacao,/^gte\.2026-09-1\d$/);
});

test('não repete aviso: a mesma publicação só é avisada uma vez',async()=>{
  const records=memoryRecords(),sent=[];
  records.rows.set(KEY,{canais:{whatsapp:{ids:[]}}});
  const db=fakeDb([pub('x')]);
  const alerts=createDjenAlerts({sbReq:db.sbReq,records,processStore,canais:{whatsapp:async t=>{sent.push(t);return true}},now});
  assert.equal((await alerts.tick()).novas,1);
  assert.equal((await alerts.tick()).novas,0);
  assert.equal(sent.length,1);
});

test('canal não confirmou: nada é marcado e a próxima rodada tenta de novo',async()=>{
  const records=memoryRecords();let tentativas=0;
  records.rows.set(KEY,{canais:{whatsapp:{ids:[]}}});
  const db=fakeDb([pub('x')]);
  const alerts=createDjenAlerts({sbReq:db.sbReq,records,processStore,canais:{whatsapp:async()=>{tentativas++;return tentativas>1}},now});
  const first=await alerts.tick();
  assert.equal(first.ok,false);assert.equal(first.reason,'entrega_nao_confirmada');
  assert.deepEqual(records.rows.get(KEY).canais.whatsapp.ids,[]);
  assert.equal((await alerts.tick()).novas,1);
  assert.deepEqual(records.rows.get(KEY).canais.whatsapp.ids,['x']);
});

// Até 27/12/2026 saíam 8 e "e mais 4", com as 12 dadas como avisadas: as outras nunca eram ditas.
test('muitas publicações: todas saem, as primeiras por inteiro e as outras em linhas',async()=>{
  const records=memoryRecords(),sent=[];
  records.rows.set(KEY,{canais:{whatsapp:{ids:[]}}});
  const db=fakeDb(Array.from({length:12},(_,i)=>pub('n'+i)));
  const alerts=createDjenAlerts({sbReq:db.sbReq,records,processStore,canais:{whatsapp:async t=>{sent.push(t);return true}},now});
  assert.equal((await alerts.tick()).novas,12);
  assert.match(sent[0],/As outras 4 vêm na sequência/);assert.equal(sent.length,2);assert.equal(sent[1].split('\n').filter(l=>l.startsWith('•')).length,4);
  assert.equal(records.rows.get(KEY).canais.whatsapp.ids.length,12);
});

test('banco fora do ar: falha fechada, não envia nada e não marca nada',async()=>{
  const records=memoryRecords();let delivered=0;
  records.rows.set(KEY,{canais:{whatsapp:{ids:[]}}});
  const alerts=createDjenAlerts({sbReq:async()=>({ok:false,status:503,body:{message:'fora'}}),records,processStore,canais:{whatsapp:async()=>{delivered++;return true}},now});
  const out=await alerts.tick();
  assert.equal(out.ok,false);
  assert.equal(delivered,0);
  assert.deepEqual(records.rows.get(KEY).canais.whatsapp.ids,[]);
});

// CodeRabbit #144: se um canal entrega e o outro falha, o que falhou não pode ser dado como avisado.
test('cada canal tem o seu controle: WhatsApp que falhou tenta de novo sem repetir no Telegram',async()=>{
  const records=memoryRecords(),tg=[],wa=[];let waOk=false;
  records.rows.set(KEY,{canais:{whatsapp:{ids:[]},telegram:{ids:[]}}});
  const db=fakeDb([pub('x')]);
  const alerts=createDjenAlerts({sbReq:db.sbReq,records,processStore,now,canais:{
    telegram:async t=>{tg.push(t);return true},
    whatsapp:async t=>{wa.push(t);return waOk}
  }});
  const first=await alerts.tick();
  assert.equal(first.ok,false);
  assert.deepEqual(records.rows.get(KEY).canais.telegram.ids,['x']);
  assert.deepEqual(records.rows.get(KEY).canais.whatsapp.ids,[]);
  waOk=true;
  assert.equal((await alerts.tick()).ok,true);
  assert.equal(tg.length,1,'Telegram não recebe de novo');
  assert.equal(wa.length,2,'WhatsApp tenta de novo e entrega');
  assert.deepEqual(records.rows.get(KEY).canais.whatsapp.ids,['x']);
});

test('canal que lança erro conta como não entregue, sem derrubar os outros',async()=>{
  const records=memoryRecords(),tg=[];
  records.rows.set(KEY,{canais:{whatsapp:{ids:[]},telegram:{ids:[]}}});
  const alerts=createDjenAlerts({sbReq:fakeDb([pub('x')]).sbReq,records,processStore,now,canais:{
    whatsapp:async()=>{throw new Error('Evolution fora')},telegram:async t=>{tg.push(t);return true}
  }});
  assert.equal((await alerts.tick()).ok,false);
  assert.equal(tg.length,1);
  assert.deepEqual(records.rows.get(KEY).canais.whatsapp.ids,[]);
});

test('sem canal configurado não lê nem marca nada',async()=>{
  const records=memoryRecords(),db=fakeDb([pub('x')]);
  const alerts=createDjenAlerts({sbReq:db.sbReq,records,processStore,now,canais:()=>({})});
  assert.equal((await alerts.tick()).skipped,'sem_canal');
  assert.equal(db.calls.length,0);
  assert.equal(records.rows.size,0);
});

// CodeRabbit #144: não parar nas primeiras 500; a 501ª publicação também é avisada.
test('lê a janela inteira em páginas: publicação além das primeiras 500 também é avisada',async()=>{
  const records=memoryRecords(),sent=[];
  const antigas=Array.from({length:500},(_,i)=>'v'+String(i).padStart(3,'0'));
  records.rows.set(KEY,{canais:{whatsapp:{ids:antigas}}});
  const db=fakeDb([...antigas.map(id=>pub(id)),pub('w-nova')]);
  const alerts=createDjenAlerts({sbReq:db.sbReq,records,processStore,now,canais:{whatsapp:async t=>{sent.push(t);return true}}});
  const out=await alerts.tick();
  assert.equal(out.novas,1);
  assert.equal(db.calls.length,2);
  assert.equal(db.calls[1].query.offset,'500');
  assert.equal(sent.length,1);
});

// CodeRabbit #144: janela com mais de 5 mil publicações não pode reenviar as antigas.
test('guarda todos os avisados da janela (mesmo acima de 5 mil) e descarta só o que saiu dela',async()=>{
  const records=memoryRecords(),sent=[];
  const ids=Array.from({length:6000},(_,i)=>'j'+String(i).padStart(4,'0'));
  records.rows.set(KEY,{canais:{whatsapp:{ids:['fora-da-janela']}}});
  const db=fakeDb(ids.map(id=>pub(id)));
  const alerts=createDjenAlerts({sbReq:db.sbReq,records,processStore,now,canais:{whatsapp:async t=>{sent.push(t);return true}}});
  assert.equal((await alerts.tick()).novas,6000);
  const guardados=records.rows.get(KEY).canais.whatsapp.ids;
  assert.equal(guardados.length,6000);
  assert.ok(!guardados.includes('fora-da-janela'),'id que saiu da janela é descartado');
  const antes=sent.length;assert.ok(antes<=6,'carteira enorme não vira enxurrada');assert.match(sent[antes-1],/E mais \d+\. A lista inteira está em Publicações/);
  assert.equal((await alerts.tick()).novas,0,'nada é reenviado');
  assert.equal(sent.length,antes);
});

// Intimação que o LEX gravou e não conseguiu ligar ao processo ("nova" parada) não pode ficar sem aviso.
test('intimação gravada e não ligada ao processo é avisada (depois de 15 min parada), com o alerta de conferir',async()=>{
  const records=memoryRecords(),sent=[];
  records.rows.set(KEY,{canais:{whatsapp:{ids:[]}}});
  const db=fakeDb([
    pub('presa',{status:'nova',processo_id:null,observado_em:'2026-09-27T13:00:00Z'}),
    pub('chegando',{status:'nova',processo_id:null,observado_em:'2026-09-27T13:58:00Z'})
  ]);
  const alerts=createDjenAlerts({sbReq:db.sbReq,records,processStore,canais:{whatsapp:async t=>{sent.push(t);return true}},now});
  assert.equal((await alerts.tick()).novas,1);
  assert.match(sent[0],/nº presa ·[^\n]*não conseguiu ligar ao processo/);
  assert.doesNotMatch(sent[0],/chegando/,'a que acabou de ser lida ainda está sendo classificada');
  assert.deepEqual(records.rows.get(KEY).canais.whatsapp.ids,['presa']);
});

// O tribunal cancela uma intimação já avisada (publicada por engano, republicada): o titular precisa
// saber — principalmente se já contou prazo dela. Aviso uma vez por canal.
test('intimação cancelada no Diário depois de avisada: aviso único de CANCELADA (e alerta do prazo já confirmado)',async()=>{
  const records=memoryRecords(),sent=[];
  records.rows.set(KEY,{canais:{whatsapp:{ids:['a','b']}}});
  const db=fakeDb([
    pub('a',{status:'cancelada',motivo_cancelamento:'publicada por engano'}),
    pub('b',{status:'cancelada',motivo_cancelamento:'erro material',prazo_cunhado:true}),
    pub('c',{status:'cancelada',motivo_cancelamento:'nunca avisada'})
  ]);
  const alerts=createDjenAlerts({sbReq:db.sbReq,records,processStore,canais:{whatsapp:async t=>{sent.push(t);return true}},now});
  await alerts.tick();
  assert.equal(sent.length,1);
  assert.match(sent[0],/CANCELADA/);
  assert.match(sent[0],/nº a[^\n]*publicada por engano/);
  assert.match(sent[0],/nº b[\s\S]*prazo que você confirmou/);
  assert.doesNotMatch(sent[0],/nº c/,'cancelada que nunca foi avisada não vira aviso');
  await alerts.tick();
  assert.equal(sent.length,1,'não repete');
});

test('bot.js chama o aviso do DJEN depois da leitura diária, com controle por canal',()=>{
  const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'..','bot.js'),'utf8');
  assert.match(src,/createDjenAlerts\(\{[^]{0,300}canais:\(\)=>\(\{[^]{0,120}telegram:_falaNoAviso\('novas',\(text,quais\)=>mesaTelegram\.publicacoes\.avisar\(_ctxTitular\(\),text,quais,t=>envTelegram\(t,null,CHAT_ID\)\)\)[^]{0,200}whatsapp:text=>envWhatsApp\(text,process\.env\.LEX_OPERATOR_WHATSAPP\)/);
  assert.match(src,/runDailyOfficeJobs\([^]{0,900}djenAlerts\.tick\(\)/);
});

test('o que não coube na rodada continua devendo e sai na seguinte, sem repetir',async()=>{
  const records=memoryRecords(),sent=[];records.rows.set(KEY,{canais:{telegram:{ids:[]}}});
  const db=fakeDb(Array.from({length:400},(_,i)=>pub('id'+String(i).padStart(3,'0'))));
  const a=createDjenAlerts({sbReq:db.sbReq,records,processStore,now,canais:{telegram:async t=>{sent.push(t);return true}}});
  assert.equal((await a.tick()).novas,400);
  const um=records.rows.get(KEY).canais.telegram.ids.length;assert.ok(um>100&&um<400,String(um));assert.equal(sent.length,6);
  assert.match(sent.at(-1),new RegExp('E mais '+(400-um)+', que mando no próximo aviso'));
  assert.equal((await a.tick()).novas,400-um);await a.tick();
  assert.equal(new Set(records.rows.get(KEY).canais.telegram.ids).size,400);assert.equal((await a.tick()).novas,0);
});
test('a que volta pelo resgate sai no aviso do resgate, não em dobro aqui',async()=>{
  const records=memoryRecords(),sent=[];records.rows.set(KEY,{canais:{telegram:{ids:[]}}});records.rows.set('lex_resgate_publicacoes',{status:'em_andamento',itens:[{id:'velha'}]});
  const a=createDjenAlerts({sbReq:fakeDb([pub('velha'),pub('atual')]).sbReq,records,processStore,now,canais:{telegram:async t=>{sent.push(t);return true}}});
  assert.equal((await a.tick()).novas,1);assert.match(sent[0],/nº atual/);assert.doesNotMatch(sent[0],/velha/);
});
