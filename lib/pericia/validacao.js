'use strict';
// Validadores comuns do LEX Pericial. Toda entrada inválida falha fechado.

const COMPONENTES = Object.freeze([
  'principal', 'juros_remuneratorios', 'juros_mora', 'multa',
  'tarifas', 'seguros', 'tributos', 'outros'
]);

function falhar(mensagem) {
  throw new Error(mensagem);
}

function centavos(v, nome = 'centavos') {
  if (typeof v !== 'string' || !/^(0|[1-9]\d{0,17})$/.test(v)) falhar(nome + ' deve ser texto inteiro não negativo');
  return BigInt(v);
}

function centavosPositivos(v, nome = 'centavos') {
  const c = centavos(v, nome);
  if (c === 0n) falhar(nome + ' deve ser maior que zero');
  return c;
}

function id(v, nome = 'identificador') {
  if (typeof v !== 'string' || !v.trim()) falhar(nome + ' obrigatório');
  return v;
}

function data(v, nome = 'data') {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
      new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) !== v) {
    falhar(nome + ' inválida');
  }
  return v;
}

function sequencia(v) {
  if (!Number.isSafeInteger(v) || v < 0) falhar('sequência deve ser inteiro não negativo');
  return v;
}

// Evidência mínima: documento, versão, página e revisão humana identificada.
function evidencia(v) {
  if (!v || typeof v !== 'object' || v.reviewed !== true || !Number.isSafeInteger(v.page) || v.page < 1) {
    falhar('Evidência não revisada ou página ausente');
  }
  id(v.documentId, 'documentId');
  id(v.version, 'version');
  id(v.reviewer, 'reviewer');
  return v;
}

function componente(v) {
  if (!COMPONENTES.includes(v)) falhar('Componente inválido: ' + v);
  return v;
}

module.exports = Object.freeze({COMPONENTES, falhar, centavos, centavosPositivos, id, data, sequencia, evidencia, componente});
