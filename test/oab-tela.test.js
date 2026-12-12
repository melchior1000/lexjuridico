'use strict';
// Cadastro da OAB pela tela (Configurações › PJE / OAB / DATAJUD).
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const bot=fs.readFileSync(path.join(__dirname,'..','bot.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const rota=(()=>{const i=bot.indexOf("if(url==='/api/pje/configurar'");return bot.slice(i,bot.indexOf('return;\n  }',bot.indexOf('_configRuntime.pje=nextPje',i)))})();

test('trocar a OAB na tela troca a OAB lida no Diário (a lista oabs vinha da OAB antiga)',()=>{
  assert.match(rota,/oabs: oab \? \[oab\] : \[\]/);
});
test('OAB nova dispara a primeira leitura dos últimos 30 dias',()=>{
  assert.match(rota,/syncDjen\(\{processStore,sbReq,oabs:\[\{oab:num,uf\}\][^)]*initialLookbackDays:30/);
});
test('só perfil com configuração altera a OAB',()=>{
  assert.match(rota,/if\(!PERMS\[pfP\]\?\.podeConfig\)/);
  assert.ok(rota.indexOf('podeConfig')<rota.indexOf('lerBody'),'confere antes de ler o pedido');
});
test('OAB com 3 a 7 dígitos é aceita na tela e no servidor',()=>{
  assert.match(bot,/return \/\^\[0-9\]\{3,7\}\\\/\[A-Z\]\{2\}\$\/\.test/);
  assert.match(html,/!\/\^\[0-9\]\{3,7\}\\\/\[A-Z\]\{2\}\$\/\.test\(oab\)/);
});
test('tribunais de MG e DF aparecem na tela da OAB',()=>{
  const f=html.slice(html.indexOf('function pjeTribunaisTela'),html.indexOf('function pjeTribunaisTela')+200);
  for(const t of ['TJMG','TJDFT','TRF-1','TRF-6'])assert.ok(f.includes("'"+t+"'"),t);
  assert.match(html,/\$\{pjeTribunaisTela\(\)\.map\(/);
});
