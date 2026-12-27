'use strict';
// Achados da varredura de 27/12/2026: a memória da conversa nunca voltava depois de reiniciar; /status dizia "IA: OK"
// sem crédito; "prazos da semana" dizia "nenhum" com data estimada chegando. Dados inventados.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const bot=fs.readFileSync(path.join(__dirname,'..','bot.js'),'utf8');
const trecho=(de,ate)=>{const i=bot.indexOf(de);assert.ok(i>0,de);return bot.slice(i,bot.indexOf(ate,i))};
test('memória da conversa volta depois de reiniciar; velha não volta e pergunta antiga não é respondida',async()=>{
  const pedidos=[];let row={thread_id:'x',mensagens:[1],contexto:{casoAtual:'Caso Um',aguardando:'qual'},atualizado_em:new Date().toISOString()};
  const c=vm.createContext({console,Date,String,_assuntoMem:()=>'x',sbRows:async(t,q)=>{pedidos.push(q);return row?[row]:[]}});
  vm.runInContext(trecho('async function carregarConversa(','function salvarMemoria(')+';globalThis.ler=carregarConversa;',c);
  assert.equal((await c.ler('1')).contexto.aguardando,'qual');assert.equal(pedidos[0].order,'atualizado_em.desc','a tabela não tem criado_em');
  row={...row,atualizado_em:new Date(Date.now()-24*36e5).toISOString()};const r=await c.ler('1');assert.equal(r.contexto.casoAtual,'Caso Um');assert.equal(r.contexto.aguardando,null);
  row={...row,atualizado_em:new Date(Date.now()-9*864e5).toISOString()};assert.equal(await c.ler('1'),null);
});
test('/status diz a verdade: IA sem crédito, Diário atrasado e a última cópia',async()=>{
  const c=vm.createContext({Date,Intl,Number,String,process:{env:{LEX_AI_NO_CREDIT:'1'}},aiAvailable:()=>true,processos:[1,2],_estadoWhatsApp:{conectado:false},recordStore:{},sbReq:null,lexOab:{},
    copiaCarteira:{listar:async()=>[{criado_em:'2026-12-27T08:05:00Z',total:2}]},require:()=>({lerLeitura:async()=>({oabs:[{oab:'100001/MG',ultima:'2026-12-27T09:00:00Z',lida_hoje:true,parada:true}]})})});
  vm.runInContext(trecho('async function _situacaoDoLex()','async function salvarConversa(')+';globalThis.s=_situacaoDoLex;',c);const t=await c.s();
  assert.match(t,/IA: parada, sem crédito/);assert.match(t,/27\/12 às 06:00\. Atenção: a leitura está atrasada/);assert.match(t,/WhatsApp: desligado/);assert.match(t,/Cópia de segurança: 27\/12 às 05:05, 2 processos/);
  assert.ok(!bot.includes('\\nIA: OK'));
});
test('"prazos da semana" diz a data estimada que ninguém confirmou; "tem intimação nova?" diz o cliente e não conta história antiga',async()=>{
  const Q=require('../lib/office-queries'),now=new Date('2027-02-08T12:00:00Z');
  const linha={djen_id:'9',status:'casada',processo_id:'p1',prazo_cunhado:false,cnj:'50000011120268130704',tribunal:'TJMG',tipo:'Intimação',data_disponibilizacao:'2027-02-05',texto:'Intime-se a parte autora para se manifestar no prazo de 5 (cinco) dias.'};
  const sbReq=async(m,t,b,q)=>({ok:true,status:200,body:t==='djen_comunicacoes'?(q.request_id||Number(q.offset)>0?[]:[linha,{...linha,djen_id:'8',status:'ignorada'}].filter(r=>!q.or||r.status!=='ignorada')):[]});
  const deps={sbReq,records:{read:async()=>null,request:sbReq},processStore:{read:async()=>({processes:[{id:'p1',nome:'Cliente Modelo',numero:'5000001-11.2026.8.13.0704',status:'ATIVO'}]})}};
  const p=await Q.executeOfficeQuery(deps,{action:'deadlines',janela:'quinzena'},{now,profile:'admin'});
  assert.equal(p.result.estimadas,1);assert.match(p.message,/1 publicação tem data estimada nessa janela, sem a sua confirmação:\n• \d{2}\/02\/2027: nº 9 · Cliente Modelo/);
  const n=await Q.executeOfficeQuery(deps,{action:'publications',dias:7},{now,profile:'admin'});
  assert.equal(n.result.total,1);assert.match(n.message,/Cliente Modelo \(5000001-11\.2026\.8\.13\.0704\)/);
});
