'use strict';
// Início sem espera em cadeia e o caminho de um toque até a conversa do titular no Telegram.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ler=f=>fs.readFileSync(require.resolve('../'+f),'utf8');
test('Início: publicações demoradas não seguram Telegram, WhatsApp e prazos nos três pontos',async()=>{
  const nos={},no=k=>nos[k]||(nos[k]={innerHTML:'',hidden:true,closest:()=>null}),tela={isConnected:true,querySelector:no},host={firstElementChild:tela,innerHTML:''};
  let soltar;const lento=new Promise(r=>{soltar=r});const w={};
  const c=vm.createContext({window:w,console,Intl,Date,setTimeout:f=>f(),getProcs:()=>[],document:{readyState:'complete',body:{classList:{add(){}}},getElementById:id=>id==='content'?host:null},
    lexApi:async p=>/providencias|intimacoes/.test(p)?lento:p==='/api/trabalho'?{tarefas:[],prazos:{todos:[]}}:p.includes('recepcao')?{contatos:[{id:'1',origem:'telegram',status:'novo'}]}:{oabs:[],pje:{}}});
  Object.assign(c,{globalThis:c});vm.runInContext(ler('lex2-interface-core.js'),c);
  const p=w.lexHome();for(let i=0;i<30;i++)await new Promise(r=>setImmediate(r));
  assert.equal(nos['[data-n="telegram"]']?.innerHTML,'1');assert.match(nos['[data-l="prazos"]'].innerHTML,/Nenhum prazo confirmado/);assert.equal(nos['[data-n="publicacoes"]'],undefined);
  soltar({ok:true,total:3,pendentes:[],leitura:{oabs:[{oab:'1/MG',lida_hoje:true}]}});await p;assert.equal(nos['[data-n="publicacoes"]'].innerHTML,'3');
});
test('endereço do robô: só com o Telegram ligado e nome válido',()=>{
  const c=vm.createContext({window:{},document:{write(){},readyState:'loading',addEventListener(){}}});vm.runInContext(ler('office-ui.js'),c);const f=c.window.lexEnderecoTelegram;
  assert.equal(f({conectado:true,bot:'Lex_Modelo_Bot'}),'https://t.me/Lex_Modelo_Bot?start=lex');
  for(const t of [null,{conectado:false,bot:'Lex_Modelo_Bot'},{conectado:true,bot:'x"><script>'},{conectado:true}])assert.equal(f(t),'');
});
test('celular: o botão chama o aplicativo do Telegram e, se ele não abrir, diz o que fazer',()=>{
  const novo=()=>({filhos:[],append(...x){this.filhos.push(...x)},setAttribute(){}}),caixa={...novo(),querySelector:()=>null},local={href:''},tempo=[];
  const doc={write(){},readyState:'loading',addEventListener(){},hidden:false,createElement:novo};
  const c=vm.createContext({window:{},document:doc,navigator:{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'},location:local,setTimeout:f=>tempo.push(f)});vm.runInContext(ler('office-ui.js'),c);
  let parou=false;const ev={preventDefault(){parou=true},currentTarget:{closest:()=>caixa}};
  assert.equal(c.window.lexAbrirTelegram(ev,'Lex_Modelo_Bot'),false);assert.equal(parou,true);assert.equal(local.href,'tg://resolve?domain=Lex_Modelo_Bot&start=lex');
  tempo.at(-1)();assert.match(caixa.filhos[0].filhos.filter(x=>typeof x==='string').join(''),/dentro de outro aplicativo[\s\S]*Lex_Modelo_Bot/);
  // Abriu o Telegram: a página ficou escondida e nenhum aviso aparece.
  caixa.filhos=[];doc.hidden=true;c.window.lexAbrirTelegram(ev,'Lex_Modelo_Bot');tempo.at(-1)();assert.equal(caixa.filhos.length,0);
  // Computador e nome estranho seguem pelo endereço comum.
  local.href='';assert.equal(c.window.lexAbrirTelegram(ev,'x"><script>'),true);c.navigator.userAgent='Windows';assert.equal(c.window.lexAbrirTelegram(ev,'Lex_Modelo_Bot'),true);assert.equal(local.href,'');
});
