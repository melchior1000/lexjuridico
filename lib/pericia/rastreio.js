'use strict';
// Motor de rastreabilidade e contaminação entre contratos — LEX Pericial.
//
// Problema: uma cobrança questionada (ex.: seguro não contratado) entra no contrato A,
// é capitalizada, gera juros, é paga em parte e o saldo é levado para o contrato B numa
// renegociação. Quanto dela o devedor pagou, quanto ainda está sendo cobrado, e quanto
// de juros nasceu dela?
//
// Método: cada centavo de cada rubrica pertence a exatamente UM lote:
//   LIMPO            dinheiro sem questionamento
//   <Q>|direto       a própria cobrança questionada Q
//   <Q>|reflexo      encargo calculado sobre base que continha Q
// Lotes se movem com o dinheiro (capitalização, renegociação), saem por pagamento ou
// estorno e nunca se duplicam. Depois de CADA evento o motor confere a conservação:
//   lançado + reflexo = pago + estornado + em aberto      (por questionamento)
// Qualquer violação interrompe o cálculo (falha fechado).
//
// Escolhas metodológicas que mudam o resultado são EXPLÍCITAS e versionadas:
//   politica de redução quando um pagamento/movimento atinge rubrica com lotes mistos:
//   'proporcional' | 'questionado_por_ultimo' | 'questionado_primeiro'.
// A função sensibilidade() mostra se o resultado depende dessa escolha.
//
// Limites desta versão (não são cobertos e falham ou ficam fora):
// - não recalcula juros contratuais (encargos entram como lançados, com sua base);
// - estorno só de lançamento (estorno de encargo é recusado);
// - contratos abrem com saldo LIMPO: a reconstrução deve começar no contrato de origem.

const crypto = require('node:crypto');
const {canonical} = require('../event-ledger');
const V = require('./validacao');

const VERSAO = '1.0.0';
const LIMPO = 'LIMPO';
const POLITICAS = Object.freeze(['proporcional', 'questionado_por_ultimo', 'questionado_primeiro']);
const TIPOS = Object.freeze(['lancamento', 'encargo', 'pagamento', 'capitalizacao', 'renegociacao', 'estorno']);

const etiqueta = (q, natureza) => q + '|' + natureza;
const origemDe = et => (et === LIMPO ? null : et.slice(0, et.lastIndexOf('|')));
const naturezaDe = et => (et === LIMPO ? null : et.slice(et.lastIndexOf('|') + 1));

function soma(mapa) {
  let s = 0n;
  for (const v of mapa.values()) s += v;
  return s;
}

// Rateio de "total" proporcional aos pesos, pelo método do maior resto.
// Desempate determinístico pela ordem alfabética da etiqueta.
function ratear(total, pesos) {
  const chaves = [...pesos.keys()].filter(k => pesos.get(k) > 0n).sort();
  const base = chaves.reduce((a, k) => a + pesos.get(k), 0n);
  if (base === 0n) V.falhar('Rateio sem base');
  const partes = new Map();
  const restos = [];
  let distribuido = 0n;
  for (const k of chaves) {
    const produto = total * pesos.get(k);
    const parte = produto / base;
    partes.set(k, parte);
    distribuido += parte;
    restos.push([k, produto % base]);
  }
  restos.sort((a, b) => (a[1] === b[1] ? (a[0] < b[0] ? -1 : 1) : (a[1] > b[1] ? -1 : 1)));
  let sobra = total - distribuido;
  for (let i = 0; sobra > 0n; i++, sobra--) partes.set(restos[i][0], partes.get(restos[i][0]) + 1n);
  return partes;
}

// Quanto sai de cada lote quando "total" é retirado da rubrica, segundo a política.
function retirar(lotes, total, politica) {
  const disponivel = soma(lotes);
  if (total > disponivel) V.falhar(`Saldo insuficiente na rubrica: pedido ${total}, disponível ${disponivel}`);
  const questionados = new Map([...lotes].filter(([k, v]) => k !== LIMPO && v > 0n));
  const limpo = lotes.get(LIMPO) || 0n;
  let saida;
  if (total === 0n) saida = new Map();
  else if (politica === 'proporcional') saida = ratear(total, lotes);
  else if (politica === 'questionado_por_ultimo') {
    const doLimpo = total < limpo ? total : limpo;
    saida = total - doLimpo > 0n ? ratear(total - doLimpo, questionados) : new Map();
    if (doLimpo > 0n) saida.set(LIMPO, doLimpo);
  } else {
    const somaQ = soma(questionados);
    if (total >= somaQ) {
      saida = new Map(questionados);
      if (total - somaQ > 0n) saida.set(LIMPO, total - somaQ);
    } else saida = ratear(total, questionados);
  }
  for (const [k, v] of saida) {
    const restante = (lotes.get(k) || 0n) - v;
    if (restante < 0n) V.falhar('Lote negativo (defeito interno)');
    if (restante === 0n) lotes.delete(k);
    else lotes.set(k, restante);
  }
  return saida;
}

