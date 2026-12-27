'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');

function boot(file,extra){
  const context={window:{},setTimeout:fn=>fn(),...extra};
  vm.runInNewContext(fs.readFileSync(file,'utf8'),context,{filename:file});
  return context.window;
}
function chat(){
  const host={innerHTML:''},values=new Map();let selected;
  const window=boot('lex2-coordinator-ui.js',{
    window:{lexSelectChatProcess:id=>{selected=id}},
    document:{readyState:'complete',body:{classList:{add(){}}},getElementById:id=>id==='content'?host:null},
    getProcs:()=>[{id:'a',nome:'Caso A'},{id:'b',nome:'Caso B'}],
    sessionStorage:{getItem:key=>values.get(key)||null}
  });
  return{window,host,values,selected:()=>selected};
}
test('contexto do dossiê é consumido uma vez; entrada geral não reutiliza processo',()=>{
  const h=chat();h.window.__lexDossierContext={case_id:'a'};
  h.window.lexChat();assert.equal(h.selected(),'a');assert.equal(h.window.__lexDossierContext,null);
  h.window.lexChat();assert.equal(h.selected(),'');
  h.window.__lexDossierContext={case_id:'a'};
  h.window.lexChat('');assert.equal(h.selected(),'');
  h.window.lexChat('inexistente');assert.equal(h.selected(),'');
});
test('histórico acompanha seleção explícita e escapa conteúdo recebido',()=>{
  const h=chat();
  h.values.set('lex_chat_history_process_a',JSON.stringify([{role:'user',content:'A exclusivo'}]));
  h.values.set('lex_chat_history_process_b',JSON.stringify([{role:'assistant',content:'<script>B exclusivo</script>'}]));
  h.window.lexChat('a');assert.match(h.host.innerHTML,/A exclusivo/);assert.doesNotMatch(h.host.innerHTML,/B exclusivo/);
  h.window.lexChat('b');assert.equal(h.selected(),'b');assert.match(h.host.innerHTML,/&lt;script&gt;B exclusivo/);assert.doesNotMatch(h.host.innerHTML,/A exclusivo|<script>/);
});
test('chat não exibe identidade manual como se fosse oficial',()=>{
  const host={innerHTML:''};
  const window=boot('lex2-coordinator-ui.js',{
    window:{lexSelectChatProcess(){}},
    document:{readyState:'complete',body:{classList:{add(){}}},getElementById:id=>id==='content'?host:null},
    getProcs:()=>[{id:'x',nome:'CEF — Execução vs. Pessoa Errada',partes:'CEF vs. Pessoa Errada',numero:'6002060-50.2025.4.06.3818'}],
    sessionStorage:{getItem:()=>null}
  });
  window.lexChat('x');
  assert.match(host.innerHTML,/Processo 6002060-50\.2025\.4\.06\.3818, a conferir/);
  assert.doesNotMatch(host.innerHTML,/CEF — Execução vs\. Pessoa Errada|CEF vs\. Pessoa Errada/);
});

function home(api,processes=[],extra={}){
  // Tela falsa: cada seletor vira um nó que guarda o que foi escrito nele.
  const nodes={},no=key=>nodes[key]||(nodes[key]={textContent:'',innerHTML:'',hidden:true});
  const surface={isConnected:true,querySelector:no};
  const host={firstElementChild:surface,innerHTML:''};
  const window=boot('lex2-interface-core.js',{
    window:{...extra},lexApi:api,getProcs:()=>processes,
    document:{readyState:'complete',body:{classList:{add(){}}},getElementById:id=>id==='content'?host:null,createElement:()=>({})}
  });
  return{window,nodes,surface,host};
}
const LIDO={ok:true,total:1,pendentes:[{djen_id:'d1',processo:'Caso Modelo',tipo:'Intimação',tribunal:'TJMG',prazo_proposto:'2027-02-10'}],leitura:{oabs:[{oab:'123456/MG',lida_hoje:true}]}};

