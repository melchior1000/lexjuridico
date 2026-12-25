'use strict';
// Planilha de dívida com resposta conhecida. Índices de 2024 copiados do Banco Central (SGS 433, 188,
// 189, 4390 e 7811) em 25/12/2026. O acumulado do ano confere com o divulgado: IPCA 4,83%, INPC 4,77%,
// IGP-M 6,54%.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const C = require('../lib/calculo-divida');
const {createIndicesOficiais} = require('../lib/indices-oficiais');

const ano = v => Object.fromEntries(v.map((n, i) => [`2024-${String(i + 1).padStart(2, '0')}`, n]));
const S = {
  ipca: ano([0.42, 0.83, 0.16, 0.38, 0.46, 0.21, 0.38, -0.02, 0.44, 0.56, 0.39, 0.52]),
  inpc: ano([0.57, 0.81, 0.19, 0.37, 0.46, 0.25, 0.26, -0.14, 0.48, 0.61, 0.33, 0.48]),
  igpm: ano([0.07, -0.52, -0.47, 0.31, 0.89, 0.81, 0.61, 0.29, 0.62, 1.52, 1.30, 0.94]),
  selic: ano([0.97, 0.80, 0.83, 0.89, 0.83, 0.79, 0.91, 0.87, 0.84, 0.93, 0.79, 0.93]),
  tr: ano([0.0875, 0.0079, 0.0331, 0.1023, 0.0870, 0.0365, 0.0739, 0.0707, 0.0675, 0.0977, 0.0649, 0.0822])
};
const conta = (indice, extra = {}) => C.calcular({principal: 1000, dataOrigem: '2024-01-10', dataAtual: '2025-01-10', indice, valores: S[indice], ...extra});

test('o ano de 2024 bate com o acumulado divulgado de cada índice', () => {
  assert.equal(conta('ipca').principalCorrigido, 1048.31);
  for (const [i, pct] of [['ipca', 4.83], ['inpc', 4.77], ['igpm', 6.54]])
    assert.equal(+((conta(i).fatorCorrecao - 1) * 100).toFixed(2), pct, i);
  assert.ok(conta('tr').fatorCorrecao > 1.008, 'TR de 2024 não foi zero');
});

test('Selic: soma simples do mês seguinte até o anterior ao pagamento, mais 1%, e sem juros por cima', () => {
  // fev a nov/2024 = 8,48; mais 1% de dezembro = 9,48%
  const r = conta('selic', {dataOrigem: '2024-01-15', dataAtual: '2024-12-20', jurosPercentual: 1});
  assert.equal(r.principalCorrigido, 1094.80);
  assert.equal(r.juros, 0);
  assert.equal(r.total, 1094.80);
  assert.ok(r.avisos.some(a => /não cobrar duas vezes/.test(a)));
  // no mesmo mês do vencimento não há Selic
  assert.equal(conta('selic', {dataOrigem: '2024-05-02', dataAtual: '2024-05-30'}).total, 1000);
});

test('juros, multa, honorários e custas, conferidos à mão', () => {
  const r = conta('ipca', {dataOrigem: '2024-01-10', dataAtual: '2024-04-25', multaPercentual: 2, jurosPercentual: 1, honorariosPercentual: 10, custas: 50});
  // 1,0042 × 1,0083 × 1,0016 = 1,01415492...; 3 meses e 15 dias = 3,5 meses
  assert.equal(r.principalCorrigido, 1014.15);
  assert.equal(r.juros, 35.50);
  assert.equal(r.multa, 20);
  assert.equal(r.subtotal, 1069.65);
  assert.equal(r.honorarios, 106.97);
  assert.equal(r.total, 1226.62);
  assert.deepEqual([r.totalMeses, r.diasRestantes], [3, 15]);
});

test('zero é zero: multa, juros e honorários de 0% não viram valor padrão; custas não são estimadas', () => {
  const r = conta('ipca', {multaPercentual: 0, jurosPercentual: 0, honorariosPercentual: 0});
  assert.equal(r.total, r.principalCorrigido);
});

