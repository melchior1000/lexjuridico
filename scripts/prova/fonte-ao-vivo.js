'use strict';
// Lê o site do STJ DE VERDADE e confere citações conhecidas. Sem IA, sem chave, sem custo e sem dado de cliente.
// Serve para provar que o leitor funciona e para descobrir cedo se o STJ mudar o formato dos arquivos.
//   node scripts/prova/fonte-ao-vivo.js
const {criarLeitorSTJ}=require('../../lib/stj-dados-abertos'),{conferirNaFonte,textoDaFonte,resumoDaFonte}=require('../../lib/conferir-na-fonte');
const S298='O alongamento de dívida originada de crédito rural não constitui faculdade da instituição financeira, mas, direito do devedor nos termos da lei.';
const T1234='É ônus do executado provar que a pequena propriedade rural é explorada pela família para fins de reconhecimento de sua impenhorabilidade.';
const CASOS=[
  ['súmula certa','Súmula 298 do STJ: "'+S298+'"','confere'],
  ['súmula sem o "não"','Súmula 298 do STJ: "'+S298.replace('não ','')+'"','difere'],
  ['tema certo','Tema 1.234 do STJ: "'+T1234+'"','confere'],
  ['tema com a parte trocada','Tema 1.234 do STJ: "'+T1234.replace('executado','exequente')+'"','difere'],
  ['julgado certo','(STJ, Corte Especial, REsp 2.080.023/MG, Rel. Min. Nancy Andrighi, julgado em 06/11/2024)','confere'],
  ['julgado com relator trocado','(STJ, Corte Especial, REsp 2.080.023/MG, Rel. Min. Og Fernandes, julgado em 06/11/2024)','difere'],
  ['julgado inventado','(STJ, Terceira Turma, REsp 9.111.111/MG, Rel. Min. Nancy Andrighi, julgado em 05/11/2024)','nao_confirmado']
];
async function main(){
  const S=require('../../lib/stj-dados-abertos'),{extractPdfText}=require('../../lib/document-reader');
  const stj=criarLeitorSTJ(),t0=Date.now(),seg=()=>((Date.now()-t0)/1000).toFixed(1)+' s';let falhas=0;
  const passo=async(nome,f)=>{try{console.log('· '+nome+': '+await f()+' ('+seg()+', memória '+Math.round(process.memoryUsage().rss/1048576)+' MB)')}catch(e){falhas++;console.log('✗ '+nome+': '+e.message)}};
  await passo('temas',async()=>{const m=await stj.temas();if(m.size<1000)throw new Error('só '+m.size);return m.size+' temas; com processo e relator: '+[...m.values()].filter(t=>t.processos.some(p=>p.relator)).length});
  for(const k of ['sumulas','sumulas2'])await passo('arquivo '+k,async()=>{const b=await S.baixar(S.URLS[k]),r=await extractPdfText(b),m=S.lerSumulas(r.text),i=r.text.search(/S[ÚU]MULA/);return b.length+' bytes, '+r.text.length+' letras ('+r.reason+'), '+m.size+' lidas; começo: '+JSON.stringify(r.text.slice(Math.max(0,i-20),i+400))});
  await passo('súmulas',async()=>{const m=await stj.sumulas();const u=Math.max(...[...m.keys()].map(Number)),faltam=Array.from({length:u},(_,i)=>String(i+1)).filter(n=>!m.has(n));if(u<676)throw new Error('lista atrasada: última '+u);return m.size+' súmulas, última '+u+', não lidas: '+(faltam.join(' ')||'nenhuma')+', canceladas '+[...m.values()].filter(s=>s.cancelada).length});
  await passo('arquivos da Terceira Turma',async()=>{const a=await stj.arquivos('terceira-turma');return a.length+' meses, último '+a[0].mes});
  await passo('mês inteiro da Terceira Turma',async()=>{const a=(await stj.arquivos('terceira-turma'))[0],meses={};const n=await stj.percorrerMes('terceira-turma',a.mes,x=>{const k=String(x.data_julgamento).slice(0,7);meses[k]=(meses[k]||0)+1});if(!n)throw new Error('nenhum acórdão lido');return n+' acórdãos; meses de julgamento '+JSON.stringify(meses)});
  for(const[nome,texto,certo]of CASOS){
    const r=await conferirNaFonte(texto,{stj}),i=r.itens[0],ok=i?.resultado===certo;if(!ok)falhas++;
    console.log((ok?'✓ ':'✗ ')+nome+': '+(i?.resultado||'não viu')+(ok?'':' (o certo é '+certo+')')+' ('+seg()+')\n    '+textoDaFonte(r).slice(0,420));
  }
  console.log(falhas?'\n'+falhas+' falha(s).':'\nLeitura ao vivo do STJ: tudo certo.');process.exitCode=falhas?1:0;
}
main().catch(e=>{console.error(e);process.exitCode=1});
