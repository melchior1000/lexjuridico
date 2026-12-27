'use strict';
// Segunda rede do Diário: o nome vem da própria publicação, vale para todos os tribunais e separa a
// outra inscrição do advogado do homônimo. Nomes, OABs e processos inventados.
const test=require('node:test');
const assert=require('node:assert/strict');
const {syncDjen}=require('../lib/djen-monitor');
const T=require('../lib/djen-tratamento');

const resp=(body,status=200)=>({ok:status<400,status,headers:{get:()=>'application/json'},text:async()=>JSON.stringify(body),json:async()=>body});
const adv=(nome,numero_oab,uf_oab)=>({advogado:{nome,numero_oab,uf_oab}});
const item=(id,siglaTribunal,advs,d='2026-12-10')=>({id,siglaTribunal,dataDisponibilizacao:d,texto:'Intimação '+id,numeroProcesso:'',destinatarioadvogados:advs});
function banco(){
  const pubs=new Map(),cur=new Map(),k=(o,u)=>o+'|'+u;
  const sbReq=async(m,t,d,q={})=>{
    const ok=body=>({ok:true,status:200,body});
    if(t==='djen_sync_state'){
      if(m==='GET'){const c=cur.get(k(String(q.numero_oab).slice(3),String(q.uf_oab).slice(3)));return ok(c?[c]:[])}
      cur.set(k(d.numero_oab,d.uf_oab),d);return ok([d]);
    }
    if(t!=='djen_comunicacoes')return ok([]);
    if(m==='POST'){pubs.set(d.djen_id,{...pubs.get(d.djen_id),...d});return ok([pubs.get(d.djen_id)])}
    if(m==='PATCH'){const id=q.djen_id.slice(3);pubs.set(id,{...pubs.get(id),...d});return ok([pubs.get(id)])}
    let r=[...pubs.values()];
    if(q.djen_id)r=r.filter(x=>'eq.'+x.djen_id===q.djen_id);
    if(q.numero_oab)r=r.filter(x=>'eq.'+x.numero_oab===q.numero_oab);
    if(q.status)r=r.filter(x=>'eq.'+x.status===q.status);
    return ok(r.sort((a,b)=>a.data_disponibilizacao<b.data_disponibilizacao?-1:1));
  };
  return{pubs,cur,sbReq};
}
const loja={read:async()=>({processes:[]}),mutate:async fn=>({value:await fn([])})};
const nossa=adv('ANA MODELO EXEMPLO','100001','MG');
function rede(itens,pedidos){return async url=>{
  const q=new URL(url).searchParams,nome=q.get('nomeAdvogado'),de=q.get('dataDisponibilizacaoInicio'),ate=q.get('dataDisponibilizacaoFim');
  pedidos.push({nome,oab:q.get('numeroOab'),de,ate});
  const r=itens.filter(i=>i.dataDisponibilizacao>=de&&i.dataDisponibilizacao<=ate&&i.destinatarioadvogados.some(({advogado:a})=>nome?a.nome.includes(nome.toUpperCase()):a.numero_oab===q.get('numeroOab')&&a.uf_oab===q.get('ufOab')));
  return resp({count:r.length,items:r});
}}
const ler=(b,itens,pedidos,now='2026-12-26T15:00:00Z')=>syncDjen({processStore:loja,sbReq:b.sbReq,oabs:[{oab:'100001',uf:'MG'}],now:new Date(now),clientOptions:{fetchImpl:rede(itens,pedidos),interRequestDelayMs:0,retries:0,initialLookbackDays:30}});
const itens=[
  item('1','TJMG',[nossa],'2026-11-28'),
  item('2','TJSP',[adv('ANA MODELO EXEMPLO','200002','SP')]),
  item('3','TJGO',[adv('ANA MODELO EXEMPLO','','')]),
  item('4','TJSP',[adv('ANA MODELO EXEMPLO JUNIOR','300003','SP')]),
  item('5','TJSP',[adv('ANA MODELO EXEMPLO','200002','SP')],'2026-11-28')
];