test('fim de mês, ano bissexto e um dia só', () => {
  const z = {valores: {...S.ipca}};
  let r = conta('ipca', {...z, dataOrigem: '2024-01-31', dataAtual: '2024-02-29'});
  assert.deepEqual([r.totalMeses, r.diasRestantes], [1, 0]);
  r = conta('ipca', {...z, dataOrigem: '2024-01-31', dataAtual: '2024-02-01'});
  assert.deepEqual([r.totalMeses, r.diasRestantes], [0, 1]);
  assert.equal(r.evolucao.at(-1).data, '2024-02-01');
  assert.equal(r.evolucao[0].data, '2024-01-31');
});

test('a última linha da evolução é o resultado, e o memorial refaz o fator', () => {
  for (const i of Object.keys(S)) {
    const r = conta(i, {multaPercentual: 2, jurosPercentual: 1});
    assert.equal(r.evolucao.at(-1).debito, r.subtotal, i);
    const refeito = i === 'selic' ? 1 + r.memorial.reduce((s, l) => s + l.percentual, 0) / 100 : r.memorial.reduce((f, l) => f * (1 + l.percentual / 100), 1);
    assert.ok(Math.abs(refeito - r.fatorCorrecao) < 1e-12, i);
    assert.match(C.memorialTexto(r), /Banco Central, SGS série \d+/);
  }
});

test('faltou índice no meio: não calcula. Faltou só o último, ainda não publicado: calcula e avisa', () => {
  const furo = {...S.ipca}; delete furo['2024-05'];
  assert.throws(() => conta('ipca', {valores: furo}), /05\/2024.*não foi feita/);
  assert.throws(() => conta('ipca', {valores: {}}), /não foi feita/);
  const semFim = {...S.ipca}; delete semFim['2024-12'];
  const r = conta('ipca', {valores: semFim});
  assert.match(r.avisos[0], /12\/2024 ainda não foi publicado/);
  assert.equal(r.memorial.length, 11);
});

test('recusa entrada sem sentido', () => {
  assert.throws(() => conta('ipca', {dataAtual: '2023-12-01'}), /anterior/);
  assert.throws(() => conta('ipca', {dataOrigem: '2024-02-30'}), /Confira a data/);
  assert.throws(() => conta('ipca', {dataOrigem: '1993-01-01'}), /converter a moeda/);
  assert.throws(() => conta('ipca', {multaPercentual: 'abc'}), /multa/);
  assert.throws(() => conta('inventado', {valores: {}}), /índice/);
});

test('avisos do caso: condomínio acima de 2% e juros legais depois de 30/08/2024', () => {
  assert.ok(conta('ipca', {tipo: 'condominio', multaPercentual: 10}).avisos.some(a => /2%/.test(a)));
  assert.ok(!conta('ipca', {tipo: 'condominio', multaPercentual: 2}).avisos.some(a => /1\.336/.test(a)));
  assert.ok(conta('ipca', {tipo: 'indenizacao', jurosPercentual: 1}).avisos.some(a => /14\.905/.test(a)));
  assert.ok(conta('ipca', {tipo: 'trabalhista'}).avisos.some(a => /critério próprio/.test(a)));
});

