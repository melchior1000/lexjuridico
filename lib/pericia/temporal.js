'use strict';
// Registro temporal do LEX Pericial: índices, normas, calendários e metodologias
// versionados por VIGÊNCIA (a que datas a versão se aplica) e por CONHECIMENTO
// (desde quando a versão estava registrada/publicada).
//
// Perguntas que o registro responde, sempre com fonte e hash:
// - qual versão vigia na data do fato?                       resolver(..., data)
// - qual versão o perito conhecia em determinada data?       resolver(..., data, {conhecidoAte})
// Regras: somente acréscimo; nada é alterado ou apagado. Correção de índice entra como
// nova versão com "conhecidoEm" posterior. Ausência de versão falha fechado.

const crypto = require('node:crypto');
const {canonical} = require('../event-ledger');

const TIPOS = Object.freeze(['indice', 'norma', 'calendario', 'metodologia']);

function falhar(mensagem) {
  throw new Error(mensagem);
}

function data(v, nome) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
      new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) !== v) {
    falhar(nome + ' deve ser data AAAA-MM-DD válida');
  }
  return v;
}

function texto(v, nome) {
  if (typeof v !== 'string' || !v.trim()) falhar(nome + ' obrigatório');
  return v;
}

function congelar(v) {
  if (v && typeof v === 'object') {
    for (const k of Object.keys(v)) congelar(v[k]);
    return Object.freeze(v);
  }
  return v;
}

function copiaJson(v) {
  const s = JSON.stringify(v);
  if (s === undefined) falhar('Valor deve ser serializável');
  return JSON.parse(s);
}

function sha256(v) {
  return crypto.createHash('sha256').update(canonical(v)).digest('hex');
}

function sobrepoe(a, b) {
  const fimA = a.vigenciaFim || '9999-12-31';
  const fimB = b.vigenciaFim || '9999-12-31';
  return a.vigenciaInicio <= fimB && b.vigenciaInicio <= fimA;
}

function criarRegistro() {
  const entradas = [];

  function registrar(entrada) {
    if (!entrada || typeof entrada !== 'object') falhar('Entrada inválida');
    const tipo = entrada.tipo;
    if (!TIPOS.includes(tipo)) falhar('Tipo deve ser: ' + TIPOS.join(', '));
    const corpo = {
      tipo,
      chave: texto(entrada.chave, 'chave'),
      versao: texto(entrada.versao, 'versao'),
      vigenciaInicio: data(entrada.vigenciaInicio, 'vigenciaInicio'),
      vigenciaFim: entrada.vigenciaFim == null ? null : data(entrada.vigenciaFim, 'vigenciaFim'),
      conhecidoEm: data(entrada.conhecidoEm, 'conhecidoEm'),
      valor: copiaJson(entrada.valor),
      fonte: {
        descricao: texto(entrada.fonte?.descricao, 'fonte.descricao'),
        referencia: texto(entrada.fonte?.referencia, 'fonte.referencia')
      }
    };
    if (corpo.vigenciaFim && corpo.vigenciaFim < corpo.vigenciaInicio) falhar('Vigência invertida');
    const mesmas = entradas.filter(e => e.tipo === tipo && e.chave === corpo.chave);
    if (mesmas.some(e => e.versao === corpo.versao)) falhar('Versão já registrada: ' + corpo.versao);
    // Duas versões conhecidas na mesma data não podem disputar a mesma vigência.
    if (mesmas.some(e => e.conhecidoEm === corpo.conhecidoEm && sobrepoe(e, corpo))) {
      falhar('Vigência sobreposta com versão conhecida na mesma data');
    }
    const registro = congelar({...corpo, ordem: entradas.length, hash: sha256(corpo)});
    entradas.push(registro);
    return registro;
  }

  // Versão vigente em "dataFato", entre as conhecidas até "conhecidoAte" (padrão: todas).
  function resolver(tipo, chave, dataFato, opcoes = {}) {
    data(dataFato, 'data do fato');
    const limite = opcoes.conhecidoAte == null ? '9999-12-31' : data(opcoes.conhecidoAte, 'conhecidoAte');
    const candidatas = entradas.filter(e =>
      e.tipo === tipo && e.chave === chave && e.conhecidoEm <= limite &&
      e.vigenciaInicio <= dataFato && (e.vigenciaFim == null || dataFato <= e.vigenciaFim));
    if (!candidatas.length) {
      falhar(`Sem versão de ${tipo} "${chave}" vigente em ${dataFato}` +
        (opcoes.conhecidoAte ? ` conhecida até ${opcoes.conhecidoAte}` : ''));
    }
    candidatas.sort((a, b) => b.conhecidoEm.localeCompare(a.conhecidoEm) || b.ordem - a.ordem);
    return candidatas[0];
  }

  function historico(tipo, chave) {
    return entradas.filter(e => e.tipo === tipo && e.chave === chave);
  }

  function exportar() {
    const lista = entradas.map(e => e);
    return {entradas: lista, hash: sha256(lista.map(e => e.hash))};
  }

  return Object.freeze({registrar, resolver, historico, exportar});
}

// Recria um registro a partir de uma exportação, recusando qualquer adulteração.
function importarRegistro(exportado) {
  const registro = criarRegistro();
  for (const e of exportado?.entradas || []) {
    const corpo = {...e};
    delete corpo.ordem;
    delete corpo.hash;
    const novo = registro.registrar(corpo);
    if (novo.hash !== e.hash) falhar('Hash divergente na versão ' + corpo.versao + ' de ' + corpo.chave);
  }
  if (registro.exportar().hash !== exportado.hash) falhar('Hash do registro divergente');
  return registro;
}

module.exports = Object.freeze({TIPOS, criarRegistro, importarRegistro});
