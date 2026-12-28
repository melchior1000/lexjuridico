'use strict';
// Doze tabelas citadas no código não existiam no banco, e o LEX respondia "ok" sem gravar (27/12/2026).
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ler=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8'),bot=ler('bot.js'),sql=ler('supabase/migrations/20261227210000_tabelas_que_faltavam.sql');
test('toda tabela que o servidor usa tem criação registrada, ou está na lista das que o banco já tinha',()=>{
  const jaExistem=new Set(['agente_logs','clientes_pendentes','comandos_pendentes','config','configuracoes','conversas','djen_comunicacoes','djen_sync_state','escritorio_membros','escritorios','lex_status','memoria_casos','prazo_alertas','processos_cache','processos_prep','processos_sync','usuarios','whatsapp_recepcao_eventos','whatsapp_recepcao_publica','processos']);
  const usadas=new Set([...bot.matchAll(/\b(?:sbReq|sbRaw)\(\s*'(?:GET|POST|PATCH|DELETE)'\s*,\s*'([a-z_]+)'/g),...bot.matchAll(/\bsb(?:Get|Rows|Upsert|Post|Delete)\(\s*'([a-z_]+)'/g)].map(m=>m[1]));
  const faltam=[...usadas].filter(t=>!jaExistem.has(t)&&!sql.includes('create table if not exists public.'+t+'('));
  // mensagens_chat é da frente que cuida da tela Conversas.
  assert.deepEqual(faltam.filter(t=>t!=='mensagens_chat'),[]);
});
test('a criação só acrescenta: não apaga, não esvazia, fecha para fora e a auditoria só recebe',()=>{
  const codigo=sql.replace(/--[^\n]*/g,'');
  assert.doesNotMatch(codigo,/\b(drop table|truncate|delete from|drop column)\b/i);
  assert.match(codigo,/enable row level security/);assert.match(codigo,/from anon/);assert.match(codigo,/case when t='auditoria' then ''/);
});
test('arquivo morto: só tira da lista depois que o banco confirma que guardou (antes apagava sem guardar)',()=>{
  const f=bot.slice(bot.indexOf('async function _arquivarClienteMorto('));assert.match(f.slice(0,f.indexOf('\n}\n')),/arquivo_morto_indice[\s\S]*ficha: c[\s\S]*r\.ok === true/);
  const i=bot.indexOf("url==='/api/arquivo-morto/limpar'"),t=bot.slice(i,bot.indexOf("url.startsWith('/api/arquivo-morto/consultar')",i));
  assert.match(t,/if\(!await _arquivarClienteMorto\(c\)\)[\s\S]*continue;[\s\S]*sbDelete\('clientes_pendentes'/);
});