test('Banco Central: guarda por 12 h, serve a última boa quando cai, descarta o mês corrente e recusa resposta torta', async () => {
  let t = Date.parse('2024-12-20T12:00:00Z'), corpo, falha = false, idas = 0;
  corpo = Object.entries(S.ipca).map(([ym, v]) => ({data: `01/${ym.slice(5)}/${ym.slice(0, 4)}`, valor: String(v)}));
  const fetchImpl = async url => { idas++; assert.match(url, /bcdata\.sgs\.433\//); if (falha) throw new Error('fora'); return {ok: true, json: async () => corpo}; };
  const api = createIndicesOficiais({fetchImpl, agora: () => t});
  const [a, b] = await Promise.all([api.obter('ipca'), api.obter('IPCA')]);
  assert.equal(idas, 1);
  assert.equal(a.valores['2024-11'], 0.39);
  assert.equal(a.valores['2024-12'], undefined, 'mês corrente é parcial');
  assert.equal(b.desatualizado, false);
  t += 13 * 3600000; falha = true;
  const c = await api.obter('ipca');
  assert.equal(c.desatualizado, true);
  assert.equal(c.consultado_em, '2024-12-20T12:00:00.000Z');
  await assert.rejects(createIndicesOficiais({fetchImpl}).obter('ipca'), e => e.statusCode === 503);
  await assert.rejects(api.obter('constructor'), e => e.statusCode === 400);
  falha = false; corpo = [{data: '01/01/2024', valor: ''}];
  await assert.rejects(createIndicesOficiais({fetchImpl}).obter('ipca'), e => e.statusCode === 503);
});

// A tela de verdade: o trecho do index.html roda com uma página de mentira.
function tela(campos, resposta) {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const codigo = html.slice(html.indexOf('function formatarMoeda(input)'), html.indexOf('// ═══ DOCUMENTOS ANEXADOS À PLANILHA'))
    + html.slice(html.indexOf('function exportarPlanilhaDivida()'), html.indexOf('function salvarPlanilhaDivida()'));
  const els = {'divida-resultado': {style: {}, innerHTML: ''}}, avisos = [], pedidos = [];
  for (const [k, v] of Object.entries(campos)) els['divida-' + k] = {value: v};
  const ctx = {document: {getElementById: id => els[id] || null, createElement: () => ({click() {}})}, alert: m => avisos.push(m), toast() {}, console,
    hojeLocal: () => '2025-01-10', lexApi: async u => { pedidos.push(u); return resposta(); }, LexCalculoDivida: C,
    _escHtml: s => String(s ?? '').replace(/[&<>"']/g, ''), Blob: class { constructor(p) { ctx.csv = p.join(''); } }, URL: {createObjectURL: () => '', revokeObjectURL() {}}};
  ctx.window = ctx;
  vm.createContext(ctx); vm.runInContext(codigo, ctx);
  return {ctx, els, avisos, pedidos};
}
const CAMPOS = {'principal-inicial': '1000,00', 'data-origem': '2024-01-10', 'data-atual': '2025-01-10', 'indice-correcao': 'ipca', 'multa-percentual': '0', 'juros-percentual': '0,5', honorarios: '', tipo: 'condominio', 'numero-processo': '<img src=x>'};

test('na tela: busca o índice oficial, mostra memorial, fonte e data certa, e exporta tudo', async () => {
  const {ctx, els, pedidos} = tela(CAMPOS, () => ({ok: true, consultado_em: '2025-01-10T12:00:00Z', valores: S.ipca}));
  await ctx.calcularEvolucaoDivida();
  const h = els['divida-resultado'].innerHTML;
  assert.deepEqual(pedidos, ['/api/indices-oficiais?indice=ipca']);
  assert.match(h, /1\.048,31/);
  assert.match(h, /MEMORIAL DE CÁLCULO/);
  assert.match(h, /SGS série 433/);
  assert.match(h, /10\/01\/2024/); assert.doesNotMatch(h, /09\/01\/2024/);
  assert.doesNotMatch(h, /undefined|NaN|<img|aproxima/);
  assert.equal(ctx._ultimaPlanilhaDivida.multa, 0);
  assert.equal(ctx._ultimaPlanilhaDivida.juros, 62.90); // 1.048,31 × 0,5% × 12
  ctx.exportarPlanilhaDivida();
  assert.match(ctx.csv, /10\/01\/2025;1000,00;48,31;1048,31;0,00;62,90;1111,21/);
  assert.match(ctx.csv, /12\/2024;0,5200;1,048/);
  assert.doesNotMatch(ctx.csv, /undefined|NaN/);
});

test('na tela: Banco Central fora do ar não gera número e apaga o cálculo anterior', async () => {
  let cai = false;
  const {ctx, els} = tela(CAMPOS, () => { if (cai) throw new Error('O Banco Central não respondeu agora.'); return {consultado_em: '2025-01-10T12:00:00Z', valores: S.ipca}; });
  await ctx.calcularEvolucaoDivida(); assert.ok(ctx._ultimaPlanilhaDivida);
  cai = true; await ctx.calcularEvolucaoDivida();
  assert.equal(ctx._ultimaPlanilhaDivida, null);
  assert.match(els['divida-resultado'].innerHTML, /Cálculo não feito/);
});

test('as tabelas aproximadas não voltam e a página carrega a conta', () => {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  assert.match(html, /<script src="lib\/calculo-divida\.js/);
  assert.doesNotMatch(html, /SELIC_HISTORICA|IPCA_ANUAL|\* 1\.05; \/\/ IGP-M|\* 0\.98; \/\/ INPC/);
});
