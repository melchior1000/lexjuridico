'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createDiarioPorNumero,ESTADO}=require('../lib/diario-por-numero'),{pedidoCanonico}=require('../lib/djen-passagem'),Djen=require('../lib/djen'),handler=require('../api/djen/comunicacao');
const {novoDiario,cnj}=require('../navegador/diario-inventado');
const now=()=>new Date('2026-12-27T12:00:00Z'),A=cnj(5000001,'2024','8260002'),B=cnj(5000002,'2024','8260002');
const item=(id,c,dia,advs,texto='DESPACHO Manifeste-se a exequente.')=>({id,numeroProcesso:c,siglaTribunal:'TJSP',tipoComunicacao:'Intimação',data_disponibilizacao:dia,texto,destinatarios:[{nome:'EMPRESA MODELO S/A',polo:'A'}],destinatarioadvogados:advs.map(([nome,numero_oab,uf_oab])=>({advogado:{nome,numero_oab,uf_oab}}))});
const resposta=l=>({ok:true,status:200,headers:{get:()=>null},text:async()=>JSON.stringify({count:l.length,items:l})});

test('pedido pelo número: a passagem confere o mesmo pedido nas duas pontas e aceita o período do Diário inteiro',async()=>{
  const antigo={numeroOab:'100001',ufOab:'MG',pagina:'1'};assert.ok(!pedidoCanonico(antigo).includes('numeroProcesso'),'pedido de antes continua igual');
  assert.notEqual(pedidoCanonico({...antigo,numeroProcesso:A}),pedidoCanonico(antigo));
  const chamar=async q=>{const out={},urls=[],f=globalThis.fetch,k=process.env.DJEN_GATEWAY_KEY;globalThis.fetch=async u=>{urls.push(String(u));return resposta([])};process.env.DJEN_GATEWAY_KEY='k';
    try{await handler({method:'GET',headers:{'x-api-key':'k'},query:q},{setHeader(){},status(c){out.status=c;return this},json(b){out.body=b;return this}})}finally{globalThis.fetch=f;if(k===undefined)delete process.env.DJEN_GATEWAY_KEY;else process.env.DJEN_GATEWAY_KEY=k}return{...out,urls}};
  const p={dataDisponibilizacaoInicio:'2025-05-16',dataDisponibilizacaoFim:'2026-12-27'},r=await chamar({...p,numeroProcesso:A});
  assert.equal(r.status,200);const u=new URL(r.urls[0]);assert.equal(u.searchParams.get('numeroProcesso'),A);assert.equal(u.searchParams.get('numeroOab'),null);
  assert.equal((await chamar({...p,numeroProcesso:'123'})).status,400);assert.equal((await chamar({...p,numeroOab:'100001',ufOab:'MG'})).status,400,'pela OAB continua em sete dias');
});
test('olhar não guarda nada e diz quem foi intimado; guardar traz a última para a ficha, sem virar prazo',async()=>{
  const d=novoDiario({total:4,hoje:'2026-12-27',processos:[{id:1,nome:'Empresa Modelo — Execução',grupo:'Empresa Modelo',numero:A.replace(/(\d{7})(\d\d)(\d{4})(\d)(\d\d)(\d{4})/,'$1-$2.$3.$4.$5.$6'),status:'ATIVO'}]});
  d.rows[0].numero_oab='100001';const pedidos=[];
  const fetchImpl=async u=>{const n=new URL(u).searchParams.get('numeroProcesso');pedidos.push(n);return resposta(n===A?[item(1,A,'2026-08-12',[['CARLA OUTRA','200','SP']]),item(2,A,'2026-08-24',[['CARLA OUTRA','200','SP'],['ANA MODELO','999','SP']],'DECISÃO Ante o exposto, defiro a penhora no prazo de 15 (quinze) dias.')]:[])};
  const antigo=require('../lib/diario-antigo').createDiarioAntigo({...d.deps,oabs:()=>[],now}),job=createDiarioPorNumero({...d.deps,oabs:()=>[{oab:'100001',uf:'MG'}],guardar:antigo.guardar,now,clientOptions:{fetchImpl,interRequestDelayMs:0,passagem:null}});
  const rodar=async v=>{await d.deps.records.change(ESTADO,()=>v);for(let i=0;i<20&&(await job.tick()).ativo;i++);return(await d.deps.records.read(ESTADO)).value};
  assert.equal((await job.tick()).ativo,false,'sem pedido, não lê');
  const antes=d.rows.length,o=await rodar({status:'pedido',modo:'olhar',numeros:[A,B],detalhar_desde:'2026-08-20'});
  assert.equal(o.status,'feito');assert.equal(d.rows.length,antes);assert.deepEqual([o.lidos[A].total,o.lidos[A].ultima,o.lidos[A].nosso,o.lidos[A].outros],[2,'2026-08-24',['ANA MODELO 999/SP'],['CARLA OUTRA 200/SP']]);assert.equal(o.lidos[B].total,0);assert.deepEqual(o.lidos[A].publicacoes.map(x=>[x.data,x.intimados.length]),[['2026-08-24',2]]);
  const g=await rodar({status:'pedido',modo:'guardar',numeros:[A]});assert.equal(g.fichas.completadas,1);assert.equal(d.rows.length,antes+2);
  const novas=d.rows.filter(r=>r.cnj===A);assert.ok(novas.every(r=>r.status==='ignorada'),'agosto é história, não vira prazo vencido');assert.deepEqual(novas.map(r=>r.numero_oab).sort(),['999','NUMERO']);
  const r=await require('../lib/carteira-diario').resumoDoProcesso(d.deps,{cnj:A},{now:now()});assert.equal(r.ultima.data,'2026-08-24');assert.match(r.ultima.trecho,/defiro a penhora/);
  await rodar({status:'pedido',modo:'olhar'});assert.ok(pedidos.filter(n=>n===A).length>=3,'sem lista, lê a carteira');
});

