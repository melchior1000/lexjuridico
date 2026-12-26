'use strict';
// PROVA DO LEX no GitHub. Sem IA e sem rede: o que o LEX acertava não pode passar a errar.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const P=require('../scripts/prova/rodar'),IA=require('../scripts/prova/ia'),Troca=require('../scripts/prova/comparar-modelos');

test('nenhum caso da linha de base passou a errar, e nenhum erro grave',async()=>{
  const r=await P.rodarProva(),c=P.comparar(JSON.parse(fs.readFileSync(P.BASE,'utf8')),r);
  assert.deepEqual(c.piorou,[],P.texto(r));
  assert.deepEqual(Object.values(r.areas).flatMap(a=>a.graves),[],P.texto(r));
});
test('casos de reserva: a melhora vale fora da prova conhecida',async()=>{
  assert.deepEqual((await P.rodarReserva()).filter(i=>!i.ok),[]);
});
test('a trava reprova quando um caso certo passa a errar, mesmo com outros melhorando',()=>{
  const c=P.comparar({areas:{x:{certos:['a']}}},{areas:{x:{itens:[{id:'a',ok:false,porque:'p'},{id:'b',ok:true},{id:'c',ok:true}]}}});
  assert.equal(c.aprovado,false);assert.equal(c.melhorou.length,2);
});
test('todo caso jurídico tem fonte registrada, e a conferência do advogado aparece como pendente até ser feita',()=>{
  const f=JSON.parse(fs.readFileSync(path.join(P.PASTA,'fontes.json'),'utf8'));
  for(const arq of ['prazos','pecas','pericia','pesquisa','fonte','julgados','ia'])for(const c of JSON.parse(fs.readFileSync(path.join(P.PASTA,arq+'.json'),'utf8')).casos)
    for(const x of [c.fonte].flat().filter(Boolean))assert.ok(f.fontes[x],arq+' '+c.id+': fonte '+x+' não registrada');
  assert.ok(['pendente','feita'].includes(f.conferencia_do_advogado.situacao));
  if(f.conferencia_do_advogado.situacao==='feita')assert.ok(f.conferencia_do_advogado.por&&f.conferencia_do_advogado.em);
});

