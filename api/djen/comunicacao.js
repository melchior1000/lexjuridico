'use strict';

const crypto=require('node:crypto');
const {SERVIDOR_LEX,pedidoCanonico,reciboValido}=require('../../lib/djen-passagem');
const UPSTREAM='https://comunicaapi.pje.jus.br/api/v1';
const RETRYABLE=new Set([500,502,503,504]);
// A função tem 30 s (vercel.json). O prazo interno deixa folga para responder.
const PRAZO_MS=25000,TENTATIVA_MS=12000;
function sleep(ms){return new Promise(r=>setTimeout(r,ms))}
function safeInt(value,fallback,min,max){const n=Number(value);return Number.isInteger(n)&&n>=min&&n<=max?n:fallback}
function validDate(value){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const d=new Date(value+'T00:00:00Z');
  return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===value;
}
function dateSpanDays(a,b){return Math.floor((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/86400000)+1}
function authOk(req){
  const expected=String(process.env.DJEN_GATEWAY_KEY||'');
  const supplied=String(req.headers['x-api-key']||req.headers['authorization']||'').replace(/^Bearer\s+/i,'');
  if(!expected||!supplied)return false;
  const a=Buffer.from(expected,'utf8'),b=Buffer.from(supplied,'utf8');
  return a.length===b.length&&crypto.timingSafeEqual(a,b);
}
// Sem chave combinada: pergunta ao servidor do LEX se o recibo é dele e é para este pedido.
async function reciboOk(req,query){
  const recibo=req.headers['x-lex-recibo'];
  if(!reciboValido(recibo))return false;
  const servidor=String(process.env.LEX_SERVIDOR_URL||SERVIDOR_LEX).replace(/\/+$/,'');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
  try{
    const r=await fetch(servidor+'/api/djen/recibo',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({recibo,pedido:pedidoCanonico(query)}),signal:controller.signal});
    if(r.status!==200)return false;
    return (await r.json())?.ok===true;
  }catch{return false}
  finally{clearTimeout(timer)}
}
module.exports=async function handler(req,res){
  if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).json({ok:false,error:'METHOD_NOT_ALLOWED'})}
  const inicioMs=Date.now(),q=req.query||{},numeroOab=String(q.numeroOab||'').trim(),ufOab=String(q.ufOab||'').trim().toUpperCase();
  // Segunda rede (lib/djen.js porNome): busca pelo nome do advogado. Antes o gateway só aceitava
  // OAB e devolvia 400 para o nome, então a segunda rede nunca rodava por aqui.
  const nomeAdvogado=String(q.nomeAdvogado||'').replace(/\s+/g,' ').trim();
  const inicio=String(q.dataDisponibilizacaoInicio||'').trim(),fim=String(q.dataDisponibilizacaoFim||'').trim();
  const porNome=!numeroOab&&nomeAdvogado.length>=8&&nomeAdvogado.length<=120&&/\s/.test(nomeAdvogado)&&/^[\p{L}\s.'-]+$/u.test(nomeAdvogado);
  const porOab=/^\d+(?:-[A-Z])?$/.test(numeroOab)&&/^[A-Z]{2}$/.test(ufOab);
  // Pelo número do processo: pega a publicação em que a nossa OAB não aparece (outro advogado, outra inscrição).
  const numeroProcesso=String(q.numeroProcesso||'').trim(),porNumero=!numeroOab&&!nomeAdvogado&&/^\d{20}$/.test(numeroProcesso);
  if((!porOab&&!porNome&&!porNumero)||!validDate(inicio)||!validDate(fim)){
    return res.status(400).json({ok:false,error:'BAD_REQUEST'});
  }
  const span=dateSpanDays(inicio,fim);
  // Um processo só tem poucas publicações: o período pode ser o do Diário inteiro.
  const maxDays=porNumero?1100:7;
  if(span<1||span>maxDays)return res.status(400).json({ok:false,error:'DATE_RANGE_INVALID',maxDays});
  // Só depois de o pedido estar bem formado: chamada solta não chega ao servidor do LEX.
  if(!authOk(req)&&!await reciboOk(req,q))return res.status(401).json({ok:false,error:'UNAUTHORIZED'});
  const pagina=safeInt(q.pagina,1,1,1000),itensPorPagina=safeInt(q.itensPorPagina,50,1,50);
  const url=new URL(UPSTREAM+'/comunicacao');
  const filtro=porOab?{numeroOab,ufOab}:porNumero?{numeroProcesso}:{nomeAdvogado};
  for(const [k,v] of Object.entries({...filtro,dataDisponibilizacaoInicio:inicio,dataDisponibilizacaoFim:fim,pagina,itensPorPagina}))url.searchParams.set(k,String(v));
  let last;
  for(let attempt=0;attempt<3;attempt++){
    const resta=PRAZO_MS-(Date.now()-inicioMs);
    if(resta<2000)break;
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),Math.min(TENTATIVA_MS,resta));
    try{
      const upstream=await fetch(url,{headers:{Accept:'application/json, text/plain, */*','User-Agent':'LEX-DJEN-Gateway/1.0'},signal:controller.signal});
      const text=await upstream.text();
      if(RETRYABLE.has(upstream.status)&&attempt<2){await sleep(750*Math.pow(2,attempt));continue}
      if(!upstream.ok)return res.status(502).json({ok:false,error:'DJEN_UPSTREAM_ERROR',upstreamStatus:upstream.status});
      let body;try{body=JSON.parse(text)}catch{return res.status(502).json({ok:false,error:'DJEN_NON_JSON'})}
      res.setHeader('Cache-Control','no-store');
      res.setHeader('X-LEX-DJEN-Region','gru1');
      return res.status(200).json(body);
    }catch(error){last=error;if(attempt<2){await sleep(750*Math.pow(2,attempt));continue}}
    finally{clearTimeout(timer)}
  }
  return res.status(502).json({ok:false,error:'DJEN_GATEWAY_UNAVAILABLE',message:last?.name==='AbortError'?'timeout':'upstream unavailable'});
};
