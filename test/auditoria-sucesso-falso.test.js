'use strict';
// Auditoria 01/12/2026 — o LEX não pode dizer "Feito." quando nada foi executado.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {EventEmitter} = require('node:events');
const core = require('../lex_agente_vivo_core');

// Transporte falso da Anthropic: devolve, em ordem, as respostas preparadas.
function transporte(respostas) {
  let n = 0;
  return {
    chamadas: () => n,
    https: {request(opts, cb) {
      const req = new EventEmitter();
      req.setTimeout = () => {};
      req.write = () => {};
      req.end = () => {
        const body = JSON.stringify(respostas[Math.min(n, respostas.length - 1)]);
        n++;
        const res = new EventEmitter();
        res.statusCode = 200;
        res.setEncoding = () => {};
        cb(res);
        res.emit('data', body);
        res.emit('end');
      };
      return req;
    }}
  };
}

const usage = {input_tokens: 1, output_tokens: 1};
const pedeFerramenta = (id, name) => ({content: [{type: 'tool_use', id, name, input: {}}], stop_reason: 'tool_use', usage});

function deps(https, executadas) {
  return {
    ANTHROPIC_KEY: 'k', https, processos: [],
    tools: {
      definitions: () => [{name: 'consultar_processos', description: 'x', input_schema: {type: 'object'}},
        {name: 'criar_tarefa', description: 'x', input_schema: {type: 'object'}}],
      executar: async name => { executadas.push(name); return {ok: true}; }, deps: {}, ctx: {}
    },
    records: {read: async () => null, list: async () => []},
    andamentos: {contextoParaIA: async () => '', previaDoTurno: async () => null},
    carteiraImport: {contextoParaIA: async () => ''}
  };
}

test('laço de ferramentas esgotado: não diz "Feito", avisa o que ficou sem executar', async () => {
  const t = transporte([pedeFerramenta('a', 'consultar_processos'), pedeFerramenta('b', 'consultar_processos'),
    pedeFerramenta('c', 'consultar_processos'), pedeFerramenta('d', 'criar_tarefa')]);
  const executadas = [];
  const out = await core.conversarLex(deps(t.https, executadas), {mensagem: 'faça a contestação', historico: [], canal: 'whatsapp'});
  assert.ok(!executadas.includes('criar_tarefa'), 'criar_tarefa não deveria ter rodado');
  assert.ok(!out.toolsUsadas.some(x => x.name === 'criar_tarefa'), 'ferramenta não executada não pode constar como usada');
  assert.deepEqual(out.pendentes, ['criar_tarefa']);
  assert.match(out.texto, /Não concluí/);
  assert.match(out.texto, /criar tarefa/);
  assert.doesNotMatch(out.texto, /Feito/);
});

test('ferramenta executada sem texto: diz o que executou, sem inventar resultado', async () => {
  const t = transporte([pedeFerramenta('a', 'criar_tarefa'), {content: [], stop_reason: 'end_turn', usage}]);
  const executadas = [];
  const out = await core.conversarLex(deps(t.https, executadas), {mensagem: 'faça a contestação', historico: [], canal: 'web'});
  assert.deepEqual(executadas, ['criar_tarefa']);
  assert.match(out.texto, /Executei: criar tarefa/);
  assert.deepEqual(out.pendentes, []);
});

test('nada executado e nada respondido: diz exatamente isso', async () => {
  const t = transporte([{content: [], stop_reason: 'end_turn', usage}]);
  const out = await core.conversarLex(deps(t.https, []), {mensagem: 'oi', historico: [], canal: 'telegram'});
  assert.match(out.texto, /Não executei nada/);
});

test('resposta normal da IA não é alterada', async () => {
  const t = transporte([{content: [{type: 'text', text: 'Bom dia, doutor.'}], stop_reason: 'end_turn', usage}]);
  const out = await core.conversarLex(deps(t.https, []), {mensagem: 'oi', historico: [], canal: 'web'});
  assert.equal(out.texto, 'Bom dia, doutor.');
});

test('canais e app não têm mais texto padrão de sucesso', () => {
  const bot = fs.readFileSync(path.join(__dirname, '..', 'bot.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'office-ui-v2.js'), 'utf8');
  assert.doesNotMatch(bot, /Feito\. \(A ferramenta executou/);
  assert.doesNotMatch(app, /Recebi a ordem\. Vou organizar isso/);
});
