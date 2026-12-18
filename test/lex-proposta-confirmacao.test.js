'use strict';
// Mudança no processo pedida ao LEX vivo: o LEX PREPARA, mostra o antes → depois e só grava
// com a confirmação do titular ("pode" no WhatsApp/Telegram, botão Confirmar no app).
// Conselho 18/12/2026: antes a proposta ficava sem prévia e sem caminho de gravação nos canais,
// e o prompt mandava "NUNCA peça confirmação" — o LEX dizia que tinha gravado sem gravar.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const core=require('../lex_agente_vivo_core');
const vivo=require('../lex_agente_vivo');

const ROOT=path.join(__dirname,'..');
const ler=f=>fs.readFileSync(path.join(ROOT,f),'utf8');

function depsFalsos({falhaBanco=false}={}){
  const processos=[{id:7,nome:'Maria x Banco',status:'MONITORAR',setor:'judicial',andamentos:[]}];
  const gravacoes=[];
  const sbReq=async(method,table,data,query)=>{
    gravacoes.push({method,table,data,query});
    if(falhaBanco) return {ok:false,status:503,body:{error:'banco fora'}};
    return {ok:true,status:200,body:[{id:7,...data}]};
  };
  return {processos,sbReq,gravacoes,onProcessPersisted:()=>{}};
}

test('a prévia mostra o antes → depois e pede o "pode", sem gravar nada',()=>{
  const previa=core.previaPropostaTexto({status:'ATIVO',andamento:'Audiência marcada',proxima_acao:'Preparar quesitos'},{nome:'Maria x Banco',status:'MONITORAR'});
  assert.match(previa,/ainda não gravei/);
  assert.match(previa,/Status: MONITORAR → ATIVO/);
  assert.match(previa,/Andamento: Audiência marcada/);
  assert.match(previa,/Próxima ação: Preparar quesitos/);
  assert.match(previa,/Responda "pode"/);
  assert.equal(core.previaPropostaTexto({},{status:'ATIVO'}),'','proposta vazia não gera prévia nem espera confirmação');
  assert.equal(typeof vivo.previaPropostaTexto,'function','o módulo que o bot usa reexporta a função');
  assert.equal(typeof vivo.aplicarPropostaDireta,'function');
});

test('depois do "pode", a gravação passa pelo mesmo caminho da rota e só confirma com o banco',async()=>{
  const deps=depsFalsos();
  const r=await core.aplicarPropostaDireta(deps,7,{status:'ATIVO',andamento:'Audiência marcada'});
  assert.equal(r.status,200);
  assert.equal(deps.gravacoes.length,1);
  assert.equal(deps.gravacoes[0].table,'processos');
  assert.equal(deps.gravacoes[0].data.status,'ATIVO');
  assert.equal(deps.processos[0].status,'ATIVO');
  assert.equal(deps.processos[0].andamentos.at(-1).texto,'Audiência marcada');
});

test('banco fora: não diz que gravou e não muda a cópia em memória',async()=>{
  const deps=depsFalsos({falhaBanco:true});
  const r=await core.aplicarPropostaDireta(deps,7,{status:'ATIVO'});
  assert.notEqual(r.status,200);
  assert.equal(deps.processos[0].status,'MONITORAR');
  const r2=await core.aplicarPropostaDireta(depsFalsos(),999,{status:'ATIVO'});
  assert.equal(r2.status,404,'processo inexistente não grava');
});

test('o prompt não manda mais dispensar a confirmação nem dizer que gravou',()=>{
  const src=ler('lex_agente_vivo_core.js');
  assert.doesNotMatch(src,/NUNCA peça confirmação/);
  assert.doesNotMatch(src,/ATUALIZA o processo automaticamente/);
  assert.match(src,/Nunca diga que já gravou/);
});

test('canais: a proposta fica pendente com a prévia e o "pode" do titular grava',()=>{
  const src=ler('bot.js');
  assert.match(src,/mem\.lexPropostaPendente=\{processo_id:casoId,proposta:out\.proposta,em:Date\.now\(\)\}/);
  assert.match(src,/previaPropostaTexto\(out\.proposta/);
  assert.match(src,/aplicarPropostaDireta\(vivoDepsAp,propPend\.processo_id,propPend\.proposta\)/);
  // qualquer mensagem apaga a pendência antes de decidir, para um "pode" futuro não gravar coisa velha
  const i=src.indexOf('const propPend=mem.lexPropostaPendente');
  assert.ok(i>0);
  assert.ok(src.indexOf('delete mem.lexPropostaPendente',i)-i<120);
  assert.match(src.slice(i,i+1500),/15\*60\*1000/);
});
