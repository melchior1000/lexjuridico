'use strict';
// Revisão externa de 27/12/2026, itens 01, 02, 08 e 10. Dados inventados; nenhum provedor é chamado.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const M=require('../lib/djen-monitor'),A=require('../lib/deadline-authorization'),W=require('../lib/deadline-watch'),D=require('../lib/deadline-alerts');
const {mesclarProcessos}=require('../lib/process-merge'),{CLOSED}=require('../lib/workflow'),{digestItems}=require('../lib/notification-digest');
const chave='chave-ficticia-somente-para-teste-local-lex',now=new Date('2026-12-10T16:00:00Z'),cnj='00000000020268130000';
const ok=body=>({ok:true,status:200,body}),copia=x=>structuredClone(x);
const loja=rows=>({rows,read:async()=>({processes:copia(rows)}),mutate:async fn=>({value:await fn(rows),processes:rows})});
const ficha=(status='ATIVO',extra={})=>[{id:'F1',numero:cnj,nome:'Caso fictício',status,...extra}];
function comunicacao(id='88'){
  const item={id,numeroProcesso:cnj,siglaTribunal:'TJMG',tipoComunicacao:'Intimação',dataDisponibilizacao:'2026-12-07',texto:'Intime-se para se manifestar em 5 dias.'};
  return{...M.communicationRow(item,'123456','MG',{endpoint:'https://diario.invalid',request_id:'r1',requested_at:'2026-12-10T15:00:00Z',responded_at:'2026-12-10T15:00:01Z',raw_receipt:JSON.stringify({items:[item],count:1}),pagina:1}),status:'casada',processo_id:'F1'};
}
async function confirmar(rows,id='88',dueAt='2026-12-10'){
  const row=comunicacao(id);
  return A.confirmDjenDeadline({processStore:loja(rows),sbReq:async(m,t,d)=>{if(m==='PATCH')Object.assign(row,d);return ok([row])},djenId:row.djen_id,dueAt,humanId:'pessoa-teste',now,integrityKey:chave});
}
const vigia=rows=>D.buildDeadlineAlerts(W.watchlist(rows,now,[],[],{integrityKey:chave}));

