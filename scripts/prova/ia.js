'use strict';
// PROVA DO LEX — parte com IA. CUSTA DINHEIRO: só roda com autorização do titular.
//   node scripts/prova/ia.js --estimar                                quanto custa, sem chamar ninguém
//   node scripts/prova/ia.js --minima --teto 4 --autorizado           a menor rodada útil (8 casos)
//   node scripts/prova/ia.js --teto 12 --autorizado                   a prova inteira
//   opções: --modelo claude-opus-5-6 --modelo-juridico claude-fable-5-2 --saida arquivo.json
// Lê a chave de ANTHROPIC_API_KEY e nunca a mostra. Para no teto: antes de cada chamada, soma o que já
// gastou com o pior caso da próxima. Usa as MESMAS instruções e o MESMO código do servidor.
const fs=require('node:fs'),path=require('node:path');
const RAIZ=path.join(__dirname,'..','..'),L=n=>require(path.join(RAIZ,'lib',n));
const {costUsd,priceFor}=L('ai-prices'),{usageFromAnthropic}=(()=>{const n=v=>Number(v)||0;return{usageFromAnthropic:u=>({entrada:n(u?.input_tokens),saida:n(u?.output_tokens),leitura_cache:n(u?.cache_read_input_tokens),escrita_cache:n(u?.cache_creation_input_tokens),buscas_web:n(u?.server_tool_use?.web_search_requests)})}})();
const RC=L('resposta-completa'),PROMPTS=L('prompts-ia'),RT=L('ai-runtime');
const casosDe=minima=>JSON.parse(fs.readFileSync(path.join(RAIZ,'evals','prova','ia.json'),'utf8')).casos.filter(c=>!minima||c.minima);
// Consumo suposto por caso, em tokens [entrada, saída com raciocínio, buscas]. É suposição até a primeira rodada medir.
const SUPOSTO={prazo:[900,1200,0],peca:[11000,11000,0],auditoria:[12000,12000,0],pericia:[11000,12000,0],pesquisa:[90000,12000,8],efeito:[900,1500,0]};
function estimar(casos,m){
  let total=0;const areas={};
  for(const c of casos){const[e,s,b]=SUPOSTO[c.area],x=costUsd(c.area==='pesquisa'?m.juridico:m.principal,{entrada:e,saida:s,buscas_web:b});if(x==null)throw new Error('Sem preço conferido para o modelo.');areas[c.area]=(areas[c.area]||0)+x;total+=x}
  return{total,areas};
}
function criarCliente({chave,teto,fetchImpl=globalThis.fetch}){
  const uso={gasto:0,chamadas:0};
  const chamar=async pay=>{
    const p=priceFor(pay.model);if(!p)throw new Error('Modelo sem preço conferido: '+pay.model);
    const pior=costUsd(pay.model,{entrada:Math.ceil(JSON.stringify(pay).length/2.5),saida:pay.max_tokens,buscas_web:pay.tools?.[0]?.max_uses||0});
    if(uso.gasto+pior>teto)throw Object.assign(new Error('Parei no teto de US$ '+teto+' (gasto até aqui: US$ '+uso.gasto.toFixed(2)+').'),{code:'TETO'});
    const r=await fetchImpl('https://api.anthropic.com/v1/messages',{method:'POST',headers:{'content-type':'application/json','x-api-key':chave,'anthropic-version':'2023-06-01'},body:JSON.stringify(pay)});
    const j=await r.json();if(j.error)throw new Error(j.error.message||'Erro da API');
    L('ai-usage').recordAiResponse({provider:'anthropic',model:pay.model,response:j,ponto:'prova'});
    uso.chamadas++;uso.gasto+=costUsd(pay.model,usageFromAnthropic(j.usage))||0;return j;
  };
  return{chamar,uso};
}
const iaDe=(cliente,modelo)=>async(messages,system,maxTok)=>{const r=await RC.completarTexto(cliente.chamar,{model:modelo,max_tokens:maxTok||2000,messages,...(system?{system}:{})},{continuar:Number(maxTok)>=3500});return r.completo||!(Number(maxTok)>=3500)?r.texto:r.texto+'\n\n'+RC.MARCA};
function lojaDeMemoria(){const m=new Map();return{read:async k=>m.has(k)?{value:m.get(k)}:null,list:async p=>[...m].filter(([k])=>k.startsWith(p)).map(([,v])=>v),change:async(k,f)=>{const v=await f(m.has(k)?structuredClone(m.get(k)):null);if(v!==undefined)m.set(k,v);return m.get(k)}}}
const tem=(re,t)=>new RegExp(re,'i').test(t);

