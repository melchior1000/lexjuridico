'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Mni=require('../lib/pje-mni');
const Monitor=require('../lib/pje-monitor');
const {executeNaturalOfficeCommand}=require('../lib/office-routes');

const CNJ='5001234-56.2026.8.13.0704',CNJ_D='50012345620268130704';
const ENV={PJE_MNI_CPF:'123.456.789-09',PJE_MNI_SENHA:'s&nh<a>"x',PJE_MNI_TRIBUNAIS:'TJMG=https://pje.tjmg.jus.br/pje/intercomunicacao;TRF1=https://pje1g.trf1.jus.br/pje/intercomunicacao'};

// Resposta no formato do MNI 2.2.2 (prefixos variam entre tribunais).
function avisosXml(avisos,{sucesso=true,mensagem='Consulta realizada'}={}){
  return '<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>'
    +'<ns4:consultarAvisosPendentesResposta xmlns:ns2="http://www.cnj.jus.br/intercomunicacao-2.2.2" xmlns:ns4="http://www.cnj.jus.br/tipos-servico-intercomunicacao-2.2.2">'
    +'<ns4:sucesso>'+sucesso+'</ns4:sucesso><ns4:mensagem>'+mensagem+'</ns4:mensagem>'
    +avisos.map(a=>'<ns4:aviso idAviso="'+a.id+'" tipoComunicacao="'+(a.tipo||'INT')+'" dataDisponibilizacao="'+a.data+'">'
      +'<ns2:destinatario><ns2:pessoa nome="Advogada Teste"/></ns2:destinatario>'
      +'<ns2:processo numero="'+a.cnj+'" classeProcessual="7" codigoLocalidade="0704" nivelSigilo="0">'
      +'<ns2:polo polo="AT"><ns2:parte><ns2:pessoa nome="Maria Silva"/></ns2:parte></ns2:polo>'
      +'<ns2:orgaoJulgador codigoOrgao="1" nomeOrgao="1ª Vara Cível de Uberaba" instancia="ORIG"/>'
      +'</ns2:processo></ns4:aviso>').join('')
    +'</ns4:consultarAvisosPendentesResposta></soap:Body></soap:Envelope>';
}
function teorXml(texto){
  return '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><ns4:consultarTeorComunicacaoResposta xmlns:ns4="x" xmlns:ns2="y">'
    +'<ns4:sucesso>true</ns4:sucesso><ns4:mensagem>ok</ns4:mensagem>'
    +'<ns4:comunicacao id="77" tipoComunicacao="INT"><ns2:teor>'+texto+'</ns2:teor><ns2:documento idDocumento="9" tipoDocumento="58" descricao="Despacho" mimetype="application/pdf"/></ns4:comunicacao>'
    +'</ns4:consultarTeorComunicacaoResposta></soap:Body></soap:Envelope>';
}
function fakeTransport(responses){
  const calls=[];
  const send=async(endpoint,xml)=>{
    const op=(xml.match(/<ser:(\w+)>/)||[])[1];calls.push({endpoint,op,xml});
    const r=typeof responses==='function'?responses(endpoint,op,xml):responses[op];
    if(r instanceof Error)throw r;
    return{status:200,body:r};
  };
  send.calls=calls;return send;
}
function memoryRecords(){
  const rows=new Map();
  return{rows,async read(k){return rows.has(k)?{value:structuredClone(rows.get(k))}:null},async change(k,fn){const v=fn(rows.has(k)?structuredClone(rows.get(k)):null);rows.set(k,structuredClone(v));return v},async list(){return[]}};
}
function processStore(rows){
  let data=structuredClone(rows);
  return{async read(){return{processes:structuredClone(data)}},async mutate(fn,actor){const draft=structuredClone(data);const value=fn(draft);data=draft;return{value}},snapshot:()=>data};
}
// Abrir o teor e ler o processo vêm desligados de fábrica; estes testes ligam as duas de propósito.
const LIGADAS={...ENV,PJE_MNI_ABRIR_TEOR:'1',PJE_MNI_LER_PROCESSO:'1'};

