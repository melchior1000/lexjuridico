'use strict';
// TROCA DE MODELO: compara duas rodadas de scripts/prova/ia.js (a de hoje e a do candidato).
//   node scripts/prova/comparar-modelos.js hoje.json candidato.json
// Só passa se: as duas rodadas terminaram com os mesmos casos; o candidato acerta tudo o que o atual acerta;
// e não tem erro grave que o atual não tenha. Mostra o custo e como trocar e como voltar. Não troca nada:
// quem decide é o titular.
const fs=require('node:fs');
function decidir(hoje,cand){
  const motivos=[],a=new Map(hoje.itens.map(i=>[i.id,i])),b=new Map(cand.itens.map(i=>[i.id,i]));
  if(!hoje.completa||!cand.completa)motivos.push('uma das rodadas não terminou');
  if(a.size!==b.size||[...a.keys()].some(k=>!b.has(k)))motivos.push('as rodadas não têm os mesmos casos');
  for(const[id,i]of b){const h=a.get(id);if(h?.ok&&!i.ok)motivos.push('passou a errar '+id+(i.grave?' [grave]':'')+': '+i.porque)}
  const certos=r=>r.itens.filter(i=>i.ok).length;
  return{aprovado:!motivos.length,motivos,certos_hoje:certos(hoje),certos_candidato:certos(cand),total:b.size,custo_hoje:hoje.custo_usd,custo_candidato:cand.custo_usd,variacao_custo:hoje.custo_usd?Math.round((cand.custo_usd/hoje.custo_usd-1)*100):null};
}
function texto(d,hoje,cand){
  const l=['Hoje ('+hoje.modelos.principal+' e '+hoje.modelos.juridico+'): '+d.certos_hoje+' de '+d.total+', US$ '+d.custo_hoje.toFixed(2),'Candidato ('+cand.modelos.principal+' e '+cand.modelos.juridico+'): '+d.certos_candidato+' de '+d.total+', US$ '+d.custo_candidato.toFixed(2)+(d.variacao_custo==null?'':' ('+(d.variacao_custo>0?'+':'')+d.variacao_custo+'%)'),''];
  if(!d.aprovado)return[...l,'REPROVADO: '+d.motivos.join('; ')+'.'].join('\n');
  return[...l,'APROVADO na prova. A troca é decisão do titular.','Trocar, no servidor: LEX_ANTHROPIC_MODEL_TOP='+cand.modelos.principal+' e LEX_ANTHROPIC_LEGAL_MODEL='+cand.modelos.juridico,'Voltar: LEX_ANTHROPIC_MODEL_TOP='+hoje.modelos.principal+' e LEX_ANTHROPIC_LEGAL_MODEL='+hoje.modelos.juridico].join('\n');
}
if(require.main===module){
  const[x,y]=process.argv.slice(2).map(f=>JSON.parse(fs.readFileSync(f,'utf8'))),d=decidir(x,y);
  console.log(texto(d,x,y));if(!d.aprovado)process.exitCode=1;
}
module.exports={decidir,texto};