function acrescentar(lotes, partes) {
  for (const [k, v] of partes) if (v > 0n) lotes.set(k, (lotes.get(k) || 0n) + v);
}

function validarEntrada(entrada) {
  if (!entrada || typeof entrada !== 'object') V.falhar('Entrada inválida');
  V.id(entrada.casoId, 'casoId');
  const politica = entrada.metodologia?.politica;
  if (!POLITICAS.includes(politica)) V.falhar('Política de redução obrigatória: ' + POLITICAS.join(', '));
  if (!Array.isArray(entrada.questionamentos) || !Array.isArray(entrada.contratos) || !Array.isArray(entrada.eventos)) {
    V.falhar('questionamentos, contratos e eventos devem ser listas');
  }
  const questionamentos = new Map();
  for (const q of entrada.questionamentos) {
    V.id(q.id, 'questionamento.id');
    if (q.id.includes('|') || q.id === LIMPO) V.falhar('Identificador de questionamento reservado');
    if (questionamentos.has(q.id)) V.falhar('Questionamento duplicado: ' + q.id);
    V.id(q.descricao, 'questionamento.descricao');
    V.evidencia(q.source);
    questionamentos.set(q.id, q);
  }
  const contratos = new Map();
  for (const c of entrada.contratos) {
    V.id(c.id, 'contrato.id');
    if (contratos.has(c.id)) V.falhar('Contrato duplicado: ' + c.id);
    const a = c.abertura || {};
    V.data(a.data, 'abertura.data');
    V.sequencia(a.sequencia);
    V.evidencia(a.source);
    const comp = a.componentes;
    if (!comp || Object.keys(comp).length !== V.COMPONENTES.length) V.falhar('Abertura deve informar as 8 rubricas');
    for (const k of V.COMPONENTES) V.centavos(comp[k], 'abertura.' + k);
    contratos.set(c.id, c);
  }
  const posicoes = new Set();
  const ids = new Set();
  const antes = (d1, s1, d2, s2) => d1 < d2 || (d1 === d2 && s1 < s2);
  for (const e of entrada.eventos) {
    V.id(e.id, 'evento.id');
    if (ids.has(e.id)) V.falhar('Evento duplicado: ' + e.id);
    ids.add(e.id);
    if (!TIPOS.includes(e.tipo)) V.falhar('Tipo de evento não suportado: ' + e.tipo);
    V.data(e.data);
    if (!Number.isSafeInteger(e.sequencia) || e.sequencia < 1) V.falhar('sequência do evento deve ser inteiro positivo');
    const pos = e.data + '#' + e.sequencia;
    if (posicoes.has(pos)) V.falhar('Posição ambígua no caso: ' + pos);
    posicoes.add(pos);
    V.evidencia(e.source);
    const c = contratos.get(e.contrato);
    if (!c) V.falhar('Contrato inexistente no evento ' + e.id);
    if (!antes(c.abertura.data, c.abertura.sequencia, e.data, e.sequencia)) V.falhar('Evento anterior à abertura do contrato: ' + e.id);
    if (e.tipo === 'renegociacao') {
      const destino = contratos.get(e.destino?.contrato);
      if (!destino || destino.id === c.id) V.falhar('Renegociação exige contrato de destino distinto: ' + e.id);
      if (!antes(destino.abertura.data, destino.abertura.sequencia, e.data, e.sequencia)) {
        V.falhar('Contrato de destino aberto depois da renegociação: ' + e.id);
      }
    }
    if (e.questionamento !== undefined) {
      if (e.tipo !== 'lancamento') V.falhar('Questionamento só pode marcar lançamento: ' + e.id);
      if (!questionamentos.has(e.questionamento)) V.falhar('Questionamento inexistente no evento ' + e.id);
    }
  }
  return {politica, questionamentos, contratos};
}

function listaDeRubricas(lista, nome) {
  if (!Array.isArray(lista) || !lista.length) V.falhar(nome + ' deve ser lista não vazia');
  const vistos = new Set();
  return lista.map(item => {
    const k = V.componente(item.componente);
    if (vistos.has(k)) V.falhar(nome + ' repete a rubrica ' + k);
    vistos.add(k);
    return [k, V.centavosPositivos(item.centavos, nome + '.centavos')];
  });
}

