'use strict';
// Auditoria 01/12/2026 — falha do banco não pode desligar o WhatsApp, apagar OABs ou
// zerar a lista de contas; e todo envio de WhatsApp que não sai diz por quê.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {lerConfigPersistida, carregarComNovaTentativa, criarAvisoComIntervalo} = require('../lib/config-persistida');

const banco = resposta => async () => resposta;

test('leitura distingue "não existe" de "banco falhou"', async () => {
  assert.deepEqual(await lerConfigPersistida(banco({ok: true, status: 200, body: []}), 't', 'whatsapp'), {ok: true, valor: null});
  assert.deepEqual(await lerConfigPersistida(banco({ok: true, status: 200, body: [{valor: {ativo: true}}]}), 't', 'whatsapp'), {ok: true, valor: {ativo: true}});
  assert.deepEqual(await lerConfigPersistida(banco({ok: true, status: 200, body: [{valor: '{"ativo":true}'}]}), 't', 'w'), {ok: true, valor: {ativo: true}});
  assert.equal((await lerConfigPersistida(banco({ok: false, status: 402, body: {message: 'quota'}}), 't', 'w')).ok, false);
  assert.equal((await lerConfigPersistida(banco({ok: false, status: 0, body: null, erro: 'Timeout Supabase'}), 't', 'w')).erro, 'Timeout Supabase');
  assert.equal((await lerConfigPersistida(async () => { throw new Error('rede'); }, 't', 'w')).ok, false);
  assert.equal((await lerConfigPersistida(banco({ok: true, status: 200, body: [{valor: '{quebrado'}]}), 't', 'w')).ok, false);
});

test('carga inicial tenta de novo até o banco voltar, e só então aplica', async () => {
  const respostas = [{ok: false, erro: 'HTTP 402'}, {ok: false, erro: 'HTTP 503'}, {ok: true, valor: {ativo: true}}];
  const esperas = [];
  const logs = [];
  let aplicado = null;
  const r = await carregarComNovaTentativa({
    ler: async () => respostas.shift(),
    aplicar: v => { aplicado = v; },
    agendar: (fn, ms) => { esperas.push(ms); fn(); },
    log: m => logs.push(m),
    esperasMs: [30, 60]
  });
  assert.deepEqual(r, {ok: true, tentativas: 3});
  assert.deepEqual(aplicado, {ativo: true});
  assert.deepEqual(esperas, [30, 60]);
  assert.equal(logs.length, 2);
  assert.match(logs[0], /banco indisponível.*HTTP 402/);
});

test('aviso repetido não inunda o log, mas volta depois do intervalo', () => {
  let t = 0;
  const logs = [];
  const avisar = criarAvisoComIntervalo({intervaloMs: 1000, agora: () => t, log: m => logs.push(m)});
  assert.equal(avisar('a', 'x'), true);
  assert.equal(avisar('a', 'x'), false);
  assert.equal(avisar('b', 'y'), true);
  t = 1500;
  assert.equal(avisar('a', 'x'), true);
  assert.equal(logs.length, 3);
});

test('servidor: leitura com falha não cai no padrão desligado e a carga inicial tenta de novo', () => {
  const bot = fs.readFileSync(path.join(__dirname, '..', 'bot.js'), 'utf8');
  const fn = bot.slice(bot.indexOf('async function _carregarConfigPersistida('), bot.indexOf('async function _carregarConfigPersistida(') + 900);
  assert.match(fn, /lerConfigPersistida\(/);
  assert.match(fn, /throw new Error\('Banco indisponível ao ler a configuração/);
  assert.match(bot, /carregarComNovaTentativa\(\{/);
});

test('servidor: cada "não enviado" do WhatsApp registra o motivo', () => {
  const bot = fs.readFileSync(path.join(__dirname, '..', 'bot.js'), 'utf8');
  const ini = bot.indexOf('async function envWhatsApp(');
  const fn = bot.slice(ini, bot.indexOf('async function envWhatsAppArq(', ini));
  const retornosFalsos = (fn.match(/return false/g) || []).length;
  const comMotivo = (fn.match(/_motivoWhatsApp\('[a-z_]+'/g) || []).length;
  assert.ok(retornosFalsos >= 4);
  assert.equal(comMotivo, retornosFalsos, 'todo "return false" do envio precisa registrar o motivo');
});
