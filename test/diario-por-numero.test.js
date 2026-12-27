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
