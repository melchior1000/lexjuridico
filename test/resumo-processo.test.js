'use strict';
// Resumo do processo no padrão do escritório: O que é, Onde está, O que fazer, Se não fizer, Depois,
// Custas e o aviso em rascunho. Dados inventados, no jeito dos textos do Diário.
const test=require('node:test');
const assert=require('node:assert/strict');
const C=require('../lib/carteira-diario');
const R=require('../lib/resumo-processo');
const T=require('../lib/djen-tratamento');
const V=require('../lib/providencias');
const F=require('../lib/ficha-diario');
const {ProcessStore}=require('../lib/process-store');
const {novoDiario}=require('../navegador/diario-inventado');
const hoje='2026-12-27',now=new Date('2026-12-27T15:00:00Z');
const JEF='PROCEDIMENTO DO JUIZADO ESPECIAL CÍVEL',INSS={nome:'INSTITUTO NACIONAL DO SEGURO SOCIAL',polo:'P'};
let n=0;
const pub=(texto,mais={})=>({djen_id:String(++n),status:'orfa',cnj:'20000007220264013400',tribunal:'TRF1',tipo:'Intimação',data_disponibilizacao:'2026-12-16',classe:JEF,orgao:'10ª VARA FEDERAL DE JUIZADO ESPECIAL CÍVEL',numero_oab:'100001',uf_oab:'MG',advogados:[{advogado:{nome:'ANA MODELO DIAS',numero_oab:'100001',uf_oab:'MG'}}],destinatarios:[{nome:'MARIA MODELO DA SERRA',polo:'A'},INSS],texto,...mais});
const resumo=async(...pubs)=>C.montarResumo(await Promise.all(pubs.map(T.comProposta)),{hoje});
const linhas=(r,id)=>r.secoes.find(s=>s.id===id).linhas.map(l=>l.texto).join('\n');
const PERICIA='Trata-se de ação em que a parte autora pretende a concessão ou restabelecimento de auxílio-doença e/ou auxílio-acidente em face do INSS. Incluo o processo na pauta de PERÍCIA MÉDICA do dia 07.01.2027 às 11h12min, a ser realizada na Sala de Perícias, localizada na Rua Dr. Modelo, nº 10, Centro. ATENÇÃO: Comparecer à perícia munida de documento pessoal com foto. OBS: Não comparecendo a parte autora, sem justificativa, o processo será encaminhado para sentença extintiva. Levar todos os exames (atestados, relatórios e receitas). Estar presente com antecedência de 10 minutos. O atraso poderá ser causa de extinção do processo. O perito deverá apresentar o laudo em 15 (quinze) dias a contar do exame. Fica a PARTE AUTORA intimada para, querendo, formular quesitos e indicar assistente técnico. Prazo de 10 (dez) dias. Após: a) Citação do INSS para apresentar resposta. Prazo de 30 (trinta) dias. b) Intimação da parte autora para manifestação sobre o laudo médico no prazo de 05 (cinco) dias.';

