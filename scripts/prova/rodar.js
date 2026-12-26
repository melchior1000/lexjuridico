'use strict';
// PROVA DO LEX — parte sem IA (de graça, roda a cada mudança no GitHub).
//   node scripts/prova/rodar.js                     mostra a nota de cada área e o que falhou
//   node scripts/prova/rodar.js --raiz ../outra     mede outra cópia do LEX com a mesma prova
//   node scripts/prova/rodar.js --reserva           mede com os casos guardados (não use para corrigir)
//   node scripts/prova/rodar.js --gravar            grava a linha de base (só quando a nota subir)
// A parte com IA está em scripts/prova/ia.js, custa dinheiro e só roda com autorização.
const fs=require('node:fs'),path=require('node:path');
const N=require('./notas');
const PASTA=path.join(N.RAIZ,'evals','prova'),BASE=path.join(PASTA,'linha-de-base.json');
const AREAS=[
  ['prazos','Prazo na intimação','prazos.json',N.notaPrazo],
  ['peca','Citações da peça','pecas.json',N.notaPeca],
  ['pericia','Conferência do laudo','pericia.json',N.notaPericia],
  ['pesquisa','Pesquisa com fonte','pesquisa.json',N.notaPesquisa],
  ['fonte','Citação no tribunal','fonte.json',N.notaFonte],
  ['julgados','Julgado novo x processo','julgados.json',N.notaJulgado]
];
const ler=nome=>JSON.parse(fs.readFileSync(path.join(PASTA,nome),'utf8'));
async function rodarProva({raiz=N.RAIZ,areas=AREAS}={}){
  const out={areas:{}};
  for(const [id,nome,arquivo,nota] of areas){
    const casos=ler(arquivo).casos,itens=[];
    for(const caso of casos){
      let r;try{r=await nota(caso,raiz);}catch(e){r={ok:false,porque:'erro do programa: '+e.message};}
      itens.push({id:caso.id,ok:r.ok,grave:caso.grave===true,porque:r.porque||null});
    }
    const existe=itens.some(i=>i.ok!==null),certos=itens.filter(i=>i.ok===true).length;
    out.areas[id]={nome,existe,certos,total:itens.length,nota:existe?Math.round(certos/itens.length*100):null,graves:itens.filter(i=>i.ok===false&&i.grave).map(i=>i.id),itens};
  }
  return out;
}
// Trava: um caso que a linha de base acertava não pode passar a errar. A média não compensa.
function comparar(base,agora){
  const piorou=[],melhorou=[];
  for(const [id,a] of Object.entries(agora.areas)){
    const certosAntes=new Set(base?.areas?.[id]?.certos||[]);
    for(const i of a.itens){
      if(certosAntes.has(i.id)&&i.ok!==true)piorou.push({area:id,id:i.id,porque:i.porque});
      if(!certosAntes.has(i.id)&&i.ok===true)melhorou.push({area:id,id:i.id});
    }
  }
  return{aprovado:piorou.length===0,piorou,melhorou};
}
const resumoBase=r=>({observacao:'Casos que o LEX acerta hoje. Nenhum deles pode passar a errar. Atualize com: node scripts/prova/rodar.js --gravar',areas:Object.fromEntries(Object.entries(r.areas).map(([id,a])=>[id,{certos:a.itens.filter(i=>i.ok===true).map(i=>i.id)}]))});
function texto(r){
  const l=[];
  for(const a of Object.values(r.areas)){
    l.push(a.nome+': '+(a.existe?a.certos+' de '+a.total+' ('+a.nota+'%)'+(a.graves.length?', '+a.graves.length+' falha(s) grave(s)':''):'ainda não existe no LEX'));
    if(a.existe)for(const i of a.itens)if(i.ok!==true)l.push('   ✗ '+i.id+(i.grave?' [grave]':'')+': '+i.porque);
  }
  return l.join('\n');
}
// Prova de reserva: casos escritos antes da correção e guardados. Mede se a melhora vale fora da prova conhecida.
async function rodarReserva(raiz=N.RAIZ){
  const nota={prazos:N.notaPrazo,peca:N.notaPeca,julgados:N.notaJulgado},itens=[];
  for(const caso of ler('reserva.json').casos){const r=await nota[caso.area](caso,raiz);itens.push({id:caso.id,ok:r.ok,porque:r.porque||null});}
  return itens;
}
async function main(argv){
  const i=argv.indexOf('--raiz'),raiz=i>=0?path.resolve(argv[i+1]):N.RAIZ;
  if(argv.includes('--reserva')){
    const itens=await rodarReserva(raiz);
    console.log('Prova de reserva: '+itens.filter(x=>x.ok).length+' de '+itens.length);
    for(const x of itens)if(!x.ok)console.log('   ✗ '+x.id+': '+x.porque);
    return;
  }
  const r=await rodarProva({raiz});
  console.log(texto(r));
  if(argv.includes('--gravar')){fs.writeFileSync(BASE,JSON.stringify(resumoBase(r),null,1)+'\n');console.log('\nLinha de base gravada.');return;}
  if(raiz!==N.RAIZ||!fs.existsSync(BASE))return;
  const c=comparar(JSON.parse(fs.readFileSync(BASE,'utf8')),r);
  if(c.melhorou.length)console.log('\nPassou a acertar: '+c.melhorou.map(x=>x.id).join(', '));
  if(!c.aprovado){console.error('\nREPROVADO. Passou a errar: '+c.piorou.map(x=>x.id+' ('+x.porque+')').join('; '));process.exitCode=1;}
}
if(require.main===module)main(process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1;});
module.exports={rodarProva,rodarReserva,comparar,resumoBase,texto,AREAS,BASE,PASTA};