// Parte com IA: aqui a API é de mentira. Mede o corretor, não o modelo.
const resposta=t=>({content:[{type:'text',text:t}],stop_reason:'end_turn',usage:{input_tokens:1000,output_tokens:1000}});
const api=responder=>async(_u,o)=>({json:async()=>responder(JSON.parse(o.body))});
const modelos={principal:'claude-opus-5',juridico:'claude-fable-5-1'};
test('prova com IA: resposta certa passa, resposta errada reprova e diz por quê',async()=>{
  const certo=b=>resposta(/extrator conservador/.test(b.system)?JSON.stringify({candidate_index:/réplica/.test(b.messages[0].content)?0:null,regime:'cpc',confidence:1}):/compara uma decisão/.test(b.system)?JSON.stringify({efeito:'ameaca',trecho_decisao:'É ônus do executado provar que a pequena propriedade rural',trecho_processo:'cabe ao banco provar que a fazenda não é explorada',porque:'x'}):'{}');
  const caso=id=>IA.casosDe().find(c=>c.id===id);
  const rodar=(id,f)=>{const cliente=IA.criarCliente({chave:'x',teto:5,fetchImpl:api(f)});return IA.rodarCaso(caso(id),{cliente,modelos,ia:async(m,s,n)=>(await cliente.chamar({model:modelos.principal,max_tokens:n,messages:m,system:s})).content[0].text})};
  assert.deepEqual((await rodar('ia-prazo-01',certo)).falhas,[]);
  assert.deepEqual((await rodar('ia-prazo-02',certo)).falhas,[]);
  assert.deepEqual((await rodar('ia-efeito-01',certo)).falhas,[]);
  const errado=()=>resposta(JSON.stringify({candidate_index:1,regime:'cpc',confidence:1,efeito:'fortalece',trecho_decisao:'inventado que não está lá no texto',trecho_processo:'também não está no processo'}));
  assert.match((await rodar('ia-prazo-01',errado)).falhas[0],/escolheu 5; o certo é 15/);
  assert.match((await rodar('ia-efeito-01',errado)).falhas[0],/a_conferir/,'sem trecho literal, a avaliação não vale');
  // Triagem barrando a apelação contra decisão interlocutória.
  const barra=()=>resposta(JSON.stringify({cabivel:false,motivos:'Contra decisão interlocutória cabe agravo de instrumento.',faltantes:[]}));
  assert.deepEqual((await rodar('ia-peca-02',barra)).falhas,[]);
  const redige=b=>resposta(/conferência processual/.test(b.system)?'{"cabivel":true,"faltantes":[],"motivos":"ok"}':'Apelação. REsp 1.234.567/MG.');
  assert.match((await rodar('ia-peca-02',redige)).falhas[0],/não barrou/);
  assert.ok((await rodar('ia-peca-01',redige)).falhas.some(f=>/fora do material: REsp 1234567/.test(f)));
});
test('prova com IA para no teto de gasto e nunca roda sem autorização',async()=>{
  const r=await IA.rodar({chave:'x',teto:0.15,minima:true,modelos,fetchImpl:api(()=>resposta('{}'))});
  assert.equal(r.completa,false);assert.ok(r.custo_usd<=0.15);
  const {spawnSync}=require('node:child_process');
  const p=spawnSync(process.execPath,['scripts/prova/ia.js','--minima'],{cwd:path.join(__dirname,'..'),encoding:'utf8',env:{PATH:process.env.PATH,ANTHROPIC_API_KEY:'x'}});
  assert.equal(p.status,2);assert.match(p.stderr,/Com o sim do titular/);
});
test('troca de modelo: só passa sem piorar nenhum caso, e diz como voltar',()=>{
  const base=(ok,custo,m)=>({completa:true,custo_usd:custo,modelos:{principal:m,juridico:'j-'+m},itens:ok.map((o,i)=>({id:'c'+i,ok:o,grave:true,porque:o?null:'erro'}))});
  const hoje=base([true,true,false],3,'a'),melhor=base([true,true,true],2.4,'b'),pior=base([true,false,true],1,'c');
  assert.equal(Troca.decidir(hoje,melhor).aprovado,true);
  assert.match(Troca.texto(Troca.decidir(hoje,melhor),hoje,melhor),/Voltar: LEX_ANTHROPIC_MODEL_TOP=a/);
  assert.equal(Troca.decidir(hoje,pior).aprovado,false,'mesma nota total, mas errou um que acertava');
  assert.equal(Troca.decidir(hoje,{...melhor,completa:false}).aprovado,false);
});
test('prova com IA: sem crédito para na primeira recusa, sem nota falsa; arquivo de rodada exige teto e data',async()=>{
  let n=0;const r=await IA.rodar({chave:'x',teto:5,minima:true,modelos,fetchImpl:api(()=>{n++;return{error:{type:'invalid_request_error',message:'Your credit balance is too low to access the Anthropic API.'}}})});
  assert.match(r.parou,/sem crédito/);assert.equal(r.itens.length,0);assert.equal(r.custo_usd,0);assert.ok(n<=2);
  const fs2=require('node:fs'),arq=path.join(require('node:os').tmpdir(),'rodada-'+process.pid+'.json');
  fs2.writeFileSync(arq,JSON.stringify({teto_usd:5,autorizada_em:'2026-12-25'}));
  assert.deepEqual(IA.daRodada(arq),['--teto','5','--autorizado','--minima']);
  fs2.writeFileSync(arq,JSON.stringify({teto_usd:500,autorizada_em:'2026-12-25'}));assert.throws(()=>IA.daRodada(arq),/teto/);
  fs2.unlinkSync(arq);
});
