'use strict';
// A tela aberta há tempo troca sozinha para a versão no ar: a versão anunciada tem de ser a mesma dos arquivos.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ler=n=>fs.readFileSync(path.join(__dirname,'..',n),'utf8'),no_ar=JSON.parse(ler('versao.json')).v;

test('versao.json anuncia a mesma versão que a página carrega',()=>{
  assert.match(no_ar,/^\w{6,20}$/);
  assert.equal(/office-ui\.js\?v=(\w+)/.exec(ler('index.html'))[1],no_ar,'ao mudar a versão, mude index.html, office-ui.js e versao.json juntos');
  const outras=[...ler('office-ui.js').matchAll(/\?v=(\w+)/g)].map(m=>m[1]).filter(v=>v!==no_ar);
  assert.deepEqual(outras,[],'office-ui.js pede arquivos de outra versão');
});

function abrir({resposta='{"v":"NOVA0001"}',campos=[],foco=null,entrada='none',guardada={},hora=0}={}){
  const ouve={},corpo=[],feito=[];let agora=1e6+hora;
  const el=()=>({style:{},dataset:{},setAttribute(){},append(...x){this.filhos=x}});
  const doc={hidden:false,activeElement:foco,querySelector:s=>/office-ui/.test(s)?{getAttribute:()=>'office-ui.js?v=VELHA001'}:null,querySelectorAll:()=>campos,
    getElementById:id=>id==='login-screen'?{display:entrada}:id==='lex-versao-nova'?corpo.find(x=>x.id===id)||null:null,createElement:el,body:{append:x=>corpo.push(x)},addEventListener:(n,f)=>{(ouve[n]||=[]).push(f)}};
  class Relogio extends Date{static now(){return agora}}
  const w={fetch:async()=>({ok:true,json:async()=>JSON.parse(resposta)}),addEventListener(){},location:{pathname:'/',hash:'#/prazos',reload:()=>feito.push('recarregou'),replace:u=>feito.push(u)}};
  const armazem={getItem:k=>guardada[k]??null,setItem:(k,v)=>{guardada[k]=v}};
  vm.runInNewContext(ler('lex-versao.js'),{window:w,document:doc,Date:Relogio,sessionStorage:armazem,getComputedStyle:e=>({display:e.display,position:''}),setInterval(){},setTimeout(){},console});
  return{w,doc,corpo,feito,guardada,passar:ms=>{agora+=ms},voltar:async()=>{for(const f of ouve.visibilitychange)f();await new Promise(r=>setTimeout(r,5))}};
}
const campo=(o)=>({type:'text',id:'',value:'',defaultValue:'',offsetParent:{},...o});

test('quem volta ao LEX recebe a versão nova sem fazer nada',async()=>{const t=abrir();await t.voltar();assert.deepEqual(t.feito,['recarregou'])});
test('na mesma versão, sem internet ou com resposta estranha, nada acontece',async()=>{
  for(const r of ['{"v":"VELHA001"}','{}','<html>','{"v":"x y"}']){const t=abrir({resposta:r});await t.voltar();assert.deepEqual([t.feito,t.corpo],[[],[]],r)}
});
test('texto escrito, arquivo escolhido ou envio em andamento: mostra o botão e espera',async()=>{
  for(const c of [campo({value:'contestação do caso'}),campo({type:'file',files:[{}]})]){const t=abrir({campos:[c]});await t.voltar();assert.deepEqual(t.feito,[]);assert.equal(t.corpo.length,1);t.corpo[0].filhos[1].onclick();assert.deepEqual(t.feito,[],'pergunta antes');t.corpo[0].filhos[1].onclick();assert.deepEqual(t.feito,['recarregou'])}
  const original=abrir();original.w.fetch('/api/x',{method:'POST'});assert.equal(original.w.lexVersao.ocupado(),true);await new Promise(r=>setTimeout(r,5));assert.equal(original.w.lexVersao.ocupado(),false);
});
test('o e-mail que a entrada preenche sozinha não segura a troca, e a entrada não ganha aviso',async()=>{
  const t=abrir({entrada:'flex',campos:[campo({id:'login-email',value:'ana@exemplo.invalid'})]});await t.voltar();assert.deepEqual(t.feito,['recarregou']);
  const s=abrir({entrada:'flex',campos:[campo({type:'password',value:'x'})]});await s.voltar();assert.deepEqual([s.feito,s.corpo],[[],[]]);
});
test('se recarregar não trouxe a nova, avisa em vez de recarregar sem parar, e o botão pede outra cópia',async()=>{
  const t=abrir({guardada:{lex_versao_tentada:'NOVA0001'}});await t.voltar();assert.deepEqual(t.feito,[]);t.corpo[0].filhos[1].onclick();assert.deepEqual(t.feito,['/?versao=NOVA0001#/prazos']);
});
