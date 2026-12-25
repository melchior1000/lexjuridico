'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const S=require('../lib/deadline-suggestion');

test('extrai prazo explícito de 5 dias úteis sem inventar outro',()=>{
  const c=S.explicitDeadlineCandidates('Intime-se a parte para manifestar-se no prazo de 5 dias úteis.');
  assert.equal(c.length,1);assert.equal(c[0].dias,5);assert.equal(c[0].modo,'uteis');
});

test('IA só pode escolher candidato que veio do texto',async()=>{
  const out=await S.buildDeadlineSuggestion({
    communication:{texto:'Manifeste-se no prazo de 5 dias úteis.',tribunal:'TJMG',data_disponibilizacao:'2026-09-21'},
    aiAnalyze:async()=>({candidate_index:0,regime:'cpc',confidence:.98,trecho:'Manifeste-se no prazo de 5 dias úteis.'}),
    calendarioVerificado:true
  });
  assert.equal(out.status,'proposta_calculada');
  assert.equal(out.dias,5);assert.equal(out.regime,'cpc');assert.equal(out.due_at_proposto,'2026-09-29');
  assert.equal(out.legal_truth,false);
});

test('resposta da IA com trecho inexistente é rejeitada',async()=>{
  const out=await S.buildDeadlineSuggestion({
    communication:{texto:'Manifeste-se no prazo de 5 dias.',data_disponibilizacao:'2026-09-21'},
    aiAnalyze:async()=>({candidate_index:0,regime:'cpc',confidence:.9,trecho:'prazo de 15 dias'})
  });
  assert.equal(out.status,'ia_sem_ancora');assert.equal(out.due_at_proposto,undefined);
});

test('prazo corrido não é passado ao calendário de dias úteis',async()=>{
  const out=await S.buildDeadlineSuggestion({
    communication:{texto:'Cumpra-se no prazo de 10 dias corridos.',data_disponibilizacao:'2026-09-21'},
    aiAnalyze:async()=>({candidate_index:0,regime:'cpc',confidence:.9,trecho:'Cumpra-se no prazo de 10 dias corridos.'})
  });
  assert.equal(out.modo,'corridos');assert.equal(out.due_at_proposto,null);assert.equal(out.legal_truth,false);
});

test('múltiplos prazos nominais e genéricos permanecem ambíguos sem escolha segura',async()=>{
  const texto='Contestação em 15 dias. Documento complementar no prazo de 5 dias.';
  const candidates=S.explicitDeadlineCandidates(texto);
  assert.equal(candidates.length,2);
  assert.deepEqual(candidates.map(x=>x.dias).sort((a,b)=>a-b),[5,15]);
  const out=await S.buildDeadlineSuggestion({
    communication:{texto},
    aiAnalyze:async()=>({candidate_index:null,regime:'cpc',confidence:.4})
  });
  assert.equal(out.status,'ambigua');assert.equal(out.legal_truth,false);
});

test('falha do provedor de IA cai para sugestão conservadora e registra diagnóstico',async()=>{
  const out=await S.buildDeadlineSuggestion({
    communication:{texto:'Manifeste-se no prazo de 5 dias úteis.',tribunal:'TJMG',data_disponibilizacao:'2026-09-21'},
    aiAnalyze:async()=>{throw new Error('provider timeout')}
  });
  assert.equal(out.status,'candidato_sem_ia');
  assert.equal(out.dias,5);
  assert.equal(out.legal_truth,false);
  assert.match(out.ai_error,/provider timeout/);
});

test('sugestão usa o calendário do tribunal da comunicação (Carnaval no TRF-1)',async()=>{
  const out=await S.buildDeadlineSuggestion({
    communication:{texto:'Intimação. Manifeste-se no prazo de 5 dias úteis.',data_disponibilizacao:'2027-02-04',tribunal:'TRF1',tipo:'Intimação'},
    aiAnalyze:async()=>({candidate_index:0,regime:'cpc',confidence:.98,trecho:'Manifeste-se no prazo de 5 dias úteis.'})
  });
  assert.equal(out.suggestion_version,4);
  assert.equal(out.tribunal,'TRF1');
  assert.equal(out.due_at_proposto,'2027-02-16');
  assert.equal(out.due_at_seguro,'2027-02-16');
});
