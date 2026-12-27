'use strict';
// Sem crédito, as telas de peça, análise e perícia mostravam a recusa do provedor em inglês (27/12/2026).
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {erroClaro,isCreditError}=require('../lib/ai-credit');
test('recusa por crédito chega em português, com 503, e a fila ainda sabe que é crédito',()=>{
  const e=erroClaro(new Error('Your credit balance is too low to access the Anthropic API.'));
  assert.match(e.message,/sem crédito.*não foi feito/);assert.doesNotMatch(e.message,/credit balance/);
  assert.equal(e.status,503);assert.ok(isCreditError(e));
});
test('outro erro passa como veio',()=>{const e=new Error('Resposta vazia da IA');assert.equal(erroClaro(e),e)});
test('todas as portas da IA usam a mesma tradução',()=>{
  const bot=fs.readFileSync(path.join(__dirname,'..','bot.js'),'utf8');
  for(const f of ['async function ia(','async function iaComWebSearch(','async function _iaAnthropic(']){const i=bot.indexOf(f);assert.match(bot.slice(i,bot.indexOf('\n}',i)),/erroClaro\(e\)/,f)}
});
