'use strict';
// Publicações por cliente, advogado e OAB, com o estado real da leitura do Diário, e a conta de
// prazo com o passo a passo (25/12/2026). Dados inventados.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ler=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const T=require('../lib/djen-tratamento');
const {contaDePrazo}=require('../lib/conta-prazo');
const NOW=new Date('2026-10-13T13:00:00Z');
const linha=o=>({djen_id:'1',status:'casada',cnj:'50000000020268130001',tribunal:'TJMG',tipo:'Intimação',data_disponibilizacao:'2026-10-09',processo_id:'p1',prazo_cunhado:false,texto:'Intime-se.',numero_oab:'123456',uf_oab:'MG',advogados:[{advogado:{nome:'ANA MODELO',numero_oab:'0123456',uf_oab:'mg'}}],...o});
const deps=(rows,estado,oabs=[{oab:'123456',uf:'MG'}])=>({oab:{get:()=>oabs},records:{read:async()=>null},processStore:{read:async()=>({processes:[{id:'p1',nome:'Cliente Modelo x Banco Exemplo'}]})},
  sbReq:async(m,t,d,q)=>({ok:true,status:200,body:t==='djen_sync_state'?(estado?[estado]:[]):rows.filter(r=>!q.data_disponibilizacao||r.data_disponibilizacao>=q.data_disponibilizacao.slice(4))})});

test('últimos 30 dias: traz também a que já tem prazo confirmado e a cancelada, cada uma com a sua situação',async()=>{
  const r=await T.listarRecentes(deps([linha(),linha({djen_id:'2',prazo_cunhado:true}),linha({djen_id:'3',motivo_cancelamento:'publicada por engano'}),linha({djen_id:'4',status:'orfa',processo_id:null}),linha({djen_id:'5',data_disponibilizacao:'2026-08-01'})]),{now:NOW});
  assert.deepEqual(r.publicacoes.map(x=>[x.djen_id,x.situacao]),[['1','prazo_a_confirmar'],['2','prazo_confirmado'],['3','cancelada'],['4','processo_nao_cadastrado']]);
  assert.deepEqual(r.publicacoes[0].advogados,[{nome:'ANA MODELO',oab:'123456/MG'}],'advogado e OAB vêm do próprio Diário');
});

test('leitura do Diário: diz quando foi, por OAB; sem OAB ou com banco fora não finge que leu',async()=>{
  const hoje=await T.lerLeitura(deps([],{last_success_at:'2026-10-13T09:00:00Z'}),{now:NOW});
  // Duas leituras por dia, às 6h e às 15h. NOW é 10h em Brasília: a das 6h basta. Às 18h, sem a das 15h, a leitura parou.
  assert.deepEqual(hoje.oabs,[{oab:'123456/MG',ultima:'2026-10-13T09:00:00Z',lida_hoje:true}]);
  assert.equal((await T.lerLeitura(deps([],{last_success_at:'2026-10-13T09:00:00Z'}),{now:new Date('2026-10-13T21:00:00Z')})).oabs[0].parada,true);
  assert.equal((await T.lerLeitura(deps([],{last_success_at:new Date(NOW.getTime()-2*3600e3).toISOString()}),{now:NOW})).oabs[0].parada,undefined);
  assert.equal((await T.lerLeitura(deps([],{last_success_at:'2026-10-12T09:00:00Z'}),{now:NOW})).oabs[0].lida_hoje,false);
  assert.equal((await T.lerLeitura(deps([],null),{now:NOW})).oabs[0].ultima,null);
  assert.deepEqual(await T.lerLeitura(deps([],null,[]),{now:NOW}),{oabs:[]});
  const fora=deps([]);fora.sbReq=async()=>{throw new Error('banco fora')};
  assert.match((await T.lerLeitura(fora,{now:NOW})).erro,/Não consegui conferir a leitura/);
});

