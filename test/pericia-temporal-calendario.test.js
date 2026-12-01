'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {criarRegistro, importarRegistro} = require('../lib/pericia/temporal');
const Cal = require('../lib/pericia/calendario-bancario');
const {feriadoNacional} = require('../lib/forensic-calendar');
const anbima = require('./fixtures/pericia-calendario-anbima.json');

const fonte = {descricao: 'teste sintético', referencia: 'SYN'};
const novo = () => Cal.registrarCalendarioNacional(criarRegistro());

function* dias(inicio, fim) {
  for (let d = new Date(inicio + 'T00:00:00Z'); d <= new Date(fim + 'T00:00:00Z'); d = new Date(d.getTime() + 86400000)) {
    yield d.toISOString().slice(0, 10);
  }
}

test('calendário bancário coincide com a ANBIMA em todos os dias de 2000 a 2035', () => {
  const cal = Cal.criarCalendario(novo());
  const feriados = new Set(anbima.feriadosEmDiasDeSemana);
  let conferidos = 0;
  const divergencias = [];
  for (const d of dias('2000-01-01', '2035-12-31')) {
    const semana = new Date(d + 'T00:00:00Z').getUTCDay();
    const anbimaUtil = semana !== 0 && semana !== 6 && !feriados.has(d);
    if (cal.ehDiaUtil(d) !== anbimaUtil) divergencias.push(d);
    conferidos++;
  }
  assert.deepEqual(divergencias, []);
  assert.equal(conferidos, 13149);
});

test('feriados fixos são os mesmos do calendário forense do LEX (fonte única)', () => {
  const cal = Cal.criarCalendario(novo());
  for (const d of dias('2000-01-01', '2035-12-31')) {
    if (feriadoNacional(new Date(d + 'T12:00:00Z'))) {
      const c = cal.consultar(d);
      assert.equal(c.diaUtil, false, d);
    }
  }
});

test('versionamento temporal: 20/11 só é feriado a partir de 2024, com a versão citada', () => {
  const cal = Cal.criarCalendario(novo());
  const em2023 = cal.consultar('2023-11-20');
  const em2024 = cal.consultar('2024-11-20');
  assert.equal(em2023.diaUtil, true);
  assert.equal(em2023.versao, '1');
  assert.equal(em2024.diaUtil, false);
  assert.equal(em2024.versao, '2');
  assert.equal(em2024.nome, 'Zumbi e Consciência Negra (Lei 14.759/2023)');
});

test('conhecimento na data: em 2023-06 a regra do 20/11 de 2024 ainda não existia', () => {
  const calNaEpoca = Cal.criarCalendario(novo(), {conhecidoAte: '2023-06-30'});
  assert.throws(() => calNaEpoca.consultar('2024-11-20'), /Sem versão/);
});

test('fora da cobertura falha fechado', () => {
  const cal = Cal.criarCalendario(novo());
  assert.throws(() => cal.ehDiaUtil('1999-12-31'), /Sem versão/);
  assert.throws(() => cal.ehDiaUtil('2036-01-02'), /Sem versão/);
  assert.throws(() => cal.ehDiaUtil('2024-02-30'), /inválida/);
});

test('Páscoa e móveis de 2026 conferidos', () => {
  assert.equal(Cal.pascoa(2026).toISOString().slice(0, 10), '2026-04-05');
  const cal = Cal.criarCalendario(novo());
  for (const d of ['2026-02-16', '2026-02-17', '2026-04-03', '2026-06-04']) assert.equal(cal.ehDiaUtil(d), false, d);
});

test('contagem de dias úteis: inclui o início, exclui o fim, e informa as versões usadas', () => {
  const cal = Cal.criarCalendario(novo());
  // dezembro/2023 a janeiro/2024 atravessa as duas versões
  const r = cal.contarDiasUteis('2023-12-29', '2024-01-03');
  assert.equal(r.diasUteis, 2); // 29/12 (sex) e 02/01 (ter); 01/01 é feriado
  assert.deepEqual(r.versoes, ['1', '2']);
  assert.equal(cal.diasCorridos('2024-02-01', '2024-03-01'), 29);
  assert.equal(cal.proximoDiaUtil('2026-02-13'), '2026-02-18');
});

test('registro: versões só acrescentam, sobreposição na mesma data é recusada', () => {
  const r = criarRegistro();
  const base = {tipo: 'indice', chave: 'IPCA', vigenciaInicio: '2026-01-01', vigenciaFim: '2026-01-31', fonte};
  r.registrar({...base, versao: '1', conhecidoEm: '2026-02-10', valor: '0.0016'});
  assert.throws(() => r.registrar({...base, versao: '1', conhecidoEm: '2026-03-10', valor: '0.0017'}), /já registrada/);
  assert.throws(() => r.registrar({...base, versao: '1b', conhecidoEm: '2026-02-10', valor: '0.0017'}), /sobreposta/);
  // revisão publicada depois prevalece, mas a versão anterior continua reproduzível
  r.registrar({...base, versao: '2', conhecidoEm: '2026-03-10', valor: '0.0017'});
  assert.equal(r.resolver('indice', 'IPCA', '2026-01-15').valor, '0.0017');
  assert.equal(r.resolver('indice', 'IPCA', '2026-01-15', {conhecidoAte: '2026-02-28'}).valor, '0.0016');
  assert.throws(() => r.resolver('indice', 'IPCA', '2026-02-01'), /Sem versão/);
  assert.throws(() => r.registrar({...base, tipo: 'palpite', versao: 'x', conhecidoEm: '2026-01-01', valor: 1}), /Tipo/);
  assert.throws(() => r.registrar({...base, versao: 'y', conhecidoEm: '2026-01-01', valor: 1, fonte: {}}), /fonte/);
});

test('registro exportado e reimportado mantém hashes; adulteração é recusada', () => {
  const r = novo();
  const exp = JSON.parse(JSON.stringify(r.exportar()));
  const re = importarRegistro(exp);
  assert.equal(re.exportar().hash, r.exportar().hash);
  const adulterado = JSON.parse(JSON.stringify(exp));
  adulterado.entradas[0].valor.fixos.pop();
  assert.throws(() => importarRegistro(adulterado), /Hash divergente/);
});

test('valores registrados são imutáveis', () => {
  const r = criarRegistro();
  const v = r.registrar({tipo: 'norma', chave: 'MCR-7', versao: '1', vigenciaInicio: '2020-01-01', conhecidoEm: '2020-01-01', valor: {taxa: '0.06'}, fonte});
  assert.throws(() => { v.valor.taxa = '0.99'; }, TypeError);
  assert.equal(r.resolver('norma', 'MCR-7', '2021-01-01').valor.taxa, '0.06');
});
