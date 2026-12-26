'use strict';
// Junta, processo por processo, as mudanças feitas na memória deste servidor com o que está
// no banco, quando o banco já tem uma versão mais nova (outro aparelho ou a cópia anterior do
// servidor gravou antes). Antes a gravação inteira era recusada ("Sua cópia está
// desatualizada") e a mudança ficava só na memória, perdida no próximo reinício.
//
// base  = como a lista estava na última vez que memória e banco bateram
// nossos = a lista na memória agora
// deles  = a lista no banco agora
// Regra: o que só nós mudamos entra; o que só eles mudaram fica; se os dois mudaram o mesmo
// processo, fica o nosso (é a mudança mais recente) e conta como conflito.
const chave = p => String(p.id);
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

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
    if (delesAgora && antes && !igual(antes, delesAgora) && !igual(delesAgora, nosso)) conflitos++;
    if (pos.has(id)) resultado[pos.get(id)] = nosso;
    else { pos.set(id, resultado.length); resultado.push(nosso); }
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
