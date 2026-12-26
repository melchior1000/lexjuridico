'use strict';
// Segredo que assina as sessões do LEX (AUTH_SECRET).
//
// Sem ele fixo, cada reinício do servidor gera um segredo novo e derruba todos os logins.
// No Render gratuito o servidor reinicia sozinho, então isso acontece várias vezes por semana.
// Ordem: 1) variável AUTH_SECRET do servidor, se existir; 2) o segredo guardado no banco
// (tabela config, que só o servidor lê); 3) na primeira vez, o LEX sorteia um e guarda.
// Nunca troca um segredo que já está no banco e nunca escreve o segredo no registro.
const crypto = require('crypto');
const { rowsFromResult } = require('./supabase');

const CHAVE = 'AUTH_SECRET_LEX';
const valido = s => typeof s === 'string' && /^[0-9a-f]{64,256}$/i.test(s);

async function carregarSegredoSessao({ request, gerar = () => crypto.randomBytes(32).toString('hex') }) {
  const ler = async () => {
    const rows = rowsFromResult(await request('GET', 'config', null, { chave: 'eq.' + CHAVE, select: 'valor', limit: '1' }), 'Ler segredo de sessão');
    return rows[0] ? rows[0].valor : undefined;
  };
  const atual = await ler();
  if (valido(atual)) return { segredo: atual, origem: 'banco' };
  // Valor estranho no banco: não sobrescreve (pode ser obra de alguém); fica no temporário e avisa.
  if (atual !== undefined && atual !== null && atual !== '') throw new Error('o valor guardado no banco não tem o formato esperado');
  const novo = gerar();
  if (!valido(novo)) throw new Error('segredo sorteado fora do formato');
  // Se outra cópia do servidor gravou primeiro (troca de versão), o banco recusa a repetida
  // (chave única) e as duas passam a usar o mesmo segredo, lido de volta abaixo.
  await request('POST', 'config', { chave: CHAVE, valor: novo }, {}, { Prefer: 'return=minimal' }).catch(() => null);
  const gravado = await ler();
  if (valido(gravado)) return { segredo: gravado, origem: gravado === novo ? 'criado' : 'banco' };
  throw new Error('o banco não confirmou o segredo');
}

module.exports = { carregarSegredoSessao, CHAVE_SEGREDO_SESSAO: CHAVE, segredoValido: valido };
