'use strict';
// Resposta da IA cortada no teto não pode sair como peça pronta (achado de 25/12/2026).
const test=require('node:test'),assert=require('node:assert/strict');
const R=require('../lib/resposta-completa');
const {pesquisarNaWeb}=require('../lib/pesquisa-web');
const fila=respostas=>{const pedidos=[];return{pedidos,chamar:async p=>{pedidos.push(structuredClone(p));return respostas.shift()}}};
const txt=(t,stop='end_turn')=>({content:[{type:'text',text:t}],stop_reason:stop});

test('texto cortado é continuado e emendado sem partir palavra nem repetir o fim',async()=>{
  const f=fila([txt('O autor pede a prorrogação da dívida rural, porque a safra se per','max_tokens'),txt('dívida rural, porque a safra se perdeu com a seca.')]);
  const r=await R.completarTexto(f.chamar,{model:'claude-opus-5',max_tokens:8000,messages:[{role:'user',content:'x'}]});
  assert.equal(r.texto,'O autor pede a prorrogação da dívida rural, porque a safra se perdeu com a seca.');
  assert.equal(r.completo,true);
  assert.equal(f.pedidos[1].messages[1].role,'assistant','devolve o que a IA já escreveu, sem mexer');
  assert.deepEqual(f.pedidos[1].messages[0],f.pedidos[0].messages[0]);
});
test('se nunca termina, volta como incompleto; resposta curta não é continuada',async()=>{
  const f={chamar:async()=>txt('pedaço ','max_tokens')};
  assert.equal((await R.completarTexto(f.chamar,{model:'m',max_tokens:8000,messages:[]},{maxContinuacoes:2})).completo,false);
  let n=0;await R.completarTexto(async()=>{n++;return txt('curta','max_tokens')},{model:'m',max_tokens:700,messages:[]},{continuar:false});
  assert.equal(n,1);
});
test('teto gasto só com raciocínio: amplia e tenta de novo; recusa vira erro claro',async()=>{
  const f=fila([{content:[{type:'thinking',thinking:''}],stop_reason:'max_tokens'},txt('{"candidate_index":0}')]);
  const r=await R.completarTexto(f.chamar,{model:'claude-opus-5',max_tokens:500,messages:[]},{continuar:false});
  assert.equal(r.texto,'{"candidate_index":0}');
  assert.equal(f.pedidos[0].max_tokens,3500,'500 pedidos mais a folga do raciocínio');
  assert.ok(f.pedidos[1].max_tokens>f.pedidos[0].max_tokens);
  await assert.rejects(R.completarTexto(async()=>({content:[],stop_reason:'refusal'}),{model:'m',messages:[]}),/recusou/);
  assert.equal(R.tetoComFolga('claude-haiku-4-5',500),500,'modelo que não raciocina sozinho não ganha folga');
});
test('pesquisa na web: pausa é retomada e as provas de todas as voltas ficam',async()=>{
  const bloco=u=>({type:'web_search_tool_result',content:[{url:u,title:'t'}]});
  const f=fila([{content:[{type:'server_tool_use',name:'web_search',id:'1',input:{query:'a'}},bloco('https://a.stj.jus.br')],stop_reason:'pause_turn'},{content:[bloco('https://b.stj.jus.br'),{type:'text',text:'fim'}],stop_reason:'end_turn'}]);
  const r=await pesquisarNaWeb({chamar:f.chamar,messages:[{role:'user',content:'q'}],system:'s',modeloPadrao:'claude-opus-5'});
  assert.equal(r.texto,'fim');assert.equal(r.raw.content.length,4);assert.equal(r.buscas.length,1);
  assert.equal(f.pedidos[1].messages.length,2);
});
