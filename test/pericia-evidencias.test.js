'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {criarCaderno, verificarTrilha} = require('../lib/pericia/evidencias');
const R = require('../lib/pericia/rastreio');
const {COMPONENTES} = require('../lib/pericia/validacao');

let t = Date.parse('2026-11-30T12:00:00Z');
const relogio = () => new Date((t += 1000));
const caderno = () => criarCaderno({casoId: 'SINTETICO', relogio});
const pdf = texto => Buffer.from('%PDF-SINTETICO\n' + texto);

test('documento: hash do conteúdo, versão nova só quando o conteúdo muda, histórico preservado', () => {
  const c = caderno();
  const v1 = c.registrarDocumento({documentId: 'CCB-1', bytes: pdf('a'), nome: 'ccb.pdf', mime: 'application/pdf', ator: 'perito'});
  const repetido = c.registrarDocumento({documentId: 'CCB-1', bytes: pdf('a'), nome: 'ccb.pdf', mime: 'application/pdf', ator: 'perito'});
  const v2 = c.registrarDocumento({documentId: 'CCB-1', bytes: pdf('b'), nome: 'ccb.pdf', mime: 'application/pdf', ator: 'perito'});
  assert.equal(v1.versao, '1');
  assert.equal(repetido, v1);
  assert.equal(v2.versao, '2');
  assert.equal(v2.versaoAnterior, v1.sha256);
  assert.equal(c.historicoDocumento('CCB-1').length, 2);
  assert.match(v1.sha256, /^[0-9a-f]{64}$/);
});

test('evidência exige revisão humana sobre versão e página; quarentena bloqueia', () => {
  const c = caderno();
  c.registrarDocumento({documentId: 'EXT', bytes: pdf('extrato'), nome: 'e.pdf', mime: 'application/pdf', ator: 'perito'});
  const ref = c.revisarTrecho({documentId: 'EXT', versao: '1', pagina: 3, trecho: 'SEGURO PRESTAMISTA 100,00', revisor: 'perito'});
  assert.equal(c.verificarEvidencia(ref), true);
  assert.throws(() => c.verificarEvidencia({...ref, page: 4}), /Sem revisão/);
  assert.throws(() => c.verificarEvidencia({...ref, version: '9'}), /não registrado/);
  assert.throws(() => c.verificarEvidencia({...ref, sha256: '0'.repeat(64)}), /Hash/);
  c.registrarDocumento({documentId: 'FOTO', bytes: pdf('borrado'), nome: 'f.jpg', mime: 'image/jpeg', ator: 'perito',
    qualidade: {issues: [{issue_type: 'blur', severity: 'critical'}]}});
  assert.throws(() => c.revisarTrecho({documentId: 'FOTO', versao: '1', pagina: 1, trecho: 'x', revisor: 'perito'}), /quarentena/);
});

test('motor só calcula com evidências existentes no caderno; cálculo entra na trilha', () => {
  const c = caderno();
  c.registrarDocumento({documentId: 'CCB', bytes: pdf('ccb'), nome: 'ccb.pdf', mime: 'application/pdf', ator: 'perito'});
  const ref = c.revisarTrecho({documentId: 'CCB', versao: '1', pagina: 1, trecho: 'abertura', revisor: 'perito'});
  const zero = Object.fromEntries(COMPONENTES.map(k => [k, '0']));
  const entrada = {
    casoId: 'SINTETICO', metodologia: {politica: 'proporcional'},
    questionamentos: [{id: 'Q1', descricao: 'seguro', source: ref}],
    contratos: [{id: 'A', abertura: {data: '2026-01-01', sequencia: 0, componentes: {...zero, principal: '1000'}, source: ref}}],
    eventos: [{id: 'e1', contrato: 'A', data: '2026-01-02', sequencia: 1, tipo: 'lancamento', componente: 'seguros', centavos: '100', questionamento: 'Q1', source: ref}]
  };
  assert.deepEqual(c.verificarEntrada(entrada), {evidenciasConferidas: 3});
  const resultado = R.rastrear(entrada);
  c.registrarCalculo(resultado, {ator: 'perito'});
  const trilha = c.exportarTrilha();
  assert.deepEqual(trilha.map(x => x.event_type), ['pericia.documento.registrado', 'pericia.evidencia.revisada', 'pericia.calculo.executado']);
  assert.equal(trilha[2].payload.certificado, resultado.certificado);
  const inventada = {...entrada, eventos: [{...entrada.eventos[0], source: {...ref, reviewer: 'outra-pessoa'}}]};
  assert.throws(() => c.verificarEntrada(inventada), /Sem revisão/);
});

test('trilha encadeada: qualquer alteração, remoção ou reordenação é detectada', () => {
  const c = caderno();
  c.registrarDocumento({documentId: 'D', bytes: pdf('1'), nome: 'd.pdf', mime: 'application/pdf', ator: 'perito'});
  c.revisarTrecho({documentId: 'D', versao: '1', pagina: 1, trecho: 'x', revisor: 'perito'});
  c.registrarDocumento({documentId: 'D', bytes: pdf('2'), nome: 'd.pdf', mime: 'application/pdf', ator: 'perito'});
  const trilha = c.exportarTrilha();
  assert.equal(verificarTrilha(trilha), true);
  const alterada = trilha.map(x => ({...x}));
  alterada[1] = {...alterada[1], actor_id: 'impostor'};
  assert.equal(verificarTrilha(alterada), false);
  assert.equal(verificarTrilha([trilha[0], trilha[2]]), false);
  assert.equal(verificarTrilha([trilha[1], trilha[0], trilha[2]]), false);
});

test('registro exige autor identificado e conteúdo', () => {
  const c = caderno();
  assert.throws(() => c.registrarDocumento({documentId: 'D', bytes: pdf('1'), nome: 'd', mime: 'x'}), /ator/);
  assert.throws(() => c.registrarDocumento({documentId: 'D', bytes: Buffer.alloc(0), ator: 'p'}), /sem conteúdo/);
  assert.throws(() => criarCaderno({}), /casoId/);
});
