'use strict';
// Auditoria 01/12/2026 — as três portas (app, WhatsApp, Telegram) são o MESMO LEX:
// o chat do app precisa receber o PJe e a OAB como os canais recebem; e no computador
// Enter envia a mensagem (Shift+Enter quebra a linha).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const bot = fs.readFileSync(path.join(__dirname, '..', 'bot.js'), 'utf8');

test('rota do chat do app (/api/vivo) passa pje e oab ao núcleo, como os canais', () => {
  const rota = bot.indexOf("url.startsWith('/api/vivo')");
  const ini = bot.indexOf('lex_agente_vivo.tratarRota(', rota);
  assert.ok(rota > 0 && ini > rota, 'rota /api/vivo não encontrada');
  // Só o objeto de dependências entregue ao núcleo (não as chamadas de reserva acima dele).
  const bloco = bot.slice(ini, bot.indexOf('helpers: { validarToken', ini));
  assert.match(bloco, /pje:\s*pjeMonitor/);
  assert.match(bloco, /oab:\s*lexOab/);
  const canal = bot.slice(bot.indexOf('const coreDeps={records:recordStore'), bot.indexOf('const coreDeps={records:recordStore') + 300);
  assert.match(canal, /pje:pjeMonitor/);
  assert.match(canal, /oab:lexOab/);
});

test('Enter envia e Shift+Enter quebra linha no chat do app', () => {
  const ui = fs.readFileSync(path.join(__dirname, '..', 'lex2-coordinator-ui.js'), 'utf8');
  const ini = ui.indexOf('function lexChatTecla(');
  assert.ok(ini >= 0, 'tratamento de tecla do chat não encontrado');
  const fonte = ui.slice(ini, ui.indexOf('\n}', ini) + 2);
  const ctx = {enviados: 0, window: {}};
  ctx.window.lexSendChat = () => { ctx.enviados++; };
  vm.createContext(ctx);
  vm.runInContext(fonte + '\nthis.f = lexChatTecla;', ctx);
  let prevenido = false;
  ctx.f({key: 'Enter', shiftKey: false, isComposing: false, preventDefault: () => { prevenido = true; }});
  assert.equal(ctx.enviados, 1);
  assert.equal(prevenido, true);
  ctx.f({key: 'Enter', shiftKey: true, isComposing: false, preventDefault: () => { throw new Error('não deveria'); }});
  ctx.f({key: 'a', shiftKey: false, isComposing: false, preventDefault: () => { throw new Error('não deveria'); }});
  ctx.f({key: 'Enter', shiftKey: false, isComposing: true, preventDefault: () => { throw new Error('acentuação em composição'); }});
  assert.equal(ctx.enviados, 1);
  assert.match(ui, /onkeydown="lexChatTecla\(event\)"/);
});
