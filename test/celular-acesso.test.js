'use strict';
// Celular: zoom liberado, aviso legal legível (≥ 11 px) e presente nos Ajustes e no menu lateral,
// e o ☰ da tela nova abre a lista "Mais" (o menu lateral fica escondido nela). Conselho 18/12/2026.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ler=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const AVISO='Assistente jurídico · não substitui as funções do advogado';

test('zoom não fica travado nas telas',()=>{
  for(const f of ['index.html','lex-whatsapp.html']){
    assert.doesNotMatch(ler(f),/user-scalable=no|maximum-scale=1/,f);
  }
});

test('aviso legal com pelo menos 11 px no celular',()=>{
  const m=ler('office-ui-v2.css').match(/@media\(max-width:620px\)\{[^\n]*?\.lex-aviso\{font-size:(\d+)px/);
  assert.ok(m,'regra do aviso no celular');
  assert.ok(Number(m[1])>=11,'tamanho '+m[1]+'px');
});

test('aviso legal nos Ajustes e no menu lateral',()=>{
  // O cabeçalho é um só (lex-icones.js): marca e aviso logo abaixo. "Todas as telas" usa esse cabeçalho.
  assert.match(ler('lex-icones.js'),/<strong>LEX[^]{0,60}<\/strong>'\+\(typeof w\.lexAvisoHtml==='function'\?w\.lexAvisoHtml\(\)/);
  assert.match(ler('lex2-coordinator-ui.js'),/lex2-settings">'\+topo\(/);
  const idx=ler('index.html');
  const s=idx.indexOf('<div id="sidebar">');
  assert.ok(idx.slice(s,s+600).includes(AVISO));
});

test('☰ na tela nova do celular abre "Mais"; fora dela, o menu lateral',()=>{
  const idx=ler('index.html');
  const a=idx.indexOf('function toggleSidebar(){');const b=idx.indexOf('function fecharSidebar(){');
  const classes=new Set();const el={classList:{toggle:c=>classes.has(c)?classes.delete(c):classes.add(c)}};
  let mais=0;
  const ctx={window:{},document:{body:{classList:{contains:c=>c==='lex-commercial'&&ctx.comercial}},getElementById:()=>el},comercial:true};
  ctx.window.lexMais=()=>{mais++;};ctx.window.matchMedia=()=>({matches:true});
  vm.createContext(ctx);vm.runInContext(idx.slice(a,b)+';globalThis.t=toggleSidebar;',ctx);
  ctx.t();assert.equal(mais,1);assert.equal(classes.size,0);
  ctx.comercial=false;ctx.t();assert.equal(mais,1);assert.ok(classes.has('open'));
});
