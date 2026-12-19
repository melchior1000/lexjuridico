'use strict';
// Contas da equipe que sumiam e o botão "Revogar acesso" que revogava quem clicou.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createLeituraEstrita}=require('../lib/config-estrita');
const {createRevogacaoPorPerfil}=require('../lib/revogacao-perfil');
const {createUserStore}=require('../lib/lex-users');
const {rowsFromResult}=require('../lib/supabase');
const src=fs.readFileSync(path.join(__dirname,'..','bot.js'),'utf8');
const tela=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');

function trechoDaRota(rota){
  const i=src.indexOf("if(url==='"+rota+"'");
  assert.ok(i>0,'rota '+rota+' não encontrada');
  return src.slice(i,src.indexOf('\n  }\n',i));
}

test('leitura estrita: banco recusando (402) vira erro, não lista vazia',async()=>{
  const ler=createLeituraEstrita({tabela:'configuracoes',rowsFromResult,dbReq:async()=>({ok:false,status:402,body:{message:'cota'}})});
  await assert.rejects(()=>ler('usuarios_lex',{lista:[]}));
});

test('leitura estrita: sem registro devolve o padrão; com registro, o valor',async()=>{
  const vazio=createLeituraEstrita({tabela:'c',rowsFromResult,dbReq:async()=>({ok:true,status:200,body:[]})});
  assert.deepEqual(await vazio('usuarios_lex',{lista:[]}),{lista:[]});
  const consultas=[];
  const cheio=createLeituraEstrita({tabela:()=>'c',rowsFromResult,dbReq:async(m,t,d,q)=>{consultas.push([m,t,q]);return{ok:true,status:200,body:[{valor:JSON.stringify({lista:[{id:'a'}]})}]}}});
  assert.deepEqual(await cheio('usuarios_lex',{lista:[]}),{lista:[{id:'a'}]});
  assert.deepEqual(consultas[0],['GET','c',{chave:'eq.usuarios_lex',order:'atualizado_em.desc',limit:'1'}]);
});

test('banco fora: criar conta não grava lista vazia por cima das contas existentes',async()=>{
  const banco={lista:[{id:'x',nome:'Ana',email:'ana@ex.com',papel:'admin',senha_hash:'h',ativo:true}]};
  let fora=true;const gravacoes=[];
  const ler=createLeituraEstrita({tabela:'c',rowsFromResult,dbReq:async()=>fora?{ok:false,status:402,body:{}}:{ok:true,status:200,body:[{valor:banco}]}});
  const loja=createUserStore({load:()=>ler('usuarios_lex',{lista:[]}),save:async v=>{gravacoes.push(v)}});
  await assert.rejects(()=>loja.criar({nome:'Bia',email:'bia@ex.com',papel:'secretaria',senha:'Senha-forte-123'}));
  assert.equal(gravacoes.length,0,'nada pode ser gravado com o banco fora');
  fora=false;
  await loja.criar({nome:'Bia',email:'bia@ex.com',papel:'secretaria',senha:'Senha-forte-123'});
  assert.deepEqual(gravacoes[0].lista.map(u=>u.email),['ana@ex.com','bia@ex.com']);
});

