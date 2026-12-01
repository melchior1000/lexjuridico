'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {criarCaderno} = require('../lib/pericia/evidencias');
const I = require('../lib/pericia/importacao');
const R = require('../lib/pericia/rastreio');
const {COMPONENTES} = require('../lib/pericia/validacao');

const CSV = Buffer.from('Data;Descrição;Valor\n05/01/2026;SEGURO PRESTAMISTA;100,00\n06/01/2026;TARIFA CADASTRO;1.250,30\n10/01/2026;PAGAMENTO PARCELA;-500,00\n');
const OFX = Buffer.from('<OFX><BANKTRANLIST>\n<STMTTRN>\n<TRNTYPE>DEBIT\n<DTPOSTED>20260105\n<TRNAMT>-100.00\n<FITID>A1\n<MEMO>IOF\n</STMTTRN>\n<STMTTRN>\n<TRNTYPE>CREDIT\n<DTPOSTED>20260110120000\n<TRNAMT>500.5\n<FITID>A2\n<MEMO>CREDITO\n</STMTTRN>\n</BANKTRANLIST></OFX>');

function preparar(bytes, id = 'EXT', mime = 'text/csv') {
  const caderno = criarCaderno({casoId: 'SINTETICO'});
  caderno.registrarDocumento({documentId: id, bytes, nome: id, mime, ator: 'perito'});
  return {caderno, imp: I.criarImportador({caderno})};
}

test('valor brasileiro é lido sem arredondar e formato errado é recusado', () => {
  assert.equal(I.valorBrasileiro('1.234,56'), 123456n);
  assert.equal(I.valorBrasileiro('-0,5'), -50n);
  assert.equal(I.valorBrasileiro('R$ 10'), 1000n);
  assert.throws(() => I.valorBrasileiro('1,234.56'), /padrão brasileiro/);
  assert.throws(() => I.valorBrasileiro('12,345'), /padrão brasileiro/);
});

test('CSV vira candidatos pendentes, com sugestão que não vale sozinha', async () => {
  const {imp} = preparar(CSV);
  const {candidatos} = await imp.importar({documentId: 'EXT', versao: '1', bytes: CSV, adaptador: 'csv-extrato-br'});
  assert.equal(candidatos.length, 3);
  assert.deepEqual(candidatos.map(c => [c.data, c.valorCentavos, c.sugestao.rubrica, c.status]), [
    ['2026-01-05', '10000', 'seguros', 'pendente_revisao'],
    ['2026-01-06', '125030', 'tarifas', 'pendente_revisao'],
    ['2026-01-10', '-50000', null, 'pendente_revisao']
  ]);
  assert.equal(candidatos[0].origem.linha, 2);
  assert.throws(() => imp.aprovar(candidatos[0], {revisor: 'perito', pagina: 1, contrato: 'A', sequencia: 1}), /Tipo do evento/);
});

test('CSV com uma linha inválida é recusado por inteiro, com a linha apontada', async () => {
  const ruim = Buffer.from('data;descricao;valor\n05/01/2026;OK;1,00\n31/02/2026;DATA RUIM;2,00\n');
  const {imp} = preparar(ruim);
  await assert.rejects(imp.importar({documentId: 'EXT', versao: '1', bytes: ruim, adaptador: 'csv-extrato-br'}), /linha 3/);
});

test('conteúdo diferente do registrado, documento desconhecido e adaptador inexistente são recusados', async () => {
  const {imp} = preparar(CSV);
  await assert.rejects(imp.importar({documentId: 'EXT', versao: '1', bytes: Buffer.from('outro'), adaptador: 'csv-extrato-br'}), /hash divergente/);
  await assert.rejects(imp.importar({documentId: 'X', versao: '1', bytes: CSV, adaptador: 'csv-extrato-br'}), /não registrado/);
  await assert.rejects(imp.importar({documentId: 'EXT', versao: '1', bytes: CSV, adaptador: 'xls'}), /Sem adaptador/);
});

