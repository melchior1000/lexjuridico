'use strict';
// Varredura de interface 18/12/2026: a barra inferior ficava por cima das janelas
// e do menu, e alguns quadros não tinham estilo (botões soltos ou fora do cartão).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'lex-polish.css'), 'utf8');
const officeUi = fs.readFileSync(path.join(__dirname, '..', 'office-ui.js'), 'utf8');

test('barra inferior fica abaixo das janelas (z-index menor que 300) e centrada no conteúdo no computador', () => {
  assert.match(css, /body\.lex-commercial \.lex-dock\{z-index:90\}/);
  assert.match(css, /@media\(min-width:769px\)\{body\.lex-commercial \.lex-dock\{left:calc\(180px/);
});

test('caixa de resposta dos canais não fica atrás da barra', () => {
  assert.match(css, /\.lex-channel-console\{height:min\(680px,calc\(100dvh - 280px\)\)/);
  assert.match(css, /@media\(max-width:700px\)\{body\.lex-commercial \.lex-channel-console\{height:calc\(var\(--lex-vh/);
});

test('aviso verde sobe acima da barra', () => {
  assert.match(css, /#toast\{bottom:calc\(104px/);
});

test('quadros sem estilo ganham estilo: mudança preparada, quadro do escritório, encaminhar', () => {
  assert.match(css, /\.lex-proposta-acoes\{display:flex;flex-wrap:wrap/);
  assert.match(css, /\.lex-office-board-grid\{display:grid/);
  assert.match(css, /\.lex-reception-forward\{display:block;width:100%/);
});

test('botão Desativar da equipe não sai do cartão com e-mail longo', () => {
  assert.match(css, /\.lex-eq-row>div\{flex:1;min-width:0\}/);
  assert.match(css, /\.lex-eq-row small\{overflow-wrap:anywhere\}/);
});

test('tela de entrada rola em telas baixas', () => {
  assert.match(css, /#login-screen\{overflow-y:auto\}/);
});

test('versão dos arquivos foi trocada para o navegador buscar o novo', () => {
  assert.doesNotMatch(officeUi, /20261013a/);
});
