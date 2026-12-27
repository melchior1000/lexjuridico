'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ui=fs.readFileSync('office-ui-v2.js','utf8');
const syntax=fs.readFileSync('scripts/check-syntax.js','utf8');

test('setores: a tela usa a contagem do servidor e nenhum botão recarrega a própria tela',()=>{
  const tela=fs.readFileSync('office-setores-ui.js','utf8');
  assert.match(tela,/lexApi\('\/api\/escritorio\/setores'\)/);assert.match(tela,/onclick="lexSetor\(/);
  assert.doesNotMatch(ui,/officeGrid|lexEscritorio/);assert.match(fs.readFileSync('office-ui.js','utf8'),/office-setores-ui\.js/);
  assert.doesNotMatch(fs.readFileSync('office-ui-v2.css','utf8'),/lex2-tools-details/,'nada de caixa cortada');
});

test('check de sintaxe descobre JavaScript recursivamente em vez de lista fixa',()=>{
  assert.match(syntax,/function walk\(dir='\.'\)/);
  assert.match(syntax,/const jsFiles=walk\(\)\.sort\(\)/);
  assert.doesNotMatch(syntax,/for\(const name of \['bot\.js'/);
});
