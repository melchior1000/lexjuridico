'use strict';
// Cenários com resultado calculado À MÃO (memorial em comentário), independentes do código.
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../lib/pericia/rastreio');
const {COMPONENTES} = require('../lib/pericia/validacao');

const ev = (pagina = 1) => ({documentId: 'SYN-DOC', version: '1', page: pagina, reviewed: true, reviewer: 'teste'});
const zero = Object.fromEntries(COMPONENTES.map(k => [k, '0']));
const contrato = (id, dataAbertura, principal) => ({id, abertura: {data: dataAbertura, sequencia: 0, componentes: {...zero, principal}, source: ev()}});
const Q1 = {id: 'Q1', descricao: 'Seguro prestamista sem adesão comprovada', source: ev(14)};
let seq = 0;
const e = (dados) => ({source: ev(), sequencia: ++seq, ...dados});

// Cenário-base (memorial):
//  A abre com principal 100.000 (R$ 1.000,00).
//  1) seguro questionado Q1: 10.000                  -> seguros: Q1|direto 10.000
//  2) capitalização do seguro: 10.000                -> principal: LIMPO 100.000 + Q1|direto 10.000
//  3) juros 2.200 sobre o principal                  -> Q1|reflexo = 2.200*10.000/110.000 = 200; LIMPO 2.000
//  4) pagamento 2.200 nos juros                      -> pago reflexo Q1 = 200
//  5) renegociação: principal 110.000 de A para B    -> B principal: LIMPO 100.000 + Q1|direto 10.000
//  6) juros 1.100 em B sobre o principal             -> Q1|reflexo = 1.100*10.000/110.000 = 100
//  Conservação Q1: lançado 10.000 + reflexo 300 = pago 200 + em aberto 10.100
function cenarioBase(politica = 'proporcional') {
  seq = 0;
  return {
    casoId: 'SINTETICO-1',
    metodologia: {politica},
    questionamentos: [Q1],
    contratos: [contrato('A', '2026-01-01', '100000'), contrato('B', '2026-03-01', '0')],
    eventos: [
      e({id: 'e1', contrato: 'A', data: '2026-01-05', tipo: 'lancamento', componente: 'seguros', centavos: '10000', questionamento: 'Q1'}),
      e({id: 'e2', contrato: 'A', data: '2026-01-05', tipo: 'capitalizacao', componente: 'seguros', centavos: '10000'}),
      e({id: 'e3', contrato: 'A', data: '2026-02-01', tipo: 'encargo', componente: 'juros_remuneratorios', centavos: '2200', base: ['principal']}),
      e({id: 'e4', contrato: 'A', data: '2026-02-02', tipo: 'pagamento', centavos: '2200', alocacao: [{componente: 'juros_remuneratorios', centavos: '2200'}]}),
      e({id: 'e5', contrato: 'A', data: '2026-03-01', tipo: 'renegociacao', pernas: [{componente: 'principal', centavos: '110000'}], destino: {contrato: 'B', componente: 'principal'}}),
      e({id: 'e6', contrato: 'B', data: '2026-04-01', tipo: 'encargo', componente: 'juros_remuneratorios', centavos: '1100', base: ['principal']})
    ]
  };
}

test('cenário-base: segue o seguro de A para B e separa direto, reflexo, pago e em aberto', () => {
  const r = R.rastrear(cenarioBase());
  const q = r.questionamentos[0];
  assert.equal(q.lancadoCentavos, '10000');
  assert.equal(q.reflexoCentavos, '300');
  assert.equal(q.pagoReflexoCentavos, '200');
  assert.equal(q.pagoDiretoCentavos, '0');
  assert.equal(q.emAbertoCentavos, '10100');
  assert.deepEqual(q.emAberto.map(x => [x.contrato, x.componente, x.natureza, x.centavos]), [
    ['B', 'principal', 'direto', '10000'], ['B', 'juros_remuneratorios', 'reflexo', '100']
  ]);
  const a = r.contratos.find(c => c.id === 'A');
  assert.equal(a.componentes.principal, '0');
  const b = r.contratos.find(c => c.id === 'B');
  assert.equal(b.componentes.principal, '110000');
  assert.equal(r.liberacaoProfissional, false);
});