function rastrear(entrada) {
  const {politica, questionamentos, contratos} = validarEntrada(entrada);
  const saldos = new Map();
  const credito = new Map();
  // Ordem canônica (por id): a saída não depende da ordem em que as listas chegaram.
  const porId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  for (const c of [...contratos.values()].sort(porId)) {
    const porRubrica = new Map();
    for (const k of V.COMPONENTES) {
      const v = BigInt(c.abertura.componentes[k]);
      porRubrica.set(k, v > 0n ? new Map([[LIMPO, v]]) : new Map());
    }
    saldos.set(c.id, porRubrica);
    credito.set(c.id, 0n);
  }
  const metricas = new Map([...questionamentos.keys()].sort().map(q => [q, {
    lancado: 0n, reflexo: 0n, pagoDireto: 0n, pagoReflexo: 0n, estornado: 0n, devolvido: 0n
  }]));
  const lancamentos = new Map();
  const trilha = [];
  const lotes = (contrato, k) => saldos.get(contrato).get(k);

  function registrarMovimento(evento, partes, de, para) {
    for (const [et, v] of partes) {
      if (et === LIMPO || v === 0n) continue;
      trilha.push({
        evento: evento.id, tipo: evento.tipo, data: evento.data, sequencia: evento.sequencia,
        questionamento: origemDe(et), natureza: naturezaDe(et), centavos: String(v), de, para
      });
    }
  }

  function emAbertoPorQuestionamento() {
    const total = new Map([...questionamentos.keys()].map(q => [q, 0n]));
    for (const porRubrica of saldos.values()) {
      for (const mapa of porRubrica.values()) {
        for (const [et, v] of mapa) if (et !== LIMPO) total.set(origemDe(et), total.get(origemDe(et)) + v);
      }
    }
    return total;
  }

  function conferirConservacao(evento) {
    const aberto = emAbertoPorQuestionamento();
    for (const [q, m] of metricas) {
      const entrou = m.lancado + m.reflexo;
      const saiu = m.pagoDireto + m.pagoReflexo + m.estornado + aberto.get(q);
      if (entrou !== saiu) V.falhar(`Conservação violada em ${evento.id} para ${q}: ${entrou} != ${saiu}`);
    }
  }

  const ordenados = [...entrada.eventos].sort((a, b) => a.data.localeCompare(b.data) || a.sequencia - b.sequencia);
  for (const e of ordenados) {
    const local = {contrato: e.contrato};
    if (e.tipo === 'lancamento') {
      const k = V.componente(e.componente);
      const valor = V.centavosPositivos(e.centavos);
      const et = e.questionamento ? etiqueta(e.questionamento, 'direto') : LIMPO;
      acrescentar(lotes(e.contrato, k), new Map([[et, valor]]));
      lancamentos.set(e.id, {contrato: e.contrato, componente: k, etiqueta: et, valor, estornado: 0n});
      if (e.questionamento) metricas.get(e.questionamento).lancado += valor;
      registrarMovimento(e, new Map([[et, valor]]), null, {...local, componente: k});
    } else if (e.tipo === 'encargo') {
      const k = V.componente(e.componente);
      const valor = V.centavosPositivos(e.centavos);
      if (!Array.isArray(e.base) || !e.base.length || new Set(e.base).size !== e.base.length) V.falhar('Encargo exige base de rubricas sem repetição: ' + e.id);
      const pesos = new Map();
      for (const b of e.base) {
        for (const [et, v] of lotes(e.contrato, V.componente(b))) {
          const alvo = et === LIMPO ? LIMPO : etiqueta(origemDe(et), 'reflexo');
          pesos.set(alvo, (pesos.get(alvo) || 0n) + v);
        }
      }
      if (soma(pesos) === 0n) V.falhar('Encargo sobre base zerada: ' + e.id);
      const partes = ratear(valor, pesos);
      acrescentar(lotes(e.contrato, k), partes);
      for (const [et, v] of partes) if (et !== LIMPO) metricas.get(origemDe(et)).reflexo += v;
      registrarMovimento(e, partes, {...local, base: e.base}, {...local, componente: k});
    } else if (e.tipo === 'pagamento') {
      const valor = V.centavosPositivos(e.centavos);
      // Lista vazia, informada expressamente, significa: todo o valor vira crédito do devedor.
      const alocacao = Array.isArray(e.alocacao) && e.alocacao.length === 0 ? [] : listaDeRubricas(e.alocacao, 'alocacao');
      const alocado = alocacao.reduce((a, [, v]) => a + v, 0n);
      if (alocado > valor) V.falhar('Alocação maior que o pagamento: ' + e.id);
      for (const [k, v] of alocacao) {
        if (v > soma(lotes(e.contrato, k))) V.falhar(`Pagamento ${e.id} excede o saldo de ${k}`);
      }
      for (const [k, v] of alocacao) {
        const saida = retirar(lotes(e.contrato, k), v, politica);
        for (const [et, parte] of saida) {
          if (et === LIMPO) continue;
          const m = metricas.get(origemDe(et));
          if (naturezaDe(et) === 'direto') m.pagoDireto += parte;
          else m.pagoReflexo += parte;
        }
        registrarMovimento(e, saida, {...local, componente: k}, 'pago_pelo_devedor');
      }
      credito.set(e.contrato, credito.get(e.contrato) + valor - alocado);
    } else if (e.tipo === 'capitalizacao') {
      const k = V.componente(e.componente);
      if (k === 'principal') V.falhar('Capitalização deve partir de rubrica diferente do principal');
      const saida = retirar(lotes(e.contrato, k), V.centavosPositivos(e.centavos), politica);
      acrescentar(lotes(e.contrato, 'principal'), saida);
      registrarMovimento(e, saida, {...local, componente: k}, {...local, componente: 'principal'});
    } else if (e.tipo === 'renegociacao') {
      const pernas = listaDeRubricas(e.pernas, 'pernas');
      const destinoRubrica = V.componente(e.destino.componente);
      for (const [k, v] of pernas) {
        if (v > soma(lotes(e.contrato, k))) V.falhar(`Renegociação ${e.id} excede o saldo de ${k}`);
      }
      for (const [k, v] of pernas) {
        const saida = retirar(lotes(e.contrato, k), v, politica);
        acrescentar(lotes(e.destino.contrato, destinoRubrica), saida);
        registrarMovimento(e, saida, {...local, componente: k}, {contrato: e.destino.contrato, componente: destinoRubrica});
      }
    } else if (e.tipo === 'estorno') {
      const original = lancamentos.get(e.estornado);
      if (!original) V.falhar('Estorno sem lançamento anterior correspondente: ' + e.id);
      if (original.contrato !== e.contrato) V.falhar('Estorno em contrato diferente do lançamento: ' + e.id);
      const valor = V.centavosPositivos(e.centavos);
      if (original.estornado + valor > original.valor) V.falhar('Estorno excedente: ' + e.id);
      const mapa = lotes(e.contrato, original.componente);
      const noLote = mapa.get(original.etiqueta) || 0n;
      const abatido = valor < noLote ? valor : noLote;
      const devolvido = valor - abatido;
      if (abatido === noLote) mapa.delete(original.etiqueta);
      else mapa.set(original.etiqueta, noLote - abatido);
      credito.set(e.contrato, credito.get(e.contrato) + devolvido);
      original.estornado += valor;
      if (original.etiqueta !== LIMPO) {
        const m = metricas.get(origemDe(original.etiqueta));
        m.estornado += abatido;
        m.devolvido += devolvido;
        registrarMovimento(e, new Map([[original.etiqueta, abatido]]), {...local, componente: original.componente}, 'estornado');
      }
    }
    conferirConservacao(e);
  }

  return montarResultado(entrada, politica, questionamentos, saldos, credito, metricas, trilha);
}