test('Início: os três trabalhos do LEX na frente, sem Doutor fixo e sem parede de cartões',async()=>{
  const ps=[
    {id:'legacy',nome:'CEF — Execução vs. Pessoa Errada',numero:'6002060-50.2025.4.06.3818',partes:'CEF vs. Pessoa Errada',status:'URGENTE',prazo:'27/03/2026'},
    {id:'ok',nome:'Caso confirmado',numero:'5004158-61.2024.8.13.0704',status:'ATIVO',last_court_sync_at:'2026-09-24T10:00:00Z',partes_verificadas_em:'2026-09-24T10:00:00Z'}
  ];
  const h=home(async path=>{
    if(path==='/api/trabalho')return{tarefas:[],prazos:{cunhar:[],correndo:[],todos:[{case_id:'legacy',prazo:'2026-12-30',days_to_due:5}]}};
    if(path==='/api/escritorio/oab')return{oabs:[],pje:{configurado:false,tribunais:[]}};
    if(path==='/api/escritorio/intimacoes')return LIDO;
    return{contatos:[]};
  },ps,{lexNomeDaConta:()=>'Ana'});
  await h.window.lexHome();
  const html=h.host.innerHTML;
  assert.match(html,/(Bom dia|Boa tarde|Boa noite), Ana/);
  assert.doesNotMatch(html,/Doutor|Dr\./);
  const ordem=['lexAuditarInicio()','lexContaPrazo()','abrirPlanilhaDividaModal()'].map(x=>html.indexOf(x));
  assert.ok(ordem.every(x=>x>0)&&ordem[0]<ordem[1]&&ordem[1]<ordem[2],'auditar, prazo e dívida, nesta ordem');
  for(const x of ['lexPublicacoes()',"lexChannel('whatsapp')","lexChannel('telegram')"])assert.ok(html.includes(x),x+' à vista');
  const prazos=h.nodes['[data-l="prazos"]'].innerHTML;
  assert.match(prazos,/30\/12[\s\S]*Processo 6002060-50\.2025\.4\.06\.3818, a conferir[\s\S]*faltam 5 dias/);
  assert.doesNotMatch(prazos,/Pessoa Errada/,'nome sem conferência no tribunal não aparece como oficial');
  assert.equal(h.nodes['[data-n="publicacoes"]'].innerHTML,'1');
  const falta=h.nodes['[data-l="avisos"]'].innerHTML;
  assert.match(falta,/1 processo ainda não foi conferido no tribunal/);
  assert.match(falta,/O LEX não está ligado aos tribunais\. As publicações chegam pelo Diário/);assert.match(falta,/Nenhuma OAB ligada/);
});

test('Início: sem leitura do Diário não aparece "0 publicações"; diz que não foi lido',async()=>{
  const abrir=async leitura=>{const h=home(async p=>p==='/api/escritorio/intimacoes'?{ok:true,total:0,pendentes:[],leitura}:p==='/api/trabalho'?{tarefas:[],prazos:{todos:[]}}:p==='/api/escritorio/oab'?{oabs:[],pje:{}}:{contatos:[]},[]);
    await h.window.lexHome();const v=k=>h.nodes[k]?.innerHTML;return{n:v('[data-n="publicacoes"]'),r:v('[data-r="publicacoes"]'),aviso:v('[data-l="agora"]'),lista:v('[data-l="publicacoes"]')}};
  const nunca=await abrir({oabs:[{oab:'100001/MG',ultima:null,lida_hoje:false}]});
  assert.equal(nunca.n,'–');assert.equal(nunca.r,'Diário não lido');
  assert.match(nunca.aviso,/ainda não foi lido para a OAB 100001\/MG\. Confira as intimações à mão/);assert.match(nunca.lista,/ainda não foi lido hoje/);
  const semOab=await abrir({oabs:[]});assert.equal(semOab.n,'–');assert.match(semOab.aviso,/Nenhuma OAB ligada/);
  const erro=await abrir({oabs:[],erro:'Banco indisponível'});assert.equal(erro.n,'–');assert.match(erro.aviso,/Não consegui conferir/);
  const ontem=await abrir({oabs:[{oab:'100001/MG',ultima:'2026-12-26T01:30:00Z',lida_hoje:false}]});
  assert.equal(ontem.n,'0');assert.equal(ontem.r,'até 25/12','dia de Brasília, não o do relógio do servidor');assert.equal(ontem.aviso,'');
  const hoje=await abrir({oabs:[{oab:'100001/MG',ultima:'2026-12-26T12:00:00Z',lida_hoje:true}]});
  assert.equal(hoje.n,'0');assert.equal(hoje.r,'publicações');assert.equal(hoje.aviso,'');assert.match(hoje.lista,/Diário lido hoje/);
});

test('avisos: prazo confirmado, publicação pendente, revisão, conversa e ligações, cada um com o seu texto',async()=>{
  const h=home(async path=>{
    if(path==='/api/trabalho')return{tarefas:[{id:'r1',status:'aguardando_revisao'}],prazos:{cunhar:[{djen_id:'d1'}],correndo:[{case_id:'p1',prazo:'2026-09-30',days_to_due:6}]}};
    if(path==='/api/escritorio/oab')return{oabs:[{oab:'123456',uf:'MG'}],pje:{configurado:true,tribunais:['TJMG']}};
    return{contatos:[{id:'c1',status:'novo'}]};
  },[]);
  const t=(await h.window.lexBriefing()).messages.map(m=>m.text).join('\n');
  assert.match(t,/1 prazo confirmado em acompanhamento/);
  assert.match(t,/1 publicação espera você\. Só vira prazo depois da sua confirmação/);
  assert.match(t,/1 trabalho pronto para a sua revisão/);
  assert.match(t,/1 conversa de cliente espera resposta/);
  assert.match(t,/PJe e eproc ligados: TJMG/);
  assert.match(t,/Diário de Justiça ligado a 1 OAB\./);
});