test('configuração exige HTTPS .jus.br e não aceita tribunal repetido',()=>{
  assert.deepEqual(Mni.parseTribunais(ENV.PJE_MNI_TRIBUNAIS).map(t=>t.sigla),['TJMG','TRF1']);
  assert.throws(()=>Mni.parseTribunais('TJMG=http://pje.tjmg.jus.br/x'),/HTTPS/);
  assert.throws(()=>Mni.parseTribunais('TJMG=https://coletor.exemplo.com/x'),/jus\.br/);
  assert.throws(()=>Mni.parseTribunais('TJMG=https://a.jus.br/x;TJMG=https://b.jus.br/y'),/repetido/);
  const cfg=Mni.mniConfig(ENV);
  assert.equal(cfg.configurado,true);
  assert.equal(cfg.credenciais.cpf,'12345678909');
  assert.deepEqual(Mni.mniConfig({}).faltando,['PJE_MNI_CPF','PJE_MNI_SENHA','PJE_MNI_TRIBUNAIS']);
});

test('envelope escapa a senha e consulta de processo nunca pede documentos',async()=>{
  const xml=Mni.envelope('consultarAvisosPendentes',[['idConsultante','1'],['senhaConsultante','s&nh<a>"x']]);
  assert.match(xml,/<tip:senhaConsultante>s&amp;nh&lt;a&gt;&quot;x<\/tip:senhaConsultante>/);
  assert.match(xml,/xmlns:ser="http:\/\/www\.cnj\.jus\.br\/servico-intercomunicacao-2\.2\.2\/"/);
  const send=fakeTransport({consultarProcesso:'<Envelope><Body><consultarProcessoResposta><sucesso>true</sucesso><processo><dadosBasicos numero="'+CNJ_D+'"/><movimento dataHora="20260920101500" identificadorMovimento="1"><movimentoLocal descricao="Juntada de petição"/></movimento></processo></consultarProcessoResposta></Body></Envelope>'});
  await assert.rejects(Mni.createMniClient(Mni.mniConfig(ENV),{transport:send}).consultarProcesso('TJMG',CNJ),e=>e.code==='processo_fora');
  assert.equal(send.calls.length,0,'desligada, nem chama o tribunal');
  const client=Mni.createMniClient(Mni.mniConfig(LIGADAS),{transport:send});
  const out=await client.consultarProcesso('TJMG',CNJ);
  assert.match(send.calls[0].xml,/<tip:incluirDocumentos>false<\/tip:incluirDocumentos>/);
  assert.equal(out.movimentos[0].descricao,'Juntada de petição');
  assert.equal(out.movimentos[0].data,'2026-09-20T13:15:00.000Z');
});

test('avisos pendentes são lidos em qualquer prefixo de namespace',()=>{
  const out=Mni.parseAvisos(avisosXml([{id:'1001',tipo:'CIT',data:'20260920101500',cnj:CNJ_D}]));
  assert.equal(out.avisos.length,1);
  const a=out.avisos[0];
  assert.equal(a.id_aviso,'1001');assert.equal(a.tipo_descricao,'Citação');assert.equal(a.cnj,CNJ_D);
  assert.equal(a.orgao,'1ª Vara Cível de Uberaba');assert.equal(a.disponibilizado_em,'2026-09-20T13:15:00.000Z');
  assert.deepEqual(a.polos,[{polo:'AT',partes:['Maria Silva']}]);
});