function montarResultado(entrada, politica, questionamentos, saldos, credito, metricas, trilha) {
  const abertos = new Map([...questionamentos.keys()].map(q => [q, []]));
  const contratos = [];
  for (const [contrato, porRubrica] of saldos) {
    const componentes = {};
    const lotesSaida = {};
    for (const [k, mapa] of porRubrica) {
      componentes[k] = String(soma(mapa));
      if (mapa.size) lotesSaida[k] = Object.fromEntries([...mapa].sort().map(([et, v]) => [et, String(v)]));
      for (const [et, v] of mapa) {
        if (et !== LIMPO) abertos.get(origemDe(et)).push({contrato, componente: k, natureza: naturezaDe(et), centavos: String(v)});
      }
    }
    contratos.push({id: contrato, componentes, creditoCentavos: String(credito.get(contrato)), lotes: lotesSaida});
  }
  const resumo = [];
  for (const [q, m] of metricas) {
    const emAberto = abertos.get(q).reduce((a, x) => a + BigInt(x.centavos), 0n);
    const pago = m.pagoDireto + m.pagoReflexo;
    resumo.push({
      id: q, descricao: questionamentos.get(q).descricao,
      lancadoCentavos: String(m.lancado), reflexoCentavos: String(m.reflexo),
      pagoDiretoCentavos: String(m.pagoDireto), pagoReflexoCentavos: String(m.pagoReflexo),
      pagoTotalCentavos: String(pago), estornadoCentavos: String(m.estornado), devolvidoCentavos: String(m.devolvido),
      restituivelLiquidoCentavos: String(pago - m.devolvido),
      emAbertoCentavos: String(emAberto), emAberto: abertos.get(q),
      impactoTotalCentavos: String(m.lancado + m.reflexo - m.estornado),
      alertas: pago - m.devolvido < 0n ? ['devolucao_maior_que_pagamento_rastreado'] : []
    });
  }
  return {
    versaoMotor: VERSAO,
    metodologia: {id: 'rastreio-por-lotes', politica},
    certificado: certificado(entrada),
    status: 'rastreio_concluido',
    liberacaoProfissional: false,
    natureza: 'cálculo de apoio — conclusões dependem de revisão do profissional habilitado',
    questionamentos: resumo,
    contratos,
    trilha
  };
}

