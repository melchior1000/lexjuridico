'use strict';
// /setpix e /configsecretaria só dizem ✅ depois que o banco confirma a gravação.
// Conselho 18/12/2026: a gravação ia sem on_conflict, o erro era engolido (catch vazio) e o
// titular via ✅ mesmo sem nada salvo — a chave sumia no próximo reinício.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'..','bot.js'),'utf8');

test('nenhuma gravação de config com erro engolido',()=>{
  assert.doesNotMatch(src,/try \{ await sbReq\('POST', 'config'[^\n]*catch\(e\) \{\}/);
});

test('salvarConfigChave usa upsert por chave e exige confirmação do banco',()=>{
  const i=src.indexOf('async function salvarConfigChave(');
  assert.ok(i>0);
  const corpo=src.slice(i,i+400);
  assert.match(corpo,/sbUpsert\('config', \{chave, valor\}, 'chave'\)/);
  assert.match(corpo,/r\.ok !== true\) throw/);
});

for(const [cmd,chave,ok] of [['/setpix','pix_chave','✅ Chave PIX configurada'],['/configsecretaria','secretaria_telegram_chat_id','✅ Secretária configurada']]){
  test(cmd+': o ✅ só vem depois da gravação confirmada; falha avisa e não muda nada',()=>{
    const grava=src.indexOf("salvarConfigChave('"+chave+"'");
    assert.ok(grava>0,'usa a gravação conferida');
    const sucesso=src.indexOf(ok,grava);
    assert.ok(sucesso>grava,'✅ depois da gravação');
    const trecho=src.slice(grava,sucesso);
    assert.match(trecho,/catch\(e\) \{[^\n]*Não gravei[^\n]*return; \}/);
  });
}
