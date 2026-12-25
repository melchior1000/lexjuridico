'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {proposeDjenDeadline}=require('../lib/forensic-calendar');

test('DJEN segunda: publicação terça, início quarta e 5 úteis vencem na terça seguinte',()=>{
  const p=proposeDjenDeadline({regime:'cpc',data_disponibilizacao:'2026-09-21',dias:5,calendario_verificado:true});
  assert.equal(p.data_publicacao,'2026-09-22');
  assert.equal(p.termo_inicial,'2026-09-23');
  assert.equal(p.due_at_proposto,'2026-09-29');
  assert.deepEqual(p.dias_contados,['2026-09-23','2026-09-24','2026-09-25','2026-09-28','2026-09-29']);
  assert.equal(p.legal_truth,false);
});

test('disponibilização em 17/12/2026 com 5 úteis atravessa recesso e propõe 27/01/2027',()=>{
  const p=proposeDjenDeadline({regime:'cpc',data_disponibilizacao:'2026-12-17',dias:5,calendario_verificado:true});
  assert.equal(p.data_publicacao,'2026-12-18');
  assert.equal(p.termo_inicial,'2027-01-21');
  assert.equal(p.due_at_proposto,'2027-01-27');
  assert.equal(p.recesso_aplicado,true);
});

test('CLT usa dias úteis e suspensão 20/12 a 20/01 nesta proposta processual',()=>{
  const p=proposeDjenDeadline({regime:'clt',data_disponibilizacao:'2026-12-17',dias:3,calendario_verificado:true});
  assert.equal(p.termo_inicial,'2027-01-21');
  assert.equal(p.due_at_proposto,'2027-01-25');
});

test('feriado informado é pulado e permanece auditável no resultado',()=>{
  const p=proposeDjenDeadline({regime:'cpc',data_disponibilizacao:'2026-09-21',dias:3,feriados:['2026-09-24'],calendario_verificado:true});
  assert.equal(p.due_at_proposto,'2026-09-28');
  assert.ok(p.dias_pulados.some(x=>x.data==='2026-09-24'&&x.motivo==='feriado_informado'));
});

test('sem calendário verificado a data continua apenas proposta e carrega aviso explícito',()=>{
  const p=proposeDjenDeadline({regime:'cpc',data_disponibilizacao:'2026-09-21',dias:3});
  assert.equal(p.status,'proposta');assert.equal(p.legal_truth,false);
  assert.match(p.warnings.join(' '),/Calendário local não marcado como verificado/);
});

test('motor genérico recusa prescrição e decadência para não misturar relógios',()=>{
  assert.throws(()=>proposeDjenDeadline({regime:'prescricional',data_disponibilizacao:'2026-09-21',dias:5}),/cpc ou clt/);
  assert.throws(()=>proposeDjenDeadline({regime:'decadencial',data_disponibilizacao:'2026-09-21',dias:5}),/cpc ou clt/);
});

// Feriados nacionais por lei federal nunca contam como dia útil (antes a conta ignorava todos).
test('feriado nacional é pulado sem precisar informar, com o nome e a lei no memorial',()=>{
  // Disponibilizado sexta 09/10/2026 → publicação terça 13/10 (segunda 12/10 é Nossa Senhora Aparecida).
  const p=proposeDjenDeadline({regime:'cpc',data_disponibilizacao:'2026-10-09',dias:5,calendario_verificado:true});
  assert.equal(p.data_publicacao,'2026-10-13');assert.equal(p.termo_inicial,'2026-10-14');assert.equal(p.due_at_proposto,'2026-10-20');
  assert.ok(p.dias_pulados.some(x=>x.data==='2026-10-12'&&x.motivo==='feriado_nacional'&&/6\.802\/1980/.test(x.feriado)));
  // 15 úteis a partir de 28/10/2026 atravessam 02/11 (Finados) e 20/11 (Consciência Negra, sexta).
  const q=proposeDjenDeadline({regime:'cpc',data_disponibilizacao:'2026-10-28',dias:15,calendario_verificado:true});
  assert.ok(q.dias_pulados.some(x=>x.data==='2026-11-02'));assert.ok(q.dias_pulados.some(x=>x.data==='2026-11-20'));
  assert.ok(!q.dias_contados.includes('2026-11-02')&&!q.dias_contados.includes('2026-11-20'));
  assert.equal(q.due_at_proposto,'2026-11-23');
  const {feriadoNacional,publicacaoDjen}=require('../lib/forensic-calendar');
  assert.equal(feriadoNacional(new Date('2023-11-20T12:00:00Z')),null,'20/11 é nacional só a partir de 2024');
  assert.equal(publicacaoDjen('2026-11-19'),'2026-11-23','disponibilizado quinta 19/11 → publicação segunda 23/11');
});

