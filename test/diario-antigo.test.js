'use strict';
// Diário dos meses anteriores: volta no tempo, guarda tudo e só leva para "O que fazer" o que ainda tem
// data pela frente. Dados inventados; quem responde é um DJEN de mentira.
const test=require('node:test');
const assert=require('node:assert/strict');
const {createDiarioAntigo,ESTADO,FICHAS}=require('../lib/diario-antigo');
const C=require('../lib/carteira-diario');
const T=require('../lib/djen-tratamento');
const {novoDiario,cnj,mascara}=require('../navegador/diario-inventado');
const now=new Date('2026-12-27T15:00:00Z'),hoje='2026-12-27';
const JEF='PROCEDIMENTO DO JUIZADO ESPECIAL CÍVEL';
let seq=0;
const pub=(c,data,texto,mais={})=>({id:500000+(++seq),hash:'h'+seq,numero_processo:c,siglaTribunal:'TRF6',tipoComunicacao:'Intimação',nomeClasse:JEF,nomeOrgao:'Vara Modelo',data_disponibilizacao:data,texto,ativo:true,destinatarios:[{nome:mais.nome||'CELINA EXEMPLO',polo:'A'}],destinatarioadvogados:[{advogado:{nome:'ANA MODELO',numero_oab:'100001',uf_oab:'MG'}}],outra_coisa:'x'.repeat(500)});
function djen(pubs,{falha=()=>false}={}){
  const pedidos=[];
  return{pedidos,fetchImpl:async url=>{const q=new URL(url).searchParams,de=q.get('dataDisponibilizacaoInicio'),ate=q.get('dataDisponibilizacaoFim'),pg=Number(q.get('pagina')||1);pedidos.push(de+'/'+ate);
    if(falha(de,ate))return new Response('{}',{status:400});
    const l=q.get('numeroOab')==='100001'?pubs.filter(p=>p.data_disponibilizacao>=de&&p.data_disponibilizacao<=ate):[];return new Response(JSON.stringify({count:l.length,items:l.slice((pg-1)*50,pg*50)}),{status:200})}};
}
const montar=(d,f)=>createDiarioAntigo({...d.deps,oabs:()=>[{oab:'100001',uf:'MG'}],now:()=>now,clientOptions:{fetchImpl:f.fetchImpl,passagem:null,retries:0,interRequestDelayMs:0}});
const rodar=async a=>{for(let i=0;i<400;i++)if(!(await a.tick()).ativo)return;throw new Error('não terminou')};

