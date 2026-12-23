'use strict';
// Lote "dinheiro e telas" (revisão de 23/12/2026): cobrança, cálculos, prazos e telas.
// Cada teste descreve o comportamento CORRETO e falha no código anterior à correção.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const espree = require('espree');

const RAIZ = path.join(__dirname, '..');
const ler = f => fs.readFileSync(path.join(RAIZ, f), 'utf8');
const BOT = ler('bot.js');
const BOT_AST = espree.parse(BOT, {ecmaVersion: 'latest', range: true, sourceType: 'script'});
// Declaração de nível superior de bot.js pelo nome (função ou const).
function doBot(nome) {
  for (const n of BOT_AST.body) {
    if (n.type === 'FunctionDeclaration' && n.id?.name === nome) return BOT.slice(...n.range);
    if (n.type === 'VariableDeclaration' && n.declarations.some(d => d.id.name === nome)) return BOT.slice(...n.range);
  }
  throw new Error('não achei ' + nome + ' em bot.js');
}
// Trecho de um arquivo entre dois marcadores (o primeiro incluído, o segundo não).
function entre(fonte, inicio, fim) {
  const a = fonte.indexOf(inicio);
  assert.ok(a >= 0, 'marcador ausente: ' + inicio);
  const b = fonte.indexOf(fim, a + inicio.length);
  assert.ok(b > a, 'marcador ausente: ' + fim);
  return fonte.slice(a, b);
}
// Roda um trecho de comando de bot.js dentro de uma função assíncrona com as variáveis dadas.
async function rodar(corpo, vars) {
  const ctx = vm.createContext({console: {log() {}, warn() {}, error() {}}, ...vars});
  return vm.runInContext('(async()=>{' + corpo + '\n})()', ctx);
}
function contexto(vars, ...nomes) {
  const ctx = vm.createContext({console: {log() {}, warn() {}, error() {}}, ...vars});
  vm.runInContext(nomes.map(doBot).join('\n'), ctx);
  return ctx;
}
const {centavos} = require('../lib/honorarios');
function talvezDoBot(nome) { try { return doBot(nome); } catch { return ''; } }

// ── 1. /cobrar ───────────────────────────────────────────────────────────────
async function cobrar(valorTexto) {
  const msgs = [], cobrados = [];
  const corpo = entre(BOT, '// ── /cobrar <nome>', "if(low==='/prazos')");
  const vars = {
    txt: '/cobrar Maria Silva | 61988887777 | ' + valorTexto + ' | Honorários', chatId: '1', ctx: {},
    isAdmin: () => true, env: async m => { msgs.push(m); },
    _lexCobrarClienteWhatsApp: async (nome, jid, valor) => { cobrados.push(valor); return {ok: true}; },
    centavosBR: centavos
  };
  const ctx = vm.createContext({console, ...vars});
  vm.runInContext(doBot('_lerValorReais'), ctx);
  await vm.runInContext('(async()=>{' + corpo + '\n})()', ctx);
  return {msgs, cobrados};
}
test('1. /cobrar lê "1.500,00" como R$ 1.500,00 e recusa valor que não entende', async () => {
  for (const [texto, esperado] of [['1.500,00', 1500], ['1500', 1500], ['150.00', 150], ['2.350,75', 2350.75], ['R$ 1.500', 1500]]) {
    const r = await cobrar(texto);
    assert.deepEqual(r.cobrados, [esperado], texto + ' virou ' + r.cobrados);
  }
  for (const texto of ['1,500.00', 'mil reais', '-50', '0']) {
    const r = await cobrar(texto);
    assert.deepEqual(r.cobrados, [], texto + ' não pode virar cobrança');
    assert.match(r.msgs.join('\n'), /não entendi o valor|Dados inválidos/i);
  }
});
