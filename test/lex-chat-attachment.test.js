'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

const ui=fs.readFileSync('office-attachment-ui.js','utf8');
const loader=fs.readFileSync('office-ui.js','utf8');

test('chat central: documento só é gravado num processo escolhido pela pessoa',()=>{
  assert.match(ui,/lex-chat-process/);
  // Sem processo escolhido, o LEX pergunta de qual é (25/12/2026: antes só recusava o arquivo).
  assert.match(ui,/De qual processo é/);
  assert.match(ui,/precisa_processo/);
  assert.match(ui,/\/api\/entrada-processual/);
  assert.match(ui,/processo_id/);
  assert.match(ui,/origem:'lex_chat'/);
});

test('anexo não promete análise: reporta estado confirmado pelo intake',()=>{
  assert.match(ui,/mas não li o conteúdo/,'arquivo sem leitura é dito como não lido');
  for(const status of ['novo_andamento','provavel_duplicado','provavel_antigo']) assert.match(ui,new RegExp(status));
  assert.match(ui,/25\*1024\*1024/);
});

test('casca comercial carrega o adaptador de anexos',()=>{
  assert.match(loader,/office-attachment-ui\.js/);
});
