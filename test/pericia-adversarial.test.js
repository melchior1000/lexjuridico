'use strict';
// Testes adversariais do LEX Pericial: cenários hostis calculados à mão e testes de
// propriedade com semente fixa (reprodutíveis) que conferem invariantes em centenas de
// casos gerados.
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../lib/pericia/rastreio');
const E = require('../lib/pericial-bank-engine');
const {COMPONENTES} = require('../lib/pericia/validacao');

const ev = () => ({documentId: 'SYN', version: '1', page: 1, reviewed: true, reviewer: 'teste'});
const zero = Object.fromEntries(COMPONENTES.map(k => [k, '0']));
const contrato = (id, data, principal = '0') => ({id, abertura: {data, sequencia: 0, componentes: {...zero, principal}, source: ev()}});
const Q = (id, descricao) => ({id, descricao, source: ev()});
function caso(eventos, {contratos, questionamentos, politica = 'proporcional'} = {}) {
  let s = 0;
  return {casoId: 'ADV', metodologia: {politica}, questionamentos, contratos, eventos: eventos.map(x => ({source: ev(), sequencia: ++s, ...x}))};
}
const q = (r, id) => r.questionamentos.find(x => x.id === id);

// Memorial (proporcional; números escolhidos para rateio exato):
// A: principal 90.000; seguro Q1 10.000 capitalizado -> principal LIMPO 90.000 + Q1 10.000 (10%)
// pagamento 20.000 no principal -> Q1 2.000, LIMPO 18.000 -> resta LIMPO 72.000, Q1 8.000
// renegociação A->B do principal 80.000
// B: tarifa Q2 4.000; juros 8.000 sobre principal -> Q1|reflexo 800, LIMPO 7.200
// renegociação B->C: principal 80.000 + juros 8.000 + tarifas 4.000 = 92.000
// C: pagamento 46.000 (metade) -> Q1 direto 4.000, Q1 reflexo 400, Q2 2.000, LIMPO 39.600
// Q1: lançado 10.000, reflexo 800, pago direto 6.000, pago reflexo 400, em aberto 4.400
// Q2: lançado 4.000, pago 2.000, em aberto 2.000
test('contratos sucessivos A -> B -> C com dois questionamentos e pagamentos em cada etapa', () => {
  const r = R.rastrear(caso([
    {id: 'a1', contrato: 'A', data: '2026-01-02', tipo: 'lancamento', componente: 'seguros', centavos: '10000', questionamento: 'Q1'},
    {id: 'a2', contrato: 'A', data: '2026-01-02', tipo: 'capitalizacao', componente: 'seguros', centavos: '10000'},
    {id: 'a3', contrato: 'A', data: '2026-02-01', tipo: 'pagamento', centavos: '20000', alocacao: [{componente: 'principal', centavos: '20000'}]},
    {id: 'a4', contrato: 'A', data: '2026-03-01', tipo: 'renegociacao', pernas: [{componente: 'principal', centavos: '80000'}], destino: {contrato: 'B', componente: 'principal'}},
    {id: 'b1', contrato: 'B', data: '2026-03-02', tipo: 'lancamento', componente: 'tarifas', centavos: '4000', questionamento: 'Q2'},
    {id: 'b2', contrato: 'B', data: '2026-04-01', tipo: 'encargo', componente: 'juros_remuneratorios', centavos: '8000', base: ['principal']},
    {id: 'b3', contrato: 'B', data: '2026-05-01', tipo: 'renegociacao', pernas: [
      {componente: 'principal', centavos: '80000'}, {componente: 'juros_remuneratorios', centavos: '8000'}, {componente: 'tarifas', centavos: '4000'}
    ], destino: {contrato: 'C', componente: 'principal'}},
    {id: 'c1', contrato: 'C', data: '2026-06-01', tipo: 'pagamento', centavos: '46000', alocacao: [{componente: 'principal', centavos: '46000'}]}
  ], {
    contratos: [contrato('A', '2026-01-01', '90000'), contrato('B', '2026-03-01'), contrato('C', '2026-05-01')],
    questionamentos: [Q('Q1', 'seguro'), Q('Q2', 'tarifa')]
  }));
  assert.deepEqual([q(r, 'Q1').lancadoCentavos, q(r, 'Q1').reflexoCentavos, q(r, 'Q1').pagoDiretoCentavos, q(r, 'Q1').pagoReflexoCentavos, q(r, 'Q1').emAbertoCentavos],
    ['10000', '800', '6000', '400', '4400']);
  assert.deepEqual([q(r, 'Q2').lancadoCentavos, q(r, 'Q2').pagoTotalCentavos, q(r, 'Q2').emAbertoCentavos], ['4000', '2000', '2000']);
  assert.deepEqual(r.contratos.find(c => c.id === 'C').lotes.principal, {LIMPO: '39600', 'Q1|direto': '4000', 'Q1|reflexo': '400', 'Q2|direto': '2000'});
});