test('falha de leitura é dita no Início e nenhum número é inventado',async()=>{
  const h=home(async()=>{throw new Error('indisponível')},[]);
  await h.window.lexHome();
  assert.match(h.nodes['.lex-inicio-falha'].innerHTML,/Não consegui ler[\s\S]*Falta de dado não quer dizer falta de pendência/);
  for(const n of ['publicacoes','whatsapp','telegram'])assert.equal(h.nodes['[data-n="'+n+'"]'].innerHTML,'?');
  assert.match(h.nodes['[data-l="prazos"]'].innerHTML,/Não consegui ler agora/);
});

test('Diário ainda não lido hoje: zero publicações não vira "nada a fazer"',async()=>{
  const com=async leitura=>{const h=home(async path=>path==='/api/escritorio/intimacoes'?{ok:true,total:0,pendentes:[],leitura}:path==='/api/trabalho'?{tarefas:[],prazos:{cunhar:[],correndo:[]}}:{contatos:[],oabs:[]});await h.window.lexHome();return h.nodes['[data-l="publicacoes"]'].innerHTML};
  assert.match(await com({oabs:[{oab:'1/MG',lida_hoje:false}]}),/ainda não foi lido hoje/);
  assert.match(await com({oabs:[]}),/ainda não foi lido hoje/);
  assert.match(await com({oabs:[{oab:'1/MG',lida_hoje:true}]}),/Diário lido hoje/);
});

test('resposta tardia do Início não atualiza tela abandonada',async()=>{
  let finish;const deferred=new Promise(r=>{finish=r});
  const h=home(()=>deferred);const pending=h.window.lexHome();h.surface.isConnected=false;
  finish({tarefas:[],prazos:{cunhar:[],correndo:[]}});await pending;assert.deepEqual(Object.keys(h.nodes),[]);
});


test('folha inclui deadline_truth real e baixa/desfaz pelo servidor, sem salvar snapshot local',async()=>{
  const ontem=new Date(Date.now()-2*86400000).toISOString().slice(0,10);
  const data=[{id:'v1',nome:'Caso Vencido',numero:'5004158-61.2024.8.13.0704',status:'ATIVO',
    last_court_sync_at:'2026-09-24T10:00:00Z',deadline_truth:{legal_truth:true,due_at:ontem},andamentos:[{data:'01/09/2026',txt:'antigo'}]}];
  const calls=[];let sheetEl;
  const bodyNode={innerHTML:'',listeners:{},addEventListener(t,f){this.listeners[t]=f},querySelector:()=>({textContent:''})};
  const el=()=>({className:'',innerHTML:'',listeners:{},addEventListener(t,f){this.listeners[t]=f},remove(){this.removed=true},
    querySelector:sel=>sel==='.lex-sheet-body'?bodyNode:null,querySelectorAll:()=>[]});
  const window=boot('lex2-interface-core.js',{
    window:{},getProcs:()=>data,lexApi:async(path,opt)=>{calls.push({path,opt,body:opt?.body?JSON.parse(opt.body):null});return{ok:true}},
    confirm:()=>true,
    document:{readyState:'complete',activeElement:null,body:{classList:{add(){}},appendChild(x){sheetEl=x}},querySelector:()=>null,getElementById:()=>null,createElement:()=>el()}
  });
  window.lexPrazosVencidos();
  const body=bodyNode;
  assert.ok(sheetEl,'folha foi anexada ao DOM');
  assert.match(body.innerHTML,/Caso Vencido[\s\S]*Prazo confirmado:/,'deadline_truth objeto entra na folha');
  const event=attr=>({target:{closest:sel=>sel==='['+attr+']'?{dataset:{[attr==='data-done'?'done':'undo']:'v1'},disabled:false}:null}});
  await body.listeners.click(event('data-done'));
  assert.equal(calls[0].path,'/api/escritorio/prazos/cumprido');assert.equal(calls[0].body.acao,'marcar');
  assert.match(body.innerHTML,/✓ Cumprido · registrado no histórico[\s\S]*Desfazer baixa/);
  await body.listeners.click(event('data-undo'));
  assert.equal(calls[1].body.acao,'desfazer');
});