test('reimportar o mesmo conteúdo não duplica lançamentos', async () => {
  const {imp} = preparar(CSV);
  const a = await imp.importar({documentId: 'EXT', versao: '1', bytes: CSV, adaptador: 'csv-extrato-br'});
  const b = await imp.importar({documentId: 'EXT', versao: '1', bytes: CSV, adaptador: 'csv-extrato-br'});
  assert.equal(b.repetido, true);
  assert.equal(b.candidatos, a.candidatos);
});

test('OFX: sinal, centavos, FITID e FITID repetido', async () => {
  const {imp} = preparar(OFX, 'OFX', 'application/x-ofx');
  const {candidatos} = await imp.importar({documentId: 'OFX', versao: '1', bytes: OFX, adaptador: 'ofx'});
  assert.deepEqual(candidatos.map(c => [c.data, c.valorCentavos, c.origem.referenciaExterna, c.sugestao.rubrica]), [
    ['2026-01-05', '-10000', 'A1', 'tributos'], ['2026-01-10', '50050', 'A2', null]
  ]);
  const dup = Buffer.from(OFX.toString().replace('<FITID>A2', '<FITID>A1'));
  assert.throws(() => I.ofx.analisar(dup), /FITID repetido/);
  assert.throws(() => I.ofx.analisar(Buffer.from(OFX.toString().replace('500.5', '500.555'))), /TRNAMT/);
});

test('aprovação humana gera evento com evidência revisada que o motor aceita', async () => {
  const {caderno, imp} = preparar(CSV);
  const {candidatos} = await imp.importar({documentId: 'EXT', versao: '1', bytes: CSV, adaptador: 'csv-extrato-br'});
  const evento = imp.aprovar(candidatos[0], {revisor: 'perito', pagina: 2, tipo: 'lancamento', componente: 'seguros', contrato: 'A', sequencia: 1, questionamento: 'Q1'});
  assert.equal(evento.centavos, '10000');
  assert.equal(evento.source.reviewed, true);
  assert.throws(() => imp.aprovar(candidatos[0], {revisor: 'perito', pagina: 2, tipo: 'lancamento', componente: 'seguros', contrato: 'A', sequencia: 2}), /já decidido/);
  imp.rejeitar(candidatos[1], {revisor: 'perito', motivo: 'tarifa prevista e contratada'});
  assert.equal(imp.situacao(candidatos[1].idCandidato).status, 'rejeitado');
  assert.equal(imp.situacao(candidatos[2].idCandidato).status, 'pendente_revisao');
  const abertura = caderno.revisarTrecho({documentId: 'EXT', versao: '1', pagina: 1, trecho: 'saldo inicial', revisor: 'perito'});
  const zero = Object.fromEntries(COMPONENTES.map(k => [k, '0']));
  const entrada = {casoId: 'SINTETICO', metodologia: {politica: 'proporcional'},
    questionamentos: [{id: 'Q1', descricao: 'seguro', source: abertura}],
    contratos: [{id: 'A', abertura: {data: '2026-01-01', sequencia: 0, componentes: zero, source: abertura}}],
    eventos: [evento]};
  caderno.verificarEntrada(entrada);
  assert.equal(R.rastrear(entrada).questionamentos[0].emAbertoCentavos, '10000');
});

test('PDF: adaptador usa o leitor do LEX e recusa texto ilegível', async () => {
  const legivel = {text: 'EXTRATO DE CONTA CORRENTE ' + 'x'.repeat(200) + '\n05/01/2026 SEGURO PRESTAMISTA 100,00\n' + 'palavra '.repeat(40), numpages: 1};
  const linhas = await I.pdfTexto.analisar(Buffer.from('%PDF'), {parser: async () => legivel});
  assert.deepEqual(linhas.map(l => [l.data, String(l.valor), l.descricao]), [['2026-01-05', '10000', 'SEGURO PRESTAMISTA']]);
  await assert.rejects(I.pdfTexto.analisar(Buffer.from('%PDF'), {parser: async () => ({text: 'abc', numpages: 1})}), /confiança alta/);
});