test('01: mudar o nome numa cópia não apaga o prazo confirmado na outra',async()=>{
  const banco=ficha(),base=copia(banco),nossa=copia(banco);
  nossa[0].nome='Nome novo';await confirmar(banco);
  const r=mesclarProcessos(base,nossa,banco).processos;
  assert.equal(r[0].nome,'Nome novo');assert.equal(vigia(r).length,1);assert.equal(r[0].deadline_history.length,1);
});
test('01: dois prazos confirmados ao mesmo tempo ficam os dois, e a baixa de um não derruba o outro',async()=>{
  const base=ficha(),a=copia(base),b=copia(base);
  await confirmar(a,'88','2026-12-12');await confirmar(b,'89','2026-12-11');
  const r=mesclarProcessos(base,a,b).processos[0];
  assert.deepEqual(r.prazos_abertos.map(x=>x.djen_id),['89','88']);assert.equal(r.prazoReal,'2026-12-11');assert.equal(r.deadline_history.length,2);
  // Com os dois no banco: uma cópia dá baixa no 88, a outra confirma o 90.
  const base2=[copia(r)],baixou=copia(base2),novo=copia(base2);
  Object.assign(baixou[0],require('../lib/prazos-abertos').camposDoPrincipal(baixou[0].prazos_abertos.filter(x=>x.djen_id!=='88')));
  await confirmar(novo,'90','2026-12-15');
  for(const [x,y] of [[baixou,novo],[novo,baixou]])
    assert.deepEqual(mesclarProcessos(base2,x,y).processos[0].prazos_abertos.map(z=>z.djen_id),['89','90']);
});
test('01: a mesma intimação com duas datas fica com a mais cedo; número trocado não herda prazo de outro',async()=>{
  const base=ficha(),a=copia(base),b=copia(base);
  await confirmar(a,'88','2026-12-14');await confirmar(b,'88','2026-12-11');
  const r=mesclarProcessos(base,a,b);assert.equal(r.processos[0].prazoReal,'2026-12-11');assert.equal(r.conflitos,1);
  const troca=copia(base);troca[0].numero='11111111120268130000';
  assert.equal(mesclarProcessos(base,troca,b).processos[0].numero,cnj);
});
test('01: andamentos dos dois lados entram; ficha excluída não volta, salvo com prazo aberto',async()=>{
  const base=ficha('ATIVO',{andamentos:[{id:1}]}),a=copia(base),b=copia(base);
  a[0].andamentos.unshift({id:2});b[0].andamentos.unshift({id:3});
  assert.deepEqual(mesclarProcessos(base,a,b).processos[0].andamentos.map(x=>x.id),[2,3,1]);
  assert.equal(mesclarProcessos(base,a,[]).processos.length,0);
  await confirmar(a);assert.equal(mesclarProcessos(base,a,[]).processos.length,1);
});
test('02: em cada situação final, o prazo confirmado continua na vigia e no resumo até a baixa',async()=>{
  for(const status of CLOSED){
    const f=ficha(status);assert.equal(vigia(f).length,0);
    await confirmar(f);assert.equal(vigia(f).length,1,status);
    assert.equal(digestItems(f,now,{integrityKey:chave}).filter(i=>i.prazo).length,1,status);
    f[0].prazos_abertos=[];f[0].deadline_truth=null;assert.equal(vigia(f).length,0,status);
  }
});
function tabela(){
  const t=[];
  return{t,async req(m,nome,d,q){
    assert.equal(nome,'prazo_alertas');
    if(m==='POST'){if(t.some(r=>r.processo_id===d.processo_id&&r.due_at===d.due_at&&r.marco===d.marco))return ok([]);const r={id:String(t.length+1),enviado_em:null,...d};t.push(r);return ok([copia(r)])}
    if(m==='GET')return ok(copia(t.filter(r=>r.status==='pendente'&&!r.enviado_em)));
    const ids=q.id.slice(4,-1).split(',');const mud=t.filter(r=>ids.includes(r.id));mud.forEach(r=>Object.assign(r,d));return ok(copia(mud));
  }};
}
test('08: lembrete gravado e não entregue volta; depois de entregue, não repete',async()=>{
  const f=ficha();await confirmar(f);const itens=W.watchlist(f,now,[],[],{integrityKey:chave}),b=tabela();
  const um=await D.persistDeadlineAlerts(b.req,itens);assert.equal(um.novos,1);
  // O servidor caiu antes de mandar.
  const dois=await D.persistDeadlineAlerts(b.req,itens);assert.equal(dois.novos,0);assert.equal(dois.retomados,1);assert.equal(dois.alertas.length,1);
  await D.marcarEntregues(b.req,dois.alertas,now);assert.equal(b.t[0].status,'enviado');
  assert.equal((await D.persistDeadlineAlerts(b.req,itens)).alertas.length,0);
});
test('08: a rotina só anota a entrega quando um canal confirma',async()=>{
  const {createDeadlineScheduler}=require('../lib/deadline-scheduler');
  for(const chegou of [true,false]){
    const m=new Map();let anotou=0;
    const s=createDeadlineScheduler({records:{read:async k=>m.has(k)?{value:m.get(k)}:null,change:async(k,f)=>m.set(k,f(m.get(k)))},now:()=>now,notify:async()=>chegou,
      run:async()=>({ok:true,djen:{enabled:true,ok:true},alerts:{novos:1},lembretes:[{titulo:'Caso',due_at:'2026-12-10',dias:0}],confirmarLembretes:async()=>{anotou++}})});
    await s.tick();assert.equal(anotou,chegou?1:0);
  }
});
test('08: aviso de expediente do PJe recusado pelos canais volta na leitura seguinte, uma vez só depois de entregue',async()=>{
  const mni=require.resolve('../lib/pje-mni'),pm=require.resolve('../lib/pje-monitor'),antes=[require.cache[mni],require.cache[pm]];
  const real=require('../lib/pje-mni');
  const client={tribunais:()=>['TJMG'],consultarAvisosPendentes:async()=>({avisos:[{id_aviso:'7',tipo:'INT',tipo_descricao:'Intimação',cnj,disponibilizado_em:'2026-12-08T14:00:00Z'}]})};
  require.cache[mni]={id:mni,filename:mni,loaded:true,exports:{...real,mniConfig:()=>({configurado:true,tribunais:[{sigla:'TJMG'}]}),createMniClient:()=>client}};delete require.cache[pm];
  try{
    const m=new Map(),ditos=[];let chega=false;
    const mon=require('../lib/pje-monitor').createPjeMonitor({records:{read:async k=>m.has(k)?{value:copia(m.get(k))}:null,change:async(k,f)=>{const v=await f(copia(m.get(k)));if(v!==undefined)m.set(k,copia(v));return v}},processStore:loja(ficha()),now:()=>now,notify:async t=>{ditos.push(t);return chega}});
    await mon.tick();await mon.tick();assert.equal(ditos.length,2);chega=true;await mon.tick();await mon.tick();assert.equal(ditos.length,3);
  }finally{[mni,pm].forEach((k,i)=>{if(antes[i])require.cache[k]=antes[i];else delete require.cache[k]})}
});
test('10: relatório que não gravou na ficha diz isso e entrega o arquivo',async()=>{
  const src=fs.readFileSync(path.join(__dirname,'..','bot.js'),'utf8'),ini=src.indexOf("if(url==='/api/atendimento/relatorio'"),fim=src.indexOf("if(url==='/api/chat'",ini);
  for(const cai of [true,false]){
    const banco=ficha(),mem=copia(banco);let saida;
    const ctx={url:'/api/atendimento/relatorio',req:{method:'POST'},res:{writeHead(){},end:s=>{saida=JSON.parse(s)}},getToken:()=>'x',validarToken:()=>'admin',exigirPermissaoLex:()=>'admin',lerBody:async()=>({processo_id:'F1'}),processos:mem,
      processStore:cai?{mutate:async()=>{throw new Error('banco fora')}}:loja(banco),_assistenteAtendimento:async()=>({texto:'ok'}),_formatarRelatorioAtendimento:()=>'arquivo',corsHeaders:()=>({}),_statusErroLex:()=>500,console:{warn(){}}};
    await vm.runInNewContext('(async()=>{'+src.slice(ini,fim)+'\n})()',ctx);
    assert.equal(saida.texto_download,'arquivo');assert.equal(saida.salvo,!cai);assert.equal(saida.ok,!cai);
    assert.equal(!!banco[0].atendimento_relatorio,!cai);assert.equal(mem[0].atendimento_relatorio,undefined);
  }
});