test('trilha mostra a cadeia completa da cobrança questionada, evento por evento', () => {
  const r = R.rastrear(cenarioBase());
  assert.deepEqual(r.trilha.map(t => [t.evento, t.natureza, t.centavos, typeof t.para === 'string' ? t.para : t.para.contrato + ':' + t.para.componente]), [
    ['e1', 'direto', '10000', 'A:seguros'],
    ['e2', 'direto', '10000', 'A:principal'],
    ['e3', 'reflexo', '200', 'A:juros_remuneratorios'],
    ['e4', 'reflexo', '200', 'pago_pelo_devedor'],
    ['e5', 'direto', '10000', 'B:principal'],
    ['e6', 'reflexo', '100', 'B:juros_remuneratorios']
  ]);
});

// Pagamento de 50.000 no principal com LIMPO 100.000 e Q1|direto 10.000:
//  proporcional: Q1 = floor(50.000*10.000/110.000)=4.545 (resto 50.000*10.000 mod 110.000 = 50.000)
//                LIMPO = floor(50.000*100.000/110.000)=45.454 (resto 60.000) -> sobra 1 vai ao maior resto (LIMPO)
//                => Q1 4.545, LIMPO 45.455
//  questionado_primeiro: Q1 10.000, LIMPO 40.000
//  questionado_por_ultimo: LIMPO 50.000, Q1 0
function cenarioPagamento(politica) {
  seq = 0;
  return {
    casoId: 'SINTETICO-2', metodologia: {politica}, questionamentos: [Q1],
    contratos: [contrato('A', '2026-01-01', '100000')],
    eventos: [
      e({id: 'l', contrato: 'A', data: '2026-01-02', tipo: 'lancamento', componente: 'principal', centavos: '10000', questionamento: 'Q1'}),
      e({id: 'p', contrato: 'A', data: '2026-01-03', tipo: 'pagamento', centavos: '50000', alocacao: [{componente: 'principal', centavos: '50000'}]})
    ]
  };
}

test('políticas explícitas produzem os valores calculados à mão', () => {
  assert.equal(R.rastrear(cenarioPagamento('proporcional')).questionamentos[0].pagoDiretoCentavos, '4545');
  assert.equal(R.rastrear(cenarioPagamento('questionado_primeiro')).questionamentos[0].pagoDiretoCentavos, '10000');
  assert.equal(R.rastrear(cenarioPagamento('questionado_por_ultimo')).questionamentos[0].pagoDiretoCentavos, '0');
  const lotes = R.rastrear(cenarioPagamento('proporcional')).contratos[0].lotes.principal;
  assert.deepEqual(lotes, {LIMPO: '54545', 'Q1|direto': '5455'});
});

test('sensibilidade expõe quando a conclusão depende da política escolhida', () => {
  const s = R.sensibilidade(cenarioPagamento('proporcional'));
  const q = s.questionamentos[0];
  assert.equal(q.dependeDaPolitica, true);
  assert.equal(q.pagoTotalCentavos.minimo, '0');
  assert.equal(q.pagoTotalCentavos.maximo, '10000');
  // No cenário-base não há rubrica mista atingida por pagamento: resultado não depende da política.
  assert.equal(R.sensibilidade(cenarioBase()).questionamentos[0].dependeDaPolitica, false);
});

test('política não informada é recusada (nenhuma escolha implícita)', () => {
  const c = cenarioBase();
  delete c.metodologia.politica;
  assert.throws(() => R.rastrear(c), /Política de redução obrigatória/);
});