test('falhas do tribunal falham fechado e não vazam a senha',async()=>{
  assert.throws(()=>Mni.parseAvisos(avisosXml([],{sucesso:false,mensagem:'Usuário ou senha inválidos'})),e=>e.code==='autenticacao');
  const fault='<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><s:Fault><faultcode>s:Server</faultcode><faultstring>Erro interno</faultstring></s:Fault></s:Body></s:Envelope>';
  assert.throws(()=>Mni.parseAvisos(fault),e=>e.code==='falha_soap');
  assert.throws(()=>Mni.parseAvisos('<html>manutenção</html>'),e=>e.code==='resposta_invalida');
  assert.throws(()=>Mni.parseAvisos(avisosXml([{id:'',data:'20260920101500',cnj:CNJ_D}])),/sem identificador/);
  const client=Mni.createMniClient(Mni.mniConfig(ENV),{transport:fakeTransport({consultarAvisosPendentes:new Mni.MniError('rede','Sem conexão com o tribunal (ECONNRESET).')})});
  await assert.rejects(client.consultarAvisosPendentes('TJMG'),e=>!String(e.message).includes(ENV.PJE_MNI_SENHA));
  await assert.rejects(Mni.createMniClient(Mni.mniConfig({}),{transport:fakeTransport({})}).consultarAvisosPendentes('TJMG'),e=>e.code==='nao_configurado');
});

test('abrir teor (dá ciência) exige autorização do advogado para aquele aviso',async()=>{
  const send=fakeTransport({consultarTeorComunicacao:teorXml('Intime-se.')});
  const now=new Date().toISOString();
  await assert.rejects(Mni.createMniClient(Mni.mniConfig(ENV),{transport:send}).consultarTeorComunicacao('TJMG',{cnj:CNJ,idAviso:'1'},{confirmado:true,sigla:'TJMG',id_aviso:'1',perfil:'advogado',em:now}),e=>e.code==='teor_fora');
  const client=Mni.createMniClient(Mni.mniConfig(LIGADAS),{transport:send});
  await assert.rejects(client.consultarTeorComunicacao('TJMG',{cnj:CNJ,idAviso:'1'}),e=>e.code==='sem_autorizacao');
  await assert.rejects(client.consultarTeorComunicacao('TJMG',{cnj:CNJ,idAviso:'1'},{confirmado:true,sigla:'TJMG',id_aviso:'2',perfil:'advogado',em:now}),e=>e.code==='sem_autorizacao');
  await assert.rejects(client.consultarTeorComunicacao('TJMG',{cnj:CNJ,idAviso:'1'},{confirmado:true,sigla:'TJMG',id_aviso:'1',perfil:'secretaria',em:now}),e=>e.code==='sem_autorizacao');
  await assert.rejects(client.consultarTeorComunicacao('TJMG',{cnj:CNJ,idAviso:'1'},{confirmado:true,sigla:'TJMG',id_aviso:'1',perfil:'advogado',em:new Date(Date.now()-11*60000).toISOString()}),e=>e.code==='sem_autorizacao');
  assert.equal(send.calls.length,0,'nenhuma chamada ao tribunal sem autorização válida');
  const out=await client.consultarTeorComunicacao('TJMG',{cnj:CNJ,idAviso:'1'},{confirmado:true,sigla:'TJMG',id_aviso:'1',perfil:'advogado',em:now});
  assert.equal(out.comunicacoes[0].teor,'Intime-se.');
  assert.match(send.calls[0].xml,/<tip:identificadorAviso>1<\/tip:identificadorAviso>/);
});

test('ciência tácita: 23:59:59 de Brasília do 10º dia corrido após o envio',()=>{
  assert.deepEqual(Monitor.tacitCiencia('2026-09-20T13:15:00.000Z'),{data:'2026-09-30',em:'2026-10-01T02:59:59.000Z'});
  // Envio às 22h de Brasília ainda conta como dia 20.
  assert.equal(Monitor.tacitCiencia('2026-09-21T01:00:00.000Z').data,'2026-09-30');
  assert.equal(Monitor.tacitCiencia(null),null);
});

