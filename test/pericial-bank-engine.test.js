'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const E=require('../lib/pericial-bank-engine');
const s={documentId:'SYN',version:'1',page:1,reviewed:true,reviewer:'test'};
const zero=Object.fromEntries(E.COMPONENTS.map(k=>[k,'0']));
const opening={date:'2026-01-01',sequence:0,creditCents:'0',components:{...zero,principal:'100000'},source:s};
const event={id:'e1',contractId:'A',date:'2026-01-02',sequence:1,kind:'debit',component:'seguros',amountCents:'1000',source:s};
const control={id:'c',contractId:'A',date:'2026-01-02',sequence:2,creditCents:'0',components:{...zero,principal:'100000',seguros:'1000'},source:s};
const input={contractId:'A',opening,events:[event],controls:[control],endDate:'2026-01-02'};
test('juros simples: 1000 a 1% por dois períodos',()=>assert.equal(E.referenceInterest({principalCents:'100000',rateNumerator:'1',rateDenominator:'100',periods:2,regime:'simples'}).balanceCents,'102000'));
test('juros compostos: 1000 a 1% por dois períodos',()=>assert.equal(E.referenceInterest({principalCents:'100000',rateNumerator:'1',rateDenominator:'100',periods:2,regime:'composto'}).balanceCents,'102010'));
test('conciliação de lançamentos nunca libera laudo',()=>{const r=E.replay(input);assert.equal(r.status,'lancamentos_conciliados');assert.equal(r.professionalRelease,false)});
test('total igual não compensa divergências de rubrica',()=>{const r=E.replay({...input,controls:[{...control,components:{...zero,principal:'101000'}}]});assert.equal(r.status,'divergencia_a_investigar');assert.equal(r.firstDifference.totalDifferenceCents,'0')});
test('evento duplicado bloqueia',()=>assert.throws(()=>E.replay({...input,events:[event,{...event,sequence:3}]}),/duplicado/));
test('evidência ausente bloqueia',()=>assert.throws(()=>E.replay({...input,events:[{...event,source:null}]}),/Evidência/));
test('estorno acima do débito bloqueia',()=>assert.throws(()=>E.replay({...input,events:[event,{...event,id:'r',sequence:3,kind:'reverse',reverses:'e1',amountCents:'1001'}]}),/excedente/));
const nodes=[{id:'a',caseId:'X',contractId:'A',date:'2026-01-01',sequence:1,amountCents:'1000',source:s},{id:'b',caseId:'X',contractId:'B',date:'2026-01-02',sequence:1,amountCents:'1000',source:s}];
const link={id:'l',from:'a',to:'b',amountCents:'800',confirmed:true,source:s};
test('alocação documentada',()=>assert.equal(E.validateChain({nodes,links:[link]}).nodes[0].outCents,'800'));
test('alocação excedente bloqueia',()=>assert.throws(()=>E.validateChain({nodes,links:[link,{...link,id:'l2'}]}),/excedente/));
test('ordem temporal inversa bloqueia',()=>assert.throws(()=>E.validateChain({nodes,links:[{...link,from:'b',to:'a'}]}),/temporal/));
test('sem controle final não concilia',()=>assert.equal(E.replay({...input,controls:[]}).status,'controle_final_pendente'));

const pay=(id,amountCents,sequence=1,policy={mode:'art354',source:s,dueInterestCents:{juros_remuneratorios:'0',juros_mora:'0'}})=>({id,contractId:'A',date:'2026-01-02',sequence,kind:'payment',amountCents,policy,source:s});
const replay=(events,changes={})=>E.replay({...input,events,controls:[],...changes});

