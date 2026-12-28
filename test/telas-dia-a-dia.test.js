'use strict';
// Pacote de telas do dia a dia (25/12/2026). Cada teste falha no código anterior.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ler=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const CORE=ler('lex2-interface-core.js'),UI=ler('lex2-coordinator-ui.js'),V2=ler('office-ui-v2.js'),BASE=ler('office-ui-base.js'),ANEXO=ler('office-attachment-ui.js'),NAV=ler('lex-nav.js'),CSS=ler('lex-polish.css'),HTML=ler('index.html');

function conversa({api,procs=[],extra={}}){
  const host={innerHTML:'',firstElementChild:null};
  const byId=id=>{if(id==='content')return host;if(!host.innerHTML.includes('id="'+id+'"'))return null;
    return byId.nodes[id]||(byId.nodes[id]={innerHTML:'',textContent:'',hidden:true,isConnected:true,scrollTop:0,scrollHeight:900,focus(){this.focado=true},classList:{toggle(){},add(){},remove(){}}})};
  byId.nodes={};
  const document={readyState:'complete',body:{classList:{add(){}}},getElementById:byId,addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[]};
  const timers=[],ctx={document,lexApi:api||(async()=>({})),getProcs:()=>procs,console,setTimeout:fn=>{timers.push(fn);return timers.length},clearTimeout(){},sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},localStorage:{getItem:()=>null,setItem(){}},location:{hash:''},history:{replaceState(){}},navigator:{},...extra};
  ctx.window=ctx;ctx.globalThis=ctx;vm.createContext(ctx);vm.runInContext(CORE,ctx);vm.runInContext(UI,ctx);
  const flush=async()=>{for(let r=0;r<4;r++){while(timers.length)await timers.shift()();for(let i=0;i<6;i++)await new Promise(x=>setImmediate(x))}};
  return{ctx,host,byId,flush};
}
const cheio=async p=>p==='/api/trabalho'?{tarefas:[{id:'r1',status:'aguardando_revisao'}],prazos:{cunhar:[{djen_id:'d1'}],correndo:[{case_id:'p1',prazo:'2026-09-25',days_to_due:-1},{case_id:'p2',prazo:'2026-09-30',days_to_due:4}]}}
  :p==='/api/escritorio/oab'?{oabs:[],pje:{configurado:false,faltando:['PJE_MNI_CPF']}}:{contatos:[{id:'c1',status:'novo'}]};

