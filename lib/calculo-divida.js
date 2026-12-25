'use strict';
// Conta da planilha de evolução de dívida. Usada na tela (window.LexCalculoDivida) e nos testes.
//
// Até 25/12/2026 a tela usava tabelas aproximadas digitadas à mão e aplicava a Selic do ANO em cada
// MÊS (R$ 1.000,00 de janeiro a dezembro de 2024 viravam mais de R$ 3.000,00). IGP-M e INPC eram
// "IPCA vezes 1,05" e "IPCA vezes 0,98", e a TR era sempre zero. Aqui só entra índice oficial, mês a
// mês. Faltou índice, a conta diz qual falta; nunca aproxima.
(function (raiz, fabrica) {
  const api = fabrica();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else raiz.LexCalculoDivida = api;
})(globalThis, function () {
  const INDICES = Object.freeze({
    selic: {serie: 4390, nome: 'Taxa Selic acumulada no mês', fonte: 'Banco Central, SGS série 4390'},
    ipca: {serie: 433, nome: 'IPCA (IBGE)', fonte: 'Banco Central, SGS série 433'},
    inpc: {serie: 188, nome: 'INPC (IBGE)', fonte: 'Banco Central, SGS série 188'},
    igpm: {serie: 189, nome: 'IGP-M (FGV)', fonte: 'Banco Central, SGS série 189'},
    tr: {serie: 7811, nome: 'Taxa Referencial (TR), primeiro dia do mês', fonte: 'Banco Central, SGS série 7811'}
  });
  const PRIMEIRO_MES = '1995-01';
  const cent = v => Math.round((v + Number.EPSILON) * 100) / 100;

  function erro(codigo, mensagem) { return Object.assign(new Error(mensagem), {code: codigo}); }
  // Data como texto AAAA-MM-DD: "new Date('2024-01-15')" vira dia 14 no horário de Brasília.
  function lerData(texto, rotulo) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(texto || ''));
    const d = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (!d || d.getUTCMonth() !== +m[2] - 1) throw erro('DATA_INVALIDA', `Confira a ${rotulo}.`);
    return {ano: +m[1], mes: +m[2], dia: +m[3], ms: d.getTime(), iso: m[0], ym: `${m[1]}-${m[2]}`};
  }
  const dataBR = iso => iso.split('-').reverse().join('/');
  const mesBR = ym => ym.split('-').reverse().join('/');
  const nMes = ym => +ym.slice(0, 4) * 12 + +ym.slice(5, 7) - 1;
  const doN = n => `${Math.floor(n / 12)}-${String(n % 12 + 1).padStart(2, '0')}`;
  const ultimoDia = (ano, mes) => new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  function somaMeses(d, n) {
    const ym = doN(nMes(d.ym) + n), ano = +ym.slice(0, 4), mes = +ym.slice(5, 7);
    return lerData(`${ym}-${String(Math.min(d.dia, ultimoDia(ano, mes))).padStart(2, '0')}`, 'data');
  }
  // Meses inteiros e, no que sobra, dias sobre 30.
  function mesesDecorridos(origem, atual) {
    let inteiros = nMes(atual.ym) - nMes(origem.ym);
    if (inteiros > 0 && somaMeses(origem, inteiros).ms > atual.ms) inteiros--;
    const dias = Math.round((atual.ms - somaMeses(origem, inteiros).ms) / 86400000);
    return {inteiros, dias, total: inteiros + dias / 30};
  }
  // Correção: do mês da origem até o mês anterior ao da atualização (critério das tabelas dos tribunais).
  // Selic: do mês seguinte ao vencimento até o mês anterior ao pagamento, mais 1% no mês do pagamento.
  function mesesDoIndice(indice, origem, atual) {
    const lista = [];
    for (let n = nMes(origem.ym) + (indice === 'selic' ? 1 : 0); n < nMes(atual.ym); n++) lista.push(doN(n));
    return lista;
  }
  function acumular(indice, origem, atual, valores, ignorar) {
    const linhas = [];
    let fator = 1, soma = 0;
    for (const ym of mesesDoIndice(indice, origem, atual)) {
      if (ignorar.has(ym)) continue;
      const pct = valores[ym];
      if (indice === 'selic') { soma += pct; fator = 1 + soma / 100; } else fator *= 1 + pct / 100;
      linhas.push({mes: ym, percentual: pct, fator});
    }
    if (indice === 'selic' && nMes(atual.ym) > nMes(origem.ym)) {
      soma += 1; fator = 1 + soma / 100;
      linhas.push({mes: atual.ym, percentual: 1, fator, fixo: true});
    }
    return {fator, linhas};
  }
  function percentual(v, rotulo) {
    const n = v === '' || v == null ? 0 : Number(v);
    if (!Number.isFinite(n) || n < 0) throw erro('PERCENTUAL_INVALIDO', `Confira ${rotulo}.`);
    return n;
  }

  function avisosDoCaso({tipo, indice, multaPct, jurosPct, atual}) {
    const a = [];
    if (tipo === 'condominio' && multaPct > 2) a.push('Condomínio: o Código Civil limita a multa a 2% (art. 1.336, § 1º). A conta usou o percentual informado.');
    if (tipo === 'execucao_federal' && multaPct > 20) a.push('Tributo federal: a multa de mora vai até 20% (Lei 9.430/96, art. 61, § 2º). Acima disso, confira se a CDA traz multa de ofício.');
    if (tipo === 'execucao_federal' && indice !== 'selic') a.push('Tributo federal em atraso é atualizado pela Selic (Lei 9.430/96, art. 61, § 3º). Você escolheu outro índice.');
    if (indice === 'selic') a.push('A Selic já reúne correção e juros: os juros de mora ficaram zerados para não cobrar duas vezes (STJ, Tema 145 para tributos e Tema 1.368 para dívidas civis).');
    else if (jurosPct > 0 && atual.iso >= '2024-08-30' && !/^execucao_(federal|estadual|municipal)$|trabalhista|previdenciaria|fgts|^admin/.test(tipo || ''))
      a.push('Sem juros combinados em contrato, desde 30/08/2024 valem os juros legais da Lei 14.905/2024 (Selic menos IPCA), e não 1% ao mês. Se os juros vêm do contrato ou da sentença, mantenha.');
    if (/trabalhista|previdenciaria|fgts/.test(tipo || '')) a.push('Crédito trabalhista, previdenciário e FGTS têm critério próprio, que esta planilha não aplica. Use o resultado só como referência.');
    return a;
  }

  /** valores: {'2024-01': 0.42, ...} em % ao mês, vindos da série oficial. */
  function calcular(p) {
    const origem = lerData(p.dataOrigem, 'data de origem'), atual = lerData(p.dataAtual, 'data de atualização');
    const indice = String(p.indice || '');
    if (!INDICES[indice]) throw erro('INDICE_INVALIDO', 'Escolha o índice de correção.');
    if (!(p.principal > 0)) throw erro('PRINCIPAL_INVALIDO', 'Informe o valor principal.');
    if (atual.ms < origem.ms) throw erro('DATA_INVALIDA', 'A data de atualização é anterior à data de origem.');
    if (origem.ym < PRIMEIRO_MES) throw erro('PERIODO_ANTIGO', 'Esta planilha calcula dívidas a partir de janeiro de 1995. Antes disso é preciso converter a moeda.');
    const principal = cent(p.principal), valores = p.valores || {};
    const multaPct = percentual(p.multaPercentual, 'a multa'), jurosInformado = percentual(p.jurosPercentual, 'os juros');
    const honorPct = percentual(p.honorariosPercentual, 'os honorários'), custas = cent(percentual(p.custas, 'as custas'));
    const jurosPct = indice === 'selic' ? 0 : jurosInformado;

    const meses = mesesDoIndice(indice, origem, atual);
    const faltam = meses.filter(m => !Number.isFinite(valores[m]));
    // Só o fim da série pode faltar (índice ainda não publicado), e isso aparece no resultado.
    if (faltam.length > 2 || faltam.some((m, i) => m !== meses[meses.length - faltam.length + i]))
      throw erro('INDICE_FALTANDO', `O Banco Central não devolveu ${INDICES[indice].nome} de ${faltam.slice(0, 6).map(mesBR).join(', ')}. A conta não foi feita.`);
    const ignorar = new Set(faltam);

    const multa = cent(principal * multaPct / 100);
    const ponto = data => {
      const {fator, linhas} = acumular(indice, origem, data, valores, ignorar);
      const corrigido = cent(principal * fator), tempo = mesesDecorridos(origem, data);
      const juros = cent(corrigido * jurosPct / 100 * tempo.total);
      return {data: data.iso, fator, linhas, principalCorrigido: corrigido, correcao: cent(corrigido - principal), tempo, juros, debito: cent(corrigido + multa + juros)};
    };
    const linhaDe = r => ({data: r.data, fator: r.fator, principalCorrigido: r.principalCorrigido, correcao: r.correcao, juros: r.juros, debito: r.debito});
    const fim = ponto(atual), evolucao = [];
    const passo = fim.tempo.inteiros <= 24 ? 1 : fim.tempo.inteiros <= 60 ? 3 : fim.tempo.inteiros <= 120 ? 6 : 12;
    for (let m = 0; m <= fim.tempo.inteiros; m += passo) {
      const d = somaMeses(origem, m);
      if (d.ms < atual.ms) evolucao.push(linhaDe(ponto(d)));
    }
    evolucao.push(linhaDe(fim));

    const subtotal = fim.debito, honorarios = cent(subtotal * honorPct / 100), total = cent(subtotal + honorarios + custas);
    const avisos = avisosDoCaso({tipo: p.tipo, indice, multaPct, jurosPct, atual});
    if (faltam.length) avisos.unshift(`${INDICES[indice].nome} de ${faltam.map(mesBR).join(' e ')} ainda não foi publicado e ficou fora da conta. Refaça quando sair.`);
    const t = fim.tempo;
    const criterios = [
      indice === 'selic'
        ? 'Selic somada mês a mês (sem juros sobre juros), do mês seguinte à origem até o mês anterior à atualização, mais 1% no mês da atualização. É o critério dos tributos federais (Lei 9.430/96, art. 61, § 3º, e art. 5º, § 3º).'
        : 'Correção mês a mês, com a variação de cada mês multiplicada, do mês da origem até o mês anterior ao da atualização, sem fração de mês.',
      indice === 'selic' ? 'Juros de mora: não somados, porque a Selic já os inclui.'
        : `Juros de mora simples de ${pct(jurosPct)} ao mês sobre o principal corrigido, por ${t.inteiros} ${t.inteiros === 1 ? 'mês' : 'meses'} e ${t.dias} ${t.dias === 1 ? 'dia' : 'dias'} (dias sobre 30).`,
      `Multa de ${pct(multaPct)}, uma vez, sobre o principal de origem.`,
      `Honorários de ${pct(honorPct)} sobre o principal corrigido, a multa e os juros.`,
      custas ? 'Custas no valor informado, sem correção.' : 'Custas: nenhuma informada.',
      'Cada parcela arredondada em centavos.'
    ];
    return {
      dataOrigem: origem.iso, dataAtual: atual.iso, indice, indiceNome: INDICES[indice].nome, fonte: INDICES[indice].fonte,
      principal, fatorCorrecao: fim.fator, correcao: fim.correcao, principalCorrigido: fim.principalCorrigido,
      multa, juros: fim.juros, subtotal, honorarios, custas, total,
      multaPercentual: multaPct, jurosPercentual: jurosPct, honorariosPercentual: honorPct,
      totalMeses: t.inteiros, diasRestantes: t.dias, dias: Math.round((atual.ms - origem.ms) / 86400000),
      evolucao, memorial: fim.linhas, criterios, avisos
    };
  }
  function pct(n) { return n.toLocaleString('pt-BR', {maximumFractionDigits: 4}) + '%'; }

  // Memorial em texto: vai para a planilha exportada e para o parecer.
  function memorialTexto(r) {
    const num = (v, c) => v.toLocaleString('pt-BR', {minimumFractionDigits: c, maximumFractionDigits: c});
    return [
      'MEMORIAL DE CÁLCULO',
      `Período: ${dataBR(r.dataOrigem)} a ${dataBR(r.dataAtual)}`,
      `Índice: ${r.indiceNome}. Fonte: ${r.fonte}.${r.consultadoEm ? ' Consulta em ' + r.consultadoEm + '.' : ''}`,
      ...r.criterios.map((c, i) => `${i + 1}. ${c}`),
      ...r.avisos.map(a => `Atenção: ${a}`),
      'Mês | variação % | fator acumulado',
      ...r.memorial.map(l => `${mesBR(l.mes)} | ${num(l.percentual, 4)}${l.fixo ? ' (mês do pagamento, por lei)' : ''} | ${num(l.fator, 8)}`)
    ].join('\n');
  }
  return {INDICES, PRIMEIRO_MES, calcular, memorialTexto, dataBR, mesBR};
});