test('sem ninguém digitar o nome, o LEX busca pelo nome do Diário e diz inscrição e tribunal',async()=>{
  const b=banco(),ped=[],r=await ler(b,itens,ped);
  assert.deepEqual(r.nome_falhas,[]);assert.equal(r.por_nome,4);
  const nomes=ped.filter(p=>p.nome);
  assert.ok(nomes.length>=4&&nomes.every(p=>p.nome==='ANA MODELO EXEMPLO'));
  assert.equal(nomes[0].de,'2026-11-27','na primeira vez vai junto com a primeira leitura da OAB');
  const achou=(i,t)=>r.nome_achados.find(x=>x.inscricao===i&&x.tribunal===t)?.total;
  assert.equal(achou('200002/SP','TJSP'),2);assert.equal(achou('sem OAB','TJGO'),1);assert.equal(achou('300003/SP','TJSP'),1);
  assert.equal(r.nome_achados.find(x=>x.inscricao==='300003/SP').nome,'ANA MODELO EXEMPLO JUNIOR','homônimo aparece com o nome dele');
  assert.equal(b.pubs.get('1').numero_oab,'100001');assert.equal(b.pubs.get('2').numero_oab,'NOME');
  const p=await T.listarPendentes({sbReq:async(m,t,d,q)=>q?.offset&&q.offset!=='0'?{ok:true,status:200,body:[]}:b.sbReq(m,t,d,{}),records:{read:async()=>({value:{itens:{}}})}},{now:new Date('2026-12-26T15:00:00Z')});
  const i=Object.fromEntries(p.pendentes.map(x=>[x.djen_id,x]));
  assert.equal(i['1'].inscricao_achada,null);assert.equal(i['1'].oab,'100001/MG');
  assert.equal(i['2'].inscricao_achada,'200002/SP');assert.equal(i['2'].achada_pelo_nome,true);assert.equal(i['2'].oab,null,'não vira OAB nossa sozinha');
  assert.equal(i['3'].inscricao_achada,null);assert.equal(i['3'].achada_pelo_nome,true);
});

test('a segunda leitura continua de onde parou; falha no nome não anda e não trava a OAB',async()=>{
  const b=banco();await ler(b,itens,[]);
  const ped=[];await ler(b,itens,ped,'2026-12-27T15:00:00Z');
  assert.deepEqual(ped.filter(p=>p.nome).map(p=>p.de),['2026-12-26']);
  const c=banco();c.pubs.set('1',{djen_id:'1',numero_oab:'100001',uf_oab:'MG',status:'orfa',data_disponibilizacao:'2026-11-28',payload:itens[0]});
  const r=await syncDjen({processStore:loja,sbReq:c.sbReq,oabs:[{oab:'100001',uf:'MG'}],now:new Date('2026-12-26T15:00:00Z'),
    clientOptions:{fetchImpl:async u=>new URL(u).searchParams.get('nomeAdvogado')?resp({erro:1},500):resp({count:0,items:[]}),interRequestDelayMs:0,retries:0}});
  assert.equal(r.ok,true);assert.ok(r.nome_falhas.length>0);
  assert.ok(![...c.cur.keys()].some(k=>k.startsWith('NOME:')),'o ponto do nome não anda com falha');
  assert.ok(c.cur.has('100001|MG'));
});

test('a lista pede ao banco a inscrição achada',async()=>{
  let campos='';const row={djen_id:'9',status:'orfa',tribunal:'TJSP',data_disponibilizacao:'2026-12-20',texto:'t',numero_oab:'NOME',uf_oab:'NM',inscricao:{nome:'ANA MODELO EXEMPLO',oab:'200002',uf:'SP'}};
  const p=await T.listarPendentes({sbReq:async(m,t,d,q)=>{campos=q.select;return{ok:true,status:200,body:[row]}},records:{read:async()=>({value:{itens:{}}})}},{now:new Date('2026-12-26T15:00:00Z')});
  assert.match(campos,/inscricao:payload->lex_inscricao/);assert.equal(p.pendentes[0].inscricao_achada,'200002/SP');
});