// Calendário do tribunal (lib/court-calendar.js): antes só os feriados nacionais eram pulados, e a
// conta no TRF/TJDFT/TJMG atravessava Carnaval, Semana Santa e 1º/2 de novembro como dias úteis.
test('Páscoa calculada: 05/04/2026, 28/03/2027, 16/04/2028',()=>{
  const {pascoa}=require('../lib/court-calendar');
  assert.equal(pascoa(2026).toISOString().slice(0,10),'2026-04-05');
  assert.equal(pascoa(2027).toISOString().slice(0,10),'2027-03-28');
  assert.equal(pascoa(2028).toISOString().slice(0,10),'2028-04-16');
});

test('Justiça Federal pula Carnaval e Semana Santa da Lei 5.010/1966, art. 62',()=>{
  // Disponibilizado quinta 04/02/2027; Carnaval 08 e 09/02/2027.
  const p=proposeDjenDeadline({regime:'cpc',data_disponibilizacao:'2027-02-04',dias:5,tribunal:'TRF6',calendario_verificado:true});
  assert.equal(p.data_publicacao,'2027-02-05');
  assert.equal(p.termo_inicial,'2027-02-10');
  assert.deepEqual(p.dias_contados,['2027-02-10','2027-02-11','2027-02-12','2027-02-15','2027-02-16']);
  assert.ok(p.dias_pulados.some(x=>x.data==='2027-02-08'&&x.motivo==='feriado_do_tribunal'&&/5\.010/.test(x.fonte)));
  // Sem tribunal, a mesma conta tratava o Carnaval como dia útil.
  const sem=proposeDjenDeadline({regime:'cpc',data_disponibilizacao:'2027-02-04',dias:5,calendario_verificado:true});
  assert.equal(sem.due_at_proposto,'2027-02-12');
  // Semana Santa 2027: quarta 24/03 a domingo 28/03.
  const q=proposeDjenDeadline({regime:'cpc',data_disponibilizacao:'2027-03-19',dias:5,tribunal:'TRF-1'});
  assert.deepEqual(q.dias_contados,['2027-03-23','2027-03-29','2027-03-30','2027-03-31','2027-04-01']);
});

test('TJDFT pula Quarta-feira de Cinzas e 1º/11 da Lei 11.697/2008',()=>{
  const p=proposeDjenDeadline({regime:'cpc',data_disponibilizacao:'2027-02-05',dias:1,tribunal:'tjdft'});
  // publicação segunda 08/02? Não: 08 e 09 são Carnaval e 10 é Cinzas no TJDFT → publicação 11/02, início 12/02.
  assert.equal(p.data_publicacao,'2027-02-11');
  assert.equal(p.due_at_proposto,'2027-02-12');
  const n=proposeDjenDeadline({regime:'cpc',data_disponibilizacao:'2027-10-28',dias:3,tribunal:'TJDFT'});
  assert.ok(n.dias_pulados.some(x=>x.data==='2027-11-01'));assert.ok(n.dias_pulados.some(x=>x.data==='2027-11-02'));
});

test('suspensão publicada pelo TJMG muda a data e a data segura fica registrada',()=>{
  // Disponibilizado terça 27/10/2026: 30/10 (Dia do Funcionário Público) é suspensão publicada.
  const p=proposeDjenDeadline({regime:'cpc',data_disponibilizacao:'2026-10-27',dias:5,tribunal:'TJMG'});
  assert.equal(p.data_publicacao,'2026-10-28');
  assert.deepEqual(p.dias_contados,['2026-10-29','2026-11-03','2026-11-04','2026-11-05','2026-11-06']);
  assert.ok(p.dias_pulados.some(x=>x.data==='2026-10-30'&&x.motivo==='suspensao_do_tribunal'));
  assert.equal(p.due_at_seguro,'2026-11-05');
  assert.match(p.warnings.join(' '),/Data segura.*2026-11-05/);
});

test('ano sem tabela do TJMG avisa e nunca empurra a data para depois',()=>{
  const p=proposeDjenDeadline({regime:'cpc',data_disponibilizacao:'2027-02-04',dias:5,tribunal:'TJMG'});
  assert.equal(p.due_at_proposto,'2027-02-12');
  assert.equal(p.due_at_seguro,p.due_at_proposto);
  assert.match(p.warnings.join(' '),/TJMG para 2027 ainda não estão no LEX/);
});

