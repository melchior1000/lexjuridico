'use strict';
// Gateway do Diário na Vercel (região gru1): o DJEN recusa leitura vinda de fora do Brasil, e o
// servidor do LEX roda nos EUA. A busca pelo nome do advogado (segunda rede) era recusada aqui.
const test=require('node:test');
const assert=require('node:assert/strict');
const handler=require('../api/djen/comunicacao');

function chamar(query,fetchImpl){
  const req={method:'GET',headers:{'x-api-key':'k'},query};
  const out={};
  const res={setHeader(){},status(c){out.status=c;return this},json(b){out.body=b;return this}};
  const antes=globalThis.fetch,env=process.env.DJEN_GATEWAY_KEY;
  globalThis.fetch=fetchImpl;process.env.DJEN_GATEWAY_KEY='k';
  return handler(req,res).then(()=>out).finally(()=>{globalThis.fetch=antes;if(env===undefined)delete process.env.DJEN_GATEWAY_KEY;else process.env.DJEN_GATEWAY_KEY=env});
}
const ok=urls=>async url=>{urls.push(String(url));return{ok:true,status:200,text:async()=>'{"count":0,"items":[]}'}};

test('gateway aceita busca pelo nome do advogado e repassa só o nome',async()=>{
  const urls=[];
  const r=await chamar({nomeAdvogado:'Maria  da Silva',dataDisponibilizacaoInicio:'2026-12-11',dataDisponibilizacaoFim:'2026-12-12'},ok(urls));
  assert.equal(r.status,200);
  const u=new URL(urls[0]);
  assert.equal(u.searchParams.get('nomeAdvogado'),'Maria da Silva');
  assert.equal(u.searchParams.get('numeroOab'),null);
});

test('gateway segue aceitando OAB e recusa nome curto ou com caracteres estranhos',async()=>{
  const urls=[];
  assert.equal((await chamar({numeroOab:'123456',ufOab:'MG',dataDisponibilizacaoInicio:'2026-12-11',dataDisponibilizacaoFim:'2026-12-12'},ok(urls))).status,200);
  assert.equal(new URL(urls[0]).searchParams.get('numeroOab'),'123456');
  assert.equal((await chamar({nomeAdvogado:'Maria',dataDisponibilizacaoInicio:'2026-12-11',dataDisponibilizacaoFim:'2026-12-12'},ok([]))).status,400);
  assert.equal((await chamar({nomeAdvogado:'Maria da Silva&x=1',dataDisponibilizacaoInicio:'2026-12-11',dataDisponibilizacaoFim:'2026-12-12'},ok([]))).status,400);
});