test('vigia grava, casa CNJ, marca órfão e NUNCA abre teor',async()=>{
  const records=memoryRecords();
  const store=processStore([{id:'p1',nome:'Maria Silva x Banco',numero:CNJ}]);
  let round=1;
  const send=fakeTransport((endpoint,op)=>{
    assert.notEqual(op,'consultarTeorComunicacao','a vigia não pode dar ciência');
    if(endpoint.includes('trf1'))return round===1?avisosXml([]):new Mni.MniError('timeout','O tribunal não respondeu a tempo.');
    return round===1
      ?avisosXml([{id:'1',data:'20260920101500',cnj:CNJ_D},{id:'2',tipo:'CIT',data:'20260922090000',cnj:'00000000000000000000'}])
      :avisosXml([{id:'2',tipo:'CIT',data:'20260922090000',cnj:'00000000000000000000'}]);
  });
  const client=Mni.createMniClient(Mni.mniConfig(ENV),{transport:send});
  const now=new Date('2026-09-24T13:00:00Z');
  const first=await Monitor.syncPjeAvisos({client,records,processStore:store,now});
  assert.equal(first.ok,true);assert.equal(first.novos.length,2);
  const st=records.rows.get('lex_pje_avisos_TJMG');
  assert.equal(st.avisos['1'].processo_id,'p1');assert.equal(st.avisos['1'].ciencia_tacita_data,'2026-09-30');
  assert.equal(st.avisos['2'].vinculo,'sem_processo');
  round=2;
  const second=await Monitor.syncPjeAvisos({client,records,processStore:store,now:new Date('2026-09-24T15:00:00Z')});
  assert.equal(second.ok,false);assert.equal(second.novos.length,0);
  const after=records.rows.get('lex_pje_avisos_TJMG');
  assert.equal(after.avisos['1'].status,'nao_listado','aviso que sumiu não é tratado como resolvido');
  assert.equal(after.avisos['2'].status,'pendente');
  assert.equal(records.rows.get('lex_pje_avisos_TRF1').ultimo_erro.codigo,'timeout');
  assert.ok(send.calls.every(c=>c.op==='consultarAvisosPendentes'));
});

function pjeDeps(records,store,send,{configured=true,env=ENV}={}){
  const monitor=Monitor.createPjeMonitor({records,processStore:store,env:configured?env:{},transport:send,now:()=>new Date('2026-09-24T13:00:00Z')});
  return{processStore:store,records,engine:{async list(){return[]},async submit(){throw new Error('não')}},receptionStore:{async list(){return[]}},pje:monitor,log:()=>{}};
}
const say=(deps,text,profile='advogado')=>executeNaturalOfficeCommand(deps,{text,profile,now:new Date('2026-09-24T13:00:00Z')});

