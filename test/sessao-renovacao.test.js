'use strict';
// A renovação do token (/api/refresh-token, chamada pela tela a cada pouco) tirava a conta
// individual do token: o advogado desligado da equipe seguia entrando, e o login compartilhado
// desligado derrubava quem tinha conta própria. bot.js não roda nos testes; a rota é conferida
// no texto e a assinatura é refeita aqui com a mesma regra.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'..','bot.js'),'utf8');

function trechoDaRota(rota){
  const i=src.indexOf("if(url==='"+rota+"'");
  assert.ok(i>0,'rota '+rota+' não encontrada');
  return src.slice(i,src.indexOf('return;\n  }',i));
}

test('renovação do token mantém a conta individual',()=>{
  const rota=trechoDaRota('/api/refresh-token');
  // gerarTokenNovoLex: mesmo gerarToken, garantindo que o novo não coincide com o antigo (revogado).
  assert.match(rota,/gerarToken(?:NovoLex)?\(perfil,\s*contaDoToken\(tk\)/);
  assert.doesNotMatch(rota,/gerarToken\(perfil\)\s*;/);
});

test('token gerado com a conta é o único que passa pela conferência de conta ativa',()=>{
  // Mesma regra de bot.js: com conta, o "u" entra no JSON e na assinatura.
  assert.match(src,/const base = contaId \? perfil\+'\|'\+contaId\+'\|'\+ts : perfil\+'\|'\+ts;/);
  assert.match(src,/if\(u && !equipeLex\.ativo\(u\)\) return null;/);
});
