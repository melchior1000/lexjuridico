'use strict';
// Preparo da ida para o Railway (26/12/2026): o código não fica amarrado ao Render, e a cópia
// de teste (LEX_ENSAIO=1) não grava nos dados reais nem disputa o Telegram com o LEX no ar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const hosp = require('../lib/hospedagem');
const ensaio = require('../lib/modo-ensaio');

const raiz = path.join(__dirname, '..');
const bot = fs.readFileSync(path.join(raiz, 'bot.js'), 'utf8');
const html = fs.readFileSync(path.join(raiz, 'index.html'), 'utf8');

test('endereço, commit e produção valem no Render e no Railway', () => {
  assert.equal(hosp.enderecoPublico({ RENDER_EXTERNAL_URL: 'https://lex-juridico.onrender.com/' }), 'https://lex-juridico.onrender.com');
  assert.equal(hosp.enderecoPublico({ RAILWAY_PUBLIC_DOMAIN: 'lex-producao.up.railway.app' }), 'https://lex-producao.up.railway.app');
  assert.equal(hosp.enderecoPublico({ LEX_SERVIDOR_URL: 'https://manual.exemplo', RAILWAY_PUBLIC_DOMAIN: 'x.up.railway.app' }), 'https://manual.exemplo');
  assert.equal(hosp.enderecoPublico({}), '');
  assert.equal(hosp.commitNoAr({ RAILWAY_GIT_COMMIT_SHA: '495a72343eb1' }), '495a723');
  assert.equal(hosp.commitNoAr({ RENDER_GIT_COMMIT: '8dca9d8941' }), '8dca9d8');
  assert.equal(hosp.emProducao({ RAILWAY_ENVIRONMENT: 'production' }), true);
  assert.equal(hosp.emProducao({}), false);
  assert.equal(hosp.nomeHospedagem({ RAILWAY_ENVIRONMENT_NAME: 'production' }), 'railway');
  assert.equal(hosp.nomeHospedagem({ RENDER: 'true' }), 'render');
});

test('ensaio: leitura passa; toda gravação é recusada antes de sair do servidor', async () => {
  const chamadas = [];
  const real = async (...a) => { chamadas.push(a); return { ok: true, status: 200, body: [] }; };
  const req = ensaio.protegerBanco(real, { LEX_ENSAIO: '1' });
  assert.equal((await req('GET', 'processos_cache', null, { id: 'eq.lex_juridico' })).ok, true);
  for (const [m, t, d, q] of [
    ['PATCH', 'processos_cache', { dados: '[]' }, { id: 'eq.lex_juridico' }],
    ['POST', 'config', { chave: 'SENHA_ADMIN', valor: 'x' }, {}],
    ['PATCH', 'config', { valor: 'x' }, { chave: 'eq.AUTH_SECRET_LEX' }],
    ['POST', 'config', { chave: 'LEX_ENSAIO_STATUS', valor: 'x', escritorio_id: 'outro' }, {}],
    ['DELETE', 'config', null, { chave: 'eq.LEX_ENSAIO_STATUS' }],
    ['POST', 'mensagens', { texto: 'x' }, {}],
  ]) {
    const r = await req(m, t, d, q);
    assert.equal(r.ok, false, m + ' ' + t + ' deveria ser recusado'); assert.equal(r.status, 423);
  }
  assert.equal(chamadas.length, 1, 'só a leitura chegou ao banco');
  assert.equal((await req('PATCH', 'config', { valor: '{}' }, { chave: 'eq.LEX_ENSAIO_STATUS' })).ok, true, 'a linha de controle passa');
  assert.equal((await req('POST', 'config', { chave: 'LEX_ENSAIO_STATUS', valor: '{}' }, {})).ok, true);
  assert.equal(ensaio.protegerBanco(real, {}), real, 'fora do ensaio nada muda');
});

test('ensaio: Telegram só com getMe, que não consome mensagens', async () => {
  const urls = [];
  const r = await ensaio.checarTelegram({ token: 'T', requestJson: async u => { urls.push(u); return { ok: true, result: { username: 'lex_bot' } }; } });
  assert.deepEqual(r, { ok: true, robo: 'lex_bot' });
  assert.equal(urls.length, 1); assert.match(urls[0], /\/getMe$/); assert.doesNotMatch(urls[0], /getUpdates|sendMessage/);
  assert.equal((await ensaio.checarTelegram({ token: '', requestJson: async () => { throw new Error('não deveria chamar'); } })).ok, false);
});

test('ensaio no bot.js: sem leitura do Telegram, sem IA, banco protegido', () => {
  assert.match(bot, /const TK = LEX_ENSAIO \? '' : \(process\.env\.TELEGRAM_TOKEN \|\| ''\);/);
  assert.match(bot, /const AK = LEX_ENSAIO \? '' : \(process\.env\.ANTHROPIC_KEY \|\| ''\);/);
  assert.match(bot, /const sbRaw = require\('\.\/lib\/modo-ensaio'\)\.protegerBanco\(createSupabaseRequest\(/);
  assert.ok(bot.indexOf('const LEX_ENSAIO') < bot.indexOf('const TK = '), 'LEX_ENSAIO definido antes do token');
  const rota = bot.slice(bot.indexOf("url==='/api/whatsapp/parear'"), bot.indexOf("url==='/api/whatsapp/parear'") + 900);
  assert.match(rota, /RAILWAY_PUBLIC_DOMAIN/, 'pareamento do WhatsApp sabe o endereço no Railway');
  assert.match(bot, /createKeepAwake\(\{url:require\('\.\/lib\/hospedagem'\)\.enderecoPublico\(\)/);
});

test('telas: o endereço do servidor sai de um arquivo só, e endereços antigos guardados passam a valer o novo', () => {
  assert.ok(html.indexOf('lex-servidor.js') < html.indexOf('lib/workflow.js'), 'lex-servidor.js carrega primeiro');
  assert.match(html, /const SERVIDOR = window\.LEX_API_URL \|\| 'https:\/\/lex-juridico\.onrender\.com';/);
  const fn = html.slice(html.indexOf('function getBotUrl()'), html.indexOf('function setBotUrl('));
  const roda = (guardado, antigos) => {
    const ctx = { BOT_URL_KEY: 'lex_bot_url', window: { LEX_SERVIDORES_ANTIGOS: antigos }, SERVIDOR: 'https://lex.up.railway.app', localStorage: { getItem: () => guardado } };
    vm.runInNewContext(fn + '\nthis.r=getBotUrl();', ctx); return ctx.r;
  };
  assert.equal(roda('https://lex-juridico.onrender.com/', ['https://lex-juridico.onrender.com']), 'https://lex.up.railway.app');
  assert.equal(roda('https://outro.exemplo', ['https://lex-juridico.onrender.com']), 'https://outro.exemplo');
  assert.equal(roda(null, []), '');
  const arq = fs.readFileSync(path.join(raiz, 'lex-servidor.js'), 'utf8');
  const w = {}; vm.runInNewContext(arq, { window: w });
  assert.match(w.LEX_API_URL, /^https:\/\//); assert.ok(Array.isArray(w.LEX_SERVIDORES_ANTIGOS));
});