const V2=ler('office-ui-v2.js');
function telaPub(dados,por){
  const i=V2.indexOf('function pubEstado('),j=V2.indexOf('function pubListaHtml(');
  const ctx={esc:String,PROC_SEP:/\s+x\s+/i,procs:()=>[],procClient:()=>'',simples:t=>String(t||'').toLowerCase(),Date,Intl};
  vm.createContext(ctx);
  const antes='let pubDados=__d,pubPor=__p,pubEquipe=[];'+(/function pubHora\(/.test(V2.slice(i,j))?'':V2.slice(V2.indexOf('function pubHora('),V2.indexOf('\n',V2.indexOf('function pubHora('))));
  ctx.__d=dados;ctx.__p=por;vm.runInContext(antes+';'+V2.slice(i,j)+';globalThis.g=pubGrupos;globalThis.e=pubEstado;',ctx);return ctx;
}
test('a mesma lista agrupada por cliente, por advogado e por OAB; as urgentes vêm primeiro',()=>{
  const lista=[{djen_id:'1',processo:'Cliente B x Banco',oab:'123456/MG',advogados:[{nome:'ANA MODELO',oab:'123456/MG'}]},{djen_id:'2',processo:'Cliente A x Banco',oab:'65432/DF',urgente:true,advogados:[{nome:'BIA MODELO',oab:'65432/DF'},{nome:'ADVOGADO DA OUTRA PARTE',oab:'999/SP'}]},{djen_id:'3',processo:null,oab:null,advogados:[]}];
  const dados={lista,leitura:{oabs:[{oab:'123456/MG'},{oab:'65432/DF'}]}},nomes=por=>JSON.parse(JSON.stringify(telaPub(dados,por).g(lista).map(g=>[g.nome,g.itens.length])));
  assert.deepEqual(nomes('cliente'),[['Cliente A',1],['Cliente B',1],['Processo não cadastrado',1]]);
  assert.deepEqual(nomes('advogado'),[['BIA MODELO',1],['Achadas pelo nome, sem OAB',1],['ANA MODELO',1]],'advogado da outra parte não vira grupo');
  assert.deepEqual(nomes('oab'),[['OAB 65432/DF',1],['OAB 123456/MG',1],['Sem OAB na publicação',1]]);
});
test('estado do Diário: sem OAB, nunca lido, atrasado e em dia têm textos próprios',()=>{
  const e=telaPub({lista:[]},'cliente').e;
  assert.match(e({oabs:[]}).texto,/Nenhuma OAB ligada/);
  assert.match(e({oabs:[{oab:'1/MG',ultima:null}]}).texto,/ainda não foi lido para a OAB 1\/MG/);
  assert.match(e({oabs:[{oab:'1/MG',ultima:'2026-10-12T09:00:00Z',lida_hoje:false}]}).texto,/ainda não foi lido hoje[\s\S]*Última leitura/);
  assert.equal(e({oabs:[{oab:'1/MG',ultima:'2026-10-13T09:00:00Z',lida_hoje:true}]}).ok,true);
  assert.equal(e({erro:'Banco indisponível.'}).ok,false);
  const parou=e({oabs:[{oab:'1/MG',ultima:'2026-10-13T09:00:00Z',lida_hoje:true,parada:true}]});assert.equal(parou.ok,false);assert.match(parou.texto,/parou de conseguir ler/);
  const mudo=e({oabs:[{oab:'1/MG',ultima:'2026-10-13T09:00:00Z',lida_hoje:true}],aviso_sem_entrega_desde:'2026-10-13T10:00:00Z'});assert.equal(mudo.ok,false);assert.match(mudo.texto,/avisos não chegam/);
});

test('conta de prazo: passo a passo, dias que não contam e a mesma data do calendário',()=>{
  const c=contaDePrazo({data_disponibilizacao:'2026-12-17',dias:15,regime:'cpc',tribunal:'TJMG'});
  assert.equal(c.vence,'2027-02-10');assert.equal(c.vence_br,'10/02/2027');
  assert.deepEqual(c.passos.map(p=>p.data),['17/12/2026','18/12/2026','21/01/2027','10/02/2027']);
  assert.equal(c.contados.length,15);
  assert.ok(c.pulados.some(p=>/20\/12\/2026 a 20\/01\/2027/.test(p.quando)&&/art\. 220/.test(p.motivo)));
  const clt=contaDePrazo({data_disponibilizacao:'2026-12-17',dias:8,regime:'clt',tribunal:'TRT3'});
  assert.ok(clt.pulados.some(p=>/775-A/.test(p.motivo)));
  assert.throws(()=>contaDePrazo({data_disponibilizacao:'2026-12-17',dias:5,regime:'penal'}),/conferido à mão/);
  assert.throws(()=>contaDePrazo({data_disponibilizacao:'',dias:15}));
});
test('rota da conta de prazo: responde ao escritório, recusa quem não é dele e não grava nada',async()=>{
  const {officeRoutes}=require('../lib/office-routes');
  const chamar=async(perfil,body,method='POST')=>{let c,d;await officeRoutes({method,url:'/api/escritorio/prazos/calcular',headers:{host:'x'}},{writeHead(x){c=x},end(x){d=JSON.parse(x)}},{headers:{},authenticate:()=>perfil,body:async()=>body,sbReq:async()=>{throw new Error('não pode ir ao banco')}});return{c,d}};
  const ok=await chamar('advogado',{data_disponibilizacao:'2027-01-22',dias:15,regime:'cpc',tribunal:'TJMG'});
  assert.equal(ok.c,200);assert.equal(ok.d.conta.vence_br,'15/02/2027');
  assert.equal((await chamar('cliente',{})).c,403);assert.equal((await chamar('admin',{},'GET')).c,405);
  assert.equal((await chamar('admin',{data_disponibilizacao:'x',dias:15,regime:'cpc'})).c,422);
});

// lex-telas.js: atalhos, nome de quem entrou e estado real dos canais no menu.
function telas(extra={}){
  const els={},no=id=>els[id]||(els[id]={textContent:'',className:''}),chamou=[],guarda=new Map();
  const w={lexChat:x=>chamou.push(['lex',x]),lexPubOab:x=>chamou.push(['oab',x]),lexFilterProc:x=>chamou.push(['filtro',x]),lexProcessos:()=>chamou.push(['processos']),...extra};
  const ctx={window:w,document:{querySelector:s=>no(s),getElementById:()=>null},setTimeout:f=>f(),localStorage:{getItem:k=>guarda.get(k)??null},Date,FormData:class{}};
  vm.createContext(ctx);vm.runInContext(ler('lex-telas.js'),ctx);return{w,els,chamou,guarda};
}
test('cumprimento usa o nome da conta; acesso compartilhado de secretária fica sem nome',()=>{
  const t=telas({getResponsavel:()=>'Dr. JOSÉ MODELO'});const s=o=>t.guarda.set('lex_sessao_v2',JSON.stringify(o));
  s({perfil:'admin',perms:{conta:{nome:'Ana Modelo'}}});assert.equal(t.w.lexNomeDaConta(),'Ana');
  s({perfil:'admin',perms:{}});assert.equal(t.w.lexNomeDaConta(),'José');
  s({perfil:'secretaria',perms:{}});assert.equal(t.w.lexNomeDaConta(),'');
});
test('busca do Início: OAB vai às publicações dela, o resto procura processo',()=>{
  const t=telas();t.w.lexBuscar('OAB 123456/MG');t.w.lexBuscar('65432 df');t.w.lexBuscar('Cliente Modelo');t.w.lexBuscar('5000000-00.2026.8.13.0001');
  assert.deepEqual(t.chamou,[['oab','123456/MG'],['oab','65432 df'],['filtro','Cliente Modelo'],['processos'],['filtro','5000000-00.2026.8.13.0001'],['processos']]);
});
test('menu: canal só aparece ligado quando o servidor confirmou; contagem zero não aparece',async()=>{
  const t=telas({lexConferirCanais:async()=>({whatsapp:false,telegram:null})});
  t.w.lexContas({publicacoes:3,conversas:0,prazos:null});await new Promise(r=>setImmediate(r));
  assert.equal(t.els['#lex-lado-whatsapp'].textContent,'desligado');assert.equal(t.els['#lex-lado-telegram'].textContent,'não conferido');
  assert.equal(t.els['#sidebar [data-conta="publicacoes"]'].textContent,'3');assert.equal(t.els['#sidebar [data-conta="conversas"]'].textContent,'');
});

test('últimos 30 dias: passa de 500, traz a guardada com a marca dela e só aceita endereço do Judiciário',async()=>{
  const rows=[...Array.from({length:501},(_,i)=>linha({djen_id:'p'+i})),linha({djen_id:'g',status:'ignorada',link:'https://pje.tribunal.jus.br:443/doc?ca=1'}),linha({djen_id:'x',link:'https://pje.tribunal.jus.br.exemplo.com/'})];
  const d=deps(rows),base=d.sbReq;d.sbReq=async(m,t,b,q)=>{const r=await base(m,t,b,q),o=Number(q.offset||0);return{...r,body:r.body.slice(o,o+Number(q.limit||9999))}};
  const r=await T.listarRecentes(d,{now:NOW});assert.equal(r.total,503);assert.equal(r.incompleta,false);
  const g=r.publicacoes.find(x=>x.djen_id==='g');assert.equal(g.situacao,'guardada');assert.equal(g.urgente,false);assert.equal(g.link_oficial,'https://pje.tribunal.jus.br/doc?ca=1');
  assert.equal(r.publicacoes.find(x=>x.djen_id==='x').link_oficial,null);
  for(const v of ['javascript:alert(1)','http://a.jus.br/','https://u:s@a.jus.br/',null,'https://jus.br.evil.com'])assert.equal(T.linkOficial(v),null);
});