test('conversa no centro: só estado, conversa e campo de ordem; o resto fica a um toque',async()=>{
  const b=conversa({api:cheio});await b.flush();b.ctx.lexChat('');
  const h=b.host.innerHTML;
  assert.doesNotMatch(h,/Setores e especialistas|EXPLICAR AO LEX|<h1>/,'cartão grande e mapas saíram da conversa');
  assert.match(h,/lex2-process-picker" id="lex2-process-picker" hidden/,'busca de processo começa fechada');
  const form=h.slice(h.indexOf('<form'),h.indexOf('</form>'));
  assert.match(form,/Escolher processo/);assert.match(form,/lex-chat-input/);
  assert.match(CSS,/\.lex2-lex\{grid-template-rows:auto auto minmax\(0,1fr\) auto\}/,'a conversa fica com toda a altura que sobra');
  b.ctx.lexToggleProcessPicker();assert.equal(b.byId('lex2-process-picker').hidden,false);assert.equal(b.byId('lex-process-search').focado,true);
  b.ctx.lexToggleProcessPicker();assert.equal(b.byId('lex2-process-picker').hidden,true);
});
test('avisos: o que venceu vem primeiro, quatro à vista e o resto recolhido com a contagem',async()=>{
  const b=conversa({api:cheio});await b.flush();b.ctx.lexChat('');await b.flush();
  const h=b.byId('lex2-briefing').innerHTML,fora=h.indexOf('lex2-mais-avisos');
  assert.ok(fora>0,'há mais de quatro avisos');
  assert.equal((h.slice(0,fora).match(/lex2-says /g)||[]).length,4);
  assert.match(h.slice(0,h.indexOf('</div></div>')),/lex2-says late/);
  assert.match(h,/<summary>Mais \d+ avisos?<\/summary>/);
  assert.equal(b.byId('lex-conversation').scrollTop,0,'sem conversa anterior, abre nos avisos e não no fim');
});
test('com processo aberto, IA parada é dita na conversa; IA funcionando não vira aviso',async()=>{
  const com=async estado=>{const b=conversa({procs:[{id:'p1',nome:'Caso Modelo',status:'ATIVO'}],api:async p=>p==='/api/trabalho'?{ia_estado:estado,tarefas:[]}:{}});await b.flush();b.ctx.lexChat('p1');await b.flush();return b.byId('lex2-ia-aviso').innerHTML};
  assert.match(await com('sem_credito'),/A IA está parada: acabou o crédito no provedor/);
  assert.equal(await com('disponivel'),'');
});
test('Mais: todas as telas do roteador, sem repetição; as de administrador só para ele',async()=>{
  const rodar=async admin=>{
    const b=conversa({extra:{podeConfig:()=>admin}});
    const rotas=[...NAV.matchAll(/\{id: '([^']+)',\s+titulo: '([^']+)'[^\n]*/g)].map(m=>({id:m[1],titulo:m[2],admin:/admin: true/.test(m[0])}));
    assert.ok(rotas.length>=15,'leu a tabela de rotas');await b.flush();b.ctx.lexNav={rotas};b.ctx.lexMais();return{h:b.host.innerHTML,rotas};
  };
  const a=await rodar(true);
  for(const r of a.rotas){const n=a.h.split("ir('"+r.id+"')").length-1;assert.equal(n,['painel','lex','publicacoes','conversas','prazos','setores'].includes(r.id)?0:1,r.id)}
  assert.ok(a.h.indexOf('data-setores-grade')>0&&a.h.indexOf('data-setores-grade')<a.h.indexOf('Acompanhar'),'os setores vêm primeiro');assert.match(a.h,/abrirCentroDados\(\)/);
  const s=await rodar(false);
  for(const r of s.rotas.filter(x=>x.admin))assert.ok(!s.h.includes("ir('"+r.id+"')"),r.id+' não aparece para quem não é administrador');
});
test('nenhuma tela promete aviso no WhatsApp sem conferir se ele está ligado',async()=>{
  for(const [n,src] of [['conversa',UI],['v2',V2],['base',BASE]])assert.doesNotMatch(src,/Aviso aqui e no WhatsApp/,n);
  const i=BASE.indexOf('let lexCanaisEstado='),j=BASE.indexOf('window.lexConferirCanais=');
  const ctx={lexApi:async()=>({whatsapp:{conectado:false},telegram:{conectado:true}}),Date};vm.createContext(ctx);
  vm.runInContext(BASE.slice(i,j)+';globalThis.c=lexConferirCanais;globalThis.o=lexAvisoOnde;',ctx);
  assert.equal(ctx.o(),'Aviso aqui','sem conferir, não cita canal');
  await ctx.c();assert.equal(ctx.o(),'Aviso aqui e no Telegram');
  assert.equal(ctx.o({whatsapp:true,telegram:true}),'Aviso aqui, no Telegram e no WhatsApp');
  const b=conversa({api:async p=>p==='/api/trabalho'?{tarefas:[],prazos:{cunhar:[],correndo:[]}}:p==='/api/escritorio/oab'?{oabs:[{oab:'1',uf:'MG'}],pje:{configurado:true,tribunais:['TJMG']}}:{contatos:[]},
    extra:{lexConferirCanais:async()=>({whatsapp:false,telegram:null}),lexAvisoOnde:()=>'Aviso aqui'}});
  await b.flush();b.ctx.lexChat('');await b.flush();
  const box=b.byId('lex2-briefing').innerHTML;assert.match(box,/id="lex2-canais"/);
});
test('prazo do Diário: folha com o texto da intimação ao lado da data; nada de janela solta do navegador',()=>{
  assert.doesNotMatch(V2.slice(V2.indexOf('const DIARIO_ATOS='),V2.indexOf('window.lexDiarioReabrir=')),/prompt\(|confirm\(/);
  const i=V2.indexOf('const DIARIO_ATOS='),j=V2.indexOf('function diarioAbrirFolha(');
  const ctx={esc:s=>String(s??'').replace(/</g,'&lt;'),diarioData:d=>String(d||'').slice(0,10).split('-').reverse().join('/')};vm.createContext(ctx);
  vm.runInContext(V2.match(/function linkDoTribunal.*/)[0]+V2.slice(i,j)+';globalThis.f=diarioFolhaHtml;',ctx);
  assert.match(ctx.f({djen_id:'1',texto:'x',link_oficial:'https://pje.tjmg.jus.br/doc?a=1&b=2'},'confirmar'),/target="_blank" rel="noopener noreferrer"[^>]*>Abrir no tribunal/);
  assert.doesNotMatch(ctx.f({djen_id:'1',texto:'x',link_oficial:'https://jus.br.golpe.com/'},'confirmar'),/Abrir no tribunal/);
  const h=ctx.f({djen_id:'111',processo:'Caso Modelo',texto:'Intime-se a parte <b>autora</b> em 15 dias.',prazo_proposto:'2026-10-24',prazo_seguro:'2026-10-20',dias_prazo:15,regime:'cpc'},'confirmar');
  assert.match(h,/Intime-se a parte &lt;b>autora/,'texto da intimação à vista e sem virar código');
  assert.match(h,/type="date" data-diario-data value="2026-10-24"/);
  assert.match(h,/data-diario-segura="2026-10-20"[\s\S]*20\/10\/2026/);
  assert.match(h,/regra do CPC/);assert.match(h,/data-diario-ok>Confirmar prazo/);
  const s=ctx.f({djen_id:'111',texto:'x'},'nao_e_nosso');assert.match(s,/data-diario-motivo/);assert.doesNotMatch(s,/type="date"/);
  const vazio=ctx.f({djen_id:'9'},'confirmar');assert.match(vazio,/value=""/);assert.match(vazio,/não achou prazo no texto/);
});
test('data dentro do recesso: a folha avisa e só grava no segundo toque; fora dele grava direto',async()=>{
  const i=V2.indexOf('const DIARIO_ATOS='),j=V2.indexOf('window.lexDiarioConfirmar=');
  const el=()=>({value:'',hidden:false,textContent:'',className:'',ouve:{},addEventListener(t,f){this.ouve[t]=f},getAttribute(){return''}});
  const campo=el(),aviso=el(),ok=el(),msg=el(),gravados=[];
  const mapa={'[data-diario-data]':campo,'[data-diario-recesso]':aviso,'[data-diario-ok]':ok,'.lex-sheet-msg':msg};
  const corpo={set innerHTML(h){campo.value=/data-diario-data value="([^"]*)"/.exec(h)[1];aviso.hidden=/data-diario-recesso hidden/.test(h)},querySelector:x=>mapa[x]||null};
  const ctx={esc:s=>String(s??''),diarioData:String,linkDoTribunal:()=>'',diarioLista:[{djen_id:'1',texto:'x',prazo_proposto:'2027-01-14'}]};
  ctx.window={lexSheet:()=>({el:{classList:{add(){}}},body:corpo,close(){}}),lexPrazos(){}};
  vm.createContext(ctx);vm.runInContext(V2.slice(i,j)+';globalThis.abrir=diarioAbrirFolha;globalThis.r=diarioNoRecesso;',ctx);
  for(const [d,v] of [['2026-12-19',false],['2026-12-20',true],['2027-01-01',true],['2027-01-20',true],['2027-01-21',false],['',false]])assert.equal(ctx.r(d),v,d);
  ctx.abrir('1','confirmar',async(_,v)=>{gravados.push(v)});
  assert.equal(aviso.hidden,false,'o aviso já aparece ao abrir');
  await ok.ouve.click();assert.deepEqual(gravados,[]);assert.match(msg.textContent,/Nada foi gravado/);assert.equal(ok.textContent,'Confirmar mesmo assim');
  campo.value='2027-01-15';campo.ouve.input();await ok.ouve.click();assert.deepEqual(gravados,[],'outra data no recesso pede novo aviso');
  await ok.ouve.click();assert.deepEqual(gravados,['2027-01-15']);
  campo.value='2027-02-10';campo.ouve.input();assert.equal(aviso.hidden,true);assert.equal(ok.textContent,'Confirmar prazo');
  await ok.ouve.click();assert.deepEqual(gravados,['2027-01-15','2027-02-10']);
});
test('listas contínuas: busca fixa também em Prazos',()=>{
  assert.match(V2,/buscaHtml\('lex-prazo-q'/);assert.match(V2,/window\.lexFilterPrazo=/);
  assert.match(CSS,/\.lex-busca-fixa\{position:sticky;top:0/);
  assert.match(V2,/IntersectionObserver/);
});
test('planilha pela conversa: mostra o resumo e só importa no botão',async()=>{
  assert.match(ANEXO,/\.xlsx,\.csv/);
  const {officeRoutes}=require('../lib/office-routes');
  const feitos=[],carteiraImport={receber:async a=>{feitos.push(['ler',a.nome,a.perfil]);return{ok:true,id:'abc',resumo:{novos:2},texto:'2 novos'}},importar:async a=>{feitos.push(['importar',a.id]);return{ok:true,texto:'Importei 2 processos'}},descartar:async a=>{feitos.push(['descartar',a.id]);return{ok:false,erro:'Não há planilha esperando importação.'}}};
  const chamar=async(rota,body,perfil='advogado')=>{let c,d;await officeRoutes({method:'POST',url:'/api/escritorio/carteira/planilha'+rota,headers:{host:'x'}},{writeHead(x){c=x},end(x){d=JSON.parse(x)}},{headers:{},authenticate:()=>perfil,body:async()=>body,carteiraImport});return{c,d}};
  const lida=await chamar('',{nome:'carteira.csv',base64:Buffer.from('numero\n1').toString('base64')});
  assert.equal(lida.c,200);assert.equal(lida.d.texto,'2 novos');assert.deepEqual(feitos.map(x=>x[0]),['ler'],'ler não importa');
  assert.equal((await chamar('/importar',{id:'abc'})).c,200);
  assert.equal((await chamar('/importar',{})).c,422,'sem o código da planilha não importa nada "por sobra"');
  const n=await chamar('/descartar',{id:'abc'});assert.equal(n.c,422);assert.match(n.d.error,/esperando/);
  assert.equal((await chamar('',{nome:'x.csv',base64:'eA=='},'secretaria')).c,403);
});
test('entrada: a tela de login é a mesma de antes (pedido do dono) e o administrador cai no Início',()=>{
  const i=HTML.indexOf('<div id="login-screen"'),j=HTML.indexOf('<div id="sidebar">');
  const crypto=require('node:crypto');
  assert.equal(crypto.createHash('sha256').update(HTML.slice(i,j)).digest('hex'),'3f74142961712d7f4e3481c06517e263baf7748718000f64f73975358a47c330');
  // O tema novo não encosta na entrada nem na abertura.
  const tema=ler('lex-tema.css').replace(/\/\*[\s\S]*?\*\//g,'');
  assert.match(tema,/:not\(#login-screen\):not\(#lex-abertura\)/);
  assert.doesNotMatch(tema.replace(/:not\(#login-screen\):not\(#lex-abertura\)|:has\(>#login-screen\[style\*="display: none"\]\)/g,''),/#login|#lex-abertura/);
  assert.match(HTML,/try\{ir\('painel',null\);\}/);
});

// ---- Contatos ----
const Contatos=require('../lib/contatos');
function registros(){const m=new Map();return{m,async read(k){return m.has(k)?{value:structuredClone(m.get(k))}:null},async change(k,f){const v=await f(m.has(k)?structuredClone(m.get(k)):null);if(v!==undefined)m.set(k,v);return m.get(k)}}}
test('contato: gravado no servidor; mesmo telefone não duplica nem perde o que já havia',async()=>{
  const r=registros();
  const [a]=await Contatos.salvar(r,{nome:'Cliente Modelo',telefone:'(61) 99999-0000',cpf:'000.000.000-00',processo_id:7,intruso:'x'},{por:'admin'});
  assert.match(a.id,/^ct_/);assert.equal(a.intruso,undefined,'só campos conhecidos');
  await Contatos.salvar(r,{nome:'Cliente Modelo Silva',telefone:'5561999990000',cpf:''});
  const l=await Contatos.listar(r);assert.equal(l.length,1);assert.equal(l[0].nome,'Cliente Modelo Silva');assert.equal(l[0].cpf,'000.000.000-00');
  assert.equal((await Contatos.doProcesso(r,'7')).length,1);
  await assert.rejects(Contatos.salvar(r,{nome:'Sem canal'}),/WhatsApp ou o Telegram/);
  assert.equal(await Contatos.remover(r,a.id),true);assert.equal(await Contatos.remover(r,a.id),false);
});
test('contato: falha do banco aparece como falha, e a leitura vazia não apaga a cópia do aparelho',async()=>{
  const caiu={read:async()=>{throw new Error('banco fora')},change:async()=>{throw new Error('banco fora')}};
  await assert.rejects(Contatos.listar(caiu));await assert.rejects(Contatos.salvar(caiu,{nome:'A',telefone:'61999990000'}));
  const bot=ler('bot.js');
  assert.doesNotMatch(bot,/sbReq\('(?:GET|POST)', 'contatos'/,'a tabela contatos não existe no banco');
  assert.doesNotMatch(bot.slice(bot.indexOf("url==='/api/contatos' && req.method==='GET'")).slice(0,900),/res\.end\('\[\]'\)/);
  const i=HTML.indexOf('function _getAgenda('),j=HTML.indexOf('function _renderListaAgenda(');
  const armario={lex_agenda:JSON.stringify([{id:1,nome:'Antigo',telefone:'61988880000'}])},el={innerHTML:''};
  const ctx={localStorage:{getItem:k=>armario[k]??null,setItem:(k,v)=>{armario[k]=v}},document:{getElementById:()=>el},SERVIDOR:'',getAuthToken:()=>'t',getProcs:()=>[],lexEscape:String,_renderListaAgenda(){},fetchComTimeout:async()=>({ok:false,status:503,json:async()=>({error:'x'})})};
  vm.createContext(ctx);vm.runInContext(HTML.slice(i,j)+';globalThis.r=renderAgenda;',ctx);
  await ctx.r();assert.match(armario.lex_agenda,/Antigo/);assert.match(el.innerHTML,/cópia deste aparelho/);
  ctx.fetchComTimeout=async()=>({ok:true,json:async()=>[]});
  await ctx.r();assert.match(armario.lex_agenda,/Antigo/,'lista vazia do servidor não apaga o contato do aparelho');
  assert.match(el.innerHTML,/1 contato está só neste aparelho[\s\S]*Guardar no escritório/);
});

test('prazo que o LEX não calcula aparece na tela: no Início, na publicação e antes de confirmar',async()=>{
  const {publicacoes}=await import('../navegador/dados.mjs');
  const S=require('../lib/deadline-suggestion'),T=require('../lib/djen-tratamento');
  const horas=publicacoes.find(p=>p.alerta==='prazo_em_horas');
  // O dado do teste de tela é o que o servidor responde de verdade.
  const row={djen_id:'1',status:'casada',processo_id:'p3',tribunal:'TJMG',data_disponibilizacao:'2027-02-01',texto:horas.texto};row.prazo_sugestao=await S.buildDeadlineSuggestion({communication:row});
  const real=(await T.listarPendentes({sbReq:async()=>({ok:true,status:200,body:[row]}),records:{read:async()=>null,change:async()=>{}},processStore:{read:async()=>({processes:[]})}},{now:new Date('2027-02-01T14:00:00Z')})).pendentes[0];
  assert.equal(real.alerta_texto,horas.alerta_texto);assert.equal(real.urgente,true);
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),ctx={esc,window:{}};vm.createContext(ctx);
  const i=V2.indexOf('function diarioData('),j=V2.indexOf('// Publicações: tudo o que saiu no Diário');
  vm.runInContext(V2.slice(i,j)+';globalThis.card=diarioCard;',ctx);
  const html=ctx.card(horas);
  assert.match(html,/lex-diario-alerta[^>]*>Há prazo em HORAS/);
  assert.doesNotMatch(html,/não achou prazo/,'dizer que não achou prazo desmente o aviso');
  assert.ok(html.indexOf('HORAS')<html.indexOf('quarenta e oito'),'o aviso vem antes do texto');
  assert.doesNotMatch(ctx.card({...horas,alerta_texto:'<img src=x>'}),/<img/);
  assert.doesNotMatch(ctx.card({...horas,tratamento:{descricao:'Tratada',em:'2027-02-01'}}),/HORAS nesta/,'tratada não alarma');
  assert.match(ctx.card({...horas,alerta_texto:null,alertas:[],alerta:null}),/não achou prazo/);
  const c={esc};vm.createContext(c);const a=CORE.indexOf('const LADO_ALERTA'),b=CORE.indexOf('\n',CORE.indexOf('function diaMes('));
  vm.runInContext(CORE.slice(a,b)+';globalThis.f=ladoDaPublicacao;',c);
  c.list=v=>Array.isArray(v)?v:[];vm.runInContext('globalThis.g=avisoDeAgora;',c);
  assert.match(c.g({pendentes:publicacoes}),/Uma publicação tem prazo em horas/);assert.equal(c.g({pendentes:[{alertas:['prazo_em_dobro']}]}),'');assert.equal(c.g(null),'');
  assert.equal(c.f({alerta:'prazo_em_horas',prazo_proposto:'2027-02-10'}),'<strong>prazo em horas</strong>','hora vence antes da data proposta');
  assert.equal(c.f({alerta:'prazo_com_data',data_marcada:'2027-02-26'}),'<strong>data marcada 26/02</strong>');
  assert.equal(c.f({alerta:'prazo_em_dobro',prazo_proposto:'2027-02-10'}),'vence 10/02');assert.equal(c.f({}),'sem data');
});
test('publicação mostra quando o LEX leu, avisou, e quem abriu e conferiu; atraso fica escrito',()=>{
  const ctx={Date,Intl,esc:x=>String(x)};vm.createContext(ctx);vm.runInContext(V2.match(/function pubHora\(.*/)[0]+V2.slice(V2.indexOf('function diarioHoras('),V2.indexOf('function diarioCard('))+';globalThis.h=diarioHoras;',ctx);
  const h=ctx.h({lida_em:'2026-12-28T12:05:00Z',atraso_dias:0,controle:{propria:'2026-12-28T12:06:00Z',aberta:'2026-12-28T12:10:00Z',aberta_por:'admin'}});
  assert.match(h,/LEX leu em 28\/12 às 09:05 · aviso próprio enviado em 28\/12 às 09:06 · aberta em 28\/12 às 09:10 por admin · <b>falta conferir/);assert.doesNotMatch(h,/recebid/i);
  assert.match(ctx.h({lida_em:'2026-12-28T12:05:00Z',atraso_dias:3,atrasada:true,controle:{conferida:'2026-12-28T13:00:00Z',conferida_por:'advogado'}}),/<span class="lex-vencido">3 dias depois de sair<\/span> · sem registro de aviso · conferida em 28\/12 às 10:00 por advogado/);
  assert.equal(ctx.h({}),'');
});
