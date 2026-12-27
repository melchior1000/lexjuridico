'use strict';
// Setores e agentes: contas, lista em partes, busca e destinos. Dados inventados.
const test=require('node:test'),assert=require('node:assert/strict');
const T=require('../lib/setores-tela'),Pipeline=require('../lib/office-pipeline'),{officeRoutes}=require('../lib/office-routes');
const now=new Date('2026-12-27T15:00:00Z');
const muitos=n=>Array.from({length:n},(_,i)=>({id:'g'+i,nome:'Pessoa Inventada '+i,cliente:'Pessoa Inventada '+i,numero:String(1000000+i)+'-00.2026.4.06.0001',tribunal:i%2?'TRF6':'TJMG',status:'ATIVO',andamentos:[{data:'2026-11-'+String(1+i%28).padStart(2,'0'),txt:'[DJEN] Intimação'}]}));
const per=[
  {id:'a',cliente:'Ágata Modelo',nome:'Ágata Modelo',numero:null,status:'ATIVO',setor_auto:{setor:'pericia',motivo:'Perícia sem o dia no Diário',data:null}},
  {id:'b',cliente:'Bento Modelo',nome:'Bento Modelo',status:'ATIVO',setor_auto:{setor:'pericia',motivo:'Perícia marcada',data:'2027-01-26'}},
  {id:'c',cliente:'Caio Modelo',nome:'Caio Modelo',status:'ATIVO',setor_auto:{setor:'pericia',motivo:'Perícia marcada',data:'2027-01-07'}},
  {id:'d',cliente:'Dora Modelo',nome:'Dora Modelo',status:'ATIVO',setor_auto:{setor:'pericia',motivo:'Perícia marcada',data:'2026-12-10'}}];

test('a conta de cada setor é a mesma da regra oficial, e a nota diz o que pesa',()=>{
  const ps=[...muitos(50),...per],v=T.visao(ps,{now,conversas:1,tarefas:[{status:'aguardando_revisao'},{status:'executando',agente:'Redação'}]}),c=Pipeline.summary(ps);
  for(const s of v.setores)assert.equal(s.total,c[s.codigo],s.codigo);assert.equal(v.setores.reduce((n,s)=>n+s.total,0),54);
  const n=k=>v.setores.find(s=>s.codigo===k).nota;
  assert.equal(n('pericia'),'a próxima em 07/01/2027, 1 sem o dia no Diário');assert.equal(n('recepcao'),'1 conversa espera resposta');assert.equal(n('revisao'),'1 trabalho para revisar');assert.equal(n('pecas'),'1 em produção');assert.equal(n('processos'),null);
  assert.equal(v.agentes.find(a=>a.nome==='Redação').fazendo,1);
});
test('IA parada e tribunal desligado aparecem no agente certo, e só nele',()=>{
  const v=T.visao([],{now,ia:'sem_credito'}),s=n=>v.agentes.find(a=>a.nome===n).situacao;
  assert.equal(s('Redação'),'ia_parada');assert.equal(s('Assessor'),'ia_parada');assert.equal(s('Cadastro'),'pronto');assert.equal(s('Controladoria'),'pronto');assert.equal(s('PJe'),'sem_tribunal');
  const ok=T.visao([],{now,tribunalLigado:true});assert.ok(ok.agentes.every(a=>a.situacao==='pronto'));
  for(const a of v.agentes)assert.ok(a.pedir.length||a.sozinho||a.acao||a.tela||a.pedido||a.nome==='PJe',a.nome+' diz como pedir');
});
test('perícia: a data mais próxima primeiro, depois sem dia, e a que passou por último',()=>{
  const r=T.listar(per,{setor:'pericia',now});assert.deepEqual(r.itens.map(x=>x.id),['c','b','a','d']);
  assert.deepEqual(r.filtros,[{nome:'Perícia marcada',total:3},{nome:'Perícia sem o dia no Diário',total:1}]);
  assert.deepEqual(T.listar(per,{setor:'pericia',filtro:'Perícia sem o dia no Diário',now}).itens.map(x=>x.id),['a']);
});
test('cinco mil fichas: 40 por vez, sem repetir nem perder, com busca sem acento e por número',()=>{
  const ps=muitos(5000),t0=Date.now(),vistos=new Set();let p=1,r;
  do{r=T.listar(ps,{setor:'processos',pagina:p++,now});assert.ok(r.itens.length<=40);r.itens.forEach(x=>vistos.add(x.id))}while(r.mais&&p<=5);
  assert.equal(vistos.size,200);assert.equal(r.total,5000);assert.ok(Date.now()-t0<4000);
  const ult=T.listar(ps,{setor:'processos',pagina:125,now});assert.equal(ult.itens.length,40);assert.equal(ult.mais,false);assert.equal(T.listar(ps,{setor:'processos',pagina:126,now}).itens.length,0);
  assert.deepEqual(T.listar(ps,{setor:'processos',q:'INVENTADA 4321',now}).itens.map(x=>x.id),['g4321']);assert.deepEqual(T.listar(ps,{setor:'processos',q:'1004321',now}).itens.map(x=>x.id),['g4321']);
  assert.deepEqual(T.listar(per,{setor:'pericia',q:'agata',now}).itens.map(x=>x.id),['a']);
});
test('os destinos oferecidos são os que a mudança aceita de verdade',()=>{
  for(const p of [...per,{id:'x',nome:'X',status:'ATIVO'},{id:'y',nome:'Y',status:'ARQUIVADO'},{id:'z',nome:'Z',status:'ATIVO',docsFaltantes:'RG'}])for(const d of T.destinos(p)){const q=Pipeline.handoff(structuredClone(p),d,{reason:'teste',allowReopen:true});assert.equal(Pipeline.stageOf(q),d,p.id+' para '+d)}
  assert.ok(!T.destinos({id:'z',nome:'Z',status:'ATIVO',docsFaltantes:'RG'}).includes('iniciais'),'cadastro incompleto não vai para Iniciais');
});
test('a rota só lê, respeita o perfil e diz quando a IA está parada',async()=>{
  const ps=muitos(3);let gravou=0;const pedir=async(url,perfil='advogado',method='GET')=>{let st,corpo;await officeRoutes({url,method,headers:{}},{writeHead(s){st=s},end(x){corpo=JSON.parse(x)}},{headers:{},authenticate:()=>perfil,processStore:{read:async()=>({processes:ps,version:1}),mutate:async()=>{gravou++}},engine:{list:async()=>[]},records:{read:async()=>null,list:async()=>[]},aiAvailable:()=>false,log:()=>{}});return{st,corpo}};
  const a=await pedir('/api/escritorio/setores');assert.equal(a.st,200,JSON.stringify(a.corpo));assert.equal(a.corpo.ia,'sem_chave');assert.equal(a.corpo.setores.length,9);
  const b=await pedir('/api/escritorio/setores?setor=processos&q=inventada%202');assert.equal(b.corpo.achados,1);
  assert.equal((await pedir('/api/escritorio/setores?setor=nada')).st,404);assert.equal((await pedir('/api/escritorio/setores','cliente')).st,403);assert.equal((await pedir('/api/escritorio/setores','admin','POST')).st,405);assert.equal(gravou,0);
});