// Seguro financiado na liberação (memorial):
// liberação 100.000 (LIMPO) + seguro Q1 5.000 capitalizado -> base 105.000
// juros 1.050 -> Q1|reflexo = 1.050*5.000/105.000 = 50 ; LIMPO 1.000
// parcela 10.000: juros 1.050 + principal 8.950
//   principal: Q1 = floor(8.950*5.000/105.000) = 426 (resto 20.000); LIMPO = floor(8.950*100.000/105.000) = 8.523 (resto 85.000)
//   sobra 1 -> maior resto (LIMPO) -> LIMPO 8.524
test('seguro financiado na liberação: reflexo e pagamento proporcionais conferidos à mão', () => {
  const r = R.rastrear(caso([
    {id: 'lib', contrato: 'A', data: '2026-01-01', tipo: 'lancamento', componente: 'principal', centavos: '100000'},
    {id: 'seg', contrato: 'A', data: '2026-01-01', tipo: 'lancamento', componente: 'seguros', centavos: '5000', questionamento: 'Q1'},
    {id: 'cap', contrato: 'A', data: '2026-01-01', tipo: 'capitalizacao', componente: 'seguros', centavos: '5000'},
    {id: 'j1', contrato: 'A', data: '2026-02-01', tipo: 'encargo', componente: 'juros_remuneratorios', centavos: '1050', base: ['principal']},
    {id: 'p1', contrato: 'A', data: '2026-02-01', tipo: 'pagamento', centavos: '10000', alocacao: [
      {componente: 'juros_remuneratorios', centavos: '1050'}, {componente: 'principal', centavos: '8950'}
    ]}
  ], {contratos: [contrato('A', '2025-12-31')], questionamentos: [Q('Q1', 'seguro financiado')]}));
  const x = q(r, 'Q1');
  assert.deepEqual([x.reflexoCentavos, x.pagoReflexoCentavos, x.pagoDiretoCentavos, x.emAbertoCentavos], ['50', '50', '426', '4574']);
  assert.equal(r.contratos[0].componentes.principal, '96050');
});

test('estorno depois da renegociação: devolução sem pagamento rastreado gera alerta, não número escondido', () => {
  const r = R.rastrear(caso([
    {id: 'l', contrato: 'A', data: '2026-01-02', tipo: 'lancamento', componente: 'principal', centavos: '3000', questionamento: 'Q1'},
    {id: 'rn', contrato: 'A', data: '2026-02-01', tipo: 'renegociacao', pernas: [{componente: 'principal', centavos: '3000'}], destino: {contrato: 'B', componente: 'principal'}},
    {id: 'es', contrato: 'A', data: '2026-02-10', tipo: 'estorno', estornado: 'l', centavos: '3000'}
  ], {contratos: [contrato('A', '2026-01-01'), contrato('B', '2026-01-31')], questionamentos: [Q('Q1', 'x')]}));
  const x = q(r, 'Q1');
  assert.equal(x.devolvidoCentavos, '3000');
  assert.equal(x.emAbertoCentavos, '3000');
  assert.equal(x.restituivelLiquidoCentavos, '-3000');
  assert.deepEqual(x.alertas, ['devolucao_maior_que_pagamento_rastreado']);
});

test('cobrança duplicada: indício detectado e, se questionada, rastreada separadamente', () => {
  const entrada = caso([
    {id: 't1', contrato: 'A', data: '2026-01-10', tipo: 'lancamento', componente: 'tarifas', centavos: '4500'},
    {id: 't2', contrato: 'A', data: '2026-01-12', tipo: 'lancamento', componente: 'tarifas', centavos: '4500', questionamento: 'DUP'},
    {id: 'p', contrato: 'A', data: '2026-01-15', tipo: 'pagamento', centavos: '9000', alocacao: [{componente: 'tarifas', centavos: '9000'}]}
  ], {contratos: [contrato('A', '2026-01-01')], questionamentos: [Q('DUP', 'tarifa lançada em duplicidade')]});
  assert.deepEqual(R.indiciosDeDuplicidade(entrada).map(i => i.eventos), [['t1', 't2']]);
  assert.equal(q(R.rastrear(entrada), 'DUP').pagoDiretoCentavos, '4500');
});