test('ronda: desligada não lê; a primeira volta guarda história sem aviso; depois, só a publicação que a OAB não trouxe entra como nova',async()=>{
  const {RONDA}=require('../lib/diario-por-numero'),ficha=(id,c,x={})=>({id,nome:'Empresa Modelo '+id,numero:c.replace(/(\d{7})(\d\d)(\d{4})(\d)(\d\d)(\d{4})/,'$1-$2.$3.$4.$5.$6'),status:'ATIVO',...x});
  const d=novoDiario({total:4,hoje:'2026-12-27',processos:[ficha(1,A),ficha(2,B)]});d.rows[0].numero_oab='100001';
  let agora=new Date('2026-12-27T12:00:00Z'),falhar=false;const pedidos=[],diario={[A]:[item(1,A,'2026-08-12',[['CARLA OUTRA','200','SP']]),item(2,A,'2026-12-23',[['CARLA OUTRA','200','SP']])],[B]:[]};
  const fetchImpl=async u=>{const q=new URL(u).searchParams,n=q.get('numeroProcesso');pedidos.push([n,q.get('dataDisponibilizacaoInicio')]);if(falhar)throw new Error('fora do ar');return resposta((diario[n]||[]).filter(i=>i.data_disponibilizacao>=q.get('dataDisponibilizacaoInicio')))};
  const hora=()=>agora,antigo=require('../lib/diario-antigo').createDiarioAntigo({...d.deps,oabs:()=>[],now:hora}),job=createDiarioPorNumero({...d.deps,oabs:()=>[{oab:'100001',uf:'MG'}],guardar:antigo.guardar,avisar:async t=>{avisos.push(t);return entrega},now:hora,clientOptions:{fetchImpl,interRequestDelayMs:0,passagem:null,retries:0,maxRetries:0}});
  let entrega=true;const avisos=[],st=async()=>(await d.deps.records.read(RONDA))?.value,rodar=async()=>{for(let i=0;i<60&&(await job.tick()).ativo;i++);return st()};
  await rodar();assert.equal(pedidos.length,0,'desligada, não pergunta nada');
  await d.deps.records.change(RONDA,()=>({ligado:true}));
  let s=await rodar();const total=s.ultima_volta.processos;assert.equal(s.descansando,true);assert.equal(s.ultima_volta.guardadas,2);assert.equal(s.ultima_volta.novas,0);assert.ok(total>=2);
  assert.ok(pedidos.every(p=>p[1]==='2025-05-16'),'primeira volta lê o período inteiro');
  assert.equal(d.rows.find(r=>String(r.djen_id)==='1').status,'ignorada','história não vira novidade');assert.equal(d.rows.find(r=>String(r.djen_id)==='2').status,'casada','a de quatro dias atrás ainda pode ter prazo: aparece');assert.equal(avisos.length,0);
  const ps=()=>d.deps.processStore.read().then(x=>x.processes);assert.equal((await ps()).find(p=>p.id===1).andamentos.length,2);
  const n=pedidos.length;await rodar();assert.equal(pedidos.length,n,'a volta seguinte só começa no outro dia');
  agora=new Date('2026-12-28T12:00:00Z');diario[A].push(item(3,A,'2026-12-28',[['CARLA OUTRA','200','SP']],'DESPACHO Manifeste-se o executado no prazo de 15 (quinze) dias.'));
  s=await rodar();assert.equal(s.volta,2);assert.equal(s.ultima_volta.novas,1);assert.equal(s.ultima_volta.guardadas,0,'não repete o que já tem');
  const nova=d.rows.find(r=>String(r.djen_id)==='3');assert.equal(nova.status,'casada');assert.equal(String(nova.processo_id),'1');assert.equal(nova.numero_oab,'NUMERO');
  assert.equal(pedidos.filter(p=>p[0]===A).at(-1)[1],'2026-10-29');assert.equal(pedidos.filter(p=>p[0]===B).at(-1)[1],'2025-05-16','sem nada guardado, olha o período inteiro');
  // Publicação de três semanas atrás que ninguém trouxe, e a primeira de um processo sem nada guardado: entram e avisam.
  agora=new Date('2026-12-29T12:00:00Z');diario[A].push(item(4,A,'2026-12-08',[['CARLA OUTRA','200','SP']]));diario[B].push(item(5,B,'2026-12-28',[['CARLA OUTRA','200','SP']]),item(6,B,'2026-08-10',[['CARLA OUTRA','200','SP']]));
  entrega=false;s=await rodar();assert.equal(s.ultima_volta.novas,2);const status=id=>d.rows.find(r=>String(r.djen_id)===String(id)).status;
  assert.equal(status(4),'casada');assert.equal(status(5),'casada');assert.equal(status(6),'ignorada');
  assert.equal(avisos.length,1);assert.match(avisos[0],/que não tinha chegado antes[\s\S]*08\/12[\s\S]*nº 4/);
  assert.deepEqual((await d.deps.records.read('lex_releitura_diario')).value.devendo.map(x=>x.djen_id),['4'],'aviso que não chegou fica devendo');
  agora=new Date('2026-12-30T12:00:00Z');falhar=true;s=await rodar();assert.equal(s.ultima_volta.falhas,total,'falha fica anotada, nunca calada');
});