test('bot.js lê as contas da equipe pela leitura estrita',()=>{
  const i=src.indexOf('const equipeLex = LexUsers.createUserStore(');
  const trecho=src.slice(i,src.indexOf('});',i));
  assert.match(trecho,/load:\(\)=>_lerContasEquipe\('usuarios_lex'/);
  assert.doesNotMatch(trecho,/_carregarConfigPersistida\('usuarios_lex'/);
});

test('revogação por perfil barra só tokens do perfil, sem conta, emitidos antes do corte',()=>{
  let t=1000;const r=createRevogacaoPorPerfil({now:()=>t});
  assert.equal(r.barrado('secretaria',900),false);
  r.revogarPerfil('secretaria');
  assert.equal(r.barrado('secretaria',900),true);
  assert.equal(r.barrado('secretaria',1000),true);
  assert.equal(r.barrado('secretaria',1001),false,'login depois da revogação vale');
  assert.equal(r.barrado('admin',900),false);
  assert.equal(r.barrado('secretaria',900,'conta-1'),false,'conta individual tem conferência própria');
});

test('/api/revogar com perfil alvo revoga aquele perfil e devolve a nova senha',()=>{
  const rota=trechoDaRota('/api/revogar');
  assert.match(rota,/bRv\.perfilAlvo/);
  assert.match(rota,/salvarSenhaSupabase\(alvoRv, novaSenha\)/);
  assert.match(rota,/revogarSessoesDoPerfilLex\(alvoRv\)/);
  assert.match(rota,/novaSenha, sessoes_encerradas/);
  assert.match(rota,/perfilRv !== 'admin'/);
  // a tela manda o perfil alvo e mostra d.novaSenha
  assert.match(tela,/body:JSON\.stringify\(\{perfilAlvo\}\)/);
  assert.match(tela,/\$\{d\.novaSenha\}/);
});

test('troca da senha do perfil derruba quem entrou com a senha antiga',()=>{
  const rota=trechoDaRota('/api/trocar-senha');
  assert.match(rota,/revogarSessoesDoPerfilLex\(alvo\)/);
});

test('validarToken recusa token de perfil revogado',()=>{
  const i=src.indexOf('function validarToken(token)');
  const corpo=src.slice(i,src.indexOf('\n}\n',i));
  assert.match(corpo,/revogacaoPerfil\.barrado\(p, ts, u\)/);
});

// Ponta a ponta no tratador real das rotas (isolado, como nos outros testes de rota).
const {setup}=require('./runtime');
function appComRevogacao(salvas){
  const {createRevogacaoPorPerfil:cria}=require('../lib/revogacao-perfil');
  return setup({createRevogacaoPorPerfil:cria,equipeLex:{ativo:()=>true,senior:()=>false,perfilDesligado:()=>false},
    salvarSenhaSupabase:async(perfil,senha)=>{salvas.push({perfil,senha});return true}});
}

test('ponta a ponta: titular revoga a secretária; a sessão dela cai e a do titular segue',async()=>{
  const salvas=[];const app=appComRevogacao(salvas);
  const sec=app.token('secretaria');const adm=app.token('admin');
  assert.equal(app.context.validarToken(sec),'secretaria');
  await new Promise(r=>setTimeout(r,2));
  const r=await app.request('/api/revogar',adm,{perfilAlvo:'secretaria'},'POST');
  assert.equal(r.status,200,r.body);
  const corpo=JSON.parse(r.body);
  assert.equal(typeof corpo.novaSenha,'string');
  assert.ok(corpo.novaSenha.length>=12);
  assert.deepEqual(salvas.map(s=>s.perfil),['secretaria']);
  assert.equal(app.context.validarToken(sec),null,'a secretária perdeu o acesso');
  assert.equal(app.context.validarToken(adm),'admin','quem clicou continua dentro');
  await new Promise(r=>setTimeout(r,2));
  assert.equal(app.context.validarToken(app.token('secretaria')),'secretaria','novo login (com a senha nova) vale');
});

test('ponta a ponta: secretária não revoga o titular',async()=>{
  const salvas=[];const app=appComRevogacao(salvas);
  const r=await app.request('/api/revogar',app.token('secretaria'),{perfilAlvo:'admin'},'POST');
  assert.equal(r.status,403);
  assert.equal(salvas.length,0);
});

test('ponta a ponta: sem perfil alvo, Revogar continua encerrando só a própria sessão',async()=>{
  const app=appComRevogacao([]);const adm=app.token('admin');
  const r=await app.request('/api/revogar',adm,{},'POST');
  assert.equal(r.status,200);
  assert.equal(app.context.validarToken(adm),null);
});

test('ponta a ponta: banco não grava a senha nova, nada é revogado',async()=>{
  const app=setup({createRevogacaoPorPerfil:require('../lib/revogacao-perfil').createRevogacaoPorPerfil,
    equipeLex:{ativo:()=>true,senior:()=>false,perfilDesligado:()=>false},salvarSenhaSupabase:async()=>false});
  const sec=app.token('secretaria');
  const r=await app.request('/api/revogar',app.token('admin'),{perfilAlvo:'secretaria'},'POST');
  assert.equal(r.status,502);
  assert.equal(app.context.validarToken(sec),'secretaria');
});