test('ataques à consistência são recusados (falha fechado)', () => {
  const base = {contratos: [contrato('A', '2026-01-01', '1000'), contrato('B', '2026-01-01')], questionamentos: [Q('Q1', 'x')]};
  const ataques = [
    [[{id: 'l', contrato: 'A', data: '2026-01-02', tipo: 'lancamento', componente: 'seguros', centavos: '100'},
      {id: 'l', contrato: 'A', data: '2026-01-03', tipo: 'lancamento', componente: 'seguros', centavos: '100'}], /duplicado/],
    [[{id: 'l', contrato: 'A', data: '2026-01-02', tipo: 'lancamento', componente: 'seguros', centavos: '100'},
      {id: 'e1', contrato: 'A', data: '2026-01-03', tipo: 'estorno', estornado: 'l', centavos: '60'},
      {id: 'e2', contrato: 'A', data: '2026-01-04', tipo: 'estorno', estornado: 'l', centavos: '41'}], /excedente/],
    [[{id: 'j', contrato: 'A', data: '2026-01-02', tipo: 'encargo', componente: 'juros_mora', centavos: '10', base: ['principal']},
      {id: 'e', contrato: 'A', data: '2026-01-03', tipo: 'estorno', estornado: 'j', centavos: '10'}], /sem lançamento/],
    [[{id: 'l', contrato: 'A', data: '2026-01-02', tipo: 'lancamento', componente: 'seguros', centavos: '100'},
      {id: 'e', contrato: 'B', data: '2026-01-03', tipo: 'estorno', estornado: 'l', centavos: '10'}], /contrato diferente/],
    [[{id: 'p', contrato: 'A', data: '2026-01-02', tipo: 'pagamento', centavos: '10', alocacao: [{componente: 'principal', centavos: '11'}]}], /maior que o pagamento/],
    [[{id: 'p', contrato: 'A', data: '2026-01-02', tipo: 'pagamento', centavos: '10', alocacao: [{componente: 'principal', centavos: '5'}, {componente: 'principal', centavos: '5'}]}], /repete/],
    [[{id: 'r', contrato: 'A', data: '2026-01-02', tipo: 'renegociacao', pernas: [{componente: 'principal', centavos: '10'}], destino: {contrato: 'A', componente: 'principal'}}], /distinto/],
    [[{id: 'j', contrato: 'B', data: '2026-01-02', tipo: 'encargo', componente: 'juros_mora', centavos: '10', base: ['principal']}], /base zerada/],
    [[{id: 'c', contrato: 'A', data: '2026-01-02', tipo: 'capitalizacao', componente: 'principal', centavos: '10'}], /diferente do principal/],
    [[{id: 'l', contrato: 'A', data: '2026-01-02', tipo: 'lancamento', componente: 'seguros', centavos: '-1'}], /centavos/],
    [[{id: 'l', contrato: 'A', data: '2026-01-02', tipo: 'lancamento', componente: 'seguros', centavos: 100}], /centavos/],
    [[{id: 'l', contrato: 'A', data: '2026-01-02', tipo: 'apagar_divida', componente: 'seguros', centavos: '100'}], /não suportado/]
  ];
  for (const [eventos, erro] of ataques) assert.throws(() => R.rastrear(caso(eventos, base)), erro, JSON.stringify(eventos[eventos.length - 1]));
});

test('pagamento sem rubrica informada expressamente vira crédito; sem lista é recusado', () => {
  const base = {contratos: [contrato('A', '2026-01-01', '1000')], questionamentos: []};
  const r = R.rastrear(caso([{id: 'p', contrato: 'A', data: '2026-01-02', tipo: 'pagamento', centavos: '700', alocacao: []}], base));
  assert.equal(r.contratos[0].creditoCentavos, '700');
  assert.equal(r.contratos[0].componentes.principal, '1000');
  assert.throws(() => R.rastrear(caso([{id: 'p', contrato: 'A', data: '2026-01-02', tipo: 'pagamento', centavos: '700'}], base)), /alocacao/);
});

