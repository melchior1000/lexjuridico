'use strict';
// O DJEN recusa servidor fora do Brasil. A leitura passa pela função de São Paulo, que confere com o
// servidor do LEX um recibo de uso único. Aqui as duas pontas rodam de verdade; só a rede é simulada.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const Djen=require('../lib/djen');
const {createPassagem,pedidoCanonico,SERVIDOR_LEX,BASE_PASSAGEM}=require('../lib/djen-passagem');
const funcao=require('../api/djen/comunicacao');
const raiz=path.join(__dirname,'..');

const resposta=(status,corpo)=>{const t=typeof corpo==='string'?corpo:JSON.stringify(corpo);return{ok:status>=200&&status<300,status,headers:{get:()=>null},text:async()=>t,json:async()=>JSON.parse(t)}};
// Rede simulada: LEX -> função de São Paulo -> (pergunta ao LEX) -> DJEN.
function rede(passagem,djen){
  const visto={funcao:0,recibo:0,djen:[]};
  const doLado=async(url,opts={})=>{
    const u=new URL(String(url));
    if(u.origin===SERVIDOR_LEX&&u.pathname==='/api/djen/recibo'){
      visto.recibo++;const b=JSON.parse(opts.body);const ok=passagem.conferir(b.recibo,b.pedido);
      return resposta(ok?200:403,{ok});
    }
    if(u.hostname==='comunicaapi.pje.jus.br'){visto.djen.push(u);return djen(u)}
    throw new Error('endereço inesperado: '+u);
  };
  const chamarFuncao=async(url,opts={})=>{
    visto.funcao++;
    const u=new URL(String(url));assert.ok(String(u).startsWith(BASE_PASSAGEM+'/comunicacao?'));
    const out={status:0,corpo:null},antes=globalThis.fetch;
    const res={setHeader(){},status(c){out.status=c;return this},json(b){out.corpo=b;return this}};
    globalThis.fetch=doLado;
    try{await funcao({method:'GET',headers:{...(opts.headers||{})},query:Object.fromEntries(u.searchParams)},res)}finally{globalThis.fetch=antes}
    return resposta(out.status,out.corpo);
  };
  return{visto,fetchImpl:chamarFuncao};
}
const JANELA={inicio:'2026-12-20',fim:'2026-12-26'};
const semChave=fn=>async()=>{const k=process.env.DJEN_GATEWAY_KEY,b=process.env.DJEN_BASE;delete process.env.DJEN_GATEWAY_KEY;delete process.env.DJEN_BASE;
  try{await fn()}finally{Djen.usarPassagem(null);if(k!==undefined)process.env.DJEN_GATEWAY_KEY=k;if(b!==undefined)process.env.DJEN_BASE=b}};

test('lê a OAB por São Paulo, com um recibo novo em cada pedido',semChave(async()=>{
  const p=createPassagem(),item={id:1,numeroProcesso:'1',texto:'Intimação',data_disponibilizacao:'2026-12-22'};
  const r=rede(p,u=>resposta(200,u.searchParams.get('numeroOab')==='100001'?{count:1,items:[item]}:{count:0,items:[]}));
  Djen.usarPassagem(p);
  const lido=await Djen.porOab('100001','mg',JANELA,{fetchImpl:r.fetchImpl,interRequestDelayMs:0});
  assert.equal(lido.items.length,1);assert.equal(lido.incompletas.length,0);
  assert.equal(r.visto.funcao,Djen.SUFIXOS.length);assert.equal(r.visto.recibo,Djen.SUFIXOS.length);
  // A prova da intimação guarda o endereço oficial do Diário, e diz por onde passou.
  const a=lido.itemAudits['1'];
  assert.match(a.endpoint,/^https:\/\/comunicaapi\.pje\.jus\.br\/api\/v1\/comunicacao\?/);assert.equal(a.via,'sao-paulo');
}));

test('busca pelo nome, com acento e espaço, também confere o recibo',semChave(async()=>{
  const p=createPassagem(),r=rede(p,()=>resposta(200,{count:0,items:[]}));Djen.usarPassagem(p);
  await Djen.porNome("José  d'Ávila Modelo",JANELA,{fetchImpl:r.fetchImpl,interRequestDelayMs:0});
  assert.equal(r.visto.djen[0].searchParams.get('nomeAdvogado'),"José d'Ávila Modelo");
}));

test('sem recibo, com recibo de outro pedido, repetido ou vencido, a função não chega ao DJEN',semChave(async()=>{
  let t=0;const p=createPassagem({now:()=>t}),q={numeroOab:'100001',ufOab:'MG',dataDisponibilizacaoInicio:'2026-12-20',dataDisponibilizacaoFim:'2026-12-26',pagina:'1',itensPorPagina:'50'};
  const r=rede(p,()=>resposta(200,{count:0,items:[]}));
  const url=new URL(BASE_PASSAGEM+'/comunicacao');for(const[k,v]of Object.entries(q))url.searchParams.set(k,v);
  const chamar=recibo=>r.fetchImpl(url,{headers:recibo?{'x-lex-recibo':recibo}:{}});
  assert.equal((await chamar()).status,401);
  assert.equal((await chamar('curto')).status,401);
  assert.equal(r.visto.recibo,0,'recibo malformado nem incomoda o servidor');
  assert.equal((await chamar(p.emitir({...q,numeroOab:'200002'}))).status,401);
  const vencido=p.emitir(q);t=121000;assert.equal((await chamar(vencido)).status,401);
  const bom=p.emitir(q);
  assert.equal((await chamar(bom)).status,200);
  assert.equal((await chamar(bom)).status,401);
  assert.equal(r.visto.djen.length,1);
}));