test('sem pedido do dono não lê nada',async()=>{
  const d=novoDiario({total:3,hoje}),f=djen([]);assert.deepEqual(await montar(d,f).tick(),{ativo:false});assert.equal(f.pedidos.length,0);
});
test('volta sete dias por vez, abre só as fichas que faltam e não ressuscita prazo velho',async()=>{
  const d=novoDiario({total:5,hoje,caso:true}),velho=cnj(4000001,'2025','4063818'),futuro=cnj(4000002,'2026','4063818'),feito=cnj(4000003,'2026','4063818'),tem=d.rows[0].cnj,E=d.inventado.numeros.D;
  const pubs=[pub(velho,'2025-08-05','SENTENÇA JULGO IMPROCEDENTE o pedido.'),
    pub(futuro,'2026-07-10','ATO ORDINATÓRIO Processo incluído na pauta de audiência do dia 04/02/2027 14:30:00, com a finalidade de colher-se o depoimento da parte autora.',{nome:'DAVI EXEMPLO'}),
    pub(feito,'2026-10-20','O ato refere-se ao seguinte evento: Evento 16 - 20/10/2026 - Perícia designada',{nome:'EUNICE EXEMPLO'}),pub(feito,'2026-11-18','O ato refere-se ao seguinte evento: Evento 30 - 18/11/2026 - LAUDO PERICIAL',{nome:'EUNICE EXEMPLO'}),
    pub(tem,'2026-09-01','DESPACHO Manifeste-se a parte autora, no prazo de 5 (cinco) dias.'),pub(E,'2026-06-02','ACÓRDÃO Negaram provimento ao agravo.')],f=djen(pubs),a=montar(d,f);
  const antes=await C.montarPainel(d.deps,{now});
  await d.deps.records.change(ESTADO,()=>({status:'pedido',de:'2025-05-16',ate:'2026-11-25'}));await rodar(a);
  const st=d.reg.get(ESTADO);assert.equal(st.status,'feito',st.erro);assert.equal(st.lido_desde,'2025-05-16');assert.equal(st.lidas,6);assert.equal(st.com_data,1);assert.equal(st.fichas_novas,4);
  // Cada dia do período foi pedido uma vez, sem buraco.
  const j=[...new Set(f.pedidos)].map(x=>x.split('/')).sort();for(let i=1;i<j.length;i++)assert.equal(Date.parse(j[i][0])-Date.parse(j[i-1][1]),864e5,j[i].join());assert.equal(j[0][0],'2025-05-16');assert.equal(j.at(-1)[1],'2026-11-25');
  const linha=c=>d.rows.filter(r=>r.cnj===c&&r.request_id===T.HISTORICO);
  assert.equal(linha(velho)[0].status,'ignorada');assert.equal(linha(futuro)[0].status,'casada');assert.ok(linha(feito).every(r=>r.status==='ignorada'),'a perícia já tem laudo');
  assert.equal(linha(velho)[0].raw_receipt,'');assert.equal(linha(velho)[0].payload.outra_coisa,undefined);
  const p=await C.montarPainel(d.deps,{now});
  assert.equal(p.grupos.conferir.length,antes.grupos.conferir.length,'nada antigo virou prazo vencido');
  assert.ok(p.grupos.tempo.some(x=>x.cnj===futuro&&x.data==='2027-02-04'),'audiência de fevereiro aparece, mesmo publicada em julho');
  const q=p.clientes.find(c=>c.processos.some(x=>x.cnj===velho)).processos.find(x=>x.cnj===velho);assert.equal(q.ultima,'2025-08-05');assert.match(q.titulo,/^Última publicação/);
  assert.match(p.clientes.find(c=>c.caso).processos.find(x=>x.cnj===E).titulo,/^Última publicação/,'a ficha feita à mão ganhou a publicação do processo dela');
  assert.equal((await C.resumoDoProcesso(d.deps,{cnj:velho},{now})).publicacoes.length,1,'o resumo lê a publicação antiga');
  assert.equal((await T.listarRecentes(d.deps,{now})).publicacoes.some(x=>x.cnj===velho),false,'a de mais de 30 dias não é recente');
  // Volta: saem só as fichas novas e a publicação acrescentada.
  const u=await C.desfazerFichas(d.deps,{perfil:'admin',now,registro:FICHAS});assert.equal(u.removidos,4);assert.equal((await d.deps.processStore.read()).processes.length,4);
  assert.equal((await d.deps.processStore.read()).processes.find(x=>x.id===9003).andamentos.length,0);
});
test('semana que o Diário não entregou é tentada de novo no fim e, se falhar, fica dita',async()=>{
  const d=novoDiario({total:2,hoje});let vezes=0;const f=djen([pub(cnj(4000009,'2025','4063818'),'2026-11-05','DESPACHO Cite-se.')],{falha:(de,ate)=>ate==='2026-11-11'&&++vezes<=5||ate==='2026-11-18'}),a=montar(d,f);
  await d.deps.records.change(ESTADO,()=>({status:'pedido',de:'2026-11-01',ate:'2026-11-25'}));await rodar(a);
  const st=d.reg.get(ESTADO);assert.equal(st.status,'feito');assert.equal(st.lidas,1);assert.equal(st.nao_lidas.length,1);assert.equal(st.nao_lidas[0].fim,'2026-11-18');
  assert.equal((await C.montarPainel(d.deps,{now})).antigo.nao_lidas,1);
});
