'use strict';
// Revisão externa de 27/12/2026, itens 03, 04, 05, 06, 07, 09 e 15. Dados inventados; nenhum provedor é chamado.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const M=require('../lib/djen-monitor'),T=require('../lib/djen-tratamento'),Avisos=require('../lib/djen-alerts'),S=require('../lib/deadline-suggestion');
const now=new Date('2026-12-10T16:00:00Z'),dia='2026-12-10',cnj='00000000020268130000',oabs=[{oab:'123456',uf:'MG'}];
const ok=body=>({ok:true,status:200,body}),resposta=(x,status=200)=>({ok:status===200,status,headers:{get:()=>null},text:async()=>JSON.stringify(x)});
const item={id:'88',numeroProcesso:cnj,siglaTribunal:'TJMG',tipoComunicacao:'Intimação',dataDisponibilizacao:'2026-12-07',texto:'Intime-se para se manifestar no prazo de 5 dias.'};
const loja=()=>{const rows=[{id:'F1',numero:cnj,nome:'Caso fictício',status:'ATIVO'}];return{read:async()=>({processes:structuredClone(rows)}),mutate:async fn=>({value:await fn(rows),processes:rows})}};
async function ler(fetchImpl,nomes=[]){
  const gravou=[],sbReq=async(m,t,d)=>{if(m!=='GET')gravou.push([t,d]);return ok(m==='GET'?[]:[d])};
  const r=await M.syncDjen({sbReq,processStore:loja(),oabs,nomes,now,clientOptions:{fetchImpl,base:'https://diario.invalid/api/v1',retries:0,interRequestDelayMs:0,initialLookbackDays:1,passagem:null}});
  return{r,fechou:gravou.filter(([t])=>t==='djen_sync_state').length,salvas:gravou.filter(([t,d])=>t==='djen_comunicacoes'&&d.texto!=null).map(([,d])=>d)};
}
test('05: 200 sem lista, com erro, com item ilegível ou sem total não fecha o dia; zero de verdade fecha',async()=>{
  const vazio=await ler(async()=>resposta({status:'success',message:'ok',count:0,items:[]}));assert.equal(vazio.r.ok,true);assert.equal(vazio.fechou,1);
  for(const corpo of [{erro:'indisponível'},{status:'error',items:[]},{count:1,items:[null]},{count:'x',items:[]},null]){
    const x=await ler(async()=>resposta(corpo));assert.equal(x.r.ok,false,JSON.stringify(corpo));assert.equal(x.fechou,0);
  }
});
test('05: publicação sem número entra com um número próprio, sempre o mesmo, em vez de sumir',async()=>{
  const {id,...sem}=item,f=async()=>resposta({count:1,items:[sem]}),a=await ler(f),b=await ler(f);
  assert.equal(a.salvas.length,1);assert.match(a.salvas[0].djen_id,/^sem-numero-[a-f0-9]{28}$/);assert.equal(a.salvas[0].djen_id,b.salvas[0].djen_id);assert.equal(a.r.sem_id,1);
});
test('06: falha numa grafia da OAB guarda o que já veio, tenta as outras e deixa o dia em aberto',async()=>{
  let n=0;const x=await ler(async()=>++n===2?resposta({},503):resposta({count:1,items:[item]}));
  assert.equal(n,7);assert.equal(x.r.casadas,1);assert.equal(x.r.ok,false);assert.equal(x.fechou,0);
  n=0;const y=await ler(async()=>++n===1?resposta({count:1,items:[item]}):resposta({},429));
  assert.equal(n,2,'recusa por excesso não insiste');assert.equal(y.r.casadas,1);
  n=0;await ler(async()=>++n===1?resposta({count:1,items:[item]}):resposta({},503));assert.equal(n,3,'duas falhas seguidas: para');
});
test('07: ordem depois de 20 mil caracteres entra no aviso, na proposta e no texto inteiro; a lista diz que é o começo',async()=>{
  const texto='Fundamentação. '.repeat(1600)+'Intime-se para cumprir em 24 horas.',row={...M.communicationRow({...item,texto},'123456','MG'),status:'casada',processo_id:'F1'};
  assert.match(Avisos.compose([row],new Map()),/prazo em HORAS/);assert.ok(S.alertasDePrazo(row.texto,{temDias:true}).some(a=>a.alerta==='prazo_em_horas'));
  const i=T.itemDe(row,{hoje:dia,nomes:new Map()});assert.equal(i.previa_parcial,true);assert.equal(i.texto.length,600);
  const antiga={djen_id:'88',texto:row.texto.slice(0,20000),original:texto};
  assert.match((await T.textoInteiro({sbReq:async()=>ok([antiga])},'88')).texto,/24 horas\.$/);
  await assert.rejects(T.textoInteiro({sbReq:async()=>ok([])},'88'),{status:404});await assert.rejects(T.textoInteiro({},'8,8'),{status:400});
});
function vigia(){
  const m=new Map(),e={hora:'15:03',lida:'15:03',resp:{ok:true}},saiu=[];
  const v=require('../lib/djen-vigia').createDjenVigia({records:{read:async k=>m.has(k)?{value:m.get(k)}:null,change:async(k,f)=>m.set(k,f(m.get(k)))},processStore:loja(),oabs:()=>oabs,now:()=>new Date(dia+'T'+e.hora+':00-03:00'),
    sbReq:async()=>ok([{last_success_at:dia+'T'+e.lida+':00-03:00'}]),syncDjen:async()=>{if(e.resp.ok)e.lida=e.hora;return e.resp},notify:async t=>{saiu.push(t);return true}});
  return{e,saiu,async as(h,resp){e.hora=h;if(resp)e.resp=resp;return v.tick()}};
}
test('09: falha que continua é avisada em minutos, uma vez, e a volta também; falha curta não vira mensagem',async()=>{
  const c=vigia(),ruim={ok:false,falhas:[{error:'Falha simulada'}]};
  await c.as('16:33',ruim);await c.as('16:38',{ok:true});assert.equal(c.saiu.length,0);
  await c.as('17:33',ruim);await c.as('17:38');assert.equal(c.saiu.length,0);await c.as('17:43');await c.as('17:48');
  assert.equal(c.saiu.length,1);assert.match(c.saiu[0],/incompleta[\s\S]*Falha simulada[\s\S]*16:38/);
  await c.as('18:03',{ok:true});await c.as('19:03');assert.equal(c.saiu.length,2);assert.match(c.saiu[1],/normalizou às 18:03/);
});
test('09: busca pelo nome que não termina também avisa, e a leitura pela OAB segue valendo',async()=>{
  const x=await ler(async u=>new URL(u).searchParams.has('nomeAdvogado')?resposta({},503):resposta({count:0,items:[]}),['Nome Sintetico']);
  assert.equal(x.r.ok,true);assert.match(x.r.parcial,/nome/);assert.equal(x.fechou,1);
  const c=vigia();assert.equal((await c.as('16:33',{ok:true,parcial:x.r.parcial})).ok,false);await c.as('16:38');await c.as('16:43');
  assert.equal(c.saiu.length,1);assert.match(c.saiu[0],/pelo nome/);
});
test('03: publicação informada que não bate com a calculada tira a data proposta, avisa e fica no registro; sem ela, nada muda',async()=>{
  const base={...M.communicationRow({...item,dataDisponibilizacao:'2026-08-03'},'123456','MG'),status:'casada',processo_id:'F1'};
  base.prazo_sugestao=await S.buildDeadlineSuggestion({communication:base,regimeSemIa:'cpc'});
  const v=r=>T.itemDe(r,{hoje:'2026-08-06',nomes:new Map()});
  assert.ok(v(base).prazo_proposto);assert.equal(v({...base,data_publicacao:'2026-08-04'}).prazo_proposto,v(base).prazo_proposto);
  const x={...base,data_publicacao:'2026-08-06'},i=v(x);
  assert.equal(i.prazo_proposto,null);assert.equal(i.prazo_seguro,null);assert.equal(i.urgente,true);assert.match(i.alerta_texto,/06\/08\/2026.*04\/08\/2026/);
  const aviso=Avisos.compose([x],new Map());assert.match(aviso,/não bate/);assert.doesNotMatch(aviso,/Prazo estimado/);
});
test('04: só a intimação ganha a estimativa de dez dias; citação pede a certidão, inclusive nas já gravadas',async()=>{
  const P=require('../lib/pje-monitor'),v={avisos:Object.fromEntries(['CIT','INT'].map(t=>[t,{id_aviso:t,tipo:t,tipo_descricao:t,sigla:'TJMG',status:'pendente',ciencia_tacita_data:'2026-12-03'}]))};
  const l=await P.listPjeAvisos({records:{read:async()=>({value:v})},siglas:['TJMG'],now}),de=t=>l.avisos.find(a=>a.tipo===t);
  assert.equal(de('CIT').ciencia_tacita_data,null);assert.match(P.avisoLine(de('CIT')),/certidão/);assert.equal(de('INT').ciencia_tacita_data,'2026-12-03');assert.doesNotMatch(P.avisoLine(de('INT')),/JÁ OCORREU/);
});
test('15: OAB diferente da fixada no servidor é recusada antes de gravar',async()=>{
  const bot=fs.readFileSync(path.join(__dirname,'..','bot.js'),'utf8'),i=bot.indexOf('const lexOab='),j=bot.indexOf('async function _analisarPrazoDjen',i);let gravou=0;
  const ctx={process:{env:{DJEN_OABS:'999999:DF'}},_configRuntime:{pje:{}},_salvarConfigPersistida:async()=>{gravou++},processStore:loja(),sbReq:async()=>ok([]),require:()=>({parseOabs:()=>M.parseOabs('999999:DF'),syncDjen:async()=>({ok:true})})};
  const o=vm.runInNewContext(bot.slice(i,j)+'\nlexOab',ctx);
  await assert.rejects(o.set(oabs),{status:409});assert.equal(gravou,0);await o.set([{oab:'999999',uf:'DF'}]);assert.equal(gravou,1);
});