// Impressão digital da entrada + versão do motor: mesmo conteúdo, mesmo certificado,
// independentemente da ordem em que as listas foram enviadas.
function certificado(entrada) {
  const porId = (a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);
  const normalizada = {
    ...entrada,
    questionamentos: [...(entrada.questionamentos || [])].sort(porId),
    contratos: [...(entrada.contratos || [])].sort(porId),
    eventos: [...(entrada.eventos || [])].sort((a, b) =>
      String(a.data).localeCompare(String(b.data)) || a.sequencia - b.sequencia || porId(a, b))
  };
  return crypto.createHash('sha256').update(canonical({versaoMotor: VERSAO, entrada: normalizada})).digest('hex');
}

// Roda as três políticas e mostra se o resultado depende da escolha metodológica.
function sensibilidade(entrada) {
  const porPolitica = {};
  for (const p of POLITICAS) porPolitica[p] = rastrear({...entrada, metodologia: {...entrada.metodologia, politica: p}});
  const questionamentos = porPolitica[POLITICAS[0]].questionamentos.map(q => {
    const campos = {};
    for (const campo of ['pagoTotalCentavos', 'emAbertoCentavos', 'reflexoCentavos', 'restituivelLiquidoCentavos']) {
      const valores = POLITICAS.map(p => BigInt(porPolitica[p].questionamentos.find(x => x.id === q.id)[campo]));
      const min = valores.reduce((a, b) => (b < a ? b : a));
      const max = valores.reduce((a, b) => (b > a ? b : a));
      campos[campo] = {minimo: String(min), maximo: String(max),
        porPolitica: Object.fromEntries(POLITICAS.map((p, i) => [p, String(valores[i])]))};
    }
    const dependeDaPolitica = Object.values(campos).some(c => c.minimo !== c.maximo);
    return {id: q.id, dependeDaPolitica, ...campos};
  });
  return {versaoMotor: VERSAO, certificado: certificado({...entrada, metodologia: {...entrada.metodologia, politica: '*'}}), questionamentos};
}

// Indícios (não conclusões) de cobrança em duplicidade: mesmo contrato, rubrica e valor,
// em datas próximas. Cada par exige conferência documental.
function indiciosDeDuplicidade(entrada, opcoes = {}) {
  const janela = opcoes.janelaDias ?? 3;
  if (!Number.isSafeInteger(janela) || janela < 0 || janela > 60) V.falhar('janelaDias deve ser inteiro entre 0 e 60');
  const lancs = (entrada.eventos || []).filter(e => e.tipo === 'lancamento')
    .sort((a, b) => a.data.localeCompare(b.data) || a.sequencia - b.sequencia);
  const dia = d => Date.parse(d + 'T00:00:00Z') / 86400000;
  const indicios = [];
  for (let i = 0; i < lancs.length; i++) {
    for (let j = i + 1; j < lancs.length; j++) {
      const a = lancs[i];
      const b = lancs[j];
      if (dia(b.data) - dia(a.data) > janela) break;
      if (a.contrato === b.contrato && a.componente === b.componente && a.centavos === b.centavos) {
        indicios.push({
          eventos: [a.id, b.id], contrato: a.contrato, componente: a.componente, centavos: a.centavos,
          intervaloDias: dia(b.data) - dia(a.data),
          mesmoDocumento: a.source?.documentId === b.source?.documentId && a.source?.page === b.source?.page,
          natureza: 'indício — exige conferência documental antes de qualquer conclusão'
        });
      }
    }
  }
  return indicios;
}

module.exports = Object.freeze({VERSAO, LIMPO, POLITICAS, TIPOS, ratear, rastrear, sensibilidade, certificado, indiciosDeDuplicidade});
