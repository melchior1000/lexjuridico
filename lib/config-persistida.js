'use strict';
// Leitura da configuração gravada no banco (WhatsApp, PJe, contas da equipe...).
// Auditoria 01/12/2026: a leitura antiga não distinguia "não existe" de "o banco falhou".
// Com o banco oscilando na subida do servidor, a configuração caía no padrão (WhatsApp
// desligado, OABs vazias, lista de contas vazia) sem aviso, até alguém mexer.

// Resultado: {ok:true, valor:<objeto|null>} ou {ok:false, erro:'...'}.
async function lerConfigPersistida(request, tabela, chave) {
  let r;
  try {
    r = await request('GET', tabela, null, {chave: 'eq.' + chave, order: 'atualizado_em.desc', limit: '1'}, null);
  } catch (e) {
    return {ok: false, erro: String(e?.message || e)};
  }
  if (!r || r.ok !== true || !Array.isArray(r.body)) {
    return {ok: false, erro: r?.erro || ('HTTP ' + (r?.status ?? 0))};
  }
  const linha = r.body[0];
  if (!linha || linha.valor == null || linha.valor === '') return {ok: true, valor: null};
  let valor = linha.valor;
  if (typeof valor === 'string') {
    try { valor = JSON.parse(valor); } catch { return {ok: false, erro: 'configuração "' + chave + '" ilegível'}; }
  }
  return {ok: true, valor};
}

// Tenta até conseguir: falha do banco não vira "desligado para sempre".
// Esperas crescentes; a última se repete. Devolve a Promise do primeiro sucesso.
function carregarComNovaTentativa({ler, aplicar, agendar = setTimeout, log = console.warn,
  esperasMs = [30e3, 60e3, 120e3, 300e3, 600e3], rotulo = 'configuração'}) {
  let tentativa = 0;
  return new Promise(resolve => {
    const vez = async () => {
      let r;
      try { r = await ler(); } catch (e) { r = {ok: false, erro: String(e?.message || e)}; }
      if (r && r.ok) {
        try { await aplicar(r.valor); } catch (e) { log('[config] ' + rotulo + ' lida, mas não aplicada: ' + (e?.message || e)); }
        resolve({ok: true, tentativas: tentativa + 1});
        return;
      }
      const espera = esperasMs[Math.min(tentativa, esperasMs.length - 1)];
      tentativa++;
      log('[config] banco indisponível ao ler ' + rotulo + ' (' + (r?.erro || 'sem detalhe') +
        '); nova tentativa em ' + Math.round(espera / 1000) + ' s.');
      agendar(vez, espera);
    };
    vez();
  });
}

// Registro de aviso sem inundar o log: o mesmo motivo só é repetido após o intervalo.
function criarAvisoComIntervalo({intervaloMs = 10 * 60 * 1000, agora = () => Date.now(), log = console.warn} = {}) {
  const ultimo = new Map();
  return function avisar(chave, mensagem) {
    const t = agora();
    if (ultimo.has(chave) && t - ultimo.get(chave) < intervaloMs) return false;
    ultimo.set(chave, t);
    log(mensagem);
    return true;
  };
}

module.exports = {lerConfigPersistida, carregarComNovaTentativa, criarAvisoComIntervalo};