test('conferência do recibo que não respondeu a tempo: tenta com recibo novo e lê o Diário inteiro',semChave(async()=>{
  const p=createPassagem(),r=rede(p,()=>resposta(200,{count:1,items:[{id:7,numeroProcesso:'1',texto:'Intimação',data_disponibilizacao:'2026-12-22'}]}));Djen.usarPassagem(p);
  let n=0;const vistos=[],f=async(u,o)=>{vistos.push(o.headers['x-lex-recibo']);return ++n===1?resposta(401,{ok:false,error:'UNAUTHORIZED'}):r.fetchImpl(u,o)};
  const x=await Djen.porOab('100001','MG',JANELA,{fetchImpl:f,interRequestDelayMs:0,esperaRecibo:0});
  assert.equal(x.items.length,1);assert.equal(x.incompletas.length,0);assert.notEqual(vistos[0],vistos[1]);
  // Recusa de verdade continua sendo falha, dita com o nome certo, depois de três tentativas.
  let m=0;await assert.rejects(Djen.porOab('100001','MG',JANELA,{fetchImpl:async()=>{m++;return resposta(401,{})},interRequestDelayMs:0,esperaRecibo:0}),/não reconheceu o servidor do LEX/);
  assert.equal(m,3);
}));

test('se o DJEN recusar também São Paulo, o LEX diz isso e não insiste',semChave(async()=>{
  const p=createPassagem(),r=rede(p,()=>resposta(403,'negado'));Djen.usarPassagem(p);
  await assert.rejects(Djen.porOab('100001','MG',JANELA,{fetchImpl:r.fetchImpl,interRequestDelayMs:0}),/recusou a leitura também por São Paulo/);
  assert.equal(r.visto.djen.length,1);
}));

test('quem informa outro endereço segue por ele, e sem passagem nada muda',semChave(async()=>{
  const p=createPassagem(),urls=[];Djen.usarPassagem(p);
  const f=async(u,o)=>{urls.push([String(u),o.headers]);return resposta(200,{count:0,items:[]})};
  await Djen.pagina({base:'https://exemplo.test/x',numeroOab:'1',ufOab:'MG',...JANELA},{fetchImpl:f});
  Djen.usarPassagem(null);
  await Djen.pagina({numeroOab:'1',ufOab:'MG',...JANELA},{fetchImpl:f});
  assert.ok(urls[0][0].startsWith('https://exemplo.test/x/comunicacao'));assert.ok(urls[1][0].startsWith(Djen.DEFAULT_BASE));
  assert.ok(urls.every(([,h])=>!h['x-lex-recibo']));
}));

test('leitura atrasada de 30 dias vai em blocos de até 7 dias, por OAB e por nome',semChave(async()=>{
  const p=createPassagem(),r=rede(p,()=>resposta(200,{count:0,items:[]}));Djen.usarPassagem(p);
  const sbReq=async(m,t)=>({ok:true,status:200,body:t==='djen_sync_state'?[{numero_oab:'100001',uf_oab:'MG',last_success_date:'2026-11-26'}]:[]});
  const x=await require('../lib/djen-monitor').syncDjen({processStore:{read:()=>[],mutate:async()=>{}},sbReq,oabs:[{oab:'100001',uf:'MG'}],nomes:['Ana Modelo Exemplo'],
    now:new Date('2026-12-26T15:00:00Z'),clientOptions:{fetchImpl:r.fetchImpl,interRequestDelayMs:0}});
  assert.deepEqual(x.falhas,[]);assert.deepEqual(x.nome_falhas,[]);
  const nomes=r.visto.djen.filter(u=>u.searchParams.get('nomeAdvogado'));
  assert.equal(nomes[0].searchParams.get('dataDisponibilizacaoInicio'),'2026-11-26');
  assert.equal(nomes.at(-1).searchParams.get('dataDisponibilizacaoFim'),'2026-12-26');
  assert.equal(nomes.length,5);
}));

test('as duas pontas apontam para o mesmo servidor, e a rota do recibo vem antes da trava de sessão',()=>{
  assert.ok(fs.readFileSync(path.join(raiz,'lex-servidor.js'),'utf8').includes("'"+SERVIDOR_LEX+"'"));
  const bot=fs.readFileSync(path.join(raiz,'bot.js'),'utf8');
  const rota=bot.indexOf("url==='/api/djen/recibo'"),trava=bot.indexOf('const ROTAS_PUBLICAS_LEX');
  assert.ok(rota>0&&rota<trava);
  assert.match(bot,/usarPassagem\(djenPassagem\)/);
  assert.equal(pedidoCanonico({}),pedidoCanonico(new URLSearchParams()));
});