test('pelo WhatsApp: listar, pedir abertura (confirmação) e confirmar ciência',async()=>{
  const records=memoryRecords();
  const store=processStore([{id:'p1',nome:'Maria Silva x Banco',numero:CNJ,andamentos:[]}]);
  fakeTransport(()=>null);
  const responses={consultarAvisosPendentes:avisosXml([{id:'1',data:'20260920101500',cnj:CNJ_D}]),consultarTeorComunicacao:teorXml('Fica a parte intimada para contestar.')};
  const transport=fakeTransport(responses);
  const deps=pjeDeps(records,store,transport,{env:LIGADAS});
  await Monitor.syncPjeAvisos({client:deps.pje.client,records,processStore:store,now:new Date('2026-09-24T13:00:00Z')});
  const fabrica=pjeDeps(records,store,transport);
  for(const t of ['abrir intimação TJMG #1','CONFIRMO CIENCIA TJMG 1'])assert.match((await say(fabrica,t)).message,/não abre o texto da intimação no tribunal, porque isso dá ciência/);
  assert.doesNotMatch((await say(fabrica,'intimações do PJe')).message,/abrir intimação TRIBUNAL/);
  assert.ok(!transport.calls.some(c=>c.op==='consultarTeorComunicacao'),'de fábrica, nada abre');

  const list=await say(deps,'intimações do PJe');
  assert.match(list.message,/2 expediente\(s\) pendente\(s\) no PJe/,'mesmo número de aviso em dois tribunais');
  assert.match(list.message,/\[TJMG #1\] Intimação — Maria Silva x Banco/);
  assert.match(list.message,/ciência tácita em 30\/09\/2026 \(6 dias\)/);

  const ask=await say(deps,'abrir intimação TJMG #1');
  assert.equal(ask.needs_input,true);
  assert.match(ask.message,/REGISTRA A CIÊNCIA/);
  assert.match(ask.message,/CONFIRMO CIENCIA TJMG 1/);
  const ambiguous=await say(deps,'CONFIRMO CIENCIA 1');
  assert.match(ambiguous.message,/mais de um tribunal/);
  assert.ok(!transport.calls.some(c=>c.op==='consultarTeorComunicacao'),'pedir abertura não abre');

  const denied=await say(deps,'CONFIRMO CIENCIA TJMG 1','secretaria');
  assert.match(denied.message,/permissão/);
  assert.ok(!transport.calls.some(c=>c.op==='consultarTeorComunicacao'));

  const done=await say(deps,'Confirmo ciência TJMG 1');
  assert.match(done.message,/Ciência registrada no PJe \(TJMG #1\)/);
  assert.match(done.message,/Fica a parte intimada para contestar/);
  assert.match(done.message,/Andamento registrado no processo/);
  assert.equal(records.rows.get('lex_pje_avisos_TJMG').avisos['1'].status,'ciencia_dada');
  assert.match(store.snapshot()[0].andamentos[0].txt,/^\[PJe\] Ciência de intimação registrada via LEX/);

  const again=await say(deps,'CONFIRMO CIENCIA TJMG 1');
  assert.match(again.message,/não está mais pendente/);
  assert.equal(transport.calls.filter(c=>c.op==='consultarTeorComunicacao').length,1,'ciência não é repetida');
});

test('"tem intimação nova?" junta DJEN e PJe; sem configuração, avisa com clareza',async()=>{
  const records=memoryRecords(),store=processStore([]);
  const transport=fakeTransport({consultarAvisosPendentes:avisosXml([{id:'5',tipo:'CIT',data:'20260923090000',cnj:CNJ_D}])});
  const deps=pjeDeps(records,store,transport);
  await Monitor.syncPjeAvisos({client:deps.pje.client,records,processStore:store,now:new Date('2026-09-24T13:00:00Z')});
  const sbReq=async()=>({ok:true,status:200,body:[]});
  const out=await executeNaturalOfficeCommand({...deps,sbReq},{text:'tem intimação nova?',profile:'secretaria',now:new Date('2026-09-24T13:00:00Z')});
  assert.match(out.message,/— PJe —/);
  assert.match(out.message,/processo não cadastrado no LEX/);
  const off=pjeDeps(memoryRecords(),store,transport,{configured:false});
  const msg=await say(off,'intimações do PJe');
  assert.match(msg.message,/ainda não está ligado ao PJe nem ao eproc/);
});

test('vigia avisa expedientes novos uma vez e respeita o horário',async()=>{
  const records=memoryRecords(),store=processStore([]),sent=[];
  const transport=fakeTransport({consultarAvisosPendentes:avisosXml([{id:'8',data:'20260923090000',cnj:CNJ_D}])});
  const mk=iso=>Monitor.createPjeMonitor({records,processStore:store,env:{...ENV,PJE_MNI_TRIBUNAIS:'TJMG=https://pje.tjmg.jus.br/pje/intercomunicacao'},transport,notify:async t=>sent.push(t),now:()=>new Date(iso)});
  assert.equal((await mk('2026-09-24T04:00:00Z').tick()).skipped,'fora_horario');
  await mk('2026-09-24T13:00:00Z').tick();
  await mk('2026-09-24T15:00:00Z').tick();
  assert.equal(sent.length,1);
  assert.match(sent[0],/1 novo\(s\) expediente\(s\)/);
  assert.match(sent[0],/Nada foi aberto/);
});

test('teste do PJe explica em português por que não conectou',async()=>{
  const M=require('../lib/pje-mni');
  const off=await M.diagnoseMni(null,{configurado:false,faltando:['PJE_MNI_SENHA']});
  assert.match(M.diagnoseMessage(off),/ainda não está ligado ao PJe nem ao eproc/);
  assert.doesNotMatch(M.diagnoseMessage(off),/PJE_MNI/,'nome de variável não aparece para quem usa');
  const client={tribunais:()=>['TJMG','TRF6'],async consultarAvisosPendentes(s){if(s==='TJMG')return{avisos:[{},{}]};throw new M.MniError('autenticacao','Tribunal recusou a consulta: usuário inválido')}};
  const d=await M.diagnoseMni(client,{configurado:true});
  assert.equal(d.ok,false);
  const msg=M.diagnoseMessage(d);
  assert.match(msg,/TJMG: conectado \(2 expediente/);
  assert.match(msg,/TRF6: não conectou — o tribunal recusou o CPF\/senha/);
});

test('TRF6 é eproc: sai da consulta do PJe e o LEX explica, sem mandar configurar como PJe',()=>{
  const M=require('../lib/pje-mni');
  const env={PJE_MNI_TRIBUNAIS:'TJMG=https://pje.tjmg.jus.br/pje/intercomunicacao;TRF6=https://pje1g.trf6.jus.br/pje/intercomunicacao',PJE_MNI_CPF:'12345678901',PJE_MNI_SENHA:'x'};
  const c=M.mniConfig(env);
  assert.deepEqual(c.tribunais.map(t=>t.sigla),['TJMG']);
  assert.deepEqual([...c.eproc],['TRF6']);
  assert.deepEqual(M.mniConfig({...env,PJE_MNI_LEGADO:'TRF6'}).tribunais.map(t=>t.sigla),['TJMG','TRF6'],'PJe legado só se pedido');
  assert.match(M.diagnoseMessage({configurado:true,ok:true,tribunais:[{sigla:'TJMG',ok:true,avisos:0}],eproc:['TRF6']}),/TRF6: sistema eproc, não PJe[\s\S]*credenciamento institucional/);
  const {syncReportMessage}=require('../lib/pje-process-sync');
  const msg=syncReportMessage({atualizados:[],falhas:[],sem_cnj:[],nao_consta:[],sem_tribunal:[{tribunal:'TRF6'},{tribunal:'TJSP'}],novos_andamentos:0,partes_atualizadas:0});
  assert.match(msg,/TRF6 usa eproc e ainda não está ligado[\s\S]*MNI exige credenciamento institucional/);
  assert.match(msg,/Tribunal não conectado: TJSP/);
  assert.doesNotMatch(msg,/Tribunal não conectado: TRF6/);
});

test('TRF6 MNI usa credencial institucional e namespace homologado, nunca login pessoal',async()=>{
  const M=require('../lib/pje-mni');
  const env={PJE_MNI_TRIBUNAIS:'TJMG=https://pje.tjmg.jus.br/pje/intercomunicacao;TRF6=https://pje1g.trf6.jus.br/pje/intercomunicacao',
    PJE_MNI_CPF:'12345678901',PJE_MNI_SENHA:'senhaPje',
    PJE_MNI_EPROC:'TRF6=https://eproc1g.trf6.jus.br/eproc/ws/controlador_ws.php?srv=intercomunicacao2.2',
    PJE_MNI_EPROC_USUARIO:'integracao-trf6',PJE_MNI_EPROC_SENHA:'senhaMni',
    PJE_MNI_EPROC_NS_SERVICO:'urn:trf6:mni:servico:2.2.3',PJE_MNI_EPROC_NS_TIPOS:'urn:trf6:mni:tipos:2.2.3'};
  const c=M.mniConfig(env);
  assert.equal(c.configurado,true);
  assert.deepEqual(c.tribunais.map(t=>t.sigla+':'+t.sistema),['TJMG:pje','TRF6:eproc'],'a URL antiga do PJe do TRF6 é descartada');
  assert.equal(c.tribunais[1].endpoint,'https://eproc1g.trf6.jus.br/eproc/ws/controlador_ws.php?srv=intercomunicacao2.2');
  assert.deepEqual([...c.eproc],[]);
  const sent=[];
  const transport=async(url,body)=>{sent.push({url,body});return{status:200,body:'<Envelope><Body><consultarAvisosPendentesResposta><sucesso>true</sucesso><mensagem>ok</mensagem></consultarAvisosPendentesResposta></Body></Envelope>'}};
  const client=M.createMniClient(c,{transport});
  await client.consultarAvisosPendentes('TRF6');
  assert.equal(sent[0].url,c.tribunais[1].endpoint);
  assert.match(sent[0].body,/integracao-trf6/);assert.match(sent[0].body,/senhaMni/);
  assert.match(sent[0].body,/urn:trf6:mni:servico:2\.2\.3/);
  assert.doesNotMatch(sent[0].body,/senhaPje|12345678901/,'eproc não reutiliza login pessoal/PJe');
  const d=await M.diagnoseMni(client,c);
  assert.match(M.diagnoseMessage(d),/TRF6 \(eproc\): conectado/);
  const sem=M.mniConfig({...env,PJE_MNI_EPROC_USUARIO:'',PJE_MNI_EPROC_SENHA:''});
  assert.equal(sem.configurado,false);
  assert.ok(sem.faltando.includes('PJE_MNI_EPROC_USUARIO'));
  assert.ok(sem.faltando.includes('PJE_MNI_EPROC_SENHA'));
  assert.equal(sem.tribunais.find(t=>t.sigla==='TRF6').credenciais.cpf,'','não há fallback para CPF do PJe');
});

test('diagnóstico do eproc explica que login pessoal não substitui credencial MNI',async()=>{
  const M=require('../lib/pje-mni');
  const client={tribunais:()=>['TRF6'],async consultarAvisosPendentes(){throw new M.MniError('autenticacao','negado')}};
  const d=await M.diagnoseMni(client,{configurado:true,tribunais:[{sigla:'TRF6',sistema:'eproc'}],eproc:[]});
  assert.match(M.diagnoseMessage(d),/credencial MNI[\s\S]*credenciamento institucional[\s\S]*login pessoal do eproc não substitui/);
});

// Res. CNJ 455/2022, art. 11, §3º (red. Res. 569/2024), desde 16/05/2025: para o advogado o
// prazo conta da publicação no DJEN; a intimação pelo sistema é só informativa. A mensagem não
// Desde 4/11/2026 (STJ, Tema 1180), com as duas intimações, conta a do portal: a mensagem diz as duas
// regras e manda seguir a data mais cedo (lib/regra-prazo.js).
test('PJe: mensagens dizem as duas regras, a do DJEN e a do portal, e mandam seguir a data mais cedo',async()=>{
  const records=memoryRecords();
  const store=processStore([{id:'p1',nome:'Maria Silva x Banco',numero:CNJ,andamentos:[]}]);
  const transport=fakeTransport({consultarAvisosPendentes:avisosXml([{id:'1',data:'20260920101500',cnj:CNJ_D}]),consultarTeorComunicacao:teorXml('Fica a parte intimada.')});
  const deps=pjeDeps(records,store,transport,{env:LIGADAS});
  await Monitor.syncPjeAvisos({client:deps.pje.client,records,processStore:store,now:new Date('2026-09-24T13:00:00Z')});
  const list=await say(deps,'intimações do PJe');
  const ask=await say(deps,'abrir intimação TJMG #1');
  const done=await say(deps,'Confirmo ciência TJMG 1');
  for(const m of [list.message,ask.message,done.message]){
    assert.match(m,/conta o prazo da publicação no DJEN \(Res\. CNJ 455\/2022, art\. 11, §3º\)/);
    assert.match(m,/o STJ manda contar pelo portal \(Tema 1180[\s\S]*siga a data mais cedo/);
    assert.doesNotMatch(m,/o prazo começa a correr|O prazo está correndo/);
  }
  const sent=[];
  const vigia=Monitor.createPjeMonitor({records:memoryRecords(),processStore:store,env:ENV,transport:fakeTransport({consultarAvisosPendentes:avisosXml([{id:'9',data:'20260923090000',cnj:CNJ_D}])}),notify:async t=>sent.push(t),now:()=>new Date('2026-09-24T13:00:00Z')});
  await vigia.tick();
  assert.ok(sent.some(t=>/Tema 1180/.test(t)&&/DJEN/.test(t)),'aviso de expediente novo lembra a regra');
  assert.ok(!sent.some(t=>/fim do prazo de 10 dias/.test(t)));
});
