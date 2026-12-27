'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const A=require('../lib/acesso-tribunal'),{executeOfficeQuery}=require('../lib/office-queries');
const CPF='529.982.247-25',SENHA='s&nh<a>-secreta',CNJ='50012345620268070001';
const lista=(ids,ok=true,msg='ok')=>'<Envelope><Body><consultarAvisosPendentesResposta><sucesso>'+ok+'</sucesso><mensagem>'+msg+'</mensagem>'+ids.map(i=>'<aviso idAviso="'+i+'" tipoComunicacao="INT" dataDisponibilizacao="20261226090000"><processo numero="'+CNJ+'"/></aviso>').join('')+'</consultarAvisosPendentesResposta></Body></Envelope>';
function novo({liberar={TJDFT:{endereco:'https://pje.exemplo.jus.br/mni'}},chave=Buffer.alloc(32,9)}={}){
  const mapa=new Map([[A.LIBERADOS,{itens:liberar}]]),avisos=[],registro=[],ped=[];let corpo=lista(['1']);
  const records={async read(k){return mapa.has(k)?{value:structuredClone(mapa.get(k))}:null},async change(k,f){const v=await f(mapa.has(k)?structuredClone(mapa.get(k)):null);if(v!==undefined)mapa.set(k,structuredClone(v));return mapa.get(k)}};
  const a=A.createAcessoTribunal({records,processStore:{read:async()=>({processes:[]})},chave,now:()=>new Date('2026-12-27T13:00:00Z'),notify:async t=>avisos.push(t),log:t=>registro.push(t),
    transport:async(url,xml)=>{ped.push({url,xml});if(corpo instanceof Error)throw corpo;return{status:200,body:corpo}}});
  return{a,mapa,avisos,registro,ped,responde:c=>{corpo=c}};
}
const do_=(s,x)=>s.tribunais.find(t=>t.sigla===x);
const DADOS={sigla:'TJDFT',cpf:CPF,senha:SENHA,autorizo:true,perfil:'advogado'};
const semSegredo=(...xs)=>{for(const x of xs)assert.doesNotMatch(typeof x==='string'?x:JSON.stringify(x),/52998224725|529\.982|secreta/)};

