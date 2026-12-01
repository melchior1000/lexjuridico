'use strict';
// Generic synthetic-data engine. No client information. Internal review only.
module.exports = (function buildEngine(){
'use strict';
const VERSION='0.1.0';
const COMPONENTS=['principal','juros_remuneratorios','juros_mora','multa','tarifas','seguros','tributos','outros'];
function fail(m){throw new Error(m)}
function cents(v){if(typeof v!=='string'||!/^(0|[1-9]\d{0,17})$/.test(v))fail('Centavos devem ser texto inteiro não negativo');return BigInt(v)}
function id(v){if(typeof v!=='string'||!v.trim())fail('Identificador obrigatório');return v}
function date(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)fail('Data inválida');return v}
function source(s){if(!s||typeof s!=='object'||!s.reviewed||s.reviewed!==true||!Number.isSafeInteger(s.page)||s.page<1)fail('Evidência não revisada ou página ausente');id(s.documentId);id(s.version);id(s.reviewer);return s}
function component(v){if(!COMPONENTS.includes(v))fail('Componente inválido');return v}
function balance(v){if(!v||Object.keys(v).length!==COMPONENTS.length)fail('Composição do saldo incompleta');return Object.fromEntries(COMPONENTS.map(k=>[k,cents(v[k])]))}
function serialize(v){return Object.fromEntries(COMPONENTS.map(k=>[k,String(v[k])]))}
function total(v){return COMPONENTS.reduce((a,k)=>a+v[k],0n)}
function round(n,d){return (n*2n+d)/(2n*d)}
// Explicit convention: rate as fraction per period, round interest half-up each period.
function referenceInterest({principalCents,rateNumerator,rateDenominator,periods,regime}){
 const p=cents(principalCents),n=cents(rateNumerator),d=cents(rateDenominator);
 if(d===0n||!Number.isSafeInteger(periods)||periods<0||periods>1200||!['simples','composto'].includes(regime))fail('Convenção não suportada');
 let b=p;const steps=[];
 for(let i=1;i<=periods;i++){const base=regime==='simples'?p:b;const j=round(base*n,d);b+=j;steps.push({period:i,baseCents:String(base),interestCents:String(j),balanceCents:String(b)})}
 return {version:VERSION,rounding:'half_up_per_period',balanceCents:String(b),steps};
}
// Replays posted events only; does not independently validate contractual accrual.
function replay(input){
 const {contractId,opening,events,controls,endDate}=input;id(contractId);date(endDate);date(opening.date);source(opening.source);
 if(opening.date>endDate||!Array.isArray(events)||!Array.isArray(controls))fail('Período ou eventos inválidos');
 const b=balance(opening.components),seen=new Map(),reversed=new Map(),positions=new Set(),rows=[],checks=[];
 function position(e){date(e.date);if(!Number.isSafeInteger(e.sequence)||e.sequence<1||e.date<=opening.date||e.date>endDate)fail('Posição fora do período');return e.date+'#'+e.sequence}
 const ordered=[...events.map(e=>({...e,recordType:'event'})),...controls.map(e=>({...e,recordType:'control'}))];
 for(const e of ordered){const k=position(e);if(positions.has(k))fail('Sequência ambígua');positions.add(k);source(e.source);if(e.contractId!==contractId)fail('Contrato incompatível')}
 ordered.sort((a,b)=>a.date.localeCompare(b.date)||a.sequence-b.sequence);
 function apply(k,delta){if(b[k]+delta<0n)fail('Componente negativo: imputação ou saldo credor não suportado');b[k]+=delta}
 for(const e of ordered){
  if(e.recordType==='control'){const expected=balance(e.components);const differences=Object.fromEntries(COMPONENTS.map(k=>[k,String(b[k]-expected[k])]));checks.push({id:id(e.id),date:e.date,sequence:e.sequence,expected:serialize(expected),actual:serialize(b),differences,totalDifferenceCents:String(total(b)-total(expected)),matches:COMPONENTS.every(k=>b[k]===expected[k]),source:e.source});continue}
  id(e.id);if(seen.has(e.id))fail('Evento duplicado');
  const amount=cents(e.amountCents);if(amount===0n)fail('Evento sem valor');const k=component(e.component);
  if(e.kind==='debit')apply(k,amount);
  else if(e.kind==='credit')apply(k,-amount);
  else if(e.kind==='capitalize'){if(k==='principal')fail('Capitalização inválida');apply(k,-amount);apply('principal',amount)}
  else if(e.kind==='reverse'){
   const original=seen.get(e.reverses);
   if(!original||!['debit','credit'].includes(original.kind)||original.component!==k)fail('Estorno sem vínculo válido');
   const used=(reversed.get(original.id)||0n)+amount;if(used>cents(original.amountCents))fail('Estorno excedente');
   apply(k,original.kind==='debit'?-amount:amount);reversed.set(original.id,used)
  }else fail('Evento não suportado');
  seen.set(e.id,e);rows.push({id:e.id,date:e.date,sequence:e.sequence,kind:e.kind,component:k,amountCents:e.amountCents,reverses:e.reverses||null,balance:serialize(b),source:e.source})
 }
 const first=checks.find(c=>!c.matches)||null;
 const final=ordered[ordered.length-1];
 const complete=Boolean(final&&final.recordType==='control'&&final.date===endDate);
 return {version:VERSION,contractId,endDate,openingAudited:opening.audited===true,mode:'posted_events_only',status:first?'divergencia_a_investigar':complete?'lancamentos_conciliados':'controle_final_pendente',professionalRelease:false,firstDifference:first,balance:serialize(b),totalCents:String(total(b)),rows,checks};
}
// Validates explicit transfer allocations. Nodes are identified financial events, not inferred links.
function validateChain({nodes,links}){
 if(!Array.isArray(nodes)||!Array.isArray(links))fail('Cadeia inválida');
 const map=new Map(),usedOut=new Map(),usedIn=new Map(),graph=new Map(),ids=new Set();
 for(const n of nodes){id(n.id);id(n.contractId);id(n.caseId);date(n.date);source(n.source);if(!Number.isSafeInteger(n.sequence)||n.sequence<1||map.has(n.id))fail('Nó inválido ou duplicado');cents(n.amountCents);map.set(n.id,n)}
 for(const l of links){id(l.id);if(ids.has(l.id))fail('Vínculo duplicado');ids.add(l.id);source(l.source);
  if(l.confirmed!==true)fail('Vínculo não confirmado');
  const a=map.get(l.from),b=map.get(l.to),v=cents(l.amountCents);
  if(!a||!b||a.caseId!==b.caseId||a.contractId===b.contractId||v===0n||a.date>b.date||(a.date===b.date&&a.sequence>=b.sequence))fail('Vínculo temporal ou identidade inválida');
  const out=(usedOut.get(a.id)||0n)+v,inc=(usedIn.get(b.id)||0n)+v;
  if(out>cents(a.amountCents)||inc>cents(b.amountCents))fail('Alocação excedente');
  usedOut.set(a.id,out);usedIn.set(b.id,inc);
  if(!graph.has(a.id))graph.set(a.id,[]);graph.get(a.id).push(b.id);
 }
 return {version:VERSION,status:'alocacoes_validadas_estruturalmente',professionalRelease:false,links:links.map(l=>({...l})),nodes:nodes.map(n=>({id:n.id,outCents:String(usedOut.get(n.id)||0n),inCents:String(usedIn.get(n.id)||0n)}))};
}
return {VERSION,COMPONENTS,referenceInterest,replay,validateChain};
})();
