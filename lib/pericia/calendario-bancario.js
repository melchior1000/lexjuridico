'use strict';
// Calendário bancário nacional versionado (dias úteis para juros e prazos financeiros).
//
// Diferente do calendário forense (lib/forensic-calendar.js): aqui não há recesso
// forense e entram Carnaval, Sexta-feira Santa e Corpus Christi, como no calendário de
// dias úteis do mercado financeiro (ANBIMA). Os feriados nacionais fixos vêm da MESMA
// fonte do calendário forense (FERIADOS_NACIONAIS), para os dois nunca divergirem.
//
// Cobertura: 2000-01-01 a 2035-12-31. Fora disso, falha fechado.
// Conferido dia a dia contra a lista ANBIMA distribuída pelo pacote bizdays (MIT) em
// test/fixtures/pericia-calendario-anbima.json.

const {FERIADOS_NACIONAIS} = require('../forensic-calendar');

const CHAVE = 'bancario_nacional';
const MOVEIS = Object.freeze([
  {deslocamento: -48, nome: 'Carnaval (segunda-feira)'},
  {deslocamento: -47, nome: 'Carnaval (terça-feira)'},
  {deslocamento: -2, nome: 'Sexta-feira Santa'},
  {deslocamento: 60, nome: 'Corpus Christi'}
]);
const FONTE_FIXOS = 'Lei 662/1949 (red. Lei 10.607/2002); Lei 6.802/1980; Lei 14.759/2023 (20/11)';
const FONTE_MOVEIS = 'Calendário de dias úteis do mercado financeiro (ANBIMA)';

function falhar(m) {
  throw new Error(m);
}

function fixos(incluirConscienciaNegra) {
  return Object.entries(FERIADOS_NACIONAIS)
    .filter(([md]) => incluirConscienciaNegra || md !== '11-20')
    .map(([md, nome]) => ({md, nome}));
}

// Registra as duas versões da regra no registro temporal.
function registrarCalendarioNacional(registro) {
  const base = {tipo: 'calendario', chave: CHAVE};
  registro.registrar({
    ...base, versao: '1', vigenciaInicio: '2000-01-01', vigenciaFim: '2023-12-31', conhecidoEm: '2000-01-01',
    valor: {fixos: fixos(false), moveis: MOVEIS, fimDeSemana: [0, 6]},
    fonte: {descricao: 'Feriados nacionais e feriados bancários móveis', referencia: FONTE_FIXOS + '; ' + FONTE_MOVEIS}
  });
  registro.registrar({
    ...base, versao: '2', vigenciaInicio: '2024-01-01', vigenciaFim: '2035-12-31', conhecidoEm: '2023-12-21',
    valor: {fixos: fixos(true), moveis: MOVEIS, fimDeSemana: [0, 6]},
    fonte: {descricao: 'Inclusão do 20/11 como feriado nacional', referencia: 'Lei 14.759, de 21/12/2023; ' + FONTE_MOVEIS}
  });
  return registro;
}

// Domingo de Páscoa (algoritmo gregoriano anônimo — Meeus/Jones/Butcher).
function pascoa(ano) {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(ano, mes - 1, dia));
}

function paraData(texto) {
  if (typeof texto !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) falhar('Data deve estar em AAAA-MM-DD');
  const d = new Date(texto + 'T00:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== texto) falhar('Data inválida: ' + texto);
  return d;
}

function aaaammdd(d) {
  return d.toISOString().slice(0, 10);
}

function somarDias(d, n) {
  return new Date(d.getTime() + n * 86400000);
}

// Calendário consultável. "conhecidoAte" permite reproduzir o que se sabia numa data.
function criarCalendario(registro, opcoes = {}) {
  const cacheAno = new Map();

  function feriadosDoAno(ano, versao) {
    const chave = ano + '#' + versao.versao;
    if (cacheAno.has(chave)) return cacheAno.get(chave);
    const mapa = new Map();
    for (const f of versao.valor.fixos) mapa.set(ano + '-' + f.md, f.nome);
    const p = pascoa(ano);
    for (const m of versao.valor.moveis) mapa.set(aaaammdd(somarDias(p, m.deslocamento)), m.nome);
    cacheAno.set(chave, mapa);
    return mapa;
  }

  function consultar(texto) {
    const d = paraData(texto);
    const versao = registro.resolver('calendario', CHAVE, texto, opcoes);
    const semana = d.getUTCDay();
    const base = {data: texto, versao: versao.versao, hashVersao: versao.hash};
    if (versao.valor.fimDeSemana.includes(semana)) return {...base, diaUtil: false, motivo: 'fim_de_semana'};
    const nome = feriadosDoAno(d.getUTCFullYear(), versao).get(texto);
    if (nome) return {...base, diaUtil: false, motivo: 'feriado', nome};
    return {...base, diaUtil: true, motivo: null};
  }

  function ehDiaUtil(texto) {
    return consultar(texto).diaUtil;
  }

  // Dias úteis d com inicio <= d < fim (convenção DU: conta o dia inicial, exclui o final).
  function contarDiasUteis(inicio, fim) {
    const a = paraData(inicio);
    const b = paraData(fim);
    if (b < a) falhar('Período invertido');
    let total = 0;
    const versoes = new Set();
    for (let d = a; d < b; d = somarDias(d, 1)) {
      const c = consultar(aaaammdd(d));
      versoes.add(c.versao);
      if (c.diaUtil) total += 1;
    }
    return {inicio, fim, diasUteis: total, versoes: [...versoes]};
  }

  function diasCorridos(inicio, fim) {
    const a = paraData(inicio);
    const b = paraData(fim);
    if (b < a) falhar('Período invertido');
    return Math.round((b - a) / 86400000);
  }

  function proximoDiaUtil(texto) {
    let d = somarDias(paraData(texto), 1);
    for (let guarda = 0; guarda < 30; guarda++, d = somarDias(d, 1)) {
      if (ehDiaUtil(aaaammdd(d))) return aaaammdd(d);
    }
    falhar('Próximo dia útil não encontrado');
  }

  return Object.freeze({consultar, ehDiaUtil, contarDiasUteis, diasCorridos, proximoDiaUtil});
}

module.exports = Object.freeze({CHAVE, MOVEIS, pascoa, registrarCalendarioNacional, criarCalendario});