test('nenhum tribunal vem liberado de fábrica, e sem liberação não há como mandar senha',async()=>{
  const t=novo({liberar:{}}),s=await t.a.status();assert.ok(s.tribunais.every(x=>x.situacao==='falta_tribunal'&&x.motivo));
  assert.match(do_(s,'TRF6').motivo,/autorização do tribunal/);await assert.rejects(t.a.ligar(DADOS),/Falta o tribunal confirmar/);assert.equal(t.ped.length,0);
});
test('liga com teste no tribunal, guarda cifrado e nunca devolve CPF ou senha',async()=>{
  const t=novo(),s=await t.a.ligar(DADOS);assert.equal(do_(s,'TJDFT').situacao,'ligado');assert.equal(do_(s,'TJDFT').esperando,1);
  semSegredo(s,[...t.mapa.values()],t.avisos,t.registro);const g=t.mapa.get(A.ACESSO).itens.TJDFT.cofre;
  assert.deepEqual(A.decifrar(Buffer.alloc(32,9),'TJDFT',g),{cpf:'52998224725',senha:SENHA});assert.throws(()=>A.decifrar(Buffer.alloc(32,8),'TJDFT',g),'outra chave não abre');assert.throws(()=>A.decifrar(Buffer.alloc(32,9),'TJGO',g),'não serve em outro tribunal');
});
test('só pede a lista: nunca o texto da intimação nem o processo',async()=>{
  const t=novo();await t.a.ligar(DADOS);t.responde(lista(['1','2']));await t.a.tick();await t.a.voltar({sigla:'TJDFT',perfil:'admin'});
  assert.ok(t.ped.length>=4);assert.ok(t.ped.every(p=>/<ser:consultarAvisosPendentes>/.test(p.xml)&&!/consultarTeorComunicacao|consultarProcesso/.test(p.xml)));
  assert.equal(t.avisos.length,1);assert.match(t.avisos[0],/^TJDFT: 1 intimação nova espera/);assert.match(t.avisos[0],/não abriu o texto/);semSegredo(t.avisos);
});
test('senha recusada não é guardada; depois de duas, espera para não bloquear o advogado',async()=>{
  const t=novo();t.responde(lista([],false,'Usuário 52998224725 com senha '+'secreta inválida'));
  for(let i=0;i<2;i++)await assert.rejects(t.a.ligar(DADOS),e=>{semSegredo(e.message);return e.status===422&&/Nada foi guardado/.test(e.message)});
  await assert.rejects(t.a.ligar(DADOS),e=>e.status===429);assert.equal(t.ped.length,2);assert.equal(t.mapa.has(A.ACESSO),false);
});
test('senha que deixa de valer para a leitura na hora e avisa uma vez',async()=>{
  const t=novo();await t.a.ligar(DADOS);t.responde(lista([],false,'senha 52998224725 inválida'));await t.a.tick();await t.a.tick();
  assert.equal(t.avisos.length,1);assert.match(t.avisos[0],/recusou a senha/);assert.equal(do_(await t.a.status(),'TJDFT').situacao,'parado');semSegredo([...t.mapa.values()],t.avisos,t.registro);
});
test('parar não lê mais; apagar tira CPF e senha do banco',async()=>{
  const t=novo();await t.a.ligar(DADOS);await t.a.parar({sigla:'TJDFT',perfil:'advogado'});const n=t.ped.length;await t.a.tick();assert.equal(t.ped.length,n);
  await t.a.apagar({sigla:'TJDFT',perfil:'advogado'});assert.deepEqual(t.mapa.get(A.ACESSO).itens,{});assert.equal(do_(await t.a.status(),'TJDFT').situacao,'pode_ligar');
});
test('tribunal que deixa de estar liberado para de ser lido, e ainda dá para apagar',async()=>{
  const t=novo();await t.a.ligar(DADOS);t.mapa.set(A.LIBERADOS,{itens:{}});const n=t.ped.length;await t.a.tick();assert.equal(t.ped.length,n);assert.equal(do_(await t.a.status(),'TJDFT').situacao,'parado');await t.a.apagar({sigla:'TJDFT',perfil:'admin'});assert.deepEqual(t.mapa.get(A.ACESSO).itens,{});
});
test('CPF que não fecha, sem autorização, perfil errado, sem cofre e endereço fora de .jus.br: nada sai',async()=>{
  const t=novo();await assert.rejects(t.a.ligar({...DADOS,cpf:'12345678901'}),/CPF/);await assert.rejects(t.a.ligar({...DADOS,autorizo:'sim'}),/autorização/);await assert.rejects(t.a.ligar({...DADOS,perfil:'secretaria'}),e=>e.status===403);await assert.rejects(t.a.status({perfil:'cliente'}),e=>e.status===403);
  await assert.rejects(novo({chave:null}).a.ligar(DADOS),e=>e.status===503);const f=novo({liberar:{TJDFT:{endereco:'https://pje.exemplo.com/mni'}}});await assert.rejects(f.a.ligar(DADOS),e=>e.status===409);assert.equal(t.ped.length+f.ped.length,0);
  assert.equal(A.chaveDoCofre({}),null);assert.notDeepEqual(A.chaveDoCofre({SUPABASE_KEY:'x'.repeat(40)}),A.chaveDoCofre({SUPABASE_KEY:'y'.repeat(40)}));
});
test('nenhuma resposta sobre tribunal desligado mostra nome de variável do servidor',async()=>{
  const {mniConfig,diagnoseMni,diagnoseMessage}=require('../lib/pje-mni'),config=mniConfig({}),textos=[diagnoseMessage(await diagnoseMni(null,config)),require('../lib/pje-monitor').pjeAvisosMessage({avisos:[],estado:[]},{config}),require('../lib/pje-process-sync').syncReportMessage({},{configurado:false,faltando:config.faltando})];
  for(const action of ['pje_avisos','pje_teste','pje_open'])textos.push((await executeOfficeQuery({pje:{config}},{action,id_aviso:'1'},{profile:'admin'})).message);
  for(const x of textos){assert.doesNotMatch(x,/PJE_|_API_KEY|Render/);assert.doesNotMatch(x,/não dá ciência/)}
});
