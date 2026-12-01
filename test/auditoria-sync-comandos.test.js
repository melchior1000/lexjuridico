'use strict';
// Auditoria 01/12/2026 — depois de executar comandos vindos do Telegram, o app não pode
// declarar a versão do servidor sem ter baixado os dados: o próximo salvamento passaria
// pela trava de versão e gravaria a cópia velha por cima (prazo/andamento perdidos).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const inicio = html.indexOf('async function processarComandosTelegram()');
const fim = html.indexOf('// Versão "sem sync"', inicio);
const fonte = html.slice(inicio, fim);

function rodar() {
  const chamadas = {setVersaoLocal: [], verificar: 0, executados: []};
  const store = new Map();
  const ctx = {
    SERVIDOR: 'https://srv',
    console,
    JSON,
    localStorage: {getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v))},
    fetchComTimeout: async url => {
      if (url.endsWith('/api/comandos')) return {ok: true, json: async () => ({comandos: [{id: 'c1', acao: 'atualizar_prazo'}]})};
      if (url.endsWith('/api/processos')) return {ok: true, json: async () => ({versao: 99, processos: [{id: 1}]})};
      return {ok: false};
    },
    executarComandoTelegramSemSync: async cmd => { chamadas.executados.push(cmd.id); },
    setVersaoLocal: v => chamadas.setVersaoLocal.push(v),
    verificarESincronizar: async () => { chamadas.verificar++; return true; }
  };
  vm.createContext(ctx);
  vm.runInContext(fonte + '\nthis.__f = processarComandosTelegram;', ctx);
  return {ctx, chamadas};
}

test('trecho da função foi localizado no index.html', () => {
  assert.ok(inicio > 0 && fim > inicio, 'processarComandosTelegram não encontrada');
});

test('após executar comandos, baixa os dados pelo caminho de sincronização (não só a versão)', async () => {
  const {ctx, chamadas} = rodar();
  await ctx.__f();
  assert.deepEqual(chamadas.executados, ['c1']);
  assert.deepEqual(chamadas.setVersaoLocal, [], 'não pode marcar a versão do servidor sem gravar os processos');
  assert.equal(chamadas.verificar, 1, 'deve sincronizar pelo caminho que baixa os processos');
});