const {novoDiario}=require('../navegador/diario-inventado'),C=require('../lib/carteira-diario'),now=new Date('2026-12-27T12:00:00Z');
test('processo desconhecido achado pelo nome vira pergunta, não vira tarefa nem ficha sozinho',async()=>{
  const d=novoDiario({total:12,hoje:'2026-12-27',peloNome:true}),so=novoDiario({total:12,hoje:'2026-12-27'});
  const p=await C.montarPainel(d.deps,{now}),q=await C.montarPainel(so.deps,{now});
  assert.equal(p.confirmar.total,3);assert.deepEqual([p.totais.no_diario,p.totais.sem_ficha,p.totais.clientes],[q.totais.no_diario,q.totais.sem_ficha,q.totais.clientes],'a carteira não muda');assert.equal(q.confirmar,undefined);
  const x=p.confirmar.itens;assert.equal(x[0].inscricao,'200002/ES');assert.ok(x[0].data>='2026-12-27','a data pela frente vai junto');assert.equal(x[0].proprio,true);assert.ok(x.some(i=>i.inscricao==='300003/SP'&&i.advogado==='ANA MODELO DE TAL'));
  const todas=await C.criarFichas(d.deps,{perfil:'admin',now});assert.ok(todas.criados>0);assert.equal((await C.montarPainel(d.deps,{now})).confirmar.total,3,'criar todas não leva os achados pelo nome');
  await assert.rejects(C.decidirNome(d.deps,{cnjs:[x[0].cnj],decisao:'nosso',perfil:'secretaria'}),/Só o advogado/);
  const nosso=x.filter(i=>i.inscricao==='200002/ES').map(i=>i.cnj),r=await C.decidirNome(d.deps,{cnjs:nosso,decisao:'nosso',perfil:'admin',now});assert.equal(r.criados,2);
  const h=x.find(i=>i.inscricao==='300003/SP');await C.decidirNome(d.deps,{cnjs:[h.cnj],decisao:'nao',perfil:'admin',now});
  let f=await C.montarPainel(d.deps,{now});assert.equal(f.confirmar,undefined);assert.ok(!JSON.stringify(f.clientes).includes('Pessoa Qualquer'));assert.ok(Object.values(f.grupos).flat().some(i=>nosso.includes(i.cnj)),'o nosso entra no que fazer');
  await C.decidirNome(d.deps,{cnjs:[h.cnj],decisao:'voltar',perfil:'admin',now});f=await C.montarPainel(d.deps,{now});assert.equal(f.confirmar.total,1);
});
test('meses anteriores pelo nome: completa quem tem ficha e deixa o resto para confirmar',async()=>{
  const A=require('../lib/diario-antigo'),{cnj,mascara}=require('../navegador/diario-inventado'),K=cnj(5100001,'2024','8260002'),U=cnj(5100002,'2024','8260002');
  const d=novoDiario({total:4,hoje:'2026-12-27',processos:[{id:1,nome:'Empresa Modelo',numero:mascara(K),status:'ATIVO'}]}),ped=[];
  const it=(id,c,dia)=>({id,numeroProcesso:c,siglaTribunal:'TJSP',tipoComunicacao:'Intimação',data_disponibilizacao:dia,texto:'DESPACHO Ciência às partes.',destinatarios:[{nome:'EMPRESA MODELO S/A',polo:'A'}],destinatarioadvogados:[adv('ANA MODELO','200002','ES')]}),l=[it(1,K,'2026-11-05'),it(2,U,'2026-11-06')];
  const fetchImpl=async u=>{const q=new URL(u).searchParams;ped.push(q.get('nomeAdvogado'));const r=l.filter(i=>i.data_disponibilizacao>=q.get('dataDisponibilizacaoInicio')&&i.data_disponibilizacao<=q.get('dataDisponibilizacaoFim'));return resp({count:r.length,items:r})};
  const job=A.createDiarioAntigo({...d.deps,oabs:()=>[{oab:'100001',uf:'MG'}],nomes:async()=>['ANA MODELO'],estado:A.ESTADO_NOME,registro:A.FICHAS_NOME,now:()=>now,clientOptions:{fetchImpl,interRequestDelayMs:0,passagem:null}});
  await d.deps.records.change(A.ESTADO_NOME,()=>({status:'pedido',de:'2026-11-01',ate:'2026-11-14'}));for(let i=0;i<9&&(await job.tick()).ativo;i++);
  const st=(await d.deps.records.read(A.ESTADO_NOME)).value;assert.equal(st.status,'feito');assert.equal(st.fichas_novas,0);assert.equal(st.para_confirmar,1);assert.equal(st.completadas,1);assert.ok(ped.length&&ped.every(n=>n==='ANA MODELO'));
  assert.ok(d.rows.filter(r=>[K,U].includes(r.cnj)).every(r=>r.status==='ignorada'&&r.numero_oab==='NOME'));
  for(const r of d.rows)if(r.payload?.lex_inscricao)r.inscricao=r.payload.lex_inscricao;
  const p=await C.montarPainel(d.deps,{now});assert.deepEqual(p.confirmar.itens.map(i=>[i.cnj,i.inscricao]),[[U,'200002/ES']]);
  assert.equal((await C.decidirNome(d.deps,{cnjs:[U],decisao:'nosso',perfil:'admin',now})).criados,1,'mês anterior também vira ficha');
});