test('tribunal sem calendário carregado avisa e segue só com os feriados nacionais',()=>{
  const p=proposeDjenDeadline({regime:'cpc',data_disponibilizacao:'2026-09-21',dias:5,tribunal:'TJSP'});
  assert.equal(p.due_at_proposto,'2026-09-29');
  assert.match(p.warnings.join(' '),/TJSP ainda não está no LEX/);
});

test('publicação no DJEN respeita o calendário do tribunal',()=>{
  const {publicacaoDjen}=require('../lib/forensic-calendar');
  assert.equal(publicacaoDjen('2027-02-05'),'2027-02-08');
  assert.equal(publicacaoDjen('2027-02-05',[],'TRF1'),'2027-02-10');
});

// Publicação durante a suspensão (CPC, art. 220). Antes: o LEX adiava a publicação para depois de
// 20/01 e a data proposta saía um dia útil mais tarde que a certa.
test('publicado de 7 a 20 de janeiro: a publicação vale e o prazo começa no 1º dia útil depois do dia 20',()=>{
  const p=proposeDjenDeadline({regime:'cpc',data_disponibilizacao:'2027-01-08',dias:15,calendario_verificado:true});
  assert.equal(p.data_publicacao,'2027-01-11');
  assert.equal(p.termo_inicial,'2027-01-21');
  assert.equal(p.due_at_proposto,'2027-02-10');
  assert.match(p.warnings.join(' '),/acórdão 1955121/);
});
test('disponibilizado no recesso (22/12): publicação em 07/01, primeiro dia do prazo em 21/01',()=>{
  const p=proposeDjenDeadline({regime:'clt',data_disponibilizacao:'2026-12-22',dias:8,calendario_verificado:true});
  assert.equal(p.data_publicacao,'2027-01-07');assert.equal(p.termo_inicial,'2027-01-21');assert.equal(p.due_at_proposto,'2027-02-01');
  assert.equal(p.recesso_aplicado,true);
});
test('intimado em 16/01/2023, 15 úteis vencem em 10/02/2023, não em 13/02; intimado em 07/01/2025, vencem em 10/02/2025',()=>{
  const p=proposeDjenDeadline({regime:'cpc',data_disponibilizacao:'2023-01-13',dias:15,calendario_verificado:true});
  assert.equal(p.data_publicacao,'2023-01-16');assert.equal(p.termo_inicial,'2023-01-23');assert.equal(p.due_at_proposto,'2023-02-10');
  const q=proposeDjenDeadline({regime:'cpc',data_disponibilizacao:'2024-12-20',dias:15,calendario_verificado:true});
  assert.equal(q.data_publicacao,'2025-01-07');assert.equal(q.termo_inicial,'2025-01-21');assert.equal(q.due_at_proposto,'2025-02-10');
});
test('limites da suspensão: disponibilizado em 19/01 começa em 21/01; em 20/01 começa em 22/01',()=>{
  const t=d=>proposeDjenDeadline({regime:'cpc',data_disponibilizacao:d,dias:5,calendario_verificado:true});
  assert.equal(t('2027-01-19').termo_inicial,'2027-01-21');
  assert.equal(t('2027-01-20').data_publicacao,'2027-01-21');assert.equal(t('2027-01-20').termo_inicial,'2027-01-22');
});
test('a data proposta nunca fica depois da conta feita dia a dia, por fora, em três anos seguidos',()=>{
  // Conta independente, só com as regras escritas: serve de contraprova do motor.
  const fer=new Set(['01-01','04-21','05-01','09-07','10-12','11-02','11-15','11-20','12-25']);
  const D=s=>new Date(s+'T12:00:00Z'),I=d=>d.toISOString().slice(0,10),mais=(d,n)=>new Date(d.getTime()+n*864e5);
  const semana=d=>[0,6].includes(d.getUTCDay()),md=d=>I(d).slice(5);
  const semExp=d=>semana(d)||fer.has(md(d))||md(d)>='12-20'||md(d)<='01-06';
  const naoConta=d=>semana(d)||fer.has(md(d))||md(d)>='12-20'||md(d)<='01-20';
  for(let d=D('2026-01-02');I(d)<'2029-01-01';d=mais(d,1))for(const n of [5,8,15]){
    let p=mais(d,1);while(semExp(p))p=mais(p,1);
    let c=p,k=0;while(k<n){c=mais(c,1);if(!naoConta(c))k++}
    const r=proposeDjenDeadline({regime:'cpc',data_disponibilizacao:I(d),dias:n,calendario_verificado:true});
    assert.equal(r.data_publicacao,I(p),'publicação de '+I(d));assert.equal(r.due_at_proposto,I(c),n+' dias de '+I(d));
  }
});
