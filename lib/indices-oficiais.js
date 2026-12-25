'use strict';
// Índices oficiais do Banco Central (SGS, público e gratuito) para a planilha de dívida.
// Guarda cada série por 12 h. Se o Banco Central não responder, serve a última consulta boa e diz a data;
// sem nenhuma consulta boa, recusa. Nunca devolve número estimado.
const {INDICES, PRIMEIRO_MES} = require('./calculo-divida');
const VALIDADE = 12 * 60 * 60 * 1000;

function mesAtualBrasilia(ms) {
  return new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit'}).format(new Date(ms)).slice(0, 7);
}
function lerSerie(dados, mesAtual) {
  if (!Array.isArray(dados)) throw new Error('resposta sem lista');
  const valores = {};
  for (const d of dados) {
    const m = /^01\/(\d{2})\/(\d{4})$/.exec(String(d && d.data || ''));
    const texto = String(d && d.valor || '').trim();
    if (!m || !/^-?\d+(\.\d+)?$/.test(texto)) throw new Error('resposta em formato inesperado');
    const ym = `${m[2]}-${m[1]}`;
    if (ym < mesAtual) valores[ym] = Number(texto); // o mês corrente vem parcial
  }
  if (!Object.keys(valores).length) throw new Error('série vazia');
  return valores;
}
function createIndicesOficiais({fetchImpl = globalThis.fetch, agora = Date.now, log = () => {}} = {}) {
  const guardadas = new Map(), emCurso = new Map();
  async function baixar(indice) {
    const [ano, mes] = PRIMEIRO_MES.split('-');
    const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${INDICES[indice].serie}/dados?formato=json&dataInicial=01/${mes}/${ano}`;
    const r = await fetchImpl(url, {headers: {Accept: 'application/json'}, signal: AbortSignal.timeout(20000)});
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const item = {valores: lerSerie(await r.json(), mesAtualBrasilia(agora())), em: agora()};
    guardadas.set(indice, item);
    return item;
  }
  async function obter(nome) {
    const indice = String(nome || '').toLowerCase();
    if (!Object.hasOwn(INDICES, indice)) throw Object.assign(new Error('Índice desconhecido.'), {statusCode: 400});
    let item = guardadas.get(indice), desatualizado = false;
    if (!item || agora() - item.em > VALIDADE) {
      if (!emCurso.has(indice)) emCurso.set(indice, baixar(indice).finally(() => emCurso.delete(indice)));
      try { item = await emCurso.get(indice); }
      catch (e) {
        log('[Índices] ' + indice + ': ' + (e && e.message || e));
        if (!item) throw Object.assign(new Error('O Banco Central não respondeu agora. Sem o índice oficial a conta não é feita. Tente de novo em alguns minutos.'), {statusCode: 503});
        desatualizado = true;
      }
    }
    return {indice, nome: INDICES[indice].nome, serie: INDICES[indice].serie, fonte: INDICES[indice].fonte, consultado_em: new Date(item.em).toISOString(), desatualizado, valores: item.valores};
  }
  return {obter};
}
module.exports = {createIndicesOficiais, lerSerie};
