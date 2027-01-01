'use strict';
// Conserto de 26/12/2026: troca de versão no Render e segredo das sessões.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { mesclarProcessos } = require('../lib/process-merge');
const { carregarSegredoSessao, CHAVE_SEGREDO_SESSAO } = require('../lib/segredo-sessao');
const { ProcessStore } = require('../lib/process-store');

const source = fs.readFileSync(path.join(__dirname, '..', 'bot.js'), 'utf8');
const ok = body => ({ ok: true, status: 200, body });

// Banco falso com a mesma trava de versão do PostgREST (PATCH só com versao igual).
function bancoFalso(inicial) {
  const db = { row: { id: 'lex_juridico', dados: JSON.stringify(inicial), total: inicial.length, versao: 1000, ultimo_aparelho: 'x' }, gravacoes: 0 };
  db.request = async (method, table, data, query) => {
    assert.equal(table, 'processos_cache');
    if (method === 'GET') return ok([{ ...db.row }]);
    if (method === 'PATCH') {
      if (query.versao !== 'eq.' + db.row.versao) return ok([]);
      db.row = { ...db.row, ...data }; db.gravacoes++; return ok([{ ...db.row }]);
    }
    throw new Error('método inesperado ' + method);
  };
  db.lista = () => JSON.parse(db.row.dados);
  return db;
}

// Uma "cópia do servidor": o trecho real de _persistirProcessosCache do bot.js sobre a memória.
function servidor(db) {
  const ini = source.indexOf('async function _persistirProcessosCache()');
  const fim = source.indexOf('async function adapterTelegram', ini);
  const ctx = vm.createContext({ console: { warn() {}, log() {}, error() {} }, structuredClone, JSON, require: m => require(m.replace('./lib/', '../lib/')),
    processos: [], processosVersao: 0, processosBaseJson: '[]', processosUltimoAparelho: 'lex' });
  ctx.processStore = new ProcessStore(db.request, { onCommit: (rows, version) => {
    ctx.processos.splice(0, ctx.processos.length, ...rows); ctx.processosVersao = version; ctx.processosBaseJson = JSON.stringify(rows);
  } });
  vm.runInContext(source.slice(ini, fim) + '\nthis._persistir=_persistirProcessosCache;', ctx);
  ctx.carregar = async () => { const s = await ctx.processStore.read(); ctx.processos.splice(0, ctx.processos.length, ...s.processes); ctx.processosVersao = s.version; ctx.processosBaseJson = JSON.stringify(s.processes); };
  return ctx;
}

const P = (id, extra = {}) => ({ id, nome: 'Processo ' + id, andamentos: [], ...extra });

test('troca de versão: a cópia que sai sem mudança não regrava, e a nova continua podendo gravar', async () => {
  const db = bancoFalso([P(1), P(2)]);
  const nova = servidor(db), velha = servidor(db);
  await nova.carregar(); await velha.carregar();          // a nova sobe antes de a velha desligar
  const r = await velha._persistir();                      // desligamento da velha
  assert.equal(r.semMudanca, true); assert.equal(db.gravacoes, 0, 'não bumpa a versão à toa');
  nova.processos[0].andamentos.unshift({ data: '26/12/2026', txt: 'andamento pelo Telegram' });
  await nova._persistir();
  assert.equal(db.lista()[0].andamentos[0].txt, 'andamento pelo Telegram');
});

test('banco mais novo: a mudança feita só na memória é juntada, não recusada nem perdida', async () => {
  const db = bancoFalso([P(1), P(2)]);
  const a = servidor(db), celular = servidor(db);
  await a.carregar(); await celular.carregar();
  celular.processos[1].prazo = '10/01/2027'; await celular._persistir();   // outro aparelho grava antes
  a.processos[0].andamentos.unshift({ data: '26/12/2026', txt: 'cumprido' });  // memória de "a" ficou velha
  const r = await a._persistir();
  assert.equal(r.mesclado, true);
  const lista = db.lista();
  assert.equal(lista[0].andamentos[0].txt, 'cumprido', 'a mudança de a entrou');
  assert.equal(lista[1].prazo, '10/01/2027', 'a mudança do outro aparelho ficou');
  assert.equal(a.processosVersao, db.row.versao, 'a memória voltou a bater com o banco');
  a.processos[1].nome = 'Renomeado'; await a._persistir();               // e a próxima gravação passa direto
  assert.equal(db.lista()[1].nome, 'Renomeado');
});