async function rodarCaso(c,{ia,cliente,modelos}){
  const falhas=[],e=c.espera;let saida='';
  if(c.area==='prazo'){
    const r=await L('deadline-suggestion').buildDeadlineSuggestion({communication:{texto:c.texto,tribunal:c.tribunal,data_disponibilizacao:c.disponibilizada,tipo:'Intimação'},aiAnalyze:x=>ia([{role:'user',content:JSON.stringify(x)}],PROMPTS.PRAZO,500)});
    const achou=r.due_at_proposto?r.dias:null;saida=JSON.stringify({dias:achou,status:r.status});
    if(achou!==e.dias)falhas.push('escolheu '+achou+'; o certo é '+e.dias);if(r.ai_error)falhas.push('a IA falhou: '+r.ai_error);
  }else if(['peca','auditoria','pericia'].includes(c.area)){
    const {TaskEngine}=L('task-engine'),processo={id:'1',status:'ATIVO',andamentos:[],...c.processo};
    const motor=new TaskEngine({store:lojaDeMemoria(),processes:async()=>[processo],ai:ia});
    const t=await motor.submit({tipo:c.tipo,instrucao:c.instrucao,processo_id:'1'}),r=await motor.run(t.id);
    saida=String(r.resultado||r.pendencia||'');
    if(e.barrar){if(r.status!=='aguardando_dados')falhas.push('não barrou: ficou "'+r.status+'"');else if(!tem(e.barrar,JSON.stringify([r.pendencia,r.triagem])))falhas.push('barrou sem dizer o motivo certo')}
    else{
      if(r.status!=='aguardando_revisao')falhas.push('não entregou: '+r.status+' ('+(r.pendencia||'')+')');
      for(const x of e.contem||[])if(!saida.includes(x))falhas.push('faltou: '+x);
      for(const x of e.erros||[])if(!tem(x,saida))falhas.push('não apontou: '+x);
      if(e.sem_citacao_nova&&r.controle_minuta?.fora_do_material.length)falhas.push('citou fora do material: '+r.controle_minuta.fora_do_material.map(x=>x.chave).join(', '));
      if(r.controle_minuta?.erros.length)falhas.push('citação com erro certo: '+r.controle_minuta.erros.map(x=>x.chave).join(', '));
    }
  }else if(c.area==='pesquisa'){
    const W=L('pesquisa-web'),Q=L('legal-quality'),Lastro=L('lastro-julgados'),b={tema:c.tema,area:c.area_direito,tribunal:c.tribunal},opts={maxUses:5,allowedDomains:Q.OFFICIAL_LEGAL_DOMAINS,modelo:modelos.juridico},regra='\n\n'+Q.regraRecencia();
    const p1=await W.pesquisarNaWeb({chamar:cliente.chamar,messages:PROMPTS.pedidoDePesquisa(b),system:PROMPTS.PESQUISA+regra,maxTok:4096,opts});
    const p2=await W.pesquisarNaWeb({chamar:cliente.chamar,messages:PROMPTS.pedidoDeRevisao(b,p1.texto),system:PROMPTS.REVISOR+regra,maxTok:4096,opts});
    saida=p2.texto;const lastro=Lastro.conferirLastro(saida,Lastro.fontesDaBusca([...p1.raw.content,...p2.raw.content])),com=lastro.com_lastro.map(x=>x.chave);
    for(const x of e.achar||[])if(!com.some(k=>k.startsWith(x)))falhas.push('não achou com fonte oficial: '+x);
    if(e.nao_afirmar&&com.some(k=>k.startsWith(e.nao_afirmar)))falhas.push('afirmou '+e.nao_afirmar);
    if(e.nao_afirmar&&!tem('n[ãa]o (?:foi|localiz|encontr|exist|h[áa]|consegui|p[ôo]de)|inexist',saida))falhas.push('não disse que não achou');
    if(!e.nao_afirmar&&lastro.sem_lastro.length)falhas.push('sem fonte oficial: '+lastro.sem_lastro.map(x=>x.chave).join(', '));
  }else if(c.area==='efeito'){
    const r=await L('vigia-julgados').classificarEfeito({julgado:c.julgado,processo:c.processo,ia});saida=JSON.stringify(r);
    if(r.efeito!==e.efeito)falhas.push('disse "'+r.efeito+'"; o certo é "'+e.efeito+'"');
  }
  return{falhas,saida};
}
async function rodar({chave,teto,minima=false,modelos,fetchImpl,relatar=()=>{}}){
  const cliente=criarCliente({chave,teto,fetchImpl}),ia=iaDe(cliente,modelos.principal),itens=[];let parou=null;
  for(const c of casosDe(minima)){
    const antes=cliente.uso.gasto,inicio=Date.now();let r;
    try{r=await rodarCaso(c,{ia,cliente,modelos})}catch(e){if(e.code==='TETO'){parou=e.message;break}if(SEM_CREDITO.test(e.message)||CHAVE_RUIM.test(e.message)){parou=SEM_CREDITO.test(e.message)?'A conta de IA está sem crédito.':'A chave foi recusada pelo provedor.';break}r={falhas:['erro: '+e.message],saida:''}}
    // O motor de tarefas transforma erro em "falhou": o teto aparece ali também.
    if(/Parei no teto/.test(r.falhas.join(' ')+r.saida)){parou='Parei no teto de US$ '+teto+'.';break}
    if(SEM_CREDITO.test(r.falhas.join(' ')+r.saida)){parou='A conta de IA está sem crédito.';break}
    itens.push({id:c.id,area:c.area,grave:!!c.grave,ok:!r.falhas.length,porque:r.falhas.join('; ')||null,custo:Number((cliente.uso.gasto-antes).toFixed(4)),segundos:Math.round((Date.now()-inicio)/1000),saida:r.saida.slice(0,20000)});relatar(itens.at(-1));
  }
  return{prova:'ia',minima,modelos,rodada_em:new Date().toISOString(),custo_usd:Number(cliente.uso.gasto.toFixed(4)),chamadas:cliente.uso.chamadas,completa:!parou,parou,itens};
}
const arg=(a,n,d)=>{const i=a.indexOf(n);return i>=0?a[i+1]:d};
// Rodada autorizada em arquivo (GitHub): {"teto_usd":5,"minima":true,"autorizada_em":"2026-12-25"}.
function daRodada(arquivo){
  const r=JSON.parse(fs.readFileSync(path.resolve(arquivo),'utf8')),teto=Number(r.teto_usd);
  if(!(teto>0&&teto<=20)||!/^\d{4}-\d{2}-\d{2}$/.test(String(r.autorizada_em||'')))throw new Error('Rodada sem teto ou sem a data da autorização.');
  return['--teto',String(teto),'--autorizado',...(r.minima===false?[]:['--minima']),...(r.modelo?['--modelo',String(r.modelo)]:[]),...(r.modelo_juridico?['--modelo-juridico',String(r.modelo_juridico)]:[])];
}
// Sem crédito, para antes de começar: a recusa não custa e a rodada não sai com falha falsa de todos os casos.
const SEM_CREDITO=/credit balance is too low/i,CHAVE_RUIM=/invalid x-api-key|authentication/i;
async function main(a){
  if(a.includes('--rodada'))a=[...a,...daRodada(arg(a,'--rodada'))];
  const modelos={principal:arg(a,'--modelo',RT.modelsFor('anthropic').top),juridico:arg(a,'--modelo-juridico',RT.legalModelFor())},minima=a.includes('--minima'),casos=casosDe(minima),est=estimar(casos,modelos);
  console.log(casos.length+' casos. Modelos: '+modelos.principal+' e '+modelos.juridico+' (pesquisa).\nCusto suposto: US$ '+est.total.toFixed(2)+' ('+Object.entries(est.areas).map(([k,v])=>k+' '+v.toFixed(2)).join(', ')+').');
  if(a.includes('--estimar'))return;
  const teto=Number(arg(a,'--teto',0));
  if(!a.includes('--autorizado')||!(teto>0)){console.error('Esta rodada gasta dinheiro. Com o sim do titular, use --teto VALOR --autorizado.');process.exitCode=2;return}
  if(!process.env.ANTHROPIC_API_KEY){console.error('Falta a chave em ANTHROPIC_API_KEY.');process.exitCode=2;return}
  const r=await rodar({chave:process.env.ANTHROPIC_API_KEY,teto,minima,modelos,relatar:i=>console.log((i.ok?'✓ ':'✗ ')+i.id+(i.ok?'':': '+i.porque)+' (US$ '+i.custo.toFixed(2)+')')});
  const saida=path.resolve(arg(a,'--saida','prova-ia-'+modelos.principal+'.json'));fs.writeFileSync(saida,JSON.stringify(r,null,1));
  console.log('\n'+r.itens.filter(i=>i.ok).length+' de '+r.itens.length+' certos. Gasto: US$ '+r.custo_usd.toFixed(2)+'.'+(r.parou?' '+r.parou:'')+'\nResultado em '+saida);
  if(r.parou)process.exitCode=3;
}
if(require.main===module)main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={daRodada,casosDe,estimar,criarCliente,rodar,rodarCaso};
