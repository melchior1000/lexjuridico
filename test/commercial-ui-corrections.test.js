'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const js=fs.readFileSync(path.join(__dirname,'../office-ui-v2.js'),'utf8');

test('tema comercial sincroniza com tema legado',()=>{
  assert.match(js,/lex_commercial_theme/);
  assert.match(js,/lex_tema/);
  assert.match(js,/classList\.toggle\('dia'/);
  assert.match(js,/classList\.toggle\('noite'/);
});

test('varredura antiga e desativada no boot comercial',()=>{
  assert.match(js,/function\s+disableLegacySweep\s*\(/);
  assert.match(js,/window\.varreduraInicial\s*=\s*function/);
  assert.match(js,/varredura-overlay/);
  assert.match(js,/setInterval/);
});

test('abas de processos e prazos possuem filtros ativos',()=>{
  assert.match(js,/lexSetProcFilter/);
  assert.match(js,/onclick=\"lexSetProcFilter/);
  assert.match(js,/lexSetPrazoTab/);
  assert.match(js,/onclick=\"lexSetPrazoTab/);
});

test('chat do LEX envia contexto do processo selecionado',()=>{
  assert.match(js,/id=\"lex-chat-process\"/);
  assert.match(js,/processo_id/);
  assert.match(js,/numero_processo/);
  assert.match(js,/payload\.setor/);
  assert.match(js,/\/api\/vivo\/conversar/);
});


test('filtros de prazo separam legado de prazo confirmado',()=>{
  assert.match(js,/function deadlineConfirmed\(p\)/);
  assert.match(js,/revisar:all\.filter\(x=>!x\.confirmed&&!x\.estimado\)/);
  assert.match(js,/vencidos:all\.filter\(x=>x\.confirmed&&x\.d<0\)/);
  assert.match(js,/hoje:all\.filter\(x=>\(x\.confirmed\|\|x\.estimado\)&&x\.d===0\)/);
  assert.match(js,/dias7:all\.filter\(x=>\(x\.confirmed\|\|x\.estimado\)&&x\.d>0&&x\.d<=7\)/);
  for(const [id,nome,conta] of [['revisar','A conferir','revisar'],['vencidos','Vencidos','vencidos'],['estimados','Estimados','estimados'],['todos','Todos','todos']])assert.ok(js.includes("aba('"+id+"','"+nome+"',b."+conta+".length)"),nome);
  assert.match(js,/Nenhum prazo vence hoje/);
  assert.match(js,/Nenhum prazo vence nos próximos 7 dias/);
  assert.match(js,/Anotado no LEX, ainda não conferido no tribunal/);
  assert.match(js,/PRAZO A CONFERIR NO TRIBUNAL/);
});

test('Organizar com o LEX envia contexto real de prazos ao Core em vez de abrir chat vazio',()=>{
  assert.match(js,/window\.lexOrganizeDeadlines=function/);
  assert.match(js,/deadlineOrganizeCommand\(\)/);
  assert.match(js,/window\.lexChat\(''\)/);
  assert.match(js,/input\.value=command/);
  assert.match(js,/form\.requestSubmit\(\)/);
  assert.match(js,/onclick="lexOrganizeDeadlines\(\)">Organizar com o LEX/);
  assert.doesNotMatch(js,/onclick="lexChat\(\)">Organizar com o LEX/);
});


test('navegação comercial possui voltar contextual em vez de forçar início',()=>{
  assert.match(js,/let navCurrent=null,navTrail=\[\],navRestoring=false/);
  assert.match(js,/window\.lexBack=function/);
  assert.match(js,/const target=navTrail\.pop\(\)\|\|'home'/);
  assert.match(js,/lexTopo\(\{voltar:|voltar:[^}]*'lexBack\(\)'/);
});

test('carteira grande é lista contínua, com o total à vista, e não corta em silêncio',()=>{
  assert.match(js,/const PROC_PAGE_SIZE=40,DEADLINE_PAGE_SIZE=40/);
  assert.match(js,/function pageSlice\(list,page,size\)/);
  assert.match(js,/function pagerHtml\(meta,kind/);
  assert.match(js,/lexSetProcPage/);
  assert.match(js,/Mostrar mais /);
  assert.doesNotMatch(js,/'<b>Página '/,'sem trocar de página (pedido do titular)');
  assert.doesNotMatch(js,/function procRows\(list\)\{return list\.slice\(0,30\)/);
});

test('processos possuem busca global e acesso aos encerrados (tela enxuta, sem abas nem ordenação)',()=>{
  assert.match(js,/procTab==='arquivados'/);
  assert.match(js,/lex-proc-closed/,'encerrados ficam acessíveis num grupo recolhido');
  assert.doesNotMatch(js,/<label class="lex-sort">/,'ordenação saiu da tela; a busca resolve');
  assert.match(js,/Cliente, número, parte ou assunto/);
  assert.match(js,/cliente/);
  assert.match(js,/responsavel/);
});

test('prazos também são lista contínua e avisam quando servidor auditável falha',()=>{
  assert.match(js,/lexSetPrazoPage/);
  assert.match(js,/DEADLINE_PAGE_SIZE/);
  assert.match(js,/Não consegui ler os prazos confirmados: /);
  assert.doesNotMatch(js,/function deadlineRows\(list,emptyMessage=deadlineEmptyMessage\(\)\)\{return list\.slice\(0,30\)/);
});
