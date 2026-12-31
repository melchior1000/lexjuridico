'use strict';
// Bom dia e painel semanal iam só pelo WhatsApp do titular. Com a Evolution fora do ar (banco
// apagado no Render), o registro mostrava "[Bom dia] canal não confirmou a entrega" o dia todo e
// nada chegava. Agora o Telegram é a reserva. bot.js não roda nos testes: conferência no texto.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'..','bot.js'),'utf8');

function bloco(nome){
  const i=src.indexOf('const '+nome+'=createMorningBrief(');
  assert.ok(i>0,nome+' não encontrado');
  return src.slice(i,src.indexOf('\n});',i));
}

test('bom dia e painel semanal usam o WhatsApp com reserva no Telegram',()=>{
  for(const nome of ['morningBrief','painelSemanal']){
    assert.match(bloco(nome),/deliver:_falaNoAviso\('(bomdia|painel)',entregarAoTitularComReserva\)/,nome+': no aviso do dia; com ele desligado, a reserva');
  }
  const f=src.slice(src.indexOf('async function entregarAoTitularComReserva'),src.indexOf('const _titularTemCanal'));
  assert.match(f,/envWhatsApp\(text,process\.env\.LEX_OPERATOR_WHATSAPP\)/);
  assert.match(f,/envTelegram\(text,null,CHAT_ID\)/);
  assert.ok(f.indexOf('envWhatsApp')<f.indexOf('envTelegram'),'WhatsApp primeiro, Telegram de reserva');
});

test('bom dia liga com só o Telegram configurado',()=>{
  assert.match(src,/if\(!AVISO_UNICO && _titularTemCanal\(\) && process\.env\.LEX_BOM_DIA!=='0'\) morningBrief\.start\(\);/);
  assert.match(src,/if\(!AVISO_UNICO && _titularTemCanal\(\) && process\.env\.LEX_PAINEL_SEMANAL!=='0'\) painelSemanal\.start\(\);/);
});

test('falha de envio no Telegram deixa o motivo no registro, sem o token',()=>{
  const f=src.slice(src.indexOf('async function envTelegram('),src.indexOf('async function envTelegramArq'));
  assert.match(f,/envio recusado: '\+String\(r\?\.description/);
  assert.match(f,/split\(TK\|\|/);
});

test('leitura do Telegram parada tenta religar a cada 10 minutos',()=>{
  const i=src.indexOf('await telegramPoller.start();');
  const trecho=src.slice(i,i+700);
  assert.match(trecho,/setInterval\(/);assert.match(trecho,/!telegramPoller\.state\(\)\.running/);assert.match(trecho,/10\*60\*1000/);
});
