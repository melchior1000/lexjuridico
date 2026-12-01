'use strict';
// Motor experimental. Somente dados sintéticos no repositório.
module.exports = (function buildEngine() {
  'use strict';
  const VERSION = '0.2.0';
  const COMPONENTS = Object.freeze([
    'principal', 'juros_remuneratorios', 'juros_mora', 'multa',
    'tarifas', 'seguros', 'tributos', 'outros'
  ]);
  const INTEREST = ['juros_remuneratorios', 'juros_mora'];

  function fail(message) {
    throw new Error(message);
  }

  function cents(value) {
    if (typeof value !== 'string' || !/^(0|[1-9]\d{0,17})$/.test(value)) {
      fail('Centavos devem ser texto inteiro não negativo');
    }
    return BigInt(value);
  }

  function id(value) {
    if (typeof value !== 'string' || !value.trim()) fail('Identificador obrigatório');
    return value;
  }

  function date(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        !Number.isFinite(Date.parse(value)) ||
        new Date(value).toISOString().slice(0, 10) !== value) {
      fail('Data inválida');
    }
    return value;
  }

  function source(value) {
    if (!value || typeof value !== 'object' || value.reviewed !== true ||
        !Number.isSafeInteger(value.page) || value.page < 1) {
      fail('Evidência não revisada ou página ausente');
    }
    id(value.documentId);
    id(value.version);
    id(value.reviewer);
    return value;
  }

  function component(value) {
    if (!COMPONENTS.includes(value)) fail('Componente inválido');
    return value;
  }

  function balance(value) {
    if (!value || Object.keys(value).length !== COMPONENTS.length) {
      fail('Composição do saldo incompleta');
    }
    return Object.fromEntries(COMPONENTS.map(k => [k, cents(value[k])]));
  }

  function serialize(value) {
    return Object.fromEntries(COMPONENTS.map(k => [k, String(value[k])]));
  }

  function total(value) {
    return COMPONENTS.reduce((a, k) => a + value[k], 0n);
  }

  function min(a, b) {
    return a < b ? a : b;
  }

  function round(n, d) {
    return (n * 2n + d) / (2n * d);
  }

  // Taxa racional por período; arredondamento explícito, sem calendário.
  function referenceInterest({principalCents, rateNumerator, rateDenominator, periods, regime}) {
    const p = cents(principalCents);
    const n = cents(rateNumerator);
    const d = cents(rateDenominator);
    if (d === 0n || !Number.isSafeInteger(periods) || periods < 0 ||
        periods > 1200 || !['simples', 'composto'].includes(regime)) {
      fail('Convenção não suportada');
    }
    let b = p;
    const steps = [];
    for (let i = 1; i <= periods; i++) {
      const base = regime === 'simples' ? p : b;
      const j = round(base * n, d);
      b += j;
      steps.push({
        period: i, baseCents: String(base),
        interestCents: String(j), balanceCents: String(b)
      });
    }
    return {version: VERSION, rounding: 'half_up_per_period', balanceCents: String(b), steps};
  }

  function validateOrder(order, allowed) {
    if (!Array.isArray(order) || !order.length || new Set(order).size !== order.length ||
        order.some(k => !allowed.includes(k))) fail('Ordem de imputação inválida');
    return order;
  }

  // Art. 354: juros vencidos antes do principal. Não presume vencimento,
  // ordem entre espécies de juros, nem prioridade de rubricas acessórias.
  // Convenção diversa exige evidência revisada e limites elegíveis expressos.
  function paymentPlan(policy, b) {
    if (!policy) fail('Política de imputação obrigatória');
    source(policy.source);
    if (policy.mode === 'art354') {
      if (COMPONENTS.some(k => k !== 'principal' && !INTEREST.includes(k) && b[k] > 0n)) {
        fail('Rubricas acessórias exigem política documentada');
      }
      const due = Object.fromEntries(INTEREST.map(k => [k, cents(policy.dueInterestCents?.[k])]));
      if (INTEREST.some(k => due[k] > b[k])) fail('Juros vencidos excedem saldo');
      const active = INTEREST.filter(k => due[k] > 0n);
      const order = active.length > 1
        ? validateOrder(policy.interestOrder, active)
        : active;
      if (order.length !== active.length) fail('Ordem entre juros incompleta');
      return [...order.map(k => [k, due[k]]), ['principal', b.principal]];
    }
    if (policy.mode === 'documented') {
      return validateOrder(policy.order, COMPONENTS).map(k => {
        const limit = cents(policy.eligibleCents?.[k]);
        if (limit > b[k]) fail('Limite de imputação excede saldo');
        return [k, limit];
      });
    }
    fail('Política de imputação não suportada');
  }

  // Reconstitui lançamentos, sem provar a taxa efetivamente aplicada.
  function replay(input) {
    const {contractId, opening, events, controls, endDate} = input;
    id(contractId);
    date(endDate);
    date(opening.date);
    source(opening.source);
    if (opening.date > endDate || !Array.isArray(events) || !Array.isArray(controls) ||
        !Number.isSafeInteger(opening.sequence) || opening.sequence < 0) {
      fail('Período, sequência de abertura ou eventos inválidos');
    }

    const b = balance(opening.components);
    // Crédito segregado: não compensa outras rubricas ou dívidas automaticamente.
    let credit = cents(opening.creditCents);
    const seen = new Map();
    const positions = new Set();
    const recordIds = new Set();
    const rows = [];
    const checks = [];

    function snapshot() {
      return {
        balance: serialize(b),
        debtCents: String(total(b)),
        creditCents: String(credit),
        totalCents: String(total(b) - credit)
      };
    }

    const ordered = [
      ...events.map(e => ({...e, recordType: 'event'})),
      ...controls.map(e => ({...e, recordType: 'control'}))
    ];
    for (const e of ordered) {
      date(e.date);
      if (!Number.isSafeInteger(e.sequence) || e.sequence < 1 ||
          e.date < opening.date || e.date > endDate ||
          (e.date === opening.date && e.sequence <= opening.sequence)) {
        fail('Posição fora do período');
      }
      const key = e.date + '#' + e.sequence;
      if (positions.has(key)) fail('Sequência ambígua');
      positions.add(key);
      id(e.id);
      if (recordIds.has(e.id)) fail('Identificador duplicado');
      recordIds.add(e.id);
      source(e.source);
      if (e.contractId !== contractId) fail('Contrato incompatível');
    }
    ordered.sort((a, c) => a.date.localeCompare(c.date) || a.sequence - c.sequence);

    function reduce(k, amount) {
      if (b[k] < amount) fail('Redução sem saldo suficiente');
      b[k] -= amount;
    }

    // Particiona pagamento em baixa efetiva e crédito não imputado.
    function allocate(amount, plan) {
      let remaining = amount;
      const allocations = [];
      for (const [k, limit] of plan) {
        const applied = min(remaining, limit);
        if (applied === 0n) continue;
        reduce(k, applied);
        remaining -= applied;
        allocations.push({component: k, amount: applied});
      }
      credit += remaining;
      return {allocations, surplus: remaining};
    }

    for (const e of ordered) {
      if (e.recordType === 'control') {
        const expected = balance(e.components);
        const expectedCredit = cents(e.creditCents);
        const differences = Object.fromEntries(
          COMPONENTS.map(k => [k, String(b[k] - expected[k])])
        );
        checks.push({
          id: e.id, date: e.date, sequence: e.sequence,
          expected: serialize(expected), actual: serialize(b), differences,
          expectedCreditCents: String(expectedCredit),
          actualCreditCents: String(credit),
          creditDifferenceCents: String(credit - expectedCredit),
          totalDifferenceCents: String(total(b) - credit - total(expected) + expectedCredit),
          matches: COMPONENTS.every(k => b[k] === expected[k]) && credit === expectedCredit,
          source: e.source
        });
        continue;
      }

      const amount = cents(e.amountCents);
      if (amount === 0n) fail('Evento sem valor');
      const k = e.kind === 'payment' ? null : component(e.component);
      let effect = {allocations: [], surplus: 0n};
      let reversal = null;

      if (e.kind === 'debit') {
        b[k] += amount;
      } else if (e.kind === 'credit') {
        effect = allocate(amount, [[k, b[k]]]);
      } else if (e.kind === 'payment') {
        effect = allocate(amount, paymentPlan(e.policy, b));
      } else if (e.kind === 'capitalize') {
        if (k === 'principal') fail('Capitalização inválida');
        reduce(k, amount);
        b.principal += amount;
      } else if (e.kind === 'reverse') {
        const original = seen.get(e.reverses);
        if (!original || !['debit', 'credit', 'payment'].includes(original.kind)) {
          fail('Estorno sem vínculo válido');
        }
        if (original.kind !== 'payment' && original.component !== k) fail('Estorno de rubrica incompatível');
        if (original.reversed + amount > original.amount) fail('Estorno excedente');

        if (original.kind === 'debit') {
          // Estorno de débito já pago: não inventa destinação para a sobra.
          effect = allocate(amount, [[k, b[k]]]);
        } else {
          // Desfaz o efeito registrado; pagamentos multirrubrica só aceitam
          // estorno integral nesta versão. Parcial exige alocação comprovada.
          if (original.kind === 'payment' &&
              (amount !== original.amount || original.reversed !== 0n)) {
            fail('Estorno parcial de pagamento exige alocação documentada');
          }
          const takeCredit = min(amount, original.remainingSurplus);
          if (takeCredit > credit) fail('Crédito do estorno indisponível');
          credit -= takeCredit;
          original.remainingSurplus -= takeCredit;
          let restore = amount - takeCredit;
          const restored = [];
          for (const entry of [...original.remainingAllocations].reverse()) {
            const part = min(restore, entry.amount);
            if (part === 0n) continue;
            b[entry.component] += part;
            entry.amount -= part;
            restore -= part;
            restored.push({component: entry.component, amountCents: String(part)});
          }
          if (restore !== 0n) fail('Estorno não conciliado');
          reversal = {creditRemovedCents: String(takeCredit), restored};
        }
        original.reversed += amount;
      } else {
        fail('Evento não suportado');
      }

      seen.set(e.id, {
        kind: e.kind, component: k, amount, reversed: 0n,
        remainingSurplus: effect.surplus,
        remainingAllocations: effect.allocations.map(a => ({...a}))
      });
      rows.push({
        id: e.id, date: e.date, sequence: e.sequence, kind: e.kind,
        component: k, amountCents: e.amountCents, reverses: e.reverses || null,
        allocations: effect.allocations.map(a => ({
          component: a.component, amountCents: String(a.amount)
        })),
        creditAddedCents: String(effect.surplus), reversal,
        policy: e.kind === 'payment' ? e.policy : null,
        ...snapshot(), source: e.source
      });
    }

    const first = checks.find(c => !c.matches) || null;
    const final = ordered[ordered.length - 1];
    const complete = Boolean(final && final.recordType === 'control' && final.date === endDate);
    return {
      version: VERSION, contractId, endDate, openingAudited: opening.audited === true,
      mode: 'posted_events_only',
      status: first ? 'divergencia_a_investigar' :
        complete ? 'lancamentos_conciliados' : 'controle_final_pendente',
      professionalRelease: false, firstDifference: first,
      ...snapshot(), rows, checks
    };
  }

  // Alocações estruturais, sem inferir vínculo jurídico ou propagar revisão.
  function validateChain({nodes, links}) {
    if (!Array.isArray(nodes) || !Array.isArray(links)) fail('Cadeia inválida');
    const map = new Map();
    const usedOut = new Map();
    const usedIn = new Map();
    const ids = new Set();
    for (const n of nodes) {
      id(n.id);
      id(n.contractId);
      id(n.caseId);
      date(n.date);
      source(n.source);
      if (!Number.isSafeInteger(n.sequence) || n.sequence < 1 || map.has(n.id)) {
        fail('Nó inválido ou duplicado');
      }
      cents(n.amountCents);
      map.set(n.id, n);
    }
    for (const l of links) {
      id(l.id);
      if (ids.has(l.id)) fail('Vínculo duplicado');
      ids.add(l.id);
      source(l.source);
      if (l.confirmed !== true) fail('Vínculo não confirmado');
      const a = map.get(l.from);
      const b = map.get(l.to);
      const v = cents(l.amountCents);
      if (!a || !b || a.caseId !== b.caseId || a.contractId === b.contractId ||
          v === 0n || a.date > b.date || (a.date === b.date && a.sequence >= b.sequence)) {
        fail('Vínculo temporal ou identidade inválida');
      }
      const out = (usedOut.get(a.id) || 0n) + v;
      const inc = (usedIn.get(b.id) || 0n) + v;
      if (out > cents(a.amountCents) || inc > cents(b.amountCents)) fail('Alocação excedente');
      usedOut.set(a.id, out);
      usedIn.set(b.id, inc);
    }
    return {
      version: VERSION, status: 'alocacoes_validadas_estruturalmente',
      professionalRelease: false, links: links.map(l => ({...l})),
      nodes: nodes.map(n => ({
        id: n.id, outCents: String(usedOut.get(n.id) || 0n),
        inCents: String(usedIn.get(n.id) || 0n)
      }))
    };
  }
  return {VERSION, COMPONENTS, referenceInterest, replay, validateChain};
})();
