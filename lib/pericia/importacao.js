'use strict';
// Importação documental modular do LEX Pericial.
//
// Fluxo: documento registrado no caderno (hash) -> adaptador lê -> CANDIDATOS
// pendentes de revisão -> pessoa aprova (escolhendo tipo e rubrica) -> evento do motor
// com evidência revisada. Nada entra no cálculo sem aprovação humana; a classificação
// automática é apenas sugestão e nunca é usada sem confirmação.
//
// Adaptadores desta versão (sem dependência nova e sem infraestrutura nova):
//   csv-extrato-br  : CSV com ";" e colunas data;descricao;valor (valor 1.234,56)
//   ofx             : extrato OFX (STMTTRN: DTPOSTED, TRNAMT, FITID, MEMO/NAME)
//   pdf-texto       : texto de PDF via lib/document-reader.js (pdf-parse, já no LEX);
//                     linhas "dd/mm/aaaa ... valor"; página informada na revisão.
// Um adaptador novo só precisa de {id, versao, formatos, analisar(buffer)}.

const crypto = require('node:crypto');
const V = require('./validacao');

const SUGESTOES = Object.freeze([
  [/SEGURO|PRESTAMISTA/i, 'seguros'],
  [/\bIOF\b|IMPOSTO/i, 'tributos'],
  [/TARIFA|\bTAR\b|CESTA|PACOTE DE SERV/i, 'tarifas'],
  [/MORA/i, 'juros_mora'],
  [/MULTA/i, 'multa'],
  [/JUROS|ENCARGO/i, 'juros_remuneratorios']
]);

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

// "1.234,56" / "-1234,56" / "1234" -> centavos com sinal (BigInt). Exato ou recusado.
function valorBrasileiro(texto) {
  const t = String(texto).trim().replace(/^R\$\s*/, '');
  const m = /^(-?)(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?$/.exec(t);
  if (!m) V.falhar('Valor fora do padrão brasileiro: ' + texto);
  const inteiro = m[2].replace(/\./g, '');
  const c = BigInt(inteiro) * 100n + BigInt((m[3] || '').padEnd(2, '0'));
  return m[1] ? -c : c;
}

function dataBrasileira(texto) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(texto).trim());
  if (!m) V.falhar('Data fora do padrão dd/mm/aaaa: ' + texto);
  return V.data(`${m[3]}-${m[2]}-${m[1]}`);
}

function textoUtf8(buffer) {
  const t = buffer.toString('utf8');
  if (t.includes('�')) V.falhar('Codificação inválida: o arquivo não está em UTF-8');
  return t;
}

const semAcento = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const csvExtratoBr = Object.freeze({
  id: 'csv-extrato-br', versao: '1', formatos: ['text/csv'],
  analisar(buffer) {
    const linhas = textoUtf8(buffer).split(/\r?\n/);
    const cabecalho = (linhas[0] || '').split(';').map(semAcento);
    const col = nome => cabecalho.indexOf(nome);
    if (col('data') < 0 || col('descricao') < 0 || col('valor') < 0) V.falhar('CSV sem colunas data;descricao;valor');
    const saida = [];
    const erros = [];
    for (let i = 1; i < linhas.length; i++) {
      if (!linhas[i].trim()) continue;
      const partes = linhas[i].split(';');
      try {
        saida.push({
          data: dataBrasileira(partes[col('data')]), descricao: String(partes[col('descricao')] || '').trim(),
          valor: valorBrasileiro(partes[col('valor')]), pagina: null, linha: i + 1, textoOriginal: linhas[i]
        });
      } catch (erro) {
        erros.push(`linha ${i + 1}: ${erro.message}`);
      }
    }
    if (erros.length) V.falhar('Importação recusada (nenhuma linha aproveitada): ' + erros.join('; '));
    return saida;
  }
});

