'use strict';
// Junta, processo por processo, as mudanças feitas na memória deste servidor com o que está
// no banco, quando o banco já tem uma versão mais nova (outro aparelho ou a cópia anterior do
// servidor gravou antes). Antes a gravação inteira era recusada ("Sua cópia está
// desatualizada") e a mudança ficava só na memória, perdida no próximo reinício.
//
// base  = como a lista estava na última vez que memória e banco bateram
// nossos = a lista na memória agora
// deles  = a lista no banco agora
// Regra: o que só um lado mudou entra. Se os dois mudaram o MESMO processo, junta campo a campo: antes
// ficava a ficha inteira da memória, e mudar o nome apagava o prazo que outra cópia acabara de confirmar
// (revisão de 27/12/2026). No mesmo campo, fica o nosso (é o mais recente) e conta como conflito.
// Prazo é diferente: nenhum prazo confirmado some. Os dois lados entram, e só sai o que teve baixa.
const {isDeepStrictEqual: igual} = require('node:util');
const {prazosAbertos, camposDoPrincipal} = require('./prazos-abertos');
const chave = p => String(p.id);
const tem = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const DE_PRAZO = k => /^(prazo|dataPrazo|next_action_due_at|deadline|djen_id_origem)/i.test(k);
const bloco = p => Object.fromEntries(Object.entries(p || {}).filter(([k]) => DE_PRAZO(k)));

// Lista que os dois mudaram (andamentos, lembretes, histórico): a do banco mais o que só nós pusemos,
// menos o que nós tiramos e eles não mexeram.
function juntarListas(antes, nossa, deles) {
  const b = Array.isArray(antes) ? antes : [];
  const dentro = (x, lista) => lista.some(y => igual(x, y));
  const novas = nossa.filter(x => !dentro(x, b) && !dentro(x, deles));
  const nossosIds = new Set(novas.map(x => x && x.id).filter(id => id != null).map(String));
  const ficam = deles.filter(x => !(dentro(x, b) && !dentro(x, nossa)) && !(x && x.id != null && nossosIds.has(String(x.id))));
  return [...novas, ...ficam];
}
// Prazo mudado dos dois lados: cada intimação confirmada é um item. Entra a de qualquer lado; sai só a que
// um lado baixou e o outro não mexeu. Data diferente para a mesma intimação: fica a mais cedo.
function juntarPrazos(antes, nosso, deles) {
  const id = x => String(x.djen_id ?? 'sem-numero:' + x.due_at), mapa = p => new Map(prazosAbertos(p).map(x => [id(x), x]));
  const b = mapa(antes), n = mapa(nosso), d = mapa(deles), lista = [];
  for (const k of new Set([...n.keys(), ...d.keys()])) {
    const bx = b.get(k), nx = n.get(k), dx = d.get(k);
    if (nx && dx) lista.push(bx && igual(bx, nx) ? dx : bx && igual(bx, dx) ? nx : nx.due_at <= dx.due_at ? nx : dx);
    else { const x = nx || dx; if (!bx || !igual(bx, x)) lista.push(x); }
  }
  // Os demais campos de prazo vêm do banco; a baixa total só vale se não sobrou prazo aberto.
  const campos = {...bloco(deles)};
  if (lista.length) {
    Object.assign(campos, camposDoPrincipal(lista));
    if (campos.prazo_baixa?.ativa === true) campos.prazo_baixa = {...campos.prazo_baixa, ativa: false, encerrada_por: 'há outro prazo aberto neste processo'};
  } else if (b.size || n.size || d.size) {
    const baixou = !n.size && b.size ? nosso : deles;
    Object.assign(campos, bloco(baixou));
  }
  if (Array.isArray(nosso.deadline_history) || Array.isArray(deles.deadline_history))
    campos.deadline_history = juntarListas(antes?.deadline_history, nosso.deadline_history || [], deles.deadline_history || []).slice(0, 50);
  return campos;
}
function juntarFicha(antes, nosso, deles) {
  const base = antes || {}, novo = {...deles};
  let conflito = false;
  const prazoNosso = !igual(bloco(base), bloco(nosso)), prazoDeles = !igual(bloco(base), bloco(deles));
  for (const k of new Set([...Object.keys(base), ...Object.keys(nosso)])) {
    if (DE_PRAZO(k) || igual(base[k], nosso[k])) continue;
    const mudouLa = !igual(base[k], deles[k]) && !igual(nosso[k], deles[k]);
    // O prazo confirmado lá é daquele número: trocar o número aqui levaria o prazo para outros autos.
    if (k === 'numero' && prazoDeles && !igual(nosso[k], deles[k])) { conflito = true; continue; }
    if (!mudouLa) { if (tem(nosso, k)) novo[k] = nosso[k]; else delete novo[k]; continue; }
    if (k === 'atualizado_em' || k === 'ultima_atualizacao') { if (String(nosso[k] || '') > String(deles[k] || '')) novo[k] = nosso[k]; continue; }
    if (Array.isArray(nosso[k]) && Array.isArray(deles[k])) { novo[k] = juntarListas(base[k], nosso[k], deles[k]); continue; }
    conflito = true;
    if (tem(nosso, k)) novo[k] = nosso[k]; else delete novo[k];
  }
  if (prazoNosso) {
    const doisLados = prazoDeles && !igual(bloco(nosso), bloco(deles));
    const semConfirmado = !prazosAbertos(base).length && !prazosAbertos(nosso).length && !prazosAbertos(deles).length;
    if (doisLados) conflito = true;
    const campos = doisLados && !semConfirmado ? juntarPrazos(base, nosso, deles) : bloco(nosso);
    for (const k of Object.keys(novo)) if (DE_PRAZO(k)) delete novo[k];
    Object.assign(novo, campos);
  }
  return {novo, conflito};
}

function mesclarProcessos(base, nossos, deles) {
  const mapa = lista => new Map((lista || []).map(p => [chave(p), p]));
  const b = mapa(base), n = mapa(nossos), d = mapa(deles);
  const resultado = (deles || []).map(p => p);
  const pos = new Map(resultado.map((p, i) => [chave(p), i]));
  let aplicadas = 0, conflitos = 0;
  for (const [id, nosso] of n) {
    const antes = b.get(id);
    if (antes && igual(antes, nosso)) continue; // não mexemos neste
    const delesAgora = d.get(id);
    if (antes && !delesAgora) {
      // Excluída em outro aparelho enquanto mexíamos nela: continua excluída (há cópia), salvo se tem prazo aberto.
      conflitos++;
      if (!prazosAbertos(nosso).length) continue;
    }
    if (!delesAgora) { pos.set(id, resultado.length); resultado.push(nosso); }
    else if ((antes && igual(antes, delesAgora)) || igual(delesAgora, nosso)) resultado[pos.get(id)] = nosso;
    else { const {novo, conflito} = juntarFicha(antes, nosso, delesAgora); if (conflito) conflitos++; resultado[pos.get(id)] = novo; }
    aplicadas++;
  }
  // Apagados por nós: saem só se ninguém mexeu neles no banco.
  const remover = new Set();
  for (const [id, antes] of b) {
    if (n.has(id) || !d.has(id)) continue;
    if (igual(d.get(id), antes)) { remover.add(id); aplicadas++; } else conflitos++;
  }
  return { processos: resultado.filter(p => !remover.has(chave(p))), aplicadas, conflitos };
}

module.exports = { mesclarProcessos };