test('valores de 18 dígitos não transbordam e o rateio continua exato', () => {
  const grande = '999999999999999999';
  const r = R.rastrear(caso([
    {id: 'l', contrato: 'A', data: '2026-01-02', tipo: 'lancamento', componente: 'principal', centavos: grande, questionamento: 'Q1'},
    {id: 'p', contrato: 'A', data: '2026-01-03', tipo: 'pagamento', centavos: grande, alocacao: [{componente: 'principal', centavos: grande}]}
  ], {contratos: [contrato('A', '2026-01-01', grande)], questionamentos: [Q('Q1', 'x')]}));
  const x = q(r, 'Q1');
  assert.equal(BigInt(x.pagoDiretoCentavos) + BigInt(x.emAbertoCentavos), BigInt(grande));
  assert.equal(r.contratos[0].componentes.principal, grande);
});

// ---------- Testes de propriedade (semente fixa) ----------

function gerador(semente) {
  let s = semente >>> 0;
  const rnd = () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const inteiro = n => Math.floor(rnd() * n);
  return {rnd, inteiro, escolher: lista => lista[inteiro(lista.length)]};
}

// Gera um caso sempre válido, acompanhando os totais por rubrica (a política não altera totais).
function casoAleatorio(semente) {
  const g = gerador(semente);
  const nContratos = 1 + g.inteiro(3);
  const contratos = [];
  const totais = {};
  for (let i = 0; i < nContratos; i++) {
    const id = 'C' + i;
    const principal = String(g.inteiro(200000));
    contratos.push(contrato(id, '2026-01-01', principal));
    totais[id] = Object.fromEntries(COMPONENTES.map(k => [k, 0n]));
    totais[id].principal = BigInt(principal);
  }
  const questionamentos = [Q('Q1', 'a'), Q('Q2', 'b')];
  const eventos = [];
  const lancs = [];
  let dia = 2;
  const nEventos = 3 + g.inteiro(14);
  for (let i = 0; i < nEventos; i++) {
    const c = g.escolher(contratos).id;
    const t = totais[c];
    const data = '2026-' + String(1 + Math.floor(dia / 28)).padStart(2, '0') + '-' + String(1 + (dia % 28)).padStart(2, '0');
    dia += g.inteiro(3);
    const tipo = g.escolher(['lancamento', 'lancamento', 'encargo', 'pagamento', 'capitalizacao', 'renegociacao', 'estorno']);
    const comNaoZero = COMPONENTES.filter(k => t[k] > 0n);
    const id = 'e' + i;
    if (tipo === 'lancamento' || (!comNaoZero.length && tipo !== 'estorno')) {
      const k = g.escolher(COMPONENTES);
      const v = BigInt(1 + g.inteiro(50000));
      const e = {id, contrato: c, data, tipo: 'lancamento', componente: k, centavos: String(v)};
      if (g.rnd() < 0.5) e.questionamento = g.escolher(['Q1', 'Q2']);
      t[k] += v;
      eventos.push(e);
      lancs.push({id, contrato: c, componente: k, valor: v, estornado: 0n});
    } else if (tipo === 'encargo') {
      const base = comNaoZero.filter(() => g.rnd() < 0.6);
      if (!base.length) base.push(g.escolher(comNaoZero));
      const k = g.escolher(['juros_remuneratorios', 'juros_mora', 'multa']);
      const v = BigInt(1 + g.inteiro(5000));
      t[k] += v;
      eventos.push({id, contrato: c, data, tipo: 'encargo', componente: k, centavos: String(v), base});
    } else if (tipo === 'pagamento') {
      const alocacao = comNaoZero.filter(() => g.rnd() < 0.5).map(k => {
        const v = 1n + BigInt(g.inteiro(Number(t[k] > 1000000n ? 1000000n : t[k])));
        t[k] -= v;
        return {componente: k, centavos: String(v)};
      });
      const alocado = alocacao.reduce((a, x) => a + BigInt(x.centavos), 0n);
      const extra = BigInt(g.inteiro(3) === 0 ? g.inteiro(1000) : 0);
      if (alocado + extra === 0n) continue;
      eventos.push({id, contrato: c, data, tipo: 'pagamento', centavos: String(alocado + extra), alocacao});
    } else if (tipo === 'capitalizacao') {
      const opcoes = comNaoZero.filter(k => k !== 'principal');
      if (!opcoes.length) continue;
      const k = g.escolher(opcoes);
      const v = 1n + BigInt(g.inteiro(Number(t[k] > 1000000n ? 1000000n : t[k])));
      t[k] -= v;
      t.principal += v;
      eventos.push({id, contrato: c, data, tipo: 'capitalizacao', componente: k, centavos: String(v)});
    } else if (tipo === 'renegociacao') {
      const destinos = contratos.map(x => x.id).filter(x => x !== c);
      if (!destinos.length) continue;
      const d = g.escolher(destinos);
      const pernas = comNaoZero.filter(() => g.rnd() < 0.5).map(k => {
        const v = 1n + BigInt(g.inteiro(Number(t[k] > 1000000n ? 1000000n : t[k])));
        t[k] -= v;
        totais[d].principal += v;
        return {componente: k, centavos: String(v)};
      });
      if (!pernas.length) continue;
      eventos.push({id, contrato: c, data, tipo: 'renegociacao', pernas, destino: {contrato: d, componente: 'principal'}});
    } else if (tipo === 'estorno') {
      const disponiveis = lancs.filter(l => l.contrato === c && l.estornado < l.valor);
      if (!disponiveis.length) continue;
      const l = g.escolher(disponiveis);
      const v = 1n + BigInt(g.inteiro(Number(l.valor - l.estornado)));
      l.estornado += v;
      // O motor abate no máximo v da rubrica; descontar v inteiro mantém o gerador conservador.
      t[l.componente] = t[l.componente] > v ? t[l.componente] - v : 0n;
      eventos.push({id, contrato: c, data, tipo: 'estorno', estornado: l.id, centavos: String(v)});
    }
  }
  return caso(eventos, {contratos, questionamentos});
}