test('última publicação: diz que foi a última, com o trecho que decide; em sigilo, manda aos autos',()=>{
  const t=x=>R.trechoQueDecide(x),u=(texto,data='2026-11-25')=>R.ultimaPublicacao({id:'1',data,texto,row:{tipo:'Intimação'},v:{titulo:'x'}});
  assert.equal(t('PODER JUDICIÁRIO PROCESSO Nº 1 AUTOR: FULANO DE TAL SENTENÇA Trata-se de ação. Ante o exposto, JULGO PROCEDENTE o pedido. Sem custas. Intimem-se.'),'Ante o exposto, JULGO PROCEDENTE o pedido. Sem custas.');
  assert.equal(t('AUTOR : FULANO ADVOGADO(A) : ANA (OAB MG100001) ATO ORDINATÓRIO Vista à parte autora, no prazo de 5 (cinco) dias, para falar do laudo.'),'Vista à parte autora, no prazo de 5 (cinco) dias, para falar do laudo.');
  assert.ok(t('X '+'palavra '.repeat(200)+'defiro o pedido de prova.').length<=332);
  assert.match(u('DESPACHO Cite-se o réu.').frase,/^Esta foi a última publicação no Diário, em 25\/11\/2026: “Cite-se o réu\.”$/);
  for(const s of ['Processo sigiloso Para visualização do documento, consulte os autos digitais','Processo sob sigilo, conforme legislação aplicável.','PROCESSO EM SEGREDO DE JUSTIÇA. OS ARQUIVOS DA INTIMAÇÃO NÃO FORAM PUBLICADOS.']){const x=u(s);assert.equal(x.sigilosa,true);assert.equal(x.trecho,null);assert.match(x.frase,/só está nos autos/)}
});
test('perícia: a última publicação e as seis partes na ordem do padrão, cada linha com a publicação ou a lei de onde saiu',async()=>{
  const r=await resumo(pub(PERICIA));
  assert.deepEqual(r.secoes.map(s=>s.titulo),['Última publicação','O que é','Onde está','O que fazer','Se não fizer','Depois','Custas']);
  assert.match(linhas(r,'o_que_e'),/Maria Modelo da Serra contra o INSS, benefício por incapacidade \(auxílio-acidente ou auxílio-doença\), na 10ª Vara/);
  assert.match(linhas(r,'onde_esta'),/Perícia marcada para 07\/01\/2027, às 11:12\.\nA outra parte ainda vai ser citada/);
  assert.match(linhas(r,'o_que_fazer'),/Avisar Maria da perícia em 07\/01\/2027, às 11:12, em Sala de Perícias, localizada na Rua Dr\. Modelo, nº 10, Centro\./);
  assert.match(linhas(r,'o_que_fazer'),/Maria precisa chegar 10 minutos antes e levar documento com foto, exames, atestados, relatórios médicos e receitas/);
  assert.match(linhas(r,'o_que_fazer'),/quesitos e indicar assistente técnico, se quiser, até \d{2}\/\d{2}\/2027 \(10 dias\)\. Melhor antes da perícia/);
  assert.match(linhas(r,'se_nao_fizer'),/Se faltar sem justificar, o processo é extinto\.\nSe chegar atrasado/);
  assert.match(linhas(r,'depois'),/laudo em 15 dias[^]*INSS é chamado para responder, com 30 dias[^]*Vocês têm 5 dias para falar sobre o laudo/);
  assert.match(linhas(r,'custas'),/Nenhuma agora[^]*A perícia é paga pela Justiça[^]*Justiça gratuita: não consta nas publicações[^]*48 horas/);
  for(const s of r.secoes)for(const l of s.linhas)assert.ok(l.fonte?.data||l.lei||l.falta||/^(Nenhuma sentença|O valor)/.test(l.texto),s.id+': '+l.texto);
  assert.match(r.aviso,/^Olá, Maria\.[^]*07\/01\/2027, às 11:12[^]*Leve documento com foto, exames[^]*Chegue 10 minutos antes/);assert.doesNotMatch(r.aviso,/\[/);
  assert.match(r.texto,/Não substitui a certidão de objeto e pé/);
});
test('o que o Diário não trouxe aparece como faltando, nunca deduzido',async()=>{
  const r=await resumo(pub('ATO ORDINATÓRIO O ato refere-se ao seguinte evento: Evento 9 - 10/12/2026 - Perícia designada',{tribunal:'TRF6',destinatarios:[{nome:'MARIA MODELO',polo:'A'}]}));
  assert.match(linhas(r,'o_que_e'),/A outra parte não consta nas publicações\.\nO pedido não consta nas publicações\./);
  assert.match(linhas(r,'onde_esta'),/Perícia marcada, falta ver o dia no processo/);
  assert.match(linhas(r,'se_nao_fizer'),/Não consta nas publicações/);assert.equal(r.completo,false);assert.ok(r.falta.includes('o pedido'));
});
test('sentença a favor com os prazos do INSS e da conta dentro: vale a sentença, e o prazo dos outros não vira nosso',async()=>{
  const r=await resumo(pub('SENTENÇA JULGO PROCEDENTE o pedido para condenar o INSS a implantar o benefício de auxílio-doença. Fixo o prazo de 30 dias para que a autarquia implante o benefício. Defiro o pedido de justiça gratuita. Com o trânsito em julgado, intime-se a parte autora para apresentar os cálculos, no prazo de 10 (dez) dias. Após, dê-se vista ao INSS pelo prazo de 30 (trinta) dias.',{data_disponibilizacao:'2026-11-27'}));
  assert.match(linhas(r,'onde_esta'),/Sentença a favor/);assert.match(linhas(r,'o_que_fazer'),/Nada agora/);
  assert.match(linhas(r,'custas'),/Justiça gratuita: deferida\.\nCom a justiça gratuita, não paga preparo/);
  assert.match(linhas(r,'depois'),/“Com o trânsito em julgado, intime-se a parte autora para apresentar os cálculos/);assert.match(r.aviso,/a seu favor/);
});
test('recurso: quem recorreu decide se a notícia é boa; sem saber, o cartão manda conferir',async()=>{
  const AC='ACÓRDÃO A 1ª Turma Recursal decidiu, por unanimidade, NEGAR PROVIMENTO AO RECURSO.',cls={classe:'RECURSO INOMINADO CÍVEL'};
  assert.match(linhas(await resumo(pub('RECORRENTE : MARIA MODELO DA SERRA (AUTOR) '+AC,cls)),'onde_esta'),/Nosso recurso negado/);
  assert.match(linhas(await resumo(pub('RECORRIDO : MARIA MODELO DA SERRA (AUTOR) '+AC,cls)),'onde_esta'),/Recurso da outra parte negado/);
  assert.match(linhas(await resumo(pub(AC,{...cls,destinatarios:[]})),'onde_esta'),/Recurso julgado/);
  // Agravo do próprio cliente, "desprovido", nunca é "recurso da outra parte negado".
  const ag=await resumo(pub('AGRAVANTE : MARIA MODELO DA SERRA ACÓRDÃO A 4ª Turma decidiu conhecer em parte e, na parte conhecida, negar-lhe provimento.',{classe:'AGRAVO DE INSTRUMENTO',tribunal:'TRF6',orgao:'4ª TURMA'}));
  assert.match(linhas(ag,'onde_esta'),/Nosso recurso negado/);assert.match(linhas(ag,'custas'),/Tem custas na entrada e no recurso/);
});
test('justiça comum: prazo de 15 dias, pedido nas palavras do juiz, valor da causa e custas pela tabela do estado',async()=>{
  const r=await resumo(pub('DECISÃO Trata-se de ação de cobrança cumulada com reparação de danos, ajuizada em 2026 (valor da causa de R$ 25.000,00). Intime-se a parte autora para se manifestar sobre a contestação, no prazo de 15 (quinze) dias. Após, voltem conclusos para saneamento.',{classe:'PROCEDIMENTO COMUM CÍVEL',tribunal:'TJMG',orgao:'1ª Vara Cível da Comarca de Exemplo',destinatarios:[{nome:'MARIA MODELO',polo:'A'},{nome:'EMPRESA MODELO LTDA',polo:'P'}]}));
  assert.match(linhas(r,'o_que_e'),/contra Empresa Modelo LTDA, ação de cobrança cumulada com reparação de danos, na 1ª Vara Cível[^]*R\$ 25\.000,00/);
  assert.match(linhas(r,'o_que_fazer'),/15 dias/);assert.match(linhas(r,'custas'),/tabela do tribunal do estado\. O LEX não calcula sem a tabela oficial[^]*pagar em dobro/);
  assert.match(linhas(r,'depois'),/apelação em 15 dias úteis/);
});
test('saneador com vários prazos: fica o das duas partes, e não o que o juiz deu só à ré ou ao perito',async()=>{
  const p=await T.comProposta(pub('DECISÃO Defiro a perícia contábil e nomeio perito, que apresentará proposta de honorários em 5 dias. As partes, em 15 dias, poderão indicar assistentes técnicos e formular quesitos (art. 465, § 1º, do CPC). Intime-se a ré para, em 10 dias, exibir os documentos. Decisão de saneamento.',{classe:'PROCEDIMENTO COMUM CÍVEL',tribunal:'TJDFT',orgao:'8ª Vara Cível'}));
  const v=V.lerProvidencia(p,T.itemDe(p,{hoje,nomes:new Map()}),{hoje});assert.equal(v.regra,'saneador');assert.equal(v.dias,15);
});
test('cliente devedor intimado para pagar: cobrança, multa de 10% e nenhuma palavra de dinheiro a receber',async()=>{
  const r=await resumo(pub('ATO ORDINATÓRIO Fica a parte devedora intimada para pagar o débito, no prazo de 15 (quinze) dias, sob pena de multa de dez por cento (art. 523).',{classe:'CUMPRIMENTO DE SENTENÇA',tribunal:'TJMG',orgao:'2ª Vara Cível',destinatarios:[{nome:'MARIA MODELO',polo:'P'}]}));
  assert.match(linhas(r,'onde_esta'),/Cobrança contra o cliente/);assert.match(linhas(r,'se_nao_fizer'),/multa/);
});
test('proposta de acordo antiga some quando o acordo já foi homologado',async()=>{
  const r=await resumo(pub('Vista à parte autora sobre a proposta de acordo, no prazo de 5 (cinco) dias.',{data_disponibilizacao:'2026-11-27'}),pub('SENTENÇA Homologo o acordo celebrado entre as partes. Expeça-se RPV.',{data_disponibilizacao:'2026-12-18'}));
  assert.match(linhas(r,'onde_esta'),/Acordo homologado/);assert.doesNotMatch(linhas(r,'o_que_fazer'),/Mostrar ao cliente e responder/);
});
test('perícias: cartão próprio; laudo depois encerra, designação nova depois do laudo continua; dia que passou vai para conferir',async()=>{
  const ev=(e,cnj,d)=>pub('O ato refere-se ao seguinte evento: '+e,{cnj,data_disponibilizacao:d,tribunal:'TRF6'});
  const A='20000007220264013400',B='20000033120264013400',D='20000068820264013400',E='20000094320264013400';
  const rows=[ev('Evento 14 - 01/12/2026 - Perícia designada',A,'2026-12-02'),ev('Evento 20 - 15/12/2026 - LAUDO PERICIAL',A,'2026-12-16'),
    ev('Evento 18 - 15/12/2026 - LAUDO PERICIAL',B,'2026-12-17'),ev('Evento 22 - 16/12/2026 - Perícia designada',B,'2026-12-17'),
    pub('ATO ORDINATÓRIO A data, horário e local de realização da perícia, devem ser consultados no evento - perícia designada.',{cnj:D}),
    pub(PERICIA.replace('07.01.2027','09.12.2026'),{cnj:E,data_disponibilizacao:'2026-11-27'})];
  const d=novoDiario({total:1,hoje});d.rows.splice(0,d.rows.length,...rows);const p=await C.montarPainel(d.deps,{now});
  assert.equal(p.correr.pericias,2);assert.deepEqual(p.grupos.abrir.filter(x=>x.regra==='pericia_sem_data').map(x=>x.cnj).sort(),[B,D].sort());
  const passada=p.grupos.conferir.find(x=>x.cnj===E);assert.equal(passada.data,'2026-12-09');assert.match(passada.titulo,/o dia já passou/);
});
test('dia visto no processo e anotado: a perícia sobe para a data, o aviso sai completo, e apagar desfaz',async()=>{
  const d=novoDiario({total:1,hoje}),C1='20000033120264013400';
  d.rows.splice(0,d.rows.length,pub('O ato refere-se ao seguinte evento: Evento 9 - 10/12/2026 - Perícia designada',{cnj:C1,tribunal:'TRF6'}));const id=d.rows[0].djen_id;
  await assert.rejects(T.anotarDia(d.deps,{ids:[id],data:'2027-02-30',perfil:'admin',now}),/dia certo/);
  await assert.rejects(T.anotarDia(d.deps,{ids:[id],data:'2027-01-18',perfil:'cliente',now}),/permissão/);
  await T.anotarDia(d.deps,{ids:[id],data:'2027-01-18',hora:'09:30',local:'Rua Modelo, 10',perfil:'secretaria',now});
  let p=await C.montarPainel(d.deps,{now});const x=p.grupos.tempo[0];
  assert.deepEqual([x.data,x.hora,x.titulo,p.correr.pericias],['2027-01-18','09:30','Perícia marcada',0]);assert.match(x.mensagem,/18\/01\/2027, às 09:30, em Rua Modelo, 10/);assert.doesNotMatch(x.mensagem,/\[/);
  assert.match((await C.resumoDoProcesso(d.deps,{cnj:C1},{now})).texto,/perícia em 18\/01\/2027, às 09:30, em Rua Modelo, 10\. \(Anotado pelo escritório\)/);
  await T.anotarDia(d.deps,{ids:[id],data:null,perfil:'admin',now});p=await C.montarPainel(d.deps,{now});assert.equal(p.correr.pericias,1);
});
test('pedido de criar as fichas: cumpre uma vez, não mexe no que já existia e o desfazer tira só o que criou',async()=>{
  const d=novoDiario({total:60,hoje}),antes=JSON.stringify((await d.deps.processStore.read()).processes);
  assert.equal(await C.cumprirPedido(d.deps,{now}),null);
  await d.deps.records.change(C.PEDIDO,()=>({status:'pedido',acao:'criar'}));
  const r=await C.cumprirPedido(d.deps,{now});assert.equal(r.status,'feito');assert.ok(r.resultado.criados>40);assert.equal(r.resultado.falhas_ao_ligar,0);
  const ps=(await d.deps.processStore.read()).processes;assert.equal(JSON.stringify(ps.slice(0,JSON.parse(antes).length)),antes);
  assert.equal(await C.cumprirPedido(d.deps,{now}),null);assert.equal((await d.deps.processStore.read()).processes.length,ps.length);
  await d.deps.records.change(C.PEDIDO,()=>({status:'pedido',acao:'desfazer'}));
  assert.equal((await C.cumprirPedido(d.deps,{now})).resultado.removidos,r.resultado.criados);assert.equal(JSON.stringify((await d.deps.processStore.read()).processes),antes);
});
test('custas do juizado federal: depois de 01/12/2026 avisa da tabela que muda em 01/01/2027; e nenhum valor é calculado',()=>{
  const l=R.custasDe({ramo:'jef',grat:{estado:'nao_consta'},regra:'sentenca_contra',hoje}).map(x=>x.texto+' '+(x.lei||'')).join('\n');
  assert.match(l,/01\/01\/2027[^]*Lei 15\.498\/2026/);assert.doesNotMatch(l,/R\$/);
  assert.doesNotMatch(R.custasDe({ramo:'jef',grat:{estado:'deferida',fonte:{}},regra:'sentenca_contra',hoje}).map(x=>x.texto).join(' '),/tabela nova|tem preparo/);
});
test('fichas do Diário não disparam rotina de carteira pequena nem vão todas para a conversa',async()=>{
  const muitos=[{id:1,nome:'Caso cuidado à mão'},...Array.from({length:400},(_,i)=>({id:'dj'+i,nome:'Cliente Inventado '+i,numero:'200'+String(i).padStart(4,'0')+'-72.2026.4.01.3400',origem_cadastro:'diario'})),{id:'x',nome:'Zulmira Aurora Modelo',origem_cadastro:'diario'}];
  const r=F.recortar(muitos,'como está o processo da Zulmira?');assert.ok(r.processos.length<20);assert.deepEqual(r.processos.map(p=>p.id),[1,'x']);assert.equal(r.fora,400);assert.match(F.avisoFora(r.fora),/não estão nesta lista/);
  assert.equal(F.recortar(muitos,'veja o 2000007-72.2026.4.01.3400').processos[1].id,'dj7');
  assert.equal(F.soDoDiario({origem_cadastro:'diario',acompanhar:true}),false);
  const D=require('../lib/datajud');let leu=0;
  const s=await D.syncRegistered({read:async()=>({processes:[{id:1,numero:'2000007-72.2026.4.01.3400',origem_cadastro:'diario',status:'ATIVO'}]})},{apiKey:'x',integrityKey:'k'.repeat(40),fetchImpl:async()=>{leu++}});
  assert.equal(s.total,0);assert.equal(leu,0);
});
test('cadastro em memória: com a mesma versão só confere a versão; mudou no banco, lê tudo de novo',async()=>{
  let row={id:'lex_juridico',dados:JSON.stringify([{id:1,nome:'a'}]),versao:5,atualizado_em:'2026-12-27T00:00:00+00:00'},inteiras=0;
  const req=async(m,t,b,q)=>{if(m==='GET'){if(String(q.select||'').includes('versao'))return{ok:true,status:200,body:[{versao:row.versao,atualizado_em:row.atualizado_em}]};inteiras++;return{ok:true,status:200,body:[row]}}
    if(q.versao!=='eq.'+row.versao)return{ok:true,status:200,body:[]};row={...row,...b};return{ok:true,status:200,body:[{id:row.id,versao:row.versao,atualizado_em:row.atualizado_em}]}};
  const s=new ProcessStore(req,{guardar:true});
  const a=await s.read();a.processes[0].nome='estragado';assert.equal((await s.read()).processes[0].nome,'a');assert.equal(inteiras,1);
  await s.mutate(ps=>{ps.push({id:2,nome:'b'})});assert.equal((await s.read()).processes.length,2);assert.equal(inteiras,1);
  row={...row,dados:JSON.stringify([{id:9,nome:'fora'}]),versao:row.versao+1};assert.equal((await s.read()).processes[0].id,9);assert.equal(inteiras,2);
});

test('pedido de ficha de um processo só: cria essa e mais nenhuma, liga a publicação e não mexe no desfazer da carteira',async()=>{
  const d=novoDiario({total:4,hoje}),C2=C,alvo=d.rows.find(r=>r.status==='orfa')||Object.assign(d.rows[0],{status:'orfa',processo_id:null});
  await d.deps.records.change(C2.REGISTRO,()=>({status:'criado',lote:'antigo',criados:[]}));const antes=(await d.deps.processStore.read()).processes.length;
  await d.deps.records.change(C2.PEDIDO,()=>({status:'pedido',acao:'criar',cnjs:[]}));
  const nao=await C2.cumprirPedido(d.deps,{now});assert.equal(nao.status,'falhou','lista vazia não vira todas');assert.equal((await d.deps.processStore.read()).processes.length,antes);
  await d.deps.records.change(C2.PEDIDO,()=>({status:'pedido',acao:'criar',cnjs:[alvo.cnj]}));
  const r=await C2.cumprirPedido(d.deps,{now});assert.equal(r.status,'feito',r.erro);assert.equal(r.resultado.criados,1);assert.equal((await d.deps.processStore.read()).processes.length,antes+1);
  assert.equal(alvo.status,'casada');assert.equal(alvo.processo_id,r.resultado.processo_id);assert.equal((await d.deps.records.read(C2.REGISTRO)).value.lote,'antigo');
  assert.equal(await C2.cumprirPedido(d.deps,{now}),null,'não repete');
});
