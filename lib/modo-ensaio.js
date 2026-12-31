'use strict';
// Modo ensaio (LEX_ENSAIO=1): uma cópia do LEX numa hospedagem nova para provar que ela serve,
// sem disputar o Telegram com o LEX no ar e sem mexer nos dados do escritório.
//  - lê o banco normalmente (16 processos, senha, segredo das sessões);
//  - recusa, antes de sair do servidor, toda gravação no banco, exceto uma linha de controle
//    (config.LEX_ENSAIO_STATUS) com o "batimento" da cópia, para conferir de fora se ela
//    ficou ligada e se alcançou o banco e o Telegram;
//  - não lê nem manda mensagens no Telegram: só pergunta ao Telegram quem é o robô (getMe),
//    o que não consome mensagens nem atrapalha o LEX no ar.
const { rowsFromResult } = require('./supabase');

const CHAVE_STATUS = 'LEX_ENSAIO_STATUS';
const ativo = (env = process.env) => env.LEX_ENSAIO === '1';

function ehLinhaDeControle(table, data, query) {
  if (table !== 'config') return false;
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const chaves = Object.keys(data);
    if (data.chave !== undefined && data.chave !== CHAVE_STATUS) return false;
    if (chaves.some(k => !['chave', 'valor'].includes(k))) return false;
  }
  if (query && query.chave !== undefined) return query.chave === 'eq.' + CHAVE_STATUS;
  return !!(data && data.chave === CHAVE_STATUS);
}

function protegerBanco(request, env = process.env) {
  if (!ativo(env)) return request;
  const protegido = async (method, table, data, query, headers) => {
    const m = String(method || 'GET').toUpperCase();
    if (m === 'GET' || m === 'HEAD') return request(method, table, data, query, headers);
    if ((m === 'POST' || m === 'PATCH') && ehLinhaDeControle(table, data, query)) return request(method, table, data, query, headers);
    return { ok: false, status: 423, body: { message: 'Modo ensaio: gravação no banco bloqueada.' } };
  };
  if (request.jsonFields) protegido.jsonFields = true;
  return protegido;
}

async function checarTelegram({ token, requestJson }) {
  if (!token) return { ok: false, motivo: 'sem_token' };
  try {
    const r = await requestJson('https://api.telegram.org/bot' + token + '/getMe', { timeoutMs: 15000 });
    return { ok: !!(r && r.ok), robo: r && r.result ? r.result.username || null : null };
  } catch (e) { return { ok: false, motivo: String(e && e.message || e).slice(0, 120) }; }
}

async function gravarBatimento({ request, estado }) {
  const valor = JSON.stringify(estado);
  const rows = rowsFromResult(await request('PATCH', 'config', { valor }, { chave: 'eq.' + CHAVE_STATUS }, { Prefer: 'return=representation' }), 'Batimento do ensaio');
  if (rows.length) return true;
  const r = await request('POST', 'config', { chave: CHAVE_STATUS, valor }, {}, { Prefer: 'return=minimal' });
  return !!(r && r.ok);
}

module.exports = { ativo, protegerBanco, checarTelegram, gravarBatimento, CHAVE_STATUS_ENSAIO: CHAVE_STATUS };