function somaComponentesMenosCredito(r) {
  let total = 0n;
  for (const c of r.contratos) {
    for (const v of Object.values(c.componentes)) total += BigInt(v);
    total -= BigInt(c.creditoCentavos);
  }
  return total;
}

function saldoLiquidoEsperado(entrada) {
  let total = 0n;
  for (const c of entrada.contratos) total += BigInt(c.abertura.componentes.principal);
  for (const e of entrada.eventos) {
    if (e.tipo === 'lancamento' || e.tipo === 'encargo') total += BigInt(e.centavos);
    if (e.tipo === 'pagamento' || e.tipo === 'estorno') total -= BigInt(e.centavos);
  }
  return total;
}

test('propriedade: 400 casos aleatórios — conservação, totais, lotes e saldo líquido', () => {
  let casos = 0;
  for (let semente = 1; semente <= 400; semente++) {
    const entrada = casoAleatorio(semente);
    const r = R.rastrear(entrada);
    casos++;
    for (const x of r.questionamentos) {
      assert.equal(BigInt(x.lancadoCentavos) + BigInt(x.reflexoCentavos),
        BigInt(x.pagoTotalCentavos) + BigInt(x.estornadoCentavos) + BigInt(x.emAbertoCentavos), 'conservação semente ' + semente);
    }
    for (const c of r.contratos) {
      for (const k of COMPONENTES) {
        const lotes = Object.values(c.lotes[k] || {}).map(BigInt);
        assert.ok(lotes.every(v => v > 0n), 'lote não positivo semente ' + semente);
        assert.equal(lotes.reduce((a, b) => a + b, 0n), BigInt(c.componentes[k]), 'lotes != rubrica semente ' + semente);
        // Créditos de estorno de lote já pago reduzem a rubrica menos que o estorno; os
        // totais do gerador não sabem disso, então a comparação de totais é feita pelo saldo líquido.
      }
    }
    assert.equal(somaComponentesMenosCredito(r), saldoLiquidoEsperado(entrada), 'saldo líquido semente ' + semente);
  }
  assert.equal(casos, 400);
});

// Com estorno, a mesma cobrança pode abater saldo (se ainda aberta) ou virar crédito
// (se já paga) conforme a política; o saldo líquido de cada contrato não muda.
test('propriedade: saldo líquido de cada contrato não depende da política; só a composição dos lotes', () => {
  let semEstorno = 0;
  for (let semente = 1000; semente < 1150; semente++) {
    const entrada = casoAleatorio(semente);
    const resultados = R.POLITICAS.map(p => R.rastrear({...entrada, metodologia: {politica: p}}));
    for (let i = 1; i < resultados.length; i++) {
      const liquido = r => r.contratos.map(c => [c.id, Object.values(c.componentes).reduce((a, v) => a + BigInt(v), 0n) - BigInt(c.creditoCentavos)]);
      assert.deepEqual(liquido(resultados[i]), liquido(resultados[0]), 'semente ' + semente);
      if (!entrada.eventos.some(e => e.tipo === 'estorno')) {
        semEstorno++;
        assert.deepEqual(resultados[i].contratos.map(c => c.componentes), resultados[0].contratos.map(c => c.componentes), 'rubricas semente ' + semente);
      }
      for (let j = 0; j < resultados[0].questionamentos.length; j++) {
        // lançado não depende de política; impacto total também não
        assert.equal(resultados[i].questionamentos[j].lancadoCentavos, resultados[0].questionamentos[j].lancadoCentavos);
      }
    }
  }
  assert.ok(semEstorno > 20, 'casos sem estorno insuficientes: ' + semEstorno);
});

