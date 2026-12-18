'use strict';
// App: a mudança preparada pelo LEX aparece com o antes → depois e os botões Confirmar/Cancelar;
// os botões do dossiê usam a porta autenticada; erro do servidor sem JSON vira aviso claro.
// Conselho 18/12/2026 (office-ui-v2 ignorava d.proposta; dossiê usava fetch relativo sem login).
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ler=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');

test('o chat do app mostra a proposta e grava só pelo Confirmar',()=>{
  const src=ler('office-ui-v2.js');
  assert.match(src,/if\(d\?\.proposta&&process\)box\.insertAdjacentHTML\('beforeend',lexPropostaHtml\(d\.proposta,process\)\)/);
  assert.match(src,/window\.lexConfirmarProposta=async function/);
  assert.match(src,/lexApi\('\/api\/vivo\/aplicar',\{method:'POST'/);
  assert.match(src,/window\.lexCancelarProposta=function/);
  assert.match(src,/ainda não gravada/);
});

test('a caixa da proposta escapa o texto vindo da IA',()=>{
  const src=ler('office-ui-v2.js');
  const ini=src.indexOf('const lexPropostas=new Map();');
  const fim=src.indexOf('window.lexConfirmarProposta=');
  assert.ok(ini>0&&fim>ini);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const ctx={esc};vm.createContext(ctx);
  vm.runInContext(src.slice(ini,fim)+';globalThis.h=lexPropostaHtml;',ctx);
  const html=ctx.h({status:'ATIVO',andamento:'<img src=x onerror=alert(1)>'},{id:3,status:'MONITORAR'});
  assert.match(html,/Status:<\/b> MONITORAR → ATIVO/);
  assert.doesNotMatch(html,/<img/);
  assert.match(html,/Confirmar/);
  assert.equal(ctx.h({},{id:3,status:'ATIVO'}),'','sem mudança, sem caixa');
});

test('dossiê: pedir peça e mover usam lexApi (endereço do servidor e login), com os campos que a rota lê',()=>{
  const src=ler('office-dossier-ui.js');
  assert.doesNotMatch(src,/fetch\('\/api\/tarefas'/);
  assert.doesNotMatch(src,/fetch\('\/api\/escritorio\/mover'/);
  assert.match(src,/lexApi\('\/api\/tarefas',\{method:'POST',body:JSON\.stringify\(\{processo_id:String\(id\),tipo:'peticao',instrucao:/);
  assert.match(src,/lexApi\('\/api\/escritorio\/mover',\{method:'POST',body:JSON\.stringify\(\{processo_id:String\(id\),destino:to,motivo:reason\}\)/);
});

test('lexApi lê o texto antes de tentar JSON: 502 com página HTML vira aviso de erro do servidor',async()=>{
  const src=ler('office-ui-base.js');
  const ini=src.indexOf('async function lexApi(');
  const fim=src.indexOf('function lexRefreshCurrent');
  const ctx={SERVIDOR:'https://x',getAuthToken:()=>'t',fetchComTimeout:async()=>({ok:false,status:502,text:async()=>'<html>Bad gateway</html>'})};
  vm.createContext(ctx);
  vm.runInContext(src.slice(ini,fim)+';globalThis.api=lexApi;',ctx);
  await assert.rejects(ctx.api('/api/x'),/erro 502/);
  ctx.fetchComTimeout=async()=>({ok:true,status:200,text:async()=>'{"ok":true,"v":1}'});
  assert.equal((await ctx.api('/api/x')).v,1);
});
