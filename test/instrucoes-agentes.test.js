'use strict';
// As instruções dos agentes não podem voltar a citar arquivo inexistente, perder seção
// nem crescer a ponto de deixarem de ser seguidas (AGENTS.md é carregado em toda sessão).
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const secoes=t=>[...t.matchAll(/^## (\d+A?)\. /gm)].map(m=>m[1]);
const ARQUIVOS=['AGENTS.md','docs/CONTRATO_LEX.md'];

test('resumo e contrato têm as mesmas seções, na mesma ordem',()=>{
  const esperado=['1','1A',...Array.from({length:23},(_,i)=>String(i+2))];
  for(const f of ARQUIVOS)assert.deepEqual(secoes(read(f)),esperado,f);
});

test('AGENTS.md fica abaixo de 200 linhas',()=>{
  assert.ok(read('AGENTS.md').split('\n').length<=200);
});

test('todo arquivo citado nas instruções existe',()=>{
  for(const f of ARQUIVOS){
    const citados=[...read(f).matchAll(/`((?:lib|docs|test|scripts|config|\.claude)\/[\w./-]+\.\w+)`/g)].map(m=>m[1]);
    assert.ok(citados.length>0,f);
    for(const c of citados)assert.ok(fs.existsSync(path.join(root,c)),f+' cita arquivo inexistente: '+c);
  }
});

test('cobrança descrita é a que está no código (Mercado Pago)',()=>{
  assert.match(read('AGENTS.md'),/Mercado Pago/);
  assert.doesNotMatch(read('docs/CONTRATO_LEX.md'),/ASAAS_|webhook-asaas|billing-asaas/);
});
