'use strict';
// O que fazer com cada publicação e a ficha por cliente, a partir do Diário. Dados inventados.
const test=require('node:test');
const assert=require('node:assert/strict');
const V=require('../lib/providencias');
const C=require('../lib/carteira-diario');
const T=require('../lib/djen-tratamento');
const {novoDiario}=require('../navegador/diario-inventado');
const now=new Date('2026-12-27T15:00:00Z'),hoje='2026-12-27';
const JEF='PROCEDIMENTO DO JUIZADO ESPECIAL CÍVEL';
const ler=async(texto,mais={})=>{const row=await T.comProposta({djen_id:'1',status:'orfa',tribunal:'TRF6',tipo:'Intimação',data_disponibilizacao:'2026-12-16',classe:JEF,texto,...mais});
  return V.lerProvidencia(row,T.itemDe(row,{hoje,nomes:new Map()}),{hoje})};

test('sentença contra no juizado: recurso em 10 dias, mesmo que o texto fale em turma recursal e em contrarrazões',async()=>{
  const v=await ler('SENTENÇA JULGO IMPROCEDENTE o pedido. Interposto recurso, vista para contrarrazões em 30 (trinta) dias e remetam-se à Turma Recursal.');
  assert.equal(v.regra,'sentenca_contra');assert.equal(v.dias,10);assert.equal(v.pela_lei,true);assert.equal(v.grupo,'tempo');
  assert.ok(v.data>'2027-01-20'&&v.data<='2027-02-03',v.data);
  const comum=await ler('SENTENÇA JULGO IMPROCEDENTE o pedido.',{classe:'PROCEDIMENTO COMUM CÍVEL',tribunal:'TJMG'});
  assert.equal(comum.dias,15);assert.ok(comum.data>v.data);
});
test('perícia com dia: data, hora, local inteiro e rascunho pronto; sem local, o rascunho mostra o que falta',async()=>{
  const v=await ler('Incluo o processo na pauta de PERÍCIA MÉDICA do dia 07.01.2027 às 09h40min, a ser realizada na Sala de Perícias, localizada na Rua Dr. Modelo, nº 10, Ed. Exemplo, Centro. ATENÇÃO: levar documento.');
  assert.deepEqual([v.regra,v.data,v.data_tipo,v.hora,v.grupo],['pericia','2027-01-07','pericia','09:40','tempo']);
  assert.equal(v.local,'Sala de Perícias, localizada na Rua Dr. Modelo, nº 10, Ed. Exemplo, Centro');
  assert.doesNotMatch(V.rascunho('pericia',{nome:'ANA MODELO',data:v.data,hora:v.hora,local:v.local}),/\[/);
  assert.match(V.rascunho('pericia',{nome:'Ana',data:v.data}),/\[hora\].*\[endereço\]/);
});
test('perícia e audiência sem o dia vão para "ver no processo" e sobem; vários eventos contam o mais importante',async()=>{
  const v=await ler('O ato refere-se aos seguintes eventos: Evento 75 - 09/12/2026 - Juntada de certidão Evento 74 - 09/12/2026 - Perícia designada');
  assert.deepEqual([v.regra,v.grupo,v.correr],['pericia_sem_data','abrir',true]);
});
test('só vira "só aviso" o que a regra conhece; na dúvida manda ler',async()=>{
  assert.equal((await ler('Processo distribuído por sorteio à Turma.',{tipo:'Lista de distribuição'})).grupo,'ciencia');
  for(const t of ['Texto que nenhuma regra conhece.','O ato refere-se ao seguinte evento: Evento 1 - 01/12/2026 - Juntado(a)','','Ciência às partes.'])assert.notEqual((await ler(t)).grupo,'ciencia',t);
  const aviso=await ler('Processo distribuído por sorteio.',{tipo:'Lista de distribuição'});assert.equal(aviso.passo,'Nada a fazer');
});
test('prazo da outra parte não vira prazo nosso no despacho que manda citar; obrigação do autor não vai para "aguardando"',async()=>{
  const v=await ler('DESPACHO Cite-se o INSS para apresentar contestação no prazo de 30 (trinta) dias.');
  assert.equal(v.data,null);assert.notEqual(v.grupo,'tempo');
  const nosso=await ler('Fica a parte autora ciente de que o descumprimento deste despacho leva ao julgamento. Cumprido, intime-se o INSS para se manifestar.');
  assert.notEqual(nosso.grupo,'tribunal');
});
test('dinheiro: depósito não tem prazo; cálculo com prazo aberto aparece em "dá tempo"',async()=>{
  const d=await ler('Intime-se a parte autora acerca da disponibilidade do crédito da RPV para saque. Prazo 5 dias.');assert.deepEqual([d.grupo,d.data,d.mensagem],['dinheiro',null,'pagamento']);
  const c=await ler('Tendo em vista o trânsito em julgado, intime-se a parte autora para, no prazo de 10 (dez) dias, apresentar planilha de cálculos.');assert.deepEqual([c.regra,c.grupo],['calculos','tempo']);
});
test('cliente é a pessoa, nunca o órgão; caso do próprio advogado é separado; sigilo fica sem nome',()=>{
  const adv=[{advogado:{nome:'ANA MODELO DIAS',numero_oab:'100001',uf_oab:'MG'}}],base={numero_oab:'100001',advogados:adv};
  assert.equal(C.clienteDe({...base,destinatarios:[{nome:'INSTITUTO NACIONAL DO SEGURO SOCIAL',polo:'P'},{nome:'JOSÉ DA SILVA MODELO',polo:'A'}]}).nome,'José da Silva Modelo');
  assert.equal(C.clienteDe({...base,destinatarios:[{nome:'ANA MODELO DIAS SOCIEDADE INDIVIDUAL DE ADVOCACIA',polo:'P'},{nome:'BETO MODELO',polo:'A'}]}).proprio,true);
  assert.equal(C.clienteDe({...base,destinatarios:[{nome:'SIGILO',polo:'A'}]}).nome,null);
  assert.equal(C.clienteDe({...base,destinatarios:[{nome:'BETO MODELO',polo:'A'},{nome:'CARLA MODELO',polo:'P'}]}).conferir,true);
});
test('segredo de justiça: iniciais nunca são nome de cliente, e iniciais iguais não juntam processos',async()=>{
  const base={numero_oab:'100001',advogados:[{advogado:{nome:'ANA MODELO DIAS',numero_oab:'100001',uf_oab:'MG'}}]};
  const a=C.clienteDe({...base,cnj:'1',destinatarios:[{nome:'J. S. D. S.',polo:'A'},{nome:'CARLA MODELO',polo:'A'}]}),b=C.clienteDe({...base,cnj:'2',destinatarios:[{nome:'J. S. D. S.',polo:'A'}]}),e=C.clienteDe({...base,cnj:'3',destinatarios:[{nome:'E. S. D. J.',polo:'P'}]});
  assert.deepEqual([a.nome,a.rotulo,a.no_diario],[null,'Segredo de justiça · Carla Modelo','J. S. D. S.']);assert.notEqual(a.chave,b.chave);assert.equal(b.rotulo,'Segredo de justiça · nome a informar');assert.equal(e.no_diario,null,'E. S. D. J. quer dizer em segredo de justiça');
  assert.equal(C.clienteDe({...base,destinatarios:[{nome:'A.M.D.',polo:'A'}]}).proprio,true,'iniciais do próprio advogado: caso do escritório');
  const d=novoDiario({total:4,hoje});for(const r of d.rows)if(r.payload?.destinatarios)r.payload.destinatarios=[{nome:'J. S. D. S.',polo:'A'}];else r.destinatarios=[{nome:'J. S. D. S.',polo:'A'}];
  const p=await C.montarPainel(d.deps,{now});assert.equal(p.clientes.length,new Set(d.rows.map(r=>r.cnj)).size);assert.ok(p.clientes.every(c=>/^Segredo de justiça/.test(c.nome)&&c.falta.includes('nome do cliente')));
  await C.criarFichas(d.deps,{perfil:'admin',now});const f=(await d.deps.processStore.read()).processes.filter(x=>x.segredo);assert.ok(f.length&&f.every(x=>x.cliente===null&&x.nome_no_diario==='J. S. D. S.'));
  const cnj=String(f[0].numero).replace(/\D/g,'');await assert.rejects(C.informarNome(d.deps,{cnj,nome:'J. S. D.',perfil:'admin'}),/nome e o sobrenome/);await assert.rejects(C.informarNome(d.deps,{cnj,nome:'Dora Modelo',perfil:'secretaria'}),/advogado/);
  await C.informarNome(d.deps,{cnj,nome:'Dora Modelo',perfil:'admin',now});const q=await C.montarPainel(d.deps,{now}),dora=q.clientes.find(c=>c.nome==='Dora Modelo');
  assert.equal(dora.processos[0].cnj,cnj);assert.equal(q.clientes.length,p.clientes.length);assert.equal((await d.deps.processStore.read()).processes.find(x=>x.cliente==='Dora Modelo').nome_no_diario,'J. S. D. S.');
});
test('endereço do tribunal: só https do Judiciário',()=>{
  assert.ok(C.linkDoTribunal('https://eproc1g.trf6.jus.br/eproc/x?a=1'));
  for(const u of ['http://pje.tjmg.jus.br/x','https://jus.br.exemplo.com/x','https://exemplo.com/jus.br','javascript:alert(1)','https://a@trf6.jus.br/x',null])assert.equal(C.linkDoTribunal(u),null,String(u));
});
test('painel com 1.000 processos: cada processo uma vez por grupo, data mais próxima primeiro, nada gravado ao ler',async()=>{
  const d=novoDiario({total:1000,hoje}),antes=JSON.stringify(d.rows),p=await C.montarPainel(d.deps,{now});
  assert.equal(JSON.stringify(d.rows),antes);assert.equal(p.totais.no_diario,1000);
  const ks=Object.values(p.grupos).flat().map(x=>x.k);assert.equal(new Set(ks).size,ks.length);
  assert.equal(new Set(Object.values(p.grupos).flat().map(x=>x.cnj)).size,1000,'nenhum processo some');
  assert.equal(Object.values(p.grupos).flat().reduce((n,x)=>n+x.ids.length,0),p.publicacoes,'nenhuma publicação some');
  const datas=p.grupos.tempo.map(x=>x.data);assert.deepEqual(datas,[...datas].sort());assert.ok(datas[0]>=hoje);
  assert.ok(p.grupos.conferir.filter(x=>x.data).every(x=>x.data<hoje));
});
test('fichas: não repete as que existem, junta por cliente, mantém as datas e desfaz só o que ninguém mexeu',async()=>{
  const d=novoDiario({total:40,hoje}),primeiro=d.rows[0].cnj;
  await d.deps.processStore.mutate(ps=>{ps.push({id:'velho',numero:primeiro.replace(/(\d{7})(\d\d)(\d{4})(\d)(\d\d)(\d{4})/,'$1-$2.$3.$4.$5.$6'),nome:'Cadastro antigo',anotacao:'minha'})});
  const a=await C.montarPainel(d.deps,{now}),r=await C.criarFichas(d.deps,{perfil:'admin',now});
  assert.equal(r.criados,39);assert.equal(r.existiam,1);
  let ps=(await d.deps.processStore.read()).processes;assert.equal(ps.length,40);assert.equal(ps.find(p=>p.id==='velho').anotacao,'minha');
  const b=await C.montarPainel(d.deps,{now});assert.equal(b.totais.sem_ficha,0);assert.deepEqual(Object.values(b.grupos).map(g=>g.length),Object.values(a.grupos).map(g=>g.length),'criar a ficha não muda o que há para fazer');
  assert.equal((await C.criarFichas(d.deps,{perfil:'admin',now})).criados,0);
  await d.deps.processStore.mutate(l=>{l[5].anotacoes='falei com o cliente'});
  const u=await C.desfazerFichas(d.deps,{perfil:'admin',now});assert.deepEqual([u.removidos,u.mantidos],[38,1]);
  ps=(await d.deps.processStore.read()).processes;assert.equal(ps.length,2);assert.ok(ps.some(p=>p.id==='velho'));
});
test('em lote e desfazer: uma gravação, só quem pode; avisado fica anotado e o cartão continua',async()=>{
  const d=novoDiario({total:60,hoje}),p=await C.montarPainel(d.deps,{now}),ids=p.grupos.ciencia.flatMap(x=>x.ids);assert.ok(ids.length);
  await assert.rejects(T.tratarLote(d.deps,{ids,acao:'sem_prazo',perfil:'secretaria'}),/advogado/);
  await assert.rejects(T.tratarLote(d.deps,{ids,acao:'nao_e_nosso',perfil:'admin'}),/lote/);
  await assert.rejects(T.tratarLote(d.deps,{ids:['a,b)'],acao:'sem_prazo',perfil:'admin'}),/publicações/);
  const m=await T.tratarLote(d.deps,{ids:[...ids,'999999'],acao:'sem_prazo',perfil:'admin',now});assert.equal(m.feitas.length,ids.length);assert.deepEqual(m.puladas,['999999']);
  const q=await C.montarPainel(d.deps,{now});assert.equal(q.grupos.ciencia.length,0);assert.equal(q.totais.processos,p.totais.processos,'o processo continua na lista de clientes');
  await T.reabrirLote(d.deps,{ids,perfil:'admin',now});assert.equal((await C.montarPainel(d.deps,{now})).grupos.ciencia.length,p.grupos.ciencia.length);
  const per=p.grupos.tempo.find(x=>x.regra==='pericia');await T.marcarAvisado(d.deps,{ids:per.ids,perfil:'admin',now});
  assert.ok((await C.montarPainel(d.deps,{now})).grupos.tempo.find(x=>x.k===per.k).avisado);
});
test('resumo da manhã: curto, com o que vence antes, o que está sem o dia e o que falta conferir',async()=>{
  const p=await C.montarPainel(novoDiario({total:428,hoje}).deps,{now}),t=C.resumoDaManha(p);
  assert.ok(t.length<900,t.length);assert.match(t,/Perícia marcada/);assert.match(t,/Sem o dia no Diário: \d+ perícias/);assert.match(t,/leitura automática/);assert.doesNotMatch(t,/[\u{1F000}-\u{1FAFF}]/u);
});

test('cliente é quem o advogado representa, não o banco que comprou o crédito nem o instituto do outro lado',()=>{
  const base={numero_oab:'100001',uf_oab:'MG',advogados:[{advogado:{nome:'ANA MODELO DIAS',numero_oab:'100001',uf_oab:'MG'}}]};
  const c=(destinatarios,texto)=>C.clienteDe({...base,destinatarios,texto});
  assert.equal(c([{nome:'1. INSTITUTO DE GESTAO PREVIDENCIARIA DO ESTADO EXEMPLO (AGRAVANTE)',polo:'A'},{nome:'2. BETO MODELO (AGRAVADO)',polo:'P'}],'AGRAVANTE : INSTITUTO DE GESTAO PREVIDENCIARIA DO ESTADO EXEMPLO ADVOGADO : CARLOS EXEMPLO AGRAVADO : BETO MODELO ADVOGADO : ANA MODELO DIAS').nome,'Beto Modelo');
  assert.equal(c([{nome:'BANCO EXEMPLO DE INVESTIMENTOS SA',polo:'A'}],'POLO ATIVO: BETO MODELO REPRESENTANTES POLO ATIVO: ANA MODELO DIAS - MG100001 POLO PASSIVO: INSS').nome,'Beto Modelo');
  assert.equal(c([{nome:'CREDITO II FUNDO DE INVESTIMENTO EM DIREITOS CREDITORIOS',polo:'A'}],'AUTOR: CREDITO II').nome,null);
  assert.equal(c([{nome:'CARLA HERDEIRA MODELO',polo:'A'}],'POLO ATIVO: BETO MODELO REPRESENTANTES POLO ATIVO: ANA MODELO DIAS').nome,'Carla Herdeira Modelo','herdeiro habilitado segue sendo o destinatário');
  assert.equal(c([{nome:'BETO MODELO',polo:'A'},{nome:'CARLA MODELO',polo:'P'}],'AUTOR : BETO MODELO ADVOGADO(A) : DIOGO EXEMPLO (OAB MG1) RÉU : CARLA MODELO ADVOGADO(A) : ANA MODELO DIAS (OAB MG100001)').nome,'Carla Modelo');
  assert.equal(C.nomeBonito('BETO MODELO REGISTRADO(A) CIVILMENTE COMO BETO MODELO'),'Beto Modelo');
  assert.equal(c([{nome:'R',polo:'A'}],'PROCESSO EM SEGREDO DE JUSTIÇA').segredo,true);
});