test('propriedade: entrada embaralhada produz resultado e certificado idênticos', () => {
  for (let semente = 2000; semente < 2100; semente++) {
    const entrada = casoAleatorio(semente);
    const g = gerador(semente * 7);
    const embaralhada = {...entrada, eventos: [...entrada.eventos].sort(() => g.rnd() - 0.5), contratos: [...entrada.contratos].reverse()};
    const a = R.rastrear(entrada);
    const b = R.rastrear(embaralhada);
    assert.equal(a.certificado, b.certificado);
    assert.deepEqual(a.questionamentos, b.questionamentos);
    assert.deepEqual(a.trilha, b.trilha);
  }
});

test('propriedade: mutações hostis nunca produzem resultado errado — ou o motor recusa, ou a conservação vale', () => {
  let recusados = 0;
  let aceitos = 0;
  for (let semente = 3000; semente < 3300; semente++) {
    const entrada = casoAleatorio(semente);
    const g = gerador(semente);
    if (!entrada.eventos.length) continue;
    const alvo = entrada.eventos[g.inteiro(entrada.eventos.length)];
    const mutacao = g.inteiro(4);
    if (mutacao === 0 && alvo.centavos) alvo.centavos = String(BigInt(alvo.centavos) * 1000n);
    else if (mutacao === 1) alvo.contrato = 'INEXISTENTE';
    else if (mutacao === 2) alvo.data = '2025-12-31';
    else alvo.source = {...alvo.source, reviewed: false};
    try {
      const r = R.rastrear(entrada);
      aceitos++;
      for (const x of r.questionamentos) {
        assert.equal(BigInt(x.lancadoCentavos) + BigInt(x.reflexoCentavos),
          BigInt(x.pagoTotalCentavos) + BigInt(x.estornadoCentavos) + BigInt(x.emAbertoCentavos));
      }
    } catch (erro) {
      recusados++;
      assert.ok(erro instanceof Error && erro.message.length > 5);
    }
  }
  assert.ok(recusados > 150, 'mutações devem ser recusadas na maioria: ' + recusados + '/' + aceitos);
});

test('propriedade (motor 0.2): 3.000 sequências aleatórias — saldo líquido igual à soma dos lançamentos', () => {
  const g = gerador(42);
  const s = ev();
  let validas = 0;
  for (let t = 0; t < 3000; t++) {
    const opening = {date: '2026-01-01', sequence: 0, creditCents: '0', components: {...zero, principal: String(1000 + g.inteiro(100000))}, source: s};
    const eventos = [];
    const ids = [];
    for (let i = 1; i <= 1 + g.inteiro(8); i++) {
      const kind = g.escolher(['debit', 'credit', 'capitalize', 'reverse']);
      const e = {id: 'e' + i, contractId: 'A', date: '2026-01-0' + (1 + Math.ceil(i / 3)), sequence: i, kind, component: g.escolher(E.COMPONENTS), amountCents: String(1 + g.inteiro(50000)), source: s};
      if (kind === 'reverse' && ids.length) e.reverses = g.escolher(ids);
      eventos.push(e);
      ids.push(e.id);
    }
    let r;
    try {
      r = E.replay({contractId: 'A', opening, events: eventos, controls: [], endDate: '2026-01-31'});
    } catch {
      continue;
    }
    validas++;
    let liquido = BigInt(opening.components.principal);
    const porId = Object.fromEntries(eventos.map(e => [e.id, e]));
    for (const row of r.rows) {
      const a = BigInt(row.amountCents);
      if (row.kind === 'debit') liquido += a;
      else if (row.kind === 'credit') liquido -= a;
      else if (row.kind === 'reverse') liquido += porId[row.reverses].kind === 'debit' ? -a : a;
    }
    assert.equal(r.totalCents, String(liquido));
    assert.ok(Object.values(r.balance).every(v => BigInt(v) >= 0n) && BigInt(r.creditCents) >= 0n);
  }
  assert.ok(validas > 300, 'sequências válidas insuficientes: ' + validas);
});
