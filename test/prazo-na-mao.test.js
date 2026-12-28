'use strict';
// O prazo na mão no dia da publicação: cartão com botões, publicação sem texto, o que ficou guardado calado,
// releitura para trás e lembrete do que ninguém confirmou. Dados inventados; o código é o que roda no ar.
const test=require('node:test');
const assert=require('node:assert/strict');
const {novoDiario,cnj,mascara}=require('../navegador/diario-inventado');
const {createPublicacoes}=require('../lib/publicacoes-telegram');
const {createPerguntas,teclado,escolher}=require('../lib/perguntas-conversa');
const {createDiarioAntigo}=require('../lib/diario-antigo');
const {createReleitura,KEY:RELEITURA}=require('../lib/releitura-diario');
const {createLembreteEstimados}=require('../lib/lembrete-estimados');
const {createDjenAlerts,KEY:AVISADOS}=require('../lib/djen-alerts');
const {executeNaturalOfficeCommand}=require('../lib/office-routes');
const {semTexto,cleanText}=require('../lib/deadline-suggestion');
const T=require('../lib/djen-tratamento');
const HOJE='2027-02-10',A=cnj(5000001,'2026','8130001'),B=cnj(5000002,'2026','8130001'),C=cnj(5000003,'2026','8130001');
const SIGILO='Processo sigiloso Para visualização do documento, consulte os autos digitais';
const linha=(id,c,texto,x={})=>({djen_id:String(id),status:'casada',cnj:c,tribunal:'TJMG',tipo:'Intimação',data_disponibilizacao:HOJE,data_publicacao:null,processo_id:'1',prazo_cunhado:false,prazo_sugestao:null,texto,numero_oab:'100001',uf_oab:'MG',
  classe:'PROCEDIMENTO COMUM CÍVEL',advogados:[{advogado:{nome:'ANA MODELO',numero_oab:'100001',uf_oab:'MG'}}],destinatarios:[{nome:'CELINA EXEMPLO',polo:'A'}],raw_receipt:'{"recibo":1}',endpoint:'https://exemplo.invalid',request_id:'r'+id,requisitado_em:HOJE+'T11:59:00Z',observado_em:HOJE+'T12:00:00Z',...x});
const QUINZE='DESPACHO Intime-se a parte autora para se manifestar sobre a contestação, no prazo de 15 (quinze) dias.';
const ficha=(id,c)=>({id,nome:'Celina Exemplo '+id,numero:mascara(c),status:'ATIVO'});
function mesa(rows,{agora=HOJE+'T13:00:00Z',envia=true}={}){
  const d=novoDiario({total:1,hoje:HOJE,processos:[ficha('1',A),ficha('2',B)]});d.rows.length=0;d.rows.push(...rows);
  const e={d,agora:new Date(agora),envia,msgs:[],textos:[],ordens:[]},ctx={canal:'telegram',chatId:'7',perfil:'admin'};
  const perguntas=createPerguntas({records:d.deps.records,now:()=>e.agora.getTime()});
  const perguntar=async(c,q)=>{const p=await perguntas.abrir({conversa:'telegram:7',...q});if(!e.envia)return{...p,enviada:false};e.msgs.push({texto:q.texto,p});return{...p,enviada:true}};
  const executar=(c,texto)=>{e.ordens.push(texto);return executeNaturalOfficeCommand({...d.deps,integrityKey:'chave-de-teste-com-tamanho-bom-123456',log(){}},{text:texto,profile:c.perfil,now:e.agora})};
  const pub=createPublicacoes({...d.deps,executar,perguntar,dizer:async(c,t)=>{e.msgs.push({texto:t});return true},now:()=>e.agora});
  Object.assign(e,{pub,ctx,perguntas,ultima:()=>e.msgs.at(-1),row:id=>d.rows.find(r=>r.djen_id===String(id)),
    avisar:(ids,x={})=>pub.avisar(ctx,'resumo do aviso',{todas:ids,...x},async t=>{e.textos.push(t);return true}),
    toca:async rotulo=>{const {p}=e.ultima(),o=p.opcoes.find(z=>z.r.startsWith(rotulo));assert.ok(o,rotulo+' em '+p.opcoes.map(z=>z.r).join('|'));await perguntas.fechar(p.id);return pub.RESPOSTAS[p.tipo](ctx,p,o.v)},
    escreve:t=>{const {p}=e.ultima();return pub.respostaLivre(ctx,p,t,()=>perguntas.fechar(p.id))}});
  return e;
}
const rotulos=m=>m.p.opcoes.map(o=>o.r);

