'use strict';
// Nome ou número sozinho é o pedido. Carteira do tamanho da real (450 fichas), com nomes inventados.
const test=require('node:test'),assert=require('node:assert/strict');
const B=require('../lib/busca-conversa');
const {escritorio}=require('./apoio/telegram-de-mentira');
const N=['Ana','Bento','Carla','Davi','Elisa','Fábio','Geralda','Heitor','Ivone','Jairo','Karina','Lázaro','Marta','Nilton','Odete','Paulo','Quitéria','Rubens','Sueli','Tadeu','Ursula','Valdir','Wilma','Zélia','Luzinete','João','Maria','José'];
const S=['Abreu','Barcelos','Coutinho','Dourado','Esteves','Figueira','Guedes','Holanda','Inácio','Jardim','Lacerda','Macedo','Nóbrega','Ourives','Peixoto','Queiroga','Rezende','Sampaio','Teles','Uchoa','Varela','Xavier','Zanetti','Souza','Lima'];
const cnj=i=>{const s=String(1000000+i).padStart(7,'0'),b=s+'2025'+'8130704',dv=98-Number(BigInt(b+'00')%97n);return s+'-'+String(dv).padStart(2,'0')+'.2025.8.13.0704'};
const carteira=[];for(let i=0;i<444;i++){const nome=N[i%N.length]+' '+S[(i*7)%S.length]+' '+S[(i*11+3)%S.length];carteira.push({id:'dj-'+i,nome,partes:nome+' x Instituto Nacional do Seguro Social',numero:cnj(i),tribunal:'TRF6',status:'ATIVO',setor:'judicial',office_stage:'processos',andamentos:[]})}
const mad=[{id:'v1',nome:'Tabuão — Obrigação de Fazer',partes:'Aurino vs. Tabuão das Toras / Ênio',numero:'5009999-37.2024.8.13.0704',tribunal:'2ª Vara Cível'},{id:'v2',nome:'Tabuão — Monitória + Execu\uFFFD\uFFFDão',partes:'Tabuão vs. Aurino',numero:'5006900-xx.2024.8.13.0704'},{id:'v3',nome:'Tabuão — Recursos',partes:'Aurino vs. Tabuão / Ênio',numero:cnj(5001)},{id:'v4',nome:'Aurino Teste',partes:'Tabuao da Tora LTDA x Aurino Teste',numero:cnj(5002)}].map(p=>({status:'ATIVO',setor:'judicial',office_stage:'processos',andamentos:[],...p}));
const tudo=[...carteira,...mad],acha=t=>{const q=B.entender(t);return q&&B.procurar(q,tudo)};
test('nome sozinho traz todos os processos dele, com plural, sem acento e com a ficha escrita pela metade',()=>{
  for(const t of ['Tabuão da tora','tabuao da tora','TABUÃO DAS TORAS','me fala sobre o Tabuão da Tora','me dá o andamento do tabuão','localiza pra mim o processo do Tabuão','Tabuão'])assert.deepEqual(acha(t).casos.map(p=>p.id).sort(),['v1','v2','v3','v4'],t);
});
test('continua achando todos quando a outra parte do caso aparece em dezenas de fichas',()=>{
  const cheia=[...tudo,...Array.from({length:60},(_,i)=>({id:'a'+i,nome:'Caso '+i,partes:'Outro Qualquer vs. Aurino / Ênio',status:'ATIVO'}))];
  assert.deepEqual(B.procurar(B.entender('Tabuão da tora'),cheia).casos.map(p=>p.id).sort(),['v1','v2','v3','v4']);
});
test('cada um dos 444 clientes é achado pelo nome completo e pelo número, sem trazer estranho',()=>{
  for(const p of carteira){const r=acha(p.nome).casos;assert.ok(r.includes(p),p.nome);assert.ok(r.every(x=>x.nome===p.nome||B.limpo(x.nome).split(' ').sort().join()===p.nome.split(' ').sort().join()),p.nome);assert.deepEqual(acha(p.numero).casos,[p]);assert.deepEqual(acha('como está o processo '+p.numero.replace(/\D/g,'')).casos,[p])}
});
test('grafia parecida nunca é escolhida sozinha: vira "você quis dizer"',()=>{
  for(const t of ['Lusinete','como está o processo Lusinete','luzinette']){const r=acha(t);assert.equal(r.casos.length,0,t);assert.ok(r.parecidos.length&&r.parecidos.every(p=>/Luzinete/.test(p.nome)),t)}
  const r=acha('Quiteria Uchôa');assert.ok(r.casos.length+r.parecidos.length>0);
  const nada=acha('Epaminondas Kruger');assert.equal(nada.casos.length+nada.parecidos.length,0);
});
test('conversa comum e as outras ordens não são tomadas por busca',async()=>{
  const e=escritorio({credito:false,processos:tudo});
  for(const t of ['oi','bom dia','obrigado','prazos da semana','me fala os prazos','tem intimação nova?','resumo do dia','veja o que precisa de mim','o que tem pra hoje','quero falar com você','me ajuda','como você funciona','por que não funciona','arruma isso','quais tarefas estão paradas','quero ver os prazos de hoje','manda mensagem para o cliente','sim','ok','qual a taxa de juros','muito bem','kkk','entendi','cadê você','que horas são','vamos lá','feliz natal','tudo certo por aí?'])
    assert.equal(await e.escreve(t),false,t);
  assert.equal(e.chamadasIA,0);
});
test('na conversa: lista curta com número, um toque abre, e o que fazer vem do Diário',async()=>{
  const e=escritorio({credito:false,processos:tudo,resumoProcesso:async n=>({cnj:n,texto:'RESUMO DO PROCESSO\n'+'linha\n'.repeat(900),publicacoes:[{data:'2026-12-02',titulo:'Intimação para falar do laudo'}],secoes:[{id:'o_que_fazer',linhas:[{texto:'Manifestar sobre o laudo. Até 22/01/2027 (15 dias).'}]}]})});
  assert.equal(await e.escreve('Tabuão da tora'),true);let m=e.ultima();
  assert.match(m.texto,/^Achei 4 processos/);assert.match(m.texto,/5009999-37\.2024/);assert.match(m.texto,/Execução/);assert.match(m.texto,/número incompleto/);assert.doesNotMatch(m.texto,/\uFFFD|xx/);assert.ok(m.texto.length<700);
  await e.escreve('1');m=e.ultima();assert.match(m.texto,/^Esta foi a última publicação de Tabuão[^\n]*\n\n02\/12\/2026, intimação para falar do laudo/);assert.match(m.texto,/O que fazer: Manifestar sobre o laudo/);assert.match(m.texto,/Onde está: 2ª Vara Cível/);
  const antes=e.mensagens.length;await e.toca('Resumo do processo');assert.ok(e.mensagens.length-antes>=2);assert.ok(e.mensagens.every(x=>x.texto.length<=4000));
  await e.escreve('como está o processo Lusinete');assert.match(e.ultima().texto,/com essa grafia\. Você quis dizer/);await e.escreve('nao');
  await e.escreve('Epaminondas Kruger');assert.match(e.ultima().texto,/^Não achei "Epaminondas Kruger" entre os 448 processos[\s\S]*número do processo que eu crio a ficha/);
  await e.escreve('faz a contestação do Lusinete');assert.match(e.ultima().texto,/Você quis dizer/);
});
test('número que não está na carteira oferece criar a ficha; com o "sim", cria',async()=>{
  const pedidos=[],e=escritorio({credito:false,processos:tudo,executar:async(c,t)=>{pedidos.push(t);return{message:'Ficha criada.'}}});
  await e.escreve(cnj(9000));assert.match(e.ultima().texto,/não está na carteira\. Crio a ficha dele\?/);assert.equal(pedidos.length,0);await e.escreve('sim');assert.deepEqual(pedidos,['cadastre o processo '+cnj(9000)]);assert.match(e.ultima().texto,/Ficha criada/);
  await e.escreve('1000003-11.2025.8.13.0704');assert.match(e.ultima().texto,/dígito errado/);
});
test('com a IA ligada, o processo achado sai no mesmo padrão; o que não é busca segue para ela',async()=>{
  const e=escritorio({credito:true,processos:tudo});const m=(t)=>e.escreve(t,{iaDirige:true});
  assert.equal(await m('Tabuão'),true);assert.equal(e.chamadasIA,0);assert.equal(await m('como está o processo do Tabuão?'),true,'mesmo padrão de resposta');assert.equal(e.chamadasIA,0);assert.equal(await m('como está o processo do Epaminondas Kruger?'),false);assert.equal(await m('Epaminondas Kruger'),false);
});
test('chat do aplicativo: mesma busca, em texto',async()=>{
  assert.match(await B.responderTexto('Tabuão da tora',tudo),/Achei 4 processos/);assert.match(await B.responderTexto('Lusinete',tudo),/Você quis dizer/);assert.equal(await B.responderTexto('bom dia',tudo),null);for(const t of ['Fala comigo','fale conosco'])assert.equal(await B.responderTexto(t,tudo),null,t);
});