test('juntar: processo novo, apagado e conflito', () => {
  const base = [P(1), P(2), P(3)];
  const nossos = [P(1, { prazo: 'nosso' }), P(3), P(4)];              // mudou 1, apagou 2, criou 4
  const deles = [P(1, { prazo: 'deles' }), P(2), P(3, { nome: 'x' }), P(5)];
  const m = mesclarProcessos(base, nossos, deles);
  const porId = Object.fromEntries(m.processos.map(p => [p.id, p]));
  assert.equal(porId[1].prazo, 'nosso'); assert.equal(m.conflitos, 1);
  assert.equal(porId[2], undefined, 'apagado por nós e intacto no banco: sai');
  assert.equal(porId[3].nome, 'x', 'só eles mudaram: fica a deles');
  assert.ok(porId[4] && porId[5], 'novos dos dois lados entram');
  const m2 = mesclarProcessos([P(9)], [], [P(9, { nome: 'editado' })]);
  assert.equal(m2.processos.length, 1, 'apagado por nós mas editado no banco: não some');
});

function configFalsa() {
  const rows = new Map(); const reqs = [];
  const request = async (method, table, data, query) => {
    reqs.push(method); assert.equal(table, 'config');
    const chave = method === 'POST' ? data.chave : String(query.chave).replace(/^eq\./, '');
    if (method === 'GET') return ok(rows.has(chave) ? [{ valor: rows.get(chave) }] : []);
    if (method === 'POST') { if (rows.has(chave)) return { ok: false, status: 409, body: {} }; rows.set(chave, data.valor); return { ok: true, status: 201, body: '' }; }
    throw new Error('método inesperado');
  };
  return { rows, reqs, request };
}

test('segredo das sessões: cria uma vez, depois só lê, e duas cópias acabam com o mesmo', async () => {
  const c = configFalsa();
  const r1 = await carregarSegredoSessao({ request: c.request });
  assert.equal(r1.origem, 'criado'); assert.match(r1.segredo, /^[0-9a-f]{64}$/);
  const r2 = await carregarSegredoSessao({ request: c.request, gerar: () => 'f'.repeat(64) });
  assert.equal(r2.origem, 'banco'); assert.equal(r2.segredo, r1.segredo, 'reinício usa o mesmo segredo');
  assert.equal(c.rows.get(CHAVE_SEGREDO_SESSAO), r1.segredo);
});

test('segredo das sessões: valor estranho no banco não é sobrescrito', async () => {
  const c = configFalsa(); c.rows.set(CHAVE_SEGREDO_SESSAO, 'curto');
  await assert.rejects(carregarSegredoSessao({ request: c.request }), /formato/);
  assert.equal(c.rows.get(CHAVE_SEGREDO_SESSAO), 'curto'); assert.ok(!c.reqs.includes('POST'));
});

test('boot lê o segredo do banco antes de tudo, sem escrever o segredo no registro', () => {
  const ini = source.indexOf('async function bootInicio()');
  const trecho = source.slice(ini, source.indexOf('await telegramPoller.start();', ini));
  assert.match(trecho, /carregarSegredoSessao\(\{request:sbReq\}\)/);
  assert.match(trecho, /AUTH_SECRET=r\.segredo/);
  assert.doesNotMatch(trecho, /console\.\w+\([^)]*r\.segredo/);
  assert.match(source, /^let AUTH_SECRET = /m, 'precisa ser trocável no boot');
});

test('o aviso vermelho só aparece em produção quando nem o banco serviu', () => {
  const ini = source.indexOf('let AUTH_SECRET = ');
  const trecho = source.slice(ini, source.indexOf('const AUTH_IDLE_MS', ini)) + '\nthis.aviso=_avisarSegredoTemporarioLex;';
  const run = (env, motivo) => { const erros = []; const ctx = { process: { env }, setInterval: () => ({}), CRYPTO: crypto, console: { error: m => erros.push(m) } }; vm.runInNewContext(trecho, ctx); ctx.aviso(motivo); return erros; };
  const e = run({ RENDER: 'true' }, 'banco fora');
  assert.equal(e.length, 1); assert.match(e[0], /\x1b\[31m/); assert.match(e[0], /lex\.env\.example/);
  assert.equal(run({ RENDER: 'true', AUTH_SECRET: 'x'.repeat(64) }).length, 0);
  assert.equal(run({}).length, 0);
});