const ofx = Object.freeze({
  id: 'ofx', versao: '1', formatos: ['application/x-ofx'],
  analisar(buffer) {
    const texto = textoUtf8(buffer);
    const blocos = texto.split(/<STMTTRN>/i).slice(1).map(b => b.split(/<\/STMTTRN>/i)[0]);
    if (!blocos.length) V.falhar('OFX sem lançamentos (STMTTRN)');
    const campo = (bloco, nome) => {
      const m = new RegExp('<' + nome + '>([^<\\r\\n]*)', 'i').exec(bloco);
      return m ? m[1].trim() : '';
    };
    const fitids = new Set();
    return blocos.map((b, i) => {
      const d = campo(b, 'DTPOSTED');
      if (!/^\d{8}/.test(d)) V.falhar(`OFX lançamento ${i + 1}: DTPOSTED inválido`);
      const valor = campo(b, 'TRNAMT');
      if (!/^-?\d+(\.\d{1,2})?$/.test(valor)) V.falhar(`OFX lançamento ${i + 1}: TRNAMT fora do padrão (${valor})`);
      const fitid = campo(b, 'FITID');
      if (!fitid) V.falhar(`OFX lançamento ${i + 1}: FITID ausente`);
      if (fitids.has(fitid)) V.falhar('OFX com FITID repetido: ' + fitid);
      fitids.add(fitid);
      const [int, dec = ''] = valor.replace('-', '').split('.');
      const c = BigInt(int) * 100n + BigInt(dec.padEnd(2, '0'));
      return {
        data: V.data(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`),
        descricao: campo(b, 'MEMO') || campo(b, 'NAME'), valor: valor.startsWith('-') ? -c : c,
        pagina: null, linha: i + 1, referenciaExterna: fitid, textoOriginal: b.trim().slice(0, 300)
      };
    });
  }
});

const pdfTexto = Object.freeze({
  id: 'pdf-texto', versao: '1', formatos: ['application/pdf'],
  async analisar(buffer, {parser} = {}) {
    const {extractPdfText} = require('../document-reader');
    const lido = await extractPdfText(buffer, {parser});
    if (!lido.ok || lido.confidence !== 'alta') {
      V.falhar('PDF sem texto legível com confiança alta (' + (lido.reason || lido.confidence) + '); envie o original ou outro formato');
    }
    const saida = [];
    String(lido.text).split(/\r?\n/).forEach((linha, i) => {
      const m = /^\s*(\d{2}\/\d{2}\/\d{4})\s+(.+?)\s+(-?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2})\s*$/.exec(linha);
      if (m) saida.push({data: dataBrasileira(m[1]), descricao: m[2].trim(), valor: valorBrasileiro(m[3]), pagina: null, linha: i + 1, textoOriginal: linha.trim()});
    });
    if (!saida.length) V.falhar('PDF lido, mas nenhuma linha no padrão "dd/mm/aaaa descrição valor"');
    return saida;
  }
});

function sugerirRubrica(descricao) {
  for (const [regra, rubrica] of SUGESTOES) if (regra.test(descricao)) return rubrica;
  return null;
}

function criarImportador({caderno, adaptadores = [csvExtratoBr, ofx, pdfTexto]} = {}) {
  if (!caderno) V.falhar('Importador precisa do caderno de evidências');
  const porId = new Map();
  for (const a of adaptadores) {
    if (!a || !a.id || !a.versao || typeof a.analisar !== 'function') V.falhar('Adaptador inválido');
    if (porId.has(a.id)) V.falhar('Adaptador repetido: ' + a.id);
    porId.set(a.id, a);
  }
  const importados = new Map(); // sha256#adaptador -> candidatos
  const decisoes = new Map(); // idCandidato -> decisão

  async function importar({documentId, versao, bytes, adaptador, opcoes} = {}) {
    const a = porId.get(adaptador);
    if (!a) V.falhar('Sem adaptador "' + adaptador + '". Disponíveis: ' + [...porId.keys()].join(', '));
    if (!Buffer.isBuffer(bytes)) V.falhar('Conteúdo do documento obrigatório');
    const registrado = caderno.historicoDocumento(documentId).find(v => v.versao === versao);
    if (!registrado) V.falhar(`Documento ${documentId} versão ${versao} não registrado no caderno`);
    if (sha256(bytes) !== registrado.sha256) V.falhar('Conteúdo diferente do documento registrado (hash divergente)');
    if (!registrado.produtivo) V.falhar('Documento em quarentena não pode ser importado');
    const chave = registrado.sha256 + '#' + a.id + '@' + a.versao;
    if (importados.has(chave)) return {repetido: true, candidatos: importados.get(chave)};
    const linhas = await a.analisar(bytes, opcoes);
    const candidatos = Object.freeze(linhas.map(l => Object.freeze({
      idCandidato: registrado.sha256.slice(0, 16) + ':' + a.id + ':' + l.linha,
      status: 'pendente_revisao',
      data: l.data, descricao: l.descricao, valorCentavos: String(l.valor),
      sugestao: {rubrica: sugerirRubrica(l.descricao), natureza: l.valor < 0n ? 'credito_ao_devedor' : 'debito_ao_devedor'},
      origem: {documentId, versao, sha256: registrado.sha256, adaptador: a.id, versaoAdaptador: a.versao,
        pagina: l.pagina, linha: l.linha, referenciaExterna: l.referenciaExterna || null, textoOriginal: l.textoOriginal}
    })));
    importados.set(chave, candidatos);
    return {repetido: false, candidatos};
  }

  // Aprovação humana: a pessoa decide tipo, rubrica, contrato e posição; a sugestão não vale sozinha.
  function aprovar(candidato, decisao = {}) {
    if (decisoes.has(candidato.idCandidato)) V.falhar('Candidato já decidido: ' + candidato.idCandidato);
    V.id(decisao.revisor, 'revisor');
    const pagina = candidato.origem.pagina ?? decisao.pagina;
    if (!Number.isSafeInteger(pagina) || pagina < 1) V.falhar('Informe a página onde o lançamento aparece');
    if (!['lancamento', 'pagamento', 'estorno', 'encargo'].includes(decisao.tipo)) V.falhar('Tipo do evento deve ser escolhido pelo revisor');
    const source = caderno.revisarTrecho({
      documentId: candidato.origem.documentId, versao: candidato.origem.versao, pagina,
      trecho: candidato.origem.textoOriginal, revisor: decisao.revisor, observacao: decisao.observacao
    });
    const valor = BigInt(candidato.valorCentavos);
    const evento = {
      id: decisao.idEvento || candidato.idCandidato, contrato: V.id(decisao.contrato, 'contrato'),
      data: candidato.data, sequencia: decisao.sequencia, tipo: decisao.tipo,
      centavos: String(valor < 0n ? -valor : valor), source
    };
    if (decisao.tipo === 'lancamento' || decisao.tipo === 'encargo') evento.componente = V.componente(decisao.componente);
    if (decisao.questionamento) evento.questionamento = decisao.questionamento;
    if (decisao.base) evento.base = decisao.base;
    if (decisao.alocacao) evento.alocacao = decisao.alocacao;
    if (decisao.estornado) evento.estornado = decisao.estornado;
    decisoes.set(candidato.idCandidato, {status: 'aprovado', revisor: decisao.revisor, evento});
    return evento;
  }

  function rejeitar(candidato, {revisor, motivo} = {}) {
    if (decisoes.has(candidato.idCandidato)) V.falhar('Candidato já decidido: ' + candidato.idCandidato);
    V.id(revisor, 'revisor');
    V.id(motivo, 'motivo');
    decisoes.set(candidato.idCandidato, {status: 'rejeitado', revisor, motivo});
  }

  function situacao(idCandidato) {
    return decisoes.get(idCandidato) || {status: 'pendente_revisao'};
  }

  return Object.freeze({importar, aprovar, rejeitar, situacao, adaptadores: () => [...porId.keys()]});
}

module.exports = Object.freeze({criarImportador, csvExtratoBr, ofx, pdfTexto, valorBrasileiro, sugerirRubrica});