test('regressão 1: pagamento superior por um centavo gera crédito',()=>{
 const r=replay([{...event,kind:'credit',component:'principal',amountCents:'100001'}]);
 assert.equal(r.balance.principal,'0');
 assert.equal(r.creditCents,'1');
 assert.equal(r.totalCents,'-1');
});
test('regressão 2: tarifas no dia da abertura após sua sequência',()=>{
 const r=replay([{...event,date:opening.date,component:'tarifas'}]);
 assert.equal(r.balance.tarifas,'1000');
});
test('regressão 3: juros vencidos primeiro e capital depois',()=>{
 const o={...opening,components:{...opening.components,juros_remuneratorios:'1000'}};
 const r=replay([pay('p','1500',1,{mode:'art354',source:s,dueInterestCents:{juros_remuneratorios:'1000',juros_mora:'0'}})],{opening:o});
 assert.equal(r.balance.juros_remuneratorios,'0');
 assert.equal(r.balance.principal,'99500');
});
test('regressão 4: controle duplicado em sequência distinta',()=>{
 assert.throws(()=>E.replay({...input,controls:[control,{...control,sequence:3}]}),/duplicado/);
});
test('juros não vencidos não são automaticamente abatidos',()=>{
 const o={...opening,components:{...opening.components,juros_remuneratorios:'1000'}};
 const r=replay([pay('p','1500')],{opening:o});
 assert.equal(r.balance.juros_remuneratorios,'1000');
 assert.equal(r.balance.principal,'98500');
});
test('convenção documentada pode priorizar capital',()=>{
 const o={...opening,components:{...opening.components,juros_remuneratorios:'1000'}};
 const r=replay([pay('p','1500',1,{mode:'documented',source:s,order:['principal'],eligibleCents:{principal:'100000'}})],{opening:o});
 assert.equal(r.balance.principal,'98500');
 assert.equal(r.balance.juros_remuneratorios,'1000');
});
test('art354 não inventa ordem de acessórios',()=>{
 const o={...opening,components:{...opening.components,tributos:'100'}};
 assert.throws(()=>replay([pay('p','1500')],{opening:o}),/acessórias/);
});
test('juros vencidos exigem valores explicitados',()=>{
 assert.throws(()=>replay([pay('p','1500',1,{mode:'art354',source:s})]),/Centavos/);
});
test('ordem explícita entre dois juros vencidos',()=>{
 const o={...opening,components:{...opening.components,juros_remuneratorios:'500',juros_mora:'400'}};
 const p={mode:'art354',source:s,dueInterestCents:{juros_remuneratorios:'500',juros_mora:'400'},interestOrder:['juros_mora','juros_remuneratorios']};
 const r=replay([pay('p','600',1,p)],{opening:o});
 assert.equal(r.balance.juros_mora,'0');
 assert.equal(r.balance.juros_remuneratorios,'300');
 assert.equal(r.balance.principal,'100000');
});
test('saldo credor não é automaticamente absorvido por novo débito',()=>{
 const r=replay([pay('p','100001'),{...event,sequence:2}]);
 assert.equal(r.creditCents,'1');
 assert.equal(r.debtCents,'1000');
 assert.equal(r.totalCents,'999');
});
test('estorno integral de pagamento restaura rubricas e crédito',()=>{
 const r=replay([pay('p','100001'),{...event,id:'r',kind:'reverse',component:'principal',reverses:'p',sequence:2,amountCents:'100001'}]);
 assert.equal(r.creditCents,'0');
 assert.equal(r.balance.principal,'100000');
});
test('estorno parcial de crédito: devolve sobra e depois restaura rubrica',()=>{
 const r=replay([{...event,kind:'credit',component:'principal',amountCents:'100001'},{...event,id:'r',kind:'reverse',component:'principal',reverses:'e1',sequence:2,amountCents:'2'}]);
 assert.equal(r.creditCents,'0');
 assert.equal(r.balance.principal,'1');
});
test('estorno parcial de pagamento sem alocação permanece bloqueado',()=>{
 assert.throws(()=>replay([pay('p','100001'),{...event,id:'r',kind:'reverse',component:'principal',reverses:'p',sequence:2,amountCents:'1'}]),/parcial/);
});
test('controle compara crédito mesmo quando total coincide',()=>{
 const e={...event,kind:'credit',component:'principal',amountCents:'100001'};
 const c={...control,components:{...zero,principal:'1'},creditCents:'2'};
 const r=replay([e],{controls:[c]});
 assert.equal(r.status,'divergencia_a_investigar');
 assert.equal(r.firstDifference.totalDifferenceCents,'0');
 assert.equal(r.firstDifference.creditDifferenceCents,'-1');
});
test('sequência anterior à abertura no mesmo dia é bloqueada',()=>{
 assert.throws(()=>replay([{...event,date:opening.date}],{opening:{...opening,sequence:1}}),/Posição/);
});
test('crédito de abertura não pode ser omitido',()=>{
 const o={...opening};delete o.creditCents;
 assert.throws(()=>replay([],{opening:o}),/Centavos/);
});
test('id de evento e controle não pode coincidir',()=>{
 assert.throws(()=>E.replay({...input,controls:[{...control,id:event.id}]}),/duplicado/);
});