test('estorno abate o lote ainda aberto e o excedente vira devolução ao devedor', () => {
  // seguro 10.000 questionado; devedor paga 6.000 dele; banco estorna 10.000.
  // abatido do lote aberto = 4.000; devolvido = 6.000; restituível líquido = 6.000 - 6.000 = 0
  seq = 0;
  const c = {
    casoId: 'S3', metodologia: {politica: 'proporcional'}, questionamentos: [Q1],
    contratos: [contrato('A', '2026-01-01', '0')],
    eventos: [
      e({id: 'l', contrato: 'A', data: '2026-01-02', tipo: 'lancamento', componente: 'seguros', centavos: '10000', questionamento: 'Q1'}),
      e({id: 'p', contrato: 'A', data: '2026-01-03', tipo: 'pagamento', centavos: '6000', alocacao: [{componente: 'seguros', centavos: '6000'}]}),
      e({id: 'x', contrato: 'A', data: '2026-01-04', tipo: 'estorno', estornado: 'l', centavos: '10000'})
    ]
  };
  const q = R.rastrear(c).questionamentos[0];
  assert.equal(q.estornadoCentavos, '4000');
  assert.equal(q.devolvidoCentavos, '6000');
  assert.equal(q.restituivelLiquidoCentavos, '0');
  assert.equal(q.emAbertoCentavos, '0');
  assert.equal(R.rastrear(c).contratos[0].creditoCentavos, '6000');
});

test('ordem da lista de entrada não altera resultado nem certificado', () => {
  const a = cenarioBase();
  const b = cenarioBase();
  b.eventos.reverse();
  const ra = R.rastrear(a);
  const rb = R.rastrear(b);
  assert.deepEqual(ra.questionamentos, rb.questionamentos);
  assert.deepEqual(ra.trilha, rb.trilha);
  assert.equal(ra.certificado, rb.certificado);
  assert.match(ra.certificado, /^[0-9a-f]{64}$/);
});

test('entrada adulterada muda o certificado', () => {
  const a = cenarioBase();
  const b = cenarioBase();
  b.eventos[0].centavos = '10001';
  assert.notEqual(R.certificado(a), R.certificado(b));
});

test('validações fecham: questionamento inexistente, posição ambígua, evento antes da abertura', () => {
  const c1 = cenarioBase();
  c1.eventos[0].questionamento = 'Q9';
  assert.throws(() => R.rastrear(c1), /inexistente/);
  const c2 = cenarioBase();
  c2.eventos[1].sequencia = c2.eventos[0].sequencia;
  assert.throws(() => R.rastrear(c2), /Posição ambígua/);
  const c3 = cenarioBase();
  c3.eventos[5].data = '2026-02-15'; // B abre em 01/03
  assert.throws(() => R.rastrear(c3), /anterior à abertura/);
  const c4 = cenarioBase();
  c4.eventos[2].questionamento = 'Q1';
  assert.throws(() => R.rastrear(c4), /só pode marcar lançamento/);
  const c5 = cenarioBase();
  c5.eventos[0].source = {...ev(), reviewed: false};
  assert.throws(() => R.rastrear(c5), /Evidência/);
});

test('movimento maior que o saldo é recusado sem efeito parcial', () => {
  const c = cenarioBase();
  c.eventos[4].pernas = [{componente: 'principal', centavos: '110001'}];
  assert.throws(() => R.rastrear(c), /excede o saldo/);
});

test('rateio pelo maior resto é exato e determinístico', () => {
  const partes = R.ratear(10n, new Map([['b', 1n], ['a', 1n], ['c', 1n]]));
  assert.deepEqual([...partes], [['a', 4n], ['b', 3n], ['c', 3n]]);
  assert.throws(() => R.ratear(5n, new Map()), /sem base/);
});

test('indícios de duplicidade: mesmo contrato, rubrica e valor em datas próximas', () => {
  seq = 0;
  const c = {
    casoId: 'S4', metodologia: {politica: 'proporcional'}, questionamentos: [],
    contratos: [contrato('A', '2026-01-01', '0')],
    eventos: [
      e({id: 't1', contrato: 'A', data: '2026-01-10', tipo: 'lancamento', componente: 'tarifas', centavos: '4500'}),
      e({id: 't2', contrato: 'A', data: '2026-01-11', tipo: 'lancamento', componente: 'tarifas', centavos: '4500'}),
      e({id: 't3', contrato: 'A', data: '2026-02-20', tipo: 'lancamento', componente: 'tarifas', centavos: '4500'})
    ]
  };
  const i = R.indiciosDeDuplicidade(c, {janelaDias: 3});
  assert.equal(i.length, 1);
  assert.deepEqual(i[0].eventos, ['t1', 't2']);
  assert.match(i[0].natureza, /indício/);
});