test('meses anteriores pelo nome não mexem no que a OAB já trouxe: publicação ligada continua ligada',async()=>{
  const A=require('../lib/diario-antigo'),{cnj,mascara}=require('../navegador/diario-inventado'),K=cnj(5100003,'2024','8130002');
  const d=novoDiario({total:4,hoje:'2026-12-27',processos:[{id:1,nome:'Empresa Modelo',numero:mascara(K),status:'ATIVO'}]}),texto='ATO ORDINATÓRIO Processo incluído na pauta de audiência do dia 04/02/2027 14:30:00, para colher-se o depoimento da parte autora.';
  const it=(id,dia,oab)=>({id,numeroProcesso:K,siglaTribunal:'TJMG',tipoComunicacao:'Intimação',nomeClasse:'PROCEDIMENTO COMUM CÍVEL',data_disponibilizacao:dia,texto,destinatarios:[{nome:'EMPRESA MODELO S/A',polo:'A'}],destinatarioadvogados:[adv('ANA MODELO',oab,'MG')]}),l=[it(71,'2026-12-10','100001'),it(72,'2026-12-10','100001'),it(73,'2026-12-10','100001')];
  const M=require('../lib/djen-monitor'),linha=(i,mais)=>({...M.communicationRow(l[i],'100001','MG',{}),...mais});
  d.rows.push(linha(0,{status:'casada',processo_id:'1',request_id:'r1',prazo_cunhado:false}),linha(1,{status:'ignorada',request_id:'r1',prazo_cunhado:false}));
  const fetchImpl=async u=>{const q=new URL(u).searchParams,r=l.filter(i=>i.data_disponibilizacao>=q.get('dataDisponibilizacaoInicio')&&i.data_disponibilizacao<=q.get('dataDisponibilizacaoFim'));return resp({count:r.length,items:r})};
  const job=A.createDiarioAntigo({...d.deps,oabs:()=>[{oab:'100001',uf:'MG'}],nomes:async()=>['ANA MODELO'],estado:A.ESTADO_NOME,registro:A.FICHAS_NOME,now:()=>now,clientOptions:{fetchImpl,interRequestDelayMs:0,passagem:null}});
  await d.deps.records.change(A.ESTADO_NOME,()=>({status:'pedido',de:'2026-12-08',ate:'2026-12-14'}));for(let i=0;i<9&&(await job.tick()).ativo;i++);
  const st=id=>d.rows.find(r=>String(r.djen_id)===String(id));
  assert.equal(st(71).status,'casada');assert.equal(st(71).processo_id,'1');assert.equal(st(72).status,'ignorada','a que alguém tirou da lista não volta');assert.equal(st(73).status,'casada','a que faltava entra ligada à ficha');
});
