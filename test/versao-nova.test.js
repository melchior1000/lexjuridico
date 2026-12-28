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

function abrir({resposta='{"v":"NOVA0001"}',campos=[],foco=null,entrada='none',senha='',guardada={},perfil='admin'}={}){
  const ouve={},corpo=[],feito=[],classes=[];let agora=1e6;
  const el=()=>({style:{},dataset:{},setAttribute(){},append(...x){this.filhos=x}});
  const doc={hidden:false,activeElement:foco,querySelector:s=>/office-ui/.test(s)?{getAttribute:()=>'office-ui.js?v=VELHA001'}:null,querySelectorAll:()=>campos,
    documentElement:{classList:{add:c=>classes.push(c)}},getElementById:id=>id==='login-screen'?{display:entrada}:id==='login-senha'?{value:senha}:id==='lex-versao-nova'?corpo.find(x=>x.id===id)||null:null,createElement:el,body:{append:x=>corpo.push(x)},head:{append(){}},addEventListener:(n,f)=>{(ouve[n]||=[]).push(f)}};
  class Relogio extends Date{static now(){return agora}}
  const w={fetch:async()=>({ok:true,json:async()=>JSON.parse(resposta)}),addEventListener(){},history:{replaceState(){}},location:{pathname:'/',search:'',hash:'#/prazos',reload:()=>feito.push('recarregou'),replace:u=>feito.push(u)}};
  const armazem={getItem:k=>guardada[k]??null,setItem:(k,v)=>{guardada[k]=v},removeItem:k=>{delete guardada[k]}};
  vm.runInNewContext(ler('lex-versao.js'),{window:w,document:doc,usuarioAtivo:perfil,Date:Relogio,sessionStorage:armazem,getComputedStyle:e=>({display:e.display,position:''}),setInterval(){},setTimeout(){},console});
  return{w,doc,corpo,feito,guardada,classes,voltar:async()=>{for(const f of ouve.visibilitychange)f();await new Promise(r=>setTimeout(r,5))}};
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
test('na entrada a troca é calada; com a senha já digitada, espera',async()=>{
  const t=abrir({entrada:'flex',perfil:null,foco:{tagName:'INPUT',type:'password'},campos:[campo({id:'login-email',value:'ana@exemplo.invalid'})]});await t.voltar();assert.deepEqual(t.feito,['recarregou']);
  assert.equal(t.guardada.lex_versao_troca,undefined,'quem não entrou não ganha passagem');
  const s=abrir({entrada:'flex',perfil:null,senha:'x'});await s.voltar();assert.deepEqual([s.feito,s.corpo],[[],[]]);
});
test('só a troca de versão, na mesma aba e em até um minuto, continua sem pedir a senha; e uma vez só',async()=>{
  const t=abrir();await t.voltar();const em=Number(t.guardada.lex_versao_troca);assert.ok(em>0);
  const d=abrir({guardada:{lex_versao_troca:String(em)}});assert.deepEqual(d.classes,['lex-retomando']);assert.equal(d.guardada.lex_versao_troca,undefined);
  assert.equal(d.w.lexVersao.retomar(),true);assert.equal(d.w.lexVersao.retomar(),false);
  for(const g of [{},{lex_versao_troca:String(em-61000)},{lex_versao_troca:'sim'}]){const v=abrir({guardada:g});assert.equal(v.w.lexVersao.retomar(),false);assert.deepEqual(v.classes,[])}
  assert.match(ler('index.html'),/const _retoma=!!window\.lexVersao\?\.retomar\?\.\(\)&&!!_sp\?\.token;/);
});
test('se recarregar não trouxe a nova, avisa em vez de recarregar sem parar, e o botão pede outra cópia',async()=>{
  const t=abrir({guardada:{lex_versao_tentada:'NOVA0001'}});await t.voltar();assert.deepEqual(t.feito,[]);t.corpo[0].filhos[1].onclick();assert.deepEqual(t.feito,['/?versao=NOVA0001#/prazos']);
});
