'use strict';
// Caderno de evidências do LEX Pericial: integridade documental, revisão humana,
// histórico de versões e trilha de auditoria encadeada por hash.
//
// Reaproveita o que o LEX já tem:
// - lib/document-gate.js : recebimento, SHA-256 e quarentena de documento ilegível;
// - lib/event-ledger.js  : trilha append-only com hash encadeado e verificação.
//
// Regras:
// - documento é identificado pelo SHA-256 do conteúdo; nova versão só se o conteúdo mudar;
//   versões anteriores nunca são apagadas;
// - evidência só existe depois de revisão humana identificada sobre página de versão
//   específica; documento em quarentena não gera evidência;
// - o motor só aceita entrada cujas evidências existam no caderno com o mesmo hash;
// - cada registro, revisão e cálculo entra na trilha; adulteração é detectável.

const crypto = require('node:crypto');
const gate = require('../document-gate');
const ledger = require('../event-ledger');
const V = require('./validacao');

function sha256Texto(texto) {
  return crypto.createHash('sha256').update(String(texto)).digest('hex');
}

function criarCaderno({casoId, relogio} = {}) {
  V.id(casoId, 'casoId');
  const agora = typeof relogio === 'function' ? relogio : () => new Date();
  const documentos = new Map(); // documentId -> [versões]
  const revisoes = new Map(); // chave doc#versão#página#revisor -> revisão
  let trilha = [];
  let contador = 0;

  function anotar(tipo, dados) {
    contador += 1;
    const quando = agora();
    trilha = [...trilha, ledger.append(trilha, {
      event_id: casoId + ':' + contador,
      event_type: tipo,
      case_id: casoId,
      actor_type: dados.ator ? 'human' : 'system',
      actor_id: dados.ator || 'LEX Pericial',
      occurred_at: quando.toISOString(),
      document_id: dados.documentId || null,
      document_version_id: dados.versao || null,
      result: dados.resultado || 'ok',
      payload: dados.payload || null
    })];
  }

  function registrarDocumento({documentId, bytes, nome, mime, origem = 'upload', ator, qualidade} = {}) {
    V.id(documentId, 'documentId');
    V.id(ator, 'ator');
    if (!Buffer.isBuffer(bytes) || bytes.length === 0) V.falhar('Documento sem conteúdo');
    const recebido = gate.receive({
      case_id: casoId, document_id: documentId, source: origem, name: nome, mime_type: mime,
      bytes, quality: qualidade, now: agora()
    });
    const versoes = documentos.get(documentId) || [];
    const igual = versoes.find(v => v.sha256 === recebido.sha256);
    if (igual) return igual; // idempotente: mesmo conteúdo, mesma versão
    const versao = Object.freeze({
      documentId, versao: String(versoes.length + 1), sha256: recebido.sha256, nome: recebido.original_name,
      mime: recebido.mime_type, tamanho: bytes.length, status: recebido.status, produtivo: recebido.productive,
      registradoPor: ator, registradoEm: recebido.received_at,
      versaoAnterior: versoes.length ? versoes[versoes.length - 1].sha256 : null
    });
    documentos.set(documentId, [...versoes, versao]);
    anotar('pericia.documento.registrado', {
      ator, documentId, versao: versao.versao, resultado: versao.status,
      payload: {sha256: versao.sha256, versaoAnterior: versao.versaoAnterior, tamanho: versao.tamanho}
    });
    return versao;
  }

  function versaoDe(documentId, versao) {
    const v = (documentos.get(documentId) || []).find(x => x.versao === versao);
    if (!v) V.falhar(`Documento ${documentId} versão ${versao} não registrado`);
    return v;
  }

  // Revisão humana de um trecho: devolve a referência de evidência aceita pelos motores.
  function revisarTrecho({documentId, versao, pagina, trecho, revisor, observacao} = {}) {
    V.id(revisor, 'revisor');
    if (!Number.isSafeInteger(pagina) || pagina < 1) V.falhar('Página deve ser inteiro positivo');
    V.id(trecho, 'trecho');
    const v = versaoDe(documentId, versao);
    gate.assertProductive({status: v.status, productive: v.produtivo});
    const revisao = Object.freeze({
      documentId, version: v.versao, page: pagina, reviewed: true, reviewer: revisor,
      sha256: v.sha256, trechoSha256: sha256Texto(trecho), observacao: observacao || null
    });
    const chave = [documentId, v.versao, pagina, revisor].join('#');
    revisoes.set(chave, revisao);
    anotar('pericia.evidencia.revisada', {
      ator: revisor, documentId, versao: v.versao,
      payload: {pagina, sha256: v.sha256, trechoSha256: revisao.trechoSha256}
    });
    return revisao;
  }

  // Confere que a evidência citada existe no caderno, com o mesmo conteúdo e revisor.
  function verificarEvidencia(ref) {
    V.evidencia(ref);
    const v = versaoDe(ref.documentId, ref.version);
    const revisao = revisoes.get([ref.documentId, ref.version, ref.page, ref.reviewer].join('#'));
    if (!revisao) V.falhar(`Sem revisão registrada: ${ref.documentId} v${ref.version} p.${ref.page} por ${ref.reviewer}`);
    if (ref.sha256 !== undefined && ref.sha256 !== v.sha256) V.falhar('Hash da evidência diverge do documento registrado');
    return true;
  }

  // Confere TODAS as evidências de uma entrada do motor de rastreio antes do cálculo.
  function verificarEntrada(entrada) {
    const refs = [
      ...(entrada.questionamentos || []).map(q => q.source),
      ...(entrada.contratos || []).map(c => c.abertura?.source),
      ...(entrada.eventos || []).map(e => e.source)
    ];
    refs.forEach(verificarEvidencia);
    return {evidenciasConferidas: refs.length};
  }

  function registrarCalculo(resultado, {ator} = {}) {
    V.id(resultado?.certificado, 'certificado');
    anotar('pericia.calculo.executado', {
      ator,
      payload: {
        certificado: resultado.certificado, versaoMotor: resultado.versaoMotor,
        metodologia: resultado.metodologia || null, status: resultado.status
      }
    });
  }

  function historicoDocumento(documentId) {
    return [...(documentos.get(documentId) || [])];
  }

  function exportarTrilha() {
    return [...trilha];
  }

  return Object.freeze({
    registrarDocumento, revisarTrecho, verificarEvidencia, verificarEntrada,
    registrarCalculo, historicoDocumento, exportarTrilha
  });
}

function verificarTrilha(trilha) {
  return ledger.verify(trilha);
}

module.exports = Object.freeze({criarCaderno, verificarTrilha});
