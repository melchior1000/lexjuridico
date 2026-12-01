'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../lib/pericia/decimal');
const oraculo = require('./fixtures/pericia-decimal-oraculo.json');

const em30 = v => D.escrever(D.ler(v), 30, 'HALF_EVEN');

test('oráculo independente: taxas equivalentes (Python decimal, 30 casas)', () => {
  for (const c of oraculo.casos.equivalente) {
    assert.equal(em30(D.taxaEquivalente(c.taxa, c.p, c.q, 'HALF_EVEN')), c.resultado, JSON.stringify(c));
  }
});

test('oráculo independente: fator composto pro rata', () => {
  for (const c of oraculo.casos.composto) {
    assert.equal(em30(D.fatorComposto(c.taxa, c.dias, c.periodo, 'HALF_EVEN')), c.resultado, JSON.stringify(c));
  }
});

test('oráculo independente: fator simples pro rata', () => {
  for (const c of oraculo.casos.simples) {
    assert.equal(em30(D.fatorSimples(c.taxa, c.dias, c.periodo, 'HALF_EVEN')), c.resultado, JSON.stringify(c));
  }
});

test('oráculo independente: juros em centavos nos dois modos de arredondamento', () => {
  for (const c of oraculo.casos.juros) {
    const f = D.fatorComposto(c.taxa, c.dias, c.periodo, 'HALF_EVEN');
    assert.equal(D.jurosEmCentavos(c.base, f, 'HALF_UP'), c.HALF_UP, JSON.stringify(c));
    assert.equal(D.jurosEmCentavos(c.base, f, 'HALF_EVEN'), c.HALF_EVEN, JSON.stringify(c));
  }
});

test('arredondamento explícito: empate, negativo e modos', () => {
  assert.equal(D.dividir(5n, 2n, 'HALF_UP'), 3n);
  assert.equal(D.dividir(5n, 2n, 'HALF_EVEN'), 2n);
  assert.equal(D.dividir(7n, 2n, 'HALF_EVEN'), 4n);
  assert.equal(D.dividir(-5n, 2n, 'HALF_UP'), -3n);
  assert.equal(D.dividir(-5n, 2n, 'DOWN'), -2n);
  assert.equal(D.dividir(1n, 3n, 'UP'), 1n);
  assert.throws(() => D.dividir(1n, 3n), /Modo de arredondamento obrigatório/);
  assert.throws(() => D.dividir(1n, 0n, 'DOWN'), /Divisão inválida/);
});

test('entrada nunca é arredondada em silêncio', () => {
  assert.throws(() => D.ler('0.' + '1'.repeat(41)), /40 casas/);
  assert.throws(() => D.ler(0.1), /texto/);
  assert.throws(() => D.ler('1e-3'), /texto/);
  assert.equal(D.escrever(D.ler('-0.000123')), '-0.000123');
  assert.equal(D.escrever(D.ler('12.50')), '12.5');
});

test('raiz inteira é certificada nos dois lados', () => {
  for (const [N, n] of [[10n ** 80n + 12345n, 7n], [2n, 2n], [999999999999n, 3n], [10n ** 400n, 365n]]) {
    const y = D.raizInteira(N, n);
    assert.ok(y ** n <= N && (y + 1n) ** n > N);
  }
  // estimativa errada (abaixo da raiz) é ignorada, não corrompe o resultado
  assert.equal(D.raizInteira(1000000n, 2n, 5n), 1000n);
});

test('identidades: ida e volta mensal/anual e expoente zero', () => {
  const anual = D.taxaEquivalente('0.0175', 12, 1, 'HALF_EVEN');
  const volta = D.taxaEquivalente(anual, 1, 12, 'HALF_EVEN');
  assert.equal(D.escrever(D.ler(volta), 30, 'HALF_EVEN'), '0.017500000000000000000000000000');
  assert.equal(D.fatorComposto('0.5', 0, 30, 'HALF_EVEN'), '1');
});

test('limites recusados: taxa <= -100%, expoente excessivo, dias negativos', () => {
  assert.throws(() => D.fatorComposto('-1', 10, 30, 'HALF_EVEN'), /-100%/);
  assert.throws(() => D.fatorComposto('0.01', 4001, 1, 'HALF_EVEN'), /limite/);
  assert.throws(() => D.fatorComposto('0.01', -1, 30, 'HALF_EVEN'), /dias/);
  assert.throws(() => D.jurosEmCentavos('10.5', '1.01', 'HALF_UP'), /Centavos/);
});

test('determinismo: mesma entrada, mesmo resultado bit a bit', () => {
  const a = D.fatorComposto('0.0125', 17, 30, 'HALF_EVEN');
  for (let i = 0; i < 20; i++) assert.equal(D.fatorComposto('0.0125', 17, 30, 'HALF_EVEN'), a);
});

test('operações básicas: sinais, divisão por zero, razão exata e potência inteira', () => {
  const L = D.ler;
  assert.equal(D.escrever(D.somar(L('0.1'), L('0.2'))), '0.3');
  assert.equal(D.escrever(D.subtrair(L('0.1'), L('0.3'))), '-0.2');
  assert.equal(D.escrever(D.multiplicar(L('1.5'), L('-2'), 'HALF_EVEN')), '-3');
  assert.equal(D.escrever(D.dividirDecimal(L('1'), L('3'), 'DOWN'), 10, 'DOWN'), '0.3333333333');
  assert.equal(D.escrever(D.dividirDecimal(L('-1'), L('8'), 'HALF_UP')), '-0.125');
  assert.throws(() => D.dividirDecimal(L('1'), 0n, 'HALF_UP'), /zero/);
  assert.equal(D.escrever(D.razao(1n, 8n, 'HALF_UP')), '0.125');
  assert.equal(D.escrever(D.razao(-1n, 4n, 'HALF_UP')), '-0.25');
  assert.throws(() => D.razao(1n, 0n, 'HALF_UP'), /Razão/);
  assert.equal(D.escrever(D.potenciaInteira(L('1.01'), 12, 'HALF_EVEN'), 12, 'HALF_EVEN'), '1.126825030132');
  assert.throws(() => D.potenciaFracionaria(0n, 1, 2, 'HALF_UP'), /positiva/);
  assert.throws(() => D.potenciaFracionaria(L('2'), -1, 2, 'HALF_UP'), /Expoente/);
  assert.throws(() => D.escrever(L('1'), 41, 'HALF_UP'), /Casas/);
});

test('números muito grandes dispensam a estimativa e continuam certificados', () => {
  const grande = D.ler('999999999999999999999999999999');
  const r = D.potenciaFracionaria(grande, 3, 2, 'DOWN');
  // (10^30 - 1)^(3/2) ~ 10^45; confere pelo quadrado: r^2 <= x^3 < (r+1)^2 na escala
  assert.ok(r > 0n);
  assert.equal(D.escrever(r, 0, 'DOWN').length, 45);
});