test('publicação nova chega em cartão com a data estimada, o trecho e os botões; confirmar grava pelo caminho de sempre',async()=>{
  const e=mesa([linha(800000011,A,QUINZE)]);assert.equal(await e.avisar(['800000011']),true);assert.equal(e.textos.length,0,'não repete o texto do aviso');
  const m=e.ultima();assert.match(m.texto,/saiu em 10\/02\/2027, TJMG, intimação[\s\S]*Celina Exemplo 1 \(5000001-/);
  const data=m.texto.match(/Prazo estimado: 15 dias úteis, até (\d\d\/\d\d\/\d{4})/)[1];
  assert.deepEqual(rotulos(m),['Confirmar '+data,'Outra data','Da outra parte','Sem prazo','Ver o texto','Depois']);
  assert.match(m.texto,/no prazo de 15 \(quinze\) dias[\s\S]*portal/);assert.equal(teclado(m.p).inline_keyboard[0].length,1,'confirmar fica sozinho na linha');
  for(const t of ['sim','ok','pode'])assert.equal(escolher(m.p,t),null,'"'+t+'" solto não confirma prazo');
  await e.toca('Confirmar');assert.deepEqual(e.ordens,['CONFIRMO PRAZO 800000011 '+data]);assert.match(e.ultima().texto,/^Prazo confirmado: .* vence em /);
  assert.equal(e.row(800000011).prazo_cunhado,true);assert.equal(e.row(800000011).prazo_cunhado_por,'admin');
  const p=(await e.d.deps.processStore.read()).processes[0];assert.equal(p.deadline_history[0].authorization.human_id,'admin');assert.equal(p.deadline_history[0].djen_id,'800000011');
});
test('mudou desde o aviso: o toque não grava, mostra como está e pergunta de novo',async()=>{
  const e=mesa([linha(800000012,A,QUINZE)]);await e.avisar(['800000012']);const antes=e.ultima().texto;
  e.row(800000012).texto=QUINZE.replace('15 (quinze)','5 (cinco)');await e.toca('Confirmar');
  assert.equal(e.ordens.length,0);assert.equal(e.row(800000012).prazo_cunhado,false);assert.match(e.ultima().texto,/^Não gravei: o texto ou a data mudou/);assert.match(e.ultima().texto,/5 dias úteis/);assert.notEqual(e.ultima().texto,antes);
  await e.toca('Confirmar');assert.equal(e.ordens.length,1);assert.equal(e.row(800000012).prazo_cunhado,true);
  // Alguém já resolveu em outro lugar: o botão antigo não mexe em nada.
  const f=mesa([linha(800000013,A,QUINZE)]);await f.avisar(['800000013']);f.row(800000013).prazo_cunhado=true;await f.toca('Da outra parte');assert.match(f.ultima().texto,/já tem prazo confirmado. Nada mudou/);assert.equal((await T.lerEstado(f.d.deps.records)).itens['800000013'],undefined);
});
test('outra data: escreve, vê o dia da semana e só grava com o toque',async()=>{
  const e=mesa([linha(800000014,A,QUINZE)]);await e.avisar(['800000014']);await e.toca('Outra data');
  assert.equal(await e.escreve('depois eu vejo'),false);assert.equal(await e.escreve('25/02'),false,'sem o ano não adivinha');
  assert.equal(await e.escreve('25/02/2027'),true);assert.match(e.ultima().texto,/Confirmo 25\/02\/2027 \(quinta\)/);assert.equal(e.ordens.length,0);
  await e.toca('Confirmar 25/02/2027');assert.deepEqual(e.ordens,['CONFIRMO PRAZO 800000014 25/02/2027']);assert.equal(e.row(800000014).prazo_cunhado,true);
});
test('da outra parte e sem prazo ficam registrados com quem marcou e podem ser desfeitos',async()=>{
  const e=mesa([linha(800000015,A,QUINZE),linha(800000016,A,QUINZE)]);await e.avisar(['800000015']);await e.toca('Da outra parte');
  const t=(await T.lerEstado(e.d.deps.records)).itens['800000015'];assert.equal(t.acao,'sem_prazo');assert.equal(t.motivo,'o prazo é da outra parte');assert.equal(t.por,'admin');
  const frase=e.ultima().texto.match(/escreva: (reabrir intimação 800000015)/)[1];const r=await executeNaturalOfficeCommand({...e.d.deps,log(){}},{text:frase,profile:'admin'});assert.equal(r.result.ok,true,r.message);
  assert.equal((await T.lerEstado(e.d.deps.records)).itens['800000015'],undefined);
});
test('muitas novas: o resumo de sempre e um botão; decide uma por uma, pula a resolvida e termina',async()=>{
  const e=mesa([21,22,23,24].map(i=>'8000000'+i).map(i=>linha(i,A,QUINZE)));assert.equal(await e.avisar(['800000021','800000022','800000023','800000024'],{ultima:true}),true);
  assert.deepEqual(e.textos,['resumo do aviso']);assert.equal(e.msgs.length,1,'só uma pergunta, sem encher a conversa');
  await e.toca('Decidir uma por uma');assert.match(e.ultima().texto,/^PUBLICAÇÃO 1 de 4/);
  await e.toca('Sem prazo');assert.match(e.ultima().texto,/^Marquei a intimação nº 800000021[\s\S]*PUBLICAÇÃO 2 de 4/);
  e.row(800000023).prazo_cunhado=true;await e.toca('Depois, próxima');assert.match(e.ultima().texto,/^PUBLICAÇÃO 4 de 4/);
  await e.toca('Depois');assert.match(e.ultima().texto,/Fica em Publicações/);assert.equal(e.row(800000022).prazo_cunhado,false);
});
test('cartão que o Telegram não aceitou: vai o texto de sempre, e a publicação não fica sem aviso',async()=>{
  const e=mesa([linha(800000025,A,QUINZE)],{envia:false});assert.equal(await e.avisar(['800000025']),true);assert.deepEqual(e.textos,['resumo do aviso']);
});
test('em sigilo: avisa que é preciso abrir os autos, não oferece confirmar data e entra como urgente',async()=>{
  assert.equal(semTexto({texto:SIGILO}),true);assert.equal(semTexto({texto:''}),true);assert.equal(semTexto({texto:'Cite-se.'}),false);assert.equal(semTexto({}),false,'texto não lido não é texto vazio');
  const e=mesa([linha(800000031,A,SIGILO)]);await e.avisar(['800000031']);
  assert.match(e.ultima().texto,/ATENÇÃO: O Diário não mostrou o texto: abra os autos/);assert.deepEqual(rotulos(e.ultima()),['Informar a data do prazo','Já vi nos autos','Da outra parte','Sem prazo','Depois']);
  const l=await T.listarPendentes(e.d.deps,{now:e.agora});assert.equal(l.pendentes[0].urgente,true);assert.equal(T.estimados(l).sem_texto[0].djen_id,'800000031');
  // No aviso do Diário também, em qualquer canal.
  const textos=[];await e.d.deps.records.change(AVISADOS,()=>({canais:{w:{ids:[],avisado_em:e.agora.toISOString()}}}));
  await createDjenAlerts({...e.d.deps,canais:{w:async(t,q)=>{textos.push([t,q]);return true}},now:()=>e.agora}).tick();
  assert.match(textos[0][0],/ATENÇÃO: O Diário não mostrou o texto/);assert.deepEqual(textos[0][1],{ids:['800000031'],todas:['800000031'],ultima:true});
});
test('data no recesso pede um segundo toque; processo sem ficha não confirma prazo; texto inteiro volta ao cartão',async()=>{
  const e=mesa([linha(800000041,A,'DESPACHO Intime-se a parte autora para se manifestar, no prazo de 5 (cinco) dias.',{data_disponibilizacao:'2026-12-10',observado_em:'2026-12-10T12:00:00Z',prazo_sugestao:null}),linha(800000042,C,QUINZE,{status:'orfa',processo_id:null})],{agora:'2026-12-10T13:00:00Z'});
  await e.avisar(['800000041']);const {p}=e.ultima();await e.pub.RESPOSTAS.pub_grava(e.ctx,{dados:{...p.dados,escolhida:'2026-12-22'}},'nao');assert.equal(e.ordens.length,0);
  await e.toca('Ver o texto');assert.match(e.msgs.at(-2).texto,/Intime-se a parte autora/);assert.match(e.ultima().texto,/^PUBLICAÇÃO/);
  await e.toca('Outra data');await e.escreve('22/12/2026');assert.match(e.ultima().texto,/cai na suspensão de 20\/12 a 20\/01/);
  await e.avisar(['800000042']);assert.deepEqual(rotulos(e.ultima()),['Cadastrar processo','Não é nosso','Ver o texto','Depois']);
});
test('"decidir publicações" abre a lista; frase parecida não',async()=>{
  const e=mesa([linha(800000051,A,QUINZE),linha(800000052,A,SIGILO)]);assert.equal(await e.pub.comando(e.ctx,'como estão os prazos?'),false);
  assert.equal(await e.pub.comando(e.ctx,'decidir publicações'),true);assert.match(e.ultima().texto,/^2 publicações esperam você[\s\S]*PUBLICAÇÃO 1 de 2/);assert.match(e.ultima().texto,/nº 800000052/,'a em sigilo vem primeiro');
});

test('a data segura passou e a do tribunal não: continua na lista e no lembrete, com o aviso',async()=>{
  const {cartao}=require('../lib/publicacoes-telegram'),i={djen_id:'800000095',situacao:'prazo_a_confirmar',processo:'Celina Exemplo',tipo:'Intimação',tribunal:'TJMG',disponibilizada_em:'2026-11-25',prazo_proposto:'2027-01-21',prazo_seguro:'2026-12-18',dias_ate_prazo_proposto:24,dias_prazo:15,trecho:'no prazo de 15 dias'};
  assert.equal(T.dataQueManda(i),'2027-01-21');const e=T.estimados({pendentes:[i]});assert.equal(e.estimados[0].quando,'2027-01-21');assert.equal(e.estimados[0].falta,24);
  assert.match(cartao(i),/até 21\/01\/2027[\s\S]*seria 18\/12\/2026, que já passou\. Confira nos autos/);
  assert.equal(T.dataQueManda({...i,prazo_seguro:'2027-01-20'}),'2027-01-20','as duas pela frente: vale a mais cedo');assert.equal(T.dataQueManda({prazo_proposto:null}),null);
});

// ---- O que ficou guardado calado ----
const HIST={status:'ignorada',request_id:T.HISTORICO,processo_id:null,raw_receipt:''};
test('guardadas caladas que ainda podem ter prazo voltam, ligadas à ficha, com um aviso só; o resto segue história',async()=>{
  const now=new Date('2026-12-28T12:00:00Z'),h=(id,c,texto,dia,x={})=>linha(id,c,texto,{...HIST,data_disponibilizacao:dia,...x});
  const e=mesa([h(800000061,A,SIGILO,'2026-11-25'),h(800000062,C,SIGILO,'2026-11-19',{tribunal:'TJTO'}),h(800000063,B,QUINZE,'2026-11-25'),h(800000064,B,'DESPACHO Vista à parte autora por 5 (cinco) dias e, após, ao perito, no prazo de 30 (trinta) dias.','2026-11-20'),
    h(800000065,A,QUINZE,'2026-11-03'),h(800000066,A,SIGILO,'2026-08-10'),h(800000067,A,'Sessão virtual da turma.','2026-11-25',{tipo:'Pauta de julgamento'}),linha(800000068,A,QUINZE,{data_disponibilizacao:'2026-12-18'})]);
  const avisos=[],a=createDiarioAntigo({...e.d.deps,oabs:()=>[],now:()=>now});let entrega=false;const avisar=async(t,ids)=>{avisos.push([t,ids]);return entrega};
  // De noite: volta à lista na hora e o aviso espera o dia, sem mexer duas vezes.
  assert.deepEqual(await a.resgatar({soAcordar:true}),{feito:false,itens:4});assert.equal(e.row(800000061).status,'casada');assert.equal(avisos.length,0);assert.deepEqual(await a.resgatar({soAcordar:true}),{feito:false});
  assert.equal((await a.resgatar({avisar})).erro,'aviso não entregue');entrega=true;assert.deepEqual(await a.resgatar({avisar}),{feito:true,itens:4});assert.deepEqual(await a.resgatar({avisar}),{feito:false});
  assert.equal(avisos.length,2,'o que não foi entregue sai de novo, uma vez');const [t,ids]=avisos[1];
  assert.match(t,/^PRAZOS: 4 publicações estavam guardadas[\s\S]*2 em sigilo/);assert.match(t,/\(TJMG\): 25\/11[\s\S]*\(TJTO\): 19\/11/);assert.deepEqual(ids.slice(0,2),['800000061','800000062']);
  const st=id=>e.row(id).status;assert.equal(st(800000061),'casada');assert.equal(e.row(800000061).processo_id,'1');assert.equal(st(800000062),'orfa');assert.equal(st(800000063),'casada','o prazo de 15 dias pode ir a 21/01 se o tribunal parar um dia');assert.equal(st(800000064),'casada');
  for(const id of [65,66,67])assert.equal(st('8000000'+id),'ignorada',String(id));
  assert.deepEqual((await e.d.deps.records.read('lex_resgate_publicacoes')).value.itens.map(x=>x.id).sort(),['800000061','800000062','800000063','800000064']);
  const l=await T.listarPendentes(e.d.deps,{now});assert.ok(l.pendentes.some(i=>i.djen_id==='800000061'&&i.sem_texto));
});
test('publicação guardada sem recibo é relida no Diário antes de confirmar; sem reler, não confirma',async()=>{
  const {confirmDjenDeadline}=require('../lib/deadline-authorization'),e=mesa([linha(800000071,A,QUINZE,{raw_receipt:''})]),base={processStore:e.d.deps.processStore,sbReq:e.d.deps.sbReq,djenId:'800000071',dueAt:'2027-03-05',humanId:'admin',integrityKey:'chave-de-teste-com-tamanho-bom-123456',now:e.agora};
  await assert.rejects(confirmDjenDeadline({...base,refreshCommunication:async()=>{throw new Error('fora do ar')}}),/sem o recibo do Diário e não consegui reler/);
  let releu=0;assert.equal((await confirmDjenDeadline({...base,refreshCommunication:async r=>{releu++;return{...r,raw_receipt:'{"novo":1}'}}})).ok,true);assert.equal(releu,1);
});

// ---- Releitura ----
const bruto=(id,c,dia,x={})=>({id,hash:'h'+id,numero_processo:c,siglaTribunal:'TJMG',tipoComunicacao:'Intimação',nomeClasse:'PROCEDIMENTO COMUM CÍVEL',data_disponibilizacao:dia,texto:QUINZE,ativo:true,destinatarios:[],destinatarioadvogados:[{advogado:{nome:'ANA MODELO',numero_oab:'100001',uf_oab:'MG'}}],...x});
test('releitura: pega a que o tribunal pôs com data atrasada, avisa uma vez, marca a cancelada e não toca no que já está',async()=>{
  const e=mesa([linha(800000081,A,QUINZE,{data_disponibilizacao:'2027-02-01',status:'casada',prazo_cunhado:true}),linha(800000082,A,QUINZE,{data_disponibilizacao:'2027-02-02'})]);let agora=new Date(HOJE+'T13:00:00Z'),fora=true;
  const diario=[bruto(800000081,A,'2027-02-01'),bruto(800000082,A,'2027-02-02',{ativo:false}),bruto(800000083,B,'2027-01-25'),bruto(800000084,B,'2027-02-09'),bruto(800000085,A,'2026-11-16')],pedidos=[];
  const fetchImpl=async u=>{const q=new URL(u).searchParams,de=q.get('dataDisponibilizacaoInicio'),ate=q.get('dataDisponibilizacaoFim');pedidos.push(de+'/'+ate);if(fora)return new Response('{}',{status:400});const l=diario.filter(x=>x.data_disponibilizacao>=de&&x.data_disponibilizacao<=ate&&q.get('numeroOab')==='100001');return new Response(JSON.stringify({count:l.length,items:l}),{status:200})};
  const antigo=createDiarioAntigo({...e.d.deps,oabs:()=>[],now:()=>agora}),avisos=[],r=createReleitura({...e.d.deps,oabs:()=>[{oab:'100001',uf:'MG'}],guardar:antigo.guardar,avisar:async(t,ids)=>{avisos.push([t,ids]);return true},now:()=>agora,clientOptions:{fetchImpl,passagem:null,retries:0,interRequestDelayMs:0}});
  assert.equal((await r.tick()).ok,false);assert.equal((await e.d.deps.records.read(RELEITURA)).value.dia,undefined,'semana que não veio não conta como relida');
  fora=false;assert.equal((await r.tick()).skipped,'ja_releu');agora=new Date(HOJE+'T14:30:00Z');pedidos.length=0;
  const o=await r.tick();assert.equal(o.ok,true);assert.equal(o.dias,90,'a primeira volta é a longa');assert.equal(o.faltavam,2);assert.equal(o.historia,1);assert.equal(o.canceladas,1);
  const j=[...new Set(pedidos)].map(x=>x.split('/')).sort();for(let i=1;i<j.length;i++)assert.equal(Date.parse(j[i][0])-Date.parse(j[i-1][1]),864e5,'sem buraco');assert.equal(j[0][0],'2026-11-12');
  assert.equal(e.row(800000081).prazo_cunhado,true);assert.equal(e.row(800000082).status,'cancelada');assert.equal(e.row(800000083).status,'casada');assert.equal(e.row(800000085).status,'ignorada');
  assert.equal(avisos.length,1);assert.match(avisos[0][0],/com atraso[\s\S]*25\/01/);assert.deepEqual(avisos[0][1],['800000083'],'a de ontem sai no aviso do Diário');
  assert.equal((await r.tick()).skipped,'ja_releu');agora=new Date('2027-02-11T13:00:00Z');const s=await r.tick();assert.equal(s.dias,30);assert.equal(s.faltavam,0);assert.equal(avisos.length,1);
});

// ---- Lembrete ----
test('prazo estimado sem confirmação é lembrado em cada marco, uma vez, dizendo que falta confirmar; confirmado e tratado, não',async()=>{
  const e=mesa([linha(800000091,A,QUINZE),linha(800000092,B,QUINZE,{processo_id:'2'}),linha(800000093,A,SIGILO)]);const l=await T.listarPendentes(e.d.deps,{now:e.agora}),q=T.estimados(l).estimados[0].quando;
  const menos=n=>new Date(Date.parse(q+'T13:00:00Z')-n*864e5);let agora=menos(5),entrega=false;const avisos=[],job=createLembreteEstimados({...e.d.deps,avisar:async(t,ids)=>{avisos.push([t,ids]);return entrega},now:()=>agora});
  assert.equal((await job.tick()).ok,false);entrega=true;await job.tick();await job.tick();assert.equal(avisos.length,2,'repete só o que não chegou');
  assert.match(avisos[1][0],/^PRAZOS: 2 prazos estimados estão chegando e falta confirmar[\s\S]*em 5 dias[\s\S]*sem o texto/);assert.deepEqual(avisos[1][1],['800000091','800000092','800000093']);
  await T.tratar(e.d.deps,{djenId:'800000091',acao:'sem_prazo',perfil:'admin'});agora=menos(1);await job.tick();assert.match(avisos[2][0],/amanhã[^\n]*nº 800000092/);assert.doesNotMatch(avisos[2][0],/nº 800000091/);
  e.row(800000092).prazo_cunhado=true;agora=menos(0);const n=avisos.length;await job.tick();assert.ok(avisos.length===n||!/nº 800000092/.test(avisos.at(-1)[0]));
});
test('ligado no servidor: aviso com botões, lembrete, releitura e o resgate de uma vez só',()=>{
  const s=require('node:fs').readFileSync(require('node:path').join(__dirname,'..','bot.js'),'utf8');
  for(const x of [/pedidos:pedidosLex,sbReq,log/,/lembreteEstimados\.start\(\)/,/releituraDiario\.start\(\)/,/diarioAntigo\.resgatar\(fora\?\{soAcordar:true\}:\{avisar:avisarPublicacoes\}\)/])assert.match(s,x);
});

test('botão que abre o ato no tribunal: endereço oficial, sem fechar a pergunta',async()=>{
  const e=mesa([linha(800000071,A,QUINZE,{link:'https://pje.tjmg.jus.br/doc?ca=1'}),linha(800000072,A,SIGILO,{link:'https://golpe.exemplo.com/'})]);
  await e.avisar(['800000071']);const t=teclado(e.ultima().p).inline_keyboard.flat(),b=t.find(x=>x.text==='Abrir no tribunal');
  assert.deepEqual(b,{text:'Abrir no tribunal',url:'https://pje.tjmg.jus.br/doc?ca=1'});assert.ok(t.filter(x=>x!==b).every(x=>x.callback_data&&!x.url));
  await e.toca('Abrir no tribunal');assert.match(e.ultima().texto,/^No tribunal: https:\/\/pje\.tjmg\.jus\.br/);assert.equal(e.row(800000071).prazo_cunhado,false);
  await e.avisar(['800000072']);assert.ok(!rotulos(e.ultima()).includes('Abrir no tribunal'));
});

test('saiu, leu, avisou, abriu, conferiu: cada publicação guarda o seu caminho, e o atraso vai escrito',async()=>{
  const velha=linha(800000081,A,QUINZE,{data_disponibilizacao:'2027-02-05',importado_em:HOJE+'T12:30:00Z'}),certa=linha(800000082,A,QUINZE,{importado_em:HOJE+'T12:30:00Z'}),e=mesa([velha,certa]);
  const reg=async()=>(await e.d.deps.records.read('lex_avisos_publicacao'))?.value?.itens||{},de=async id=>(await T.listarRecentes(e.d.deps,{now:e.agora})).publicacoes.find(x=>x.djen_id===id);
  e.envia=false;assert.equal(await e.pub.avisar(e.ctx,'x',{todas:['800000081']},async()=>false),false);assert.deepEqual(await reg(),{},'sem entrega, sem registro');
  // Num resumo: avisada, mas sem aviso próprio.
  e.envia=true;await e.pub.avisar(e.ctx,'resumo',{todas:['800000081','800000082'],resumo:true},async()=>true);let c=(await de('800000081')).controle;assert.ok(c.avisada);assert.equal(c.propria,null);assert.equal(c.aberta,null);assert.equal(c.conferida,null);
  const primeira=c.avisada;e.agora=new Date(HOJE+'T15:00:00Z');await e.avisar(['800000081']);c=(await de('800000081')).controle;assert.equal(c.avisada,primeira,'vale a primeira');assert.equal(c.propria,HOJE+'T15:00:00.000Z');
  assert.match(e.ultima().texto,/ATRASO: chegou ao LEX 5 dias depois de sair no Diário/);
  await e.toca('Depois');c=(await de('800000081')).controle;assert.equal(c.aberta,HOJE+'T15:00:00.000Z');assert.equal(c.aberta_por,'admin');assert.equal(c.conferida,null,'abrir não é conferir');
  await e.avisar(['800000081']);await e.toca('Sem prazo');c=(await de('800000081')).controle;assert.ok(c.conferida);assert.equal(c.conferida_por,'admin');
  const i=await de('800000081');assert.equal(i.atraso_dias,5);assert.equal(i.atrasada,true);assert.equal((await de('800000082')).atrasada,false);
  const {compose}=require('../lib/djen-alerts');assert.match(compose([velha],new Map()),/ATRASO: saiu no Diário há 5 dias/);assert.doesNotMatch(compose([certa],new Map()),/ATRASO/);
});
test('em sigilo: um aviso só dela, com botões, dentro do horário e do limite; e não sai da pendência sem conferência',async()=>{
  const {createAvisosSigilo,LIMITE}=require('../lib/avisos-sigilo'),ids=Array.from({length:12},(_,i)=>String(800000100+i));
  const e=mesa([...ids.map((id,n)=>linha(id,A,SIGILO,{data_disponibilizacao:'2027-01-'+String(10+n),importado_em:'2027-01-28T12:00:00Z'})),linha(800000199,B,QUINZE)]);
  const job=createAvisosSigilo({...e.d.deps,mostrar:id=>e.pub.mostrar(e.ctx,{fila:[id]}),now:()=>e.agora,entreMs:0});
  e.agora=new Date(HOJE+'T04:00:00Z');assert.equal((await job.tick()).skipped,'fora_horario');
  e.agora=new Date(HOJE+'T13:00:00Z');e.envia=false;assert.equal((await job.tick()).enviados,0);e.envia=true;
  let r=await job.tick();assert.equal(r.enviados,LIMITE);assert.equal(r.faltam,2);assert.equal(e.msgs.length,LIMITE);assert.match(e.msgs[0].texto,/800000111/,'a mais nova primeiro');assert.ok(rotulos(e.msgs[0]).includes('Já vi nos autos'));
  assert.equal((await job.tick()).skipped,'limite_do_dia');e.agora=new Date('2027-02-11T13:00:00Z');assert.equal((await job.tick()).enviados,2);assert.equal((await job.tick()).enviados,0,'não repete');
  // Avisar, reler o Diário e gravar de novo a mesma publicação não tiram ninguém da lista.
  const M=require('../lib/djen-monitor'),pend=async()=>T.pendencias(await T.listarPendentes(e.d.deps,{now:e.agora}));assert.equal((await pend()).sigilo,12);
  const {importado_em,processo_id,prazo_cunhado,prazo_sugestao,classe,advogados,destinatarios,...lida}=e.row(ids[0]);
  await M.classificar({...e.d.deps,row:{...lida,status:'nova'},resumo:{consultadas:0,casadas:0,orfas:0,canceladas:0,duplicadas:0,falhas_classificacao:[]},now:e.agora});assert.equal((await pend()).sigilo,12,'outra leitura não resolve pendência');
  e.agora=new Date('2027-11-01T13:00:00Z');assert.equal((await pend()).sigilo,12,'nem o tempo');
  await T.tratar(e.d.deps,{djenId:ids[0],acao:'tratada_fora',perfil:'advogado',now:e.agora});assert.equal((await pend()).sigilo,11);
});
test('falta conferir: prazo em horas, sem data, também conta; o que já passou e o que está em sigilo não entram nos prazos',()=>{
  const p=T.pendencias({pendentes:[{alerta_texto:'Há prazo em HORAS'},{prazo_proposto:'2027-03-01',dias_ate_prazo_proposto:5},{prazos_no_texto:[5,15]},{prazo_proposto:'2027-01-01',dias_ate_prazo_proposto:-3},{sem_texto:true,alerta_texto:'abra os autos'},{}]});
  assert.equal(p.prazo,3);assert.equal(p.sigilo,1);assert.equal(p.total,6);
});
test('texto que fala em intimação pessoal ou pelo sistema: não mostra data como certa nem botão com ela',async()=>{
  const {contaDeOutroDia:f}=require('../lib/deadline-suggestion');
  for(const t of ['O prazo será contado a partir da intimação pessoal da parte.','Intime-se o réu pessoalmente.','Intimem-se as partes eletronicamente.','com início na ciência expressa'])assert.equal(f(t),true,t);
  for(const t of ['Não haverá intimação pessoal.','independentemente de intimação pessoal deste juízo','Sentença registrada eletronicamente. Intimem-se.','Intimem-se. Assinado eletronicamente.',QUINZE,'consulta no portal do TJMG'])assert.equal(f(t),false,t);
  const e=mesa([linha(800000121,A,QUINZE+' Intime-se pelo portal eletrônico.')]);await e.avisar(['800000121']);const m=e.ultima();
  assert.match(m.texto,/CONFERIR: o texto fala em intimação pessoal ou pelo sistema[\s\S]*Só pelo Diário seria/);assert.doesNotMatch(m.texto,/Prazo estimado/);assert.ok(!rotulos(m).some(r=>/^Confirmar/.test(r)));assert.ok(rotulos(m).includes('Informar a data do prazo'));
});
test('de hora em hora: o que o tribunal põe com data de ontem é pego no mesmo dia, sem regravar o que já está',async()=>{
  const e=mesa([linha(800000091,A,QUINZE)]);let agora=new Date(HOJE+'T13:00:00Z'),tocou=0;const diario=[bruto(800000091,A,HOJE)],pedidos=[],gravou=[];
  const fetchImpl=async u=>{const q=new URL(u).searchParams,de=q.get('dataDisponibilizacaoInicio'),ate=q.get('dataDisponibilizacaoFim');pedidos.push(de+'/'+ate);const l=diario.filter(x=>x.data_disponibilizacao>=de&&x.data_disponibilizacao<=ate);return new Response(JSON.stringify({count:l.length,items:l}),{status:200})};
  const sbReq=async(m,t,b,q,h)=>{if(m!=='GET'&&t==='djen_comunicacoes')gravou.push(m);return e.d.deps.sbReq(m,t,b,q,h)};
  await e.d.deps.records.change(RELEITURA,()=>({dia:HOJE,em:HOJE+'T11:00:00Z',longa_em:HOJE}));
  const r=createReleitura({...e.d.deps,sbReq,oabs:()=>[{oab:'100001',uf:'MG'}],guardar:async()=>({ids:[]}),avisarNovas:async()=>{tocou++},now:()=>agora,clientOptions:{fetchImpl,passagem:null,retries:0,interRequestDelayMs:0}});
  let o=await r.tick();assert.equal(o.rapida,true);assert.equal(o.faltavam,0);assert.deepEqual([...new Set(pedidos)],['2027-02-07/2027-02-10']);assert.equal(gravou.length,0,'o que já está não é regravado');assert.equal(tocou,0);
  agora=new Date(HOJE+'T13:20:00Z');assert.equal((await r.tick()).skipped,'ja_releu');
  diario.push(bruto(800000092,B,'2027-02-09'));agora=new Date(HOJE+'T14:00:00Z');
  o=await r.tick();assert.equal(o.faltavam,1);assert.equal(tocou,1,'o aviso do Diário sai na hora');assert.equal(e.row(800000092).status,'casada');
});

test('o cartão diz em uma linha o que é e o que fazer; sem leitura segura ou sem texto, não inventa',async()=>{
  const e=mesa([linha(800000071,A,'Intime-se a parte autora para, no prazo de 15 dias, emendar a inicial, juntando comprovante de residência.'),linha(800000072,A,'Vistos. Autos conclusos.'),linha(800000073,A,SIGILO),
    linha(800000074,A,'Interposta apelação, intime-se o apelado para contrarrazões em 15 dias.')]);
  await e.avisar(['800000071']);assert.match(e.ultima().texto,/Em resumo: O juiz pediu para completar a ação\.\nO que fazer: Juntar o que falta: sem isso o processo pode ser extinto\.\n\nPrazo estimado: 15 dias úteis/);
  await e.avisar(['800000072']);assert.doesNotMatch(e.ultima().texto,/Em resumo/);
  await e.avisar(['800000073']);assert.doesNotMatch(e.ultima().texto,/Em resumo/);assert.match(e.ultima().texto,/abra os autos/i);
  await e.avisar(['800000074']);assert.match(e.ultima().texto,/só depois de outro ato/);assert.doesNotMatch(e.ultima().texto,/Prazo estimado/);
});

test('curatela e alimentos no recesso: a data de sempre fica, mas a mais cedo aparece e o botão não confirma a mais tarde',async()=>{
  const {dataSemRecesso}=require('../lib/forensic-calendar');
  assert.equal(dataSemRecesso('2026-12-21',5),'2026-12-30','pula Natal, sábado e domingo');assert.equal(dataSemRecesso('2026-12-21',0),null);
  const termo='Nomeio a mãe curadora provisória. Intime-se a parte autora para juntar o termo de compromisso assinado no prazo de 5 dias.';
  const l=(id,classe,texto,saiu='2026-12-21')=>linha(id,A,texto,{classe,classe_ato:classe,data_disponibilizacao:saiu}),ver=async(r,hoje='2026-12-28')=>T.itemDe(await T.comProposta(r),{hoje,nomes:new Map()});
  const i=await ver(l(800000081,'INTERDIÇÃO',termo));
  assert.equal(i.data_sem_recesso,'2026-12-30');assert.ok(i.prazo_proposto>'2027-01-20','a conta de sempre não muda');assert.equal(i.urgente,true);assert.equal(T.dataQueManda(i),'2026-12-30');
  assert.match(i.alerta_texto,/pode não parar no recesso \(CPC, art\. 215, II\)\. Se não parar, o prazo vence em 30\/12\/2026/);
  const dois=await ver(l(800000086,'INTERDIÇÃO','Nomeio curadora provisória pelo prazo de 90 (noventa) dias. Deverá a curadora juntar o termo no prazo de 05 (cinco) dias.'));assert.equal(dois.prazo_proposto,null,'com dois prazos não escolhe');assert.match(dois.alerta_texto,/o prazo menor do texto, de 5 dias, vence em 30\/12\/2026/);assert.equal(dois.urgente,true);assert.equal(T.dataQueManda(dois),null);
  const passou=await ver(l(800000081,'INTERDIÇÃO',termo),'2027-01-05');assert.match(passou.alerta_texto,/já venceu em 30\/12\/2026/);assert.equal(T.dataQueManda(passou),passou.prazo_proposto,'a que passou não esconde a que ainda corre');
  assert.equal((await ver(l(800000087,'APELAÇÃO CÍVEL','Apelação em ação de exoneração de alimentos. Intime-se o apelante para, em 5 dias, juntar o preparo.'))).data_sem_recesso,'2026-12-30');
  // Fora do recesso, em processo comum ou no interdito proibitório, nada muda.
  for(const r of [l(800000082,'INTERDIÇÃO',termo,'2027-02-08'),l(800000083,'PROCEDIMENTO COMUM CÍVEL',QUINZE),l(800000084,'INTERDITO PROIBITÓRIO',QUINZE)]){const x=await ver(r);assert.equal(x.data_sem_recesso,null);assert.ok(x.prazo_proposto);assert.equal(x.alerta_texto,null)}
  const e=mesa([l(800000085,'INTERDIÇÃO',termo)],{agora:'2026-12-28T13:00:00Z'});await e.avisar(['800000085']);
  assert.match(e.ultima().texto,/vence em 30\/12\/2026[\s\S]*Prazo com a suspensão do recesso: até \d\d\/01\/2027/);assert.ok(!rotulos(e.ultima()).some(r=>/^Confirmar/.test(r)));assert.ok(rotulos(e.ultima()).includes('Informar a data do prazo'));
});

test('quem conferiu: com conta própria fica o nome; sem conta, o perfil',async()=>{
  const e=mesa([linha(800000091,A,QUINZE),linha(800000092,A,QUINZE)]);
  await T.tratar(e.d.deps,{djenId:'800000091',acao:'sem_prazo',perfil:'advogado',autor:'  Dra. Ana   Modelo ',now:e.agora});await T.tratar(e.d.deps,{djenId:'800000092',acao:'sem_prazo',perfil:'admin',now:e.agora});
  const itens=(await T.lerEstado(e.d.deps.records)).itens,por=id=>T.itemDe(e.row(id),{hoje:HOJE,nomes:new Map(),tratamento:itens[id]}).controle.conferida_por;
  assert.equal(por('800000091'),'Dra. Ana Modelo');assert.equal(itens['800000091'].por,'advogado');assert.equal(por('800000092'),'admin');
});
