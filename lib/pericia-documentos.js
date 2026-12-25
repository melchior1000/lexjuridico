'use strict';
// Texto dos documentos que vai para a perícia. Antes cada documento era cortado em 12 mil letras sem
// ninguém saber. O teto total é o mesmo (50 documentos de 12 mil), agora dividido entre os que vieram,
// e o corte é dito à IA e escrito na minuta.
const TOTAL=600000, MINIMO=12000;
function blocosDaPericia(docs){
  const lista=(Array.isArray(docs)?docs:[]).slice(0,50), limite=Math.max(MINIMO,Math.floor(TOTAL/Math.max(1,lista.length))), parciais=[];
  const blocos=lista.map((d,i)=>{
    const texto=String(d&&(d.texto||d.conteudo)||''), nome=String(d&&d.nome||'sem_nome').replace(/\s+/g,' ').slice(0,120);
    let corpo=texto;
    if(texto.length>limite){
      const pct=Math.floor(limite/texto.length*100);
      parciais.push(`${nome} (${pct}% do texto)`);
      corpo=texto.slice(0,limite)+`\n[LEITURA PARCIAL: foram enviados ${pct}% deste documento. Não conclua sobre o que ficou de fora.]`;
    }
    return `=== DOC ${i+1}: ${nome} ===\n${corpo}`;
  }).join('\n\n');
  return {blocos,parciais};
}
module.exports={blocosDaPericia,TOTAL,MINIMO};
