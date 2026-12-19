'use strict';
// Auditoria 01/12/2026 — tarefa não pode ficar parada sem ninguém saber:
// (a) tarefa na fila esquecida (servidor reiniciou antes de rodar) é retomada;
// (b) a recuperação roda sozinha, não só quando alguém abre a tela de Trabalho;
// (c) erro antes da execução marca a tarefa como falhou e avisa o titular.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {TaskEngine} = require('../lib/task-engine');
const {runTaskThroughOffice, recoverAndRunTasks} = require('../lib/office-routes');

function records(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    async read(k) { return map.has(k) ? {value: structuredClone(map.get(k))} : null; },
    async list(prefix) { return [...map.entries()].filter(([k]) => k.startsWith(prefix)).map(([, v]) => structuredClone(v)); },
    async change(k, fn) { const old = map.has(k) ? structuredClone(map.get(k)) : null; const next = await fn(old); if (next !== undefined) map.set(k, structuredClone(next)); return structuredClone(map.get(k)); },
    get: k => map.get(k)
  };
}
const agora = Date.parse('2026-12-01T12:00:00.000Z');
const tarefa = (id, extra) => ({id, tipo: 'analise', instrucao: 'Analise', processo_id: null, tentativas: 0, ...extra});

test('tarefa na fila há mais de 5 minutos é devolvida para execução; a recém-criada não', async () => {
  const velha = 'a'.repeat(32), nova = 'b'.repeat(32);
  const rec = records({
    ['lex_task:' + velha]: tarefa(velha, {status: 'na_fila', criada_em: '2026-12-01T11:40:00.000Z'}),
    ['lex_task:' + nova]: tarefa(nova, {status: 'na_fila', criada_em: '2026-12-01T11:59:30.000Z'})
  });
  const engine = new TaskEngine({store: rec, processes: async () => [], now: () => agora});
  const recuperadas = await engine.recoverStale();
  assert.deepEqual(recuperadas.map(t => t.id), [velha]);
});

test('a data mais recente vale: tarefa retomada há pouco não é pega de novo', async () => {
  const id = 'c'.repeat(32);
  const rec = records({['lex_task:' + id]: tarefa(id, {status: 'na_fila', criada_em: '2026-12-01T08:00:00.000Z', retomada_em: '2026-12-01T11:58:00.000Z'})});
  const engine = new TaskEngine({store: rec, processes: async () => [], now: () => agora});
  assert.equal((await engine.recoverStale()).length, 0);
});

test('erro antes de executar marca "falhou" com o motivo e avisa o titular', async () => {
  const id = 'd'.repeat(32);
  const rec = records({['lex_task:' + id]: tarefa(id, {status: 'na_fila', processo_id: 7, criada_em: '2026-12-01T11:00:00.000Z'})});
  const engine = new TaskEngine({store: rec, processes: async () => [], now: () => agora});
  const avisos = [];
  const deps = {
    engine,
    processStore: {read: async () => ({processes: []}), mutate: async () => { throw Object.assign(new Error('Processo foi movido por outra pessoa.'), {status: 409}); }},
    onTaskResult: async msg => avisos.push(msg),
    log: () => {}
  };
  const r = await runTaskThroughOffice(deps, rec.get('lex_task:' + id), 'admin');
  assert.equal(r.status, 'falhou');
  assert.equal(rec.get('lex_task:' + id).status, 'falhou');
  assert.match(rec.get('lex_task:' + id).pendencia, /movido/);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /falhou/);
});

test('recuperação automática: uma rodada por vez e executa o que recuperou', async () => {
  const id = 'e'.repeat(32);
  const rec = records({['lex_task:' + id]: tarefa(id, {status: 'na_fila', criada_em: '2026-12-01T11:00:00.000Z'})});
  const rodadas = [];
  const engine = {recoverStale: async () => { rodadas.push('r'); await new Promise(r => setTimeout(r, 20)); return [rec.get('lex_task:' + id)]; }, run: async () => ({id, status: 'aguardando_revisao'})};
  const deps = {engine, processStore: {read: async () => ({processes: []})}, log: () => {}};
  const [a, b] = await Promise.all([recoverAndRunTasks(deps), recoverAndRunTasks(deps)]);
  assert.equal(rodadas.length, 1, 'duas rodadas simultâneas não podem rodar juntas');
  assert.equal(a.executadas + b.executadas, 1);
});

test('o servidor agenda a recuperação na subida e por intervalo', () => {
  const bot = fs.readFileSync(path.join(__dirname, '..', 'bot.js'), 'utf8');
  assert.match(bot, /recoverAndRunTasks\(/);
  assert.match(bot, /setInterval\(\s*\(\)\s*=>\s*_recuperarTarefas\(\)/);
});
