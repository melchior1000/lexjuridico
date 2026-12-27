'use strict';
// Onde o servidor do LEX está rodando (Render ou Railway), sem amarrar o código a um só.
// Cada hospedagem informa o próprio endereço e o commit por variáveis que ela mesma cria.
function enderecoPublico(env = process.env) {
  const manual = String(env.LEX_SERVIDOR_URL || env.LEX_PUBLIC_URL || '').trim();
  if (manual) return manual.replace(/\/+$/, '');
  if (env.RENDER_EXTERNAL_URL) return String(env.RENDER_EXTERNAL_URL).replace(/\/+$/, '');
  const dominio = String(env.RAILWAY_PUBLIC_DOMAIN || '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  return dominio ? 'https://' + dominio : '';
}
function commitNoAr(env = process.env) {
  return String(env.RENDER_GIT_COMMIT || env.RAILWAY_GIT_COMMIT_SHA || '').slice(0, 7) || null;
}
function emProducao(env = process.env) {
  return env.NODE_ENV === 'production' || !!env.RENDER || !!env.RAILWAY_ENVIRONMENT || !!env.RAILWAY_ENVIRONMENT_NAME;
}
function nomeHospedagem(env = process.env) {
  if (env.RAILWAY_ENVIRONMENT || env.RAILWAY_ENVIRONMENT_NAME || env.RAILWAY_PUBLIC_DOMAIN) return 'railway';
  if (env.RENDER || env.RENDER_EXTERNAL_URL) return 'render';
  return 'local';
}
module.exports = { enderecoPublico, commitNoAr, emProducao, nomeHospedagem };
