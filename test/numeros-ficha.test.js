'use strict';
// Número pela metade, dois processos numa linha, ficha repetida, caso do escritório e a correção com volta.
// Tudo inventado.
const test=require('node:test');
const assert=require('node:assert/strict');
const N=require('../lib/numeros-ficha');
const C=require('../lib/carteira-diario');
const X=require('../lib/correcao-fichas');
const {novoDiario,cnj,mascara}=require('../navegador/diario-inventado');
const now=new Date('2026-12-27T15:00:00Z'),hoje='2026-12-27';

test('cada número da ficha vira uma linha, com o estado à vista',()=>{
  const ok=mascara(cnj(1234567,'2024','8130001')),ler=numero=>N.numerosDaFicha({numero}).map(x=>x.estado);
  assert.deepEqual(ler(ok),['completo']);assert.deepEqual(ler(ok.replace(/\D/g,'')),['completo']);
  assert.deepEqual(ler('1234567-xx.2024.8.13.0001 / 7654321-xx.2024.8.13.0001'),['incompleto','incompleto']);
  assert.deepEqual(ler('AI '+ok+' / AgInt 1.0000.25.000001-8/001 / Ap 1.0000.25.000002-2/001'),['completo','antigo','antigo']);
  assert.deepEqual(N.numerosDaFicha({numero:'AI '+ok+' / Embargos '+ok}).map(x=>x.papel),['Agravo de instrumento','Embargos à execução']);
  assert.deepEqual(ler('A confirmar — vinculado a '+ok),['falta'],'número de outro processo não é o desta ficha');
  assert.deepEqual(ler('Em apuração'),['falta']);assert.deepEqual(ler(null),['falta']);
  assert.deepEqual(ler('Auto 001/2026'),['administrativo']);assert.deepEqual(ler('12345.678901/2025-11'),['administrativo']);
  assert.deepEqual(ler(ok.replace(/-\d\d/,m=>m==='-11'?'-12':'-11')),['invalido']);
});
test('número pela metade só se liga quando há um único que serve; a ficha feita à mão manda sobre a do LEX',()=>{
  const a=cnj(1234567,'2024','8130001'),b=cnj(1234567,'2023','8130001'),mao={id:1,numero:'1234567-xx.2024.8.13.0001'},lex={id:'dj-1',numero:mascara(a),origem_cadastro:'diario'};
  let r=N.donosDosNumeros([lex,mao]);assert.equal(r.donos.get(a).ficha.id,1);assert.equal(r.repetidas.get('dj-1').id,1);
  r=N.donosDosNumeros([{id:1,numero:'1234567-xx.xxxx.8.13.0001'}],[a,b]);assert.equal(r.donos.size,0,'dois servem: não escolhe');
  r=N.donosDosNumeros([{id:2,numero:mascara(a)},mao]);assert.equal(r.donos.get(a).ficha.id,2,'já é de outra ficha feita à mão');
});
test('buscar o caso traz todos os processos juntos; nunca diz "sem publicação" quando falta o número',async()=>{
  const d=novoDiario({total:30,hoje,caso:true}),p=await C.montarPainel(d.deps,{now}),q=p.clientes.filter(x=>x.caso);
  assert.equal(q.length,1);assert.equal(q[0].nome,'Madeireira Modelo');assert.equal(p.totais.casos,1);
  const l=q[0].processos;assert.equal(l.length,6);assert.equal(l.filter(x=>x.ultima).length,2);
  assert.equal(l.find(x=>x.cnj===d.inventado.numeros.B).processo_id,'9002','a publicação entrou na ficha que tinha o número pela metade');
  for(const x of l.filter(x=>x.estado!=='completo'))assert.doesNotMatch(x.titulo,/Sem publicação/,x.titulo);
  assert.match(l.find(x=>x.cnj===d.inventado.numeros.D).titulo,/^Sem publicação desde \d\d\/\d\d/);
  assert.match(q[0].busca,/beto/);assert.deepEqual(q[0].falta,['número de processo']);
  // Criar as fichas não abre outra para o processo que já tem ficha pela metade.
  const r=await C.criarFichas(d.deps,{perfil:'admin',now});assert.equal(r.criados,30);assert.equal(r.existiam,2);
  assert.equal(d.rows.find(x=>x.cnj===d.inventado.numeros.B).processo_id,'9002');
});
test('caso do próprio advogado: acha a parte contrária no cabeçalho e reconhece as iniciais do segredo de justiça',()=>{
  const base={numero_oab:'100001',advogados:[{advogado:{nome:'ANA MODELO DE DIAS',numero_oab:'100001',uf_oab:'MG'}}]};
  let c=C.clienteDe({...base,destinatarios:[{nome:'ANA MODELO DE DIAS',polo:'P'}],texto:'PROCESSO Nº 1 CLASSE: [CÍVEL] MONITÓRIA (40) OFICINA MODELO LTDA CNPJ: 00.000.000/0001-00 ANA MODELO DE DIAS CPF: 000.000.000-00 Vistos.'});
  assert.deepEqual([c.proprio,c.contraria],[true,'Oficina Modelo LTDA']);
  c=C.clienteDe({...base,destinatarios:[{nome:'A.M.D.',polo:'P'},{nome:'B.X.C.',polo:'A'}]});assert.deepEqual([c.proprio,c.conferir],[true,true]);
  c=C.clienteDe({...base,destinatarios:[{nome:'1. CARLOS EXEMPLO (EMBARGANTE)',polo:'A'},{nome:'2. ANA MODELO DE DIAS (EMBARGADO)',polo:'P'}]});assert.deepEqual([c.proprio,c.nome,c.contraria],[true,'Ana Modelo de Dias','Carlos Exemplo']);
});
test('correção: completa, junta a repetida, abre a que faltava, guarda cópia e volta como estava',async()=>{
  const d=novoDiario({total:10,hoje,caso:true}),{A,B,C:c3}=d.inventado.numeros;
  // Do jeito antigo, o LEX tinha feito uma ficha repetida para o processo B.
  await d.deps.processStore.mutate(ps=>{const f={id:'dj-b',numero:mascara(B),nome:'Ana Modelo',origem_cadastro:'diario',andamentos:[{data:'2026-12-02',txt:'[DJEN] Intimação',origem:'djen',djen_id:'910002',cnj:B}]};f.ficha_sha=C.marca(f);ps.push(f);ps.find(p=>p.id===9002).descricao='Execu\ufffd\ufffdão de cheque'});
  for(const r of d.rows)if(r.cnj===B)Object.assign(r,{status:'casada',processo_id:'dj-b'});
  await d.deps.records.change('lex_andamento_estado',()=>({conhecidos:['9002','9001']}));
  const antes=JSON.stringify((await d.deps.processStore.read()).processes),velho=(await d.deps.processStore.read()).processes.find(p=>p.id===9002).numero;
  const ops=[{op:'alterar',id:9002,se:{numero:velho},campos:{numero:mascara(B),nome:'Madeireira Modelo — Monitória'}},{op:'texto',id:9002,trocas:[['Execu\ufffd\ufffdão','Execução']]},{op:'juntar',de:'dj-b',para:9002},{op:'criar',ficha:{id:9005,nome:'Madeireira Modelo — Execução',grupo:'Madeireira Modelo',numero:mascara(c3),numeros_a_confirmar:[c3]}}];
  await assert.rejects(X.corrigir(d.deps,[{op:'alterar',id:9002,se:{numero:'outro'},campos:{numero:mascara(B)}}]),/mudou depois da conferência/);
  await assert.rejects(X.corrigir(d.deps,[{op:'criar',ficha:{id:1,nome:'x',numero:mascara(A)}}]),/já tem ficha/);
  assert.equal(JSON.stringify((await d.deps.processStore.read()).processes),antes,'recusa não grava nada');
  await d.deps.records.change(C.PEDIDO,()=>({status:'pedido',acao:'corrigir',ops}));
  const r=await C.cumprirPedido(d.deps,{now});assert.equal(r.status,'feito',r.erro);assert.deepEqual([r.resultado.alteradas,r.resultado.juntadas,r.resultado.abertas],[1,1,1]);
  const ps=(await d.deps.processStore.read()).processes,f=ps.find(p=>p.id===9002);
  assert.equal(f.descricao,'Execução de cheque');assert.equal(f.andamentos.length,1);assert.ok(!ps.some(p=>p.id==='dj-b'));assert.equal(d.rows.find(x=>x.cnj===B).processo_id,'9002');
  assert.deepEqual(d.reg.get('lex_andamento_estado').conhecidos,['9001']);
  const nova=(await C.montarPainel(d.deps,{now})).clientes.find(q=>q.caso).processos.find(x=>x.cnj===c3);assert.equal(nova.confirmar,true);assert.match(nova.titulo,/a confirmar/);
  await X.desfazerCorrecao(d.deps,{now});
  const volta=(await d.deps.processStore.read()).processes,porId=l=>Object.fromEntries(l.map(p=>[p.id,p]));assert.deepEqual(porId(volta),porId(JSON.parse(antes)));assert.equal(d.rows.find(x=>x.cnj===B).processo_id,'dj-b');
});
test('fichas marcadas como urgentes de uma vez pela tela antiga: o servidor segura, e a correção devolve o status',async()=>{
  const F=require('../lib/ficha-diario'),d=novoDiario({total:30,hoje});await C.criarFichas(d.deps,{perfil:'admin',now});
  const ps=(await d.deps.processStore.read()).processes,novas=structuredClone(ps);for(const p of novas)p.status='URGENTE';
  assert.equal(F.semUrgenciaEmMassa(ps,novas),30);assert.ok(novas.every(p=>p.status==='ATIVO'));
  novas[3].status='URGENTE';assert.equal(F.semUrgenciaEmMassa(ps,novas),0,'uma por vez é decisão de alguém');assert.equal(novas[3].status,'URGENTE');
  for(const p of ps)p.status='URGENTE';ps[0].anotacoes='falei com o cliente';
  const r=X.aplicar(ps,[{op:'status_do_diario'}]);assert.equal(r.de_volta,29);assert.equal(ps[0].status,'URGENTE','ficha com trabalho de alguém fica como está');assert.ok(ps.slice(1).every(p=>C.marca(p)===p.ficha_sha));
});
test('abrir o app não marca ficha do Diário como urgente por dias sem publicação',()=>{
  const vm=require('node:vm'),h=require('node:fs').readFileSync(require('node:path').join(__dirname,'..','index.html'),'utf8'),i=h.indexOf('function cicloAtualizacaoInteligente(){'),j=h.indexOf('\n}\n',i)+2;
  const ps=[{id:1,nome:'Do Diário',status:'ATIVO',origem_cadastro:'diario',andamentos:[{data:'2025-08-01'}]},{id:2,nome:'Feita à mão',status:'ATIVO',andamentos:[{data:'2025-08-01'}]}];let salvou=0;
  const ctx={usuarioAtivo:'admin',getProcs:()=>ps,saveProcs:()=>salvou++,diasRestantes:()=>null,_lexUltimoAndamento:p=>p.andamentos[0],_lexDataBR:a=>a.data.split('-').reverse().join('/'),atualizarUrgentes(){},toast(){},window:{},setTimeout(){},document:{getElementById:()=>null}};
  vm.runInNewContext(h.slice(i,j)+';cicloAtualizacaoInteligente()',ctx);assert.equal(ps[0].status,'ATIVO');assert.equal(ps[1].status,'URGENTE');assert.equal(salvou,1);
});
