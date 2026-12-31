'use strict';
// Acorda o servidor do LEX nas horas marcadas em vercel.json. De madrugada ele dorme, para as horas grátis do mês darem até o
// fim (lib/horarios-diario.js), e servidor que dorme não acorda sozinho. A agenda grátis da Vercel roda cada horário uma vez por
// dia, dentro daquela hora. Só visita o endereço público /health; não recebe nem mostra dado nenhum.
const SERVIDOR='https://lex-juridico.onrender.com';
module.exports=async function(req,res){
  const fim=Date.now()+25000;let acordado=false;
  while(!acordado&&Date.now()<fim){
    try{const r=await fetch(SERVIDOR+'/health',{signal:AbortSignal.timeout(Math.max(1000,fim-Date.now()))});acordado=r.ok}catch{/* ainda subindo */}
    if(!acordado&&Date.now()<fim-2000)await new Promise(r=>setTimeout(r,2000));else break;
  }
  res.setHeader('Cache-Control','no-store');res.statusCode=acordado?200:202;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:acordado}));
};
module.exports.SERVIDOR=SERVIDOR;
