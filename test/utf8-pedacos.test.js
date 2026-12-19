'use strict';

// Trava: letra acentuada partida entre dois pedaços da resposta não pode virar "�".
// Antes da correção, `text += chunk` decodificava cada pedaço sozinho.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {EventEmitter} = require('node:events');
const {PassThrough} = require('node:stream');
const {createSupabaseRequest} = require('../lib/supabase');

function transportePartido(texto) {
  return {
    request(options, callback) {
      const req = new EventEmitter();
      req.setTimeout = () => {};
      req.destroy = () => {};
      req.write = () => {};
      req.end = () => queueMicrotask(() => {
        const res = new PassThrough();
        res.statusCode = 200;
        callback(res);
        const bytes = Buffer.from(texto, 'utf8');
        const corte = bytes.indexOf(Buffer.from('ç', 'utf8')) + 1; // meio do "ç"
        res.write(bytes.subarray(0, corte));
        res.write(bytes.subarray(corte));
        res.end();
      });
      return req;
    }
  };
}

test('Supabase: "ç" partido entre pedaços chega inteiro', async () => {
  const corpo = JSON.stringify([{nome: 'Execução de Sentença'}]);
  const request = createSupabaseRequest({url: 'https://database.invalid', key: 'test', https: transportePartido(corpo)});
  const r = await request('GET', 'processos_cache', null, {});
  assert.equal(r.ok, true);
  assert.equal(r.body[0].nome, 'Execução de Sentença');
});

test('respostas de IA e HTTP do bot.js e do LEX vivo decodificam UTF-8 por fluxo', () => {
  for (const arquivo of ['bot.js', 'lex_agente_vivo_core.js', 'lib/supabase.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', arquivo), 'utf8');
    const somaSemDecodificar = src.split('\n').filter(l => /on\('data',\s*\w+\s*=>\s*\{?\s*\w+\s*\+=/.test(l) && !/setEncoding/.test(l));
    for (const linha of somaSemDecodificar) {
      const idx = src.indexOf(linha);
      const antes = src.slice(Math.max(0, idx - 200), idx);
      assert.match(antes, /setEncoding\('utf8'\)/, arquivo + ': soma texto sem setEncoding: ' + linha.trim());
    }
  }
});
