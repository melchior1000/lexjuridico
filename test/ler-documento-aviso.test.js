'use strict';
// A tela chama /api/ler-documento, que o servidor não tem: o anexo ficava sem texto e
// ninguém era avisado. Agora a falha aparece para quem anexou.
const test=require('node:test');
const assert=require('node:assert');
const fs=require('node:fs');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
test('falha ao ler PDF/DOC avisa quem anexou',()=>{
  const i=html.indexOf("'/api/ler-documento'");
  assert.ok(i>0);
  const trecho=html.slice(i,i+1200);
  assert.match(trecho,/Não consegui ler o texto de/);
});
