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
  assert.equal(nomes[0].de,'2026-11-27','na primeira vez volta ao começo do que a OAB leu');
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

test('o que ainda dá tempo vem antes do que já passou',async()=>{
  const linha=(id,d,texto)=>({djen_id:id,status:'orfa',tribunal:'TRF6',data_disponibilizacao:d,texto,numero_oab:'100001',uf_oab:'MG'});
  const rows=[linha('velho','2026-11-26','Manifeste-se a parte autora no prazo de 5 (cinco) dias.'),linha('per','2026-12-16','Fica designada perícia para o dia 28/12/2026 às 10h.')];
  const p=await T.listarPendentes({sbReq:async()=>({ok:true,status:200,body:rows}),records:{read:async()=>({value:{itens:{}}})}},{now:new Date('2026-12-26T15:00:00Z')});
  assert.deepEqual(p.pendentes.map(x=>x.djen_id),['per','velho']);
});

test('a lista pede ao banco a inscrição achada',async()=>{
  let campos='';const row={djen_id:'9',status:'orfa',tribunal:'TJSP',data_disponibilizacao:'2026-12-20',texto:'t',numero_oab:'NOME',uf_oab:'NM',inscricao:{nome:'ANA MODELO EXEMPLO',oab:'200002',uf:'SP'}};
  const p=await T.listarPendentes({sbReq:async(m,t,d,q)=>{campos=q.select;return{ok:true,status:200,body:[row]}},records:{read:async()=>({value:{itens:{}}})}},{now:new Date('2026-12-26T15:00:00Z')});
  assert.match(campos,/inscricao:payload->lex_inscricao/);assert.equal(p.pendentes[0].inscricao_achada,'200002/SP');
});

test('na tela: outra inscrição tem o botão para ligar; sem inscrição, só o aviso',()=>{
  const vm=require('node:vm'),V2=require('node:fs').readFileSync(require('node:path').join(__dirname,'..','office-ui-v2.js'),'utf8');
  const i=V2.indexOf('function diarioData('),j=V2.indexOf('// Publicações: tudo o que saiu no Diário');
  const ctx={esc:s=>String(s??'').replace(/</g,'&lt;')};vm.createContext(ctx);vm.runInContext(V2.slice(i,j)+';globalThis.card=diarioCard;',ctx);
  const p={djen_id:'1',situacao:'processo_nao_cadastrado',texto:'t',advogados:[],prazos_no_texto:[],achada_pelo_nome:true};
  assert.match(ctx.card({...p,inscricao_achada:'200002/SP'}),/com a OAB 200002\/SP\. Pode ser outra inscrição dele ou um homônimo[\s\S]*lexLigarInscricao\('200002\/SP'\)/);
  assert.doesNotMatch(ctx.card(p),/lexLigarInscricao/);
});
