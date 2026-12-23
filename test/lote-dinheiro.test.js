'use strict';
// Lote "dinheiro e telas" (revisão de 23/12/2026): cobrança, cálculos, prazos e telas.
// Cada teste descreve o comportamento CORRETO e falha no código anterior à correção.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const espree = require('espree');

const RAIZ = path.join(__dirname, '..');
const ler = f => fs.readFileSync(path.join(RAIZ, f), 'utf8');
const BOT = ler('bot.js');
const BOT_AST = espree.parse(BOT, {ecmaVersion: 'latest', range: true, sourceType: 'script'});
// Declaração de nível superior de bot.js pelo nome (função ou const).
function doBot(nome) {
  for (const n of BOT_AST.body) {
    if (n.type === 'FunctionDeclaration' && n.id?.name === nome) return BOT.slice(...n.range);
    if (n.type === 'VariableDeclaration' && n.declarations.some(d => d.id.name === nome)) return BOT.slice(...n.range);
  }
  throw new Error('não achei ' + nome + ' em bot.js');
}
// Trecho de um arquivo entre dois marcadores (o primeiro incluído, o segundo não).
function entre(fonte, inicio, fim) {
  const a = fonte.indexOf(inicio);
  assert.ok(a >= 0, 'marcador ausente: ' + inicio);
  const b = fonte.indexOf(fim, a + inicio.length);
  assert.ok(b > a, 'marcador ausente: ' + fim);
  return fonte.slice(a, b);
}
const {centavos} = require('../lib/honorarios');
function talvezDoBot(nome) { try { return doBot(nome); } catch { return ''; } }

// ── 1. /cobrar ───────────────────────────────────────────────────────────────
async function cobrar(valorTexto) {
  const msgs = [], cobrados = [];
  const corpo = entre(BOT, '// ── /cobrar <nome>', "if(low==='/prazos')");
  const vars = {
    txt: '/cobrar Maria Silva | 61988887777 | ' + valorTexto + ' | Honorários', chatId: '1', ctx: {},
    isAdmin: () => true, env: async m => { msgs.push(m); },
    _lexCobrarClienteWhatsApp: async (nome, jid, valor) => { cobrados.push(valor); return {ok: true}; },
    centavosBR: centavos
  };
  const ctx = vm.createContext({console, ...vars});
  vm.runInContext(talvezDoBot('_lerValorReais'), ctx);
  await vm.runInContext('(async()=>{' + corpo + '\n})()', ctx);
  return {msgs, cobrados};
}
test('1. /cobrar lê "1.500,00" como R$ 1.500,00 e recusa valor que não entende', async () => {
  for (const [texto, esperado] of [['1.500,00', 1500], ['1500', 1500], ['150.00', 150], ['2.350,75', 2350.75], ['R$ 1.500', 1500]]) {
    const r = await cobrar(texto);
    assert.deepEqual(r.cobrados, [esperado], texto + ' virou ' + r.cobrados);
  }
  for (const texto of ['1,500.00', 'mil reais', '-50', '0']) {
    const r = await cobrar(texto);
    assert.deepEqual(r.cobrados, [], texto + ' não pode virar cobrança');
    assert.match(r.msgs.join('\n'), /não entendi o valor|Dados inválidos/i);
  }
});

// ── 2. /calc ─────────────────────────────────────────────────────────────────
async function calc(arg) {
  const msgs = [], chamadas = [];
  const corpo = entre(BOT, "if(low.startsWith('/calc')) {", '// ── RED TEAM');
  const ctx = vm.createContext({
    console, low: '/calc', txt: '/calc ' + arg, ctx: {}, env: async m => { msgs.push(m); }, centavosBR: centavos,
    _fmtBRL: v => 'R$ ' + v,
    _calc: {
      jurosSimples: (c, i, n) => { chamadas.push(['simples', c, i, n]); return {capital: c, taxa: i, meses: n, juros: 0, total: c}; },
      jurosCompostos: (c, i, n) => { chamadas.push(['composto', c, i, n]); return {capital: c, taxa: i, meses: n, juros: 0, montante: c}; },
      corrigir: (v, idx) => { chamadas.push(['corrige', v, idx]); return {original: v, indice: idx, correcao: 0, corrigido: v}; }
    }
  });
  vm.runInContext(talvezDoBot('_lerValorReais'), ctx);
  await vm.runInContext('(async()=>{' + corpo + '\n})()', ctx);
  return {msgs, chamadas};
}
test('2. /calc lê C=50.000 e V=5.000,50 como valores em reais e recusa o que não entende', async () => {
  assert.deepEqual((await calc('composto C=50.000 i=1 n=12')).chamadas, [['composto', 50000, 1, 12]]);
  assert.deepEqual((await calc('simples C=10000 i=0,5 n=24')).chamadas, [['simples', 10000, 0.5, 24]]);
  assert.deepEqual((await calc('corrige V=5.000,50 idx=15.7')).chamadas, [['corrige', 5000.5, 15.7]]);
  const r = await calc('composto C=50,000.00 i=1 n=12');
  assert.deepEqual(r.chamadas, []);
  assert.match(r.msgs.join('\n'), /não entendi o valor C=50,000\.00/i);
});

// ── 3. Cobrança PIX só diz "enviada" se o WhatsApp confirmou ─────────────────
function cobrancaPix({enviou = true, beneficiario = 'FULANO DE TAL', escritorio = 'Silva Advocacia', titular = ''} = {}) {
  const registro = {telegram: [], banco: [], central: [], whatsapp: []};
  const ctx = vm.createContext({
    console: {log() {}, warn() {}, error() {}},
    _PIX_CONFIG: {chave: '123e4567-e89b-12d3-a456-426614174000', beneficiario, cidade: 'BRASILIA', celular: '61999990000'},
    _idLex: () => ({escritorio, titular}),
    envWhatsApp: async msg => { registro.whatsapp.push(msg); return enviou; }, // envWhatsApp devolve false, não lança
    envTelegram: async t => { registro.telegram.push(t); return true; },
    _registrarMsgCentral: (...a) => registro.central.push(a),
    sbReq: async (m, t, row) => { registro.banco.push(row); return {ok: true}; },
    _agoraIso: () => '2026-12-23T12:00:00Z', CHAT_ID: '1'
  });
  vm.runInContext(['_pixNomeRecebedor', '_pixTexto'].map(talvezDoBot).join('\n') + '\n' + doBot('_gerarPixPayloadBackend') + '\n' + doBot('_lexCobrarClienteWhatsApp') + '\nthis.cobrar=_lexCobrarClienteWhatsApp;this.pix=_gerarPixPayloadBackend;', ctx);
  return {ctx, registro};
}
test('3. Cobrança PIX: WhatsApp recusou -> erro claro, nada gravado como enviada, nada na saída', async () => {
  const {ctx, registro} = cobrancaPix({enviou: false});
  const r = await ctx.cobrar('Maria Silva', '5561988887777@s.whatsapp.net', 1500, 'Honorários');
  assert.equal(r.ok, false);
  assert.match(r.erro, /WhatsApp/);
  assert.equal(registro.banco.length, 0, 'não grava cobrança como enviada');
  assert.equal(registro.central.length, 0, 'não registra saída que não houve');
  assert.doesNotMatch(registro.telegram.join('\n'), /Cobrança enviada/);
  const ok = cobrancaPix({enviou: true});
  const r2 = await ok.ctx.cobrar('Maria Silva', '5561988887777@s.whatsapp.net', 1500, 'Honorários');
  assert.equal(r2.ok, true);
  assert.equal(ok.registro.banco[0].status, 'enviada');
  assert.equal(ok.registro.central.length, 1);
  assert.match(ok.registro.telegram.join('\n'), /Cobrança enviada/);
});

// ── 4. PIX com nome do recebedor ─────────────────────────────────────────────
function campoEmv(payload, id) {
  // Lê os campos de primeiro nível do código EMV (id + tamanho + valor).
  let i = 0;
  while (i < payload.length) {
    const tag = payload.slice(i, i + 2), tam = Number(payload.slice(i + 2, i + 4));
    if (tag === id) return payload.slice(i + 4, i + 4 + tam);
    i += 4 + tam;
  }
  return null;
}
test('4. PIX: sem PIX_BENEFICIARIO usa o nome do escritório; sem nome nenhum não gera; campos no tamanho do padrão', async () => {
  const comEscritorio = cobrancaPix({beneficiario: '', escritorio: 'Silva & Associados Advocacia Empresarial'});
  const code = comEscritorio.ctx.pix(1500, 'Honorarios');
  assert.ok(code, 'gera com o nome do escritório');
  assert.equal(campoEmv(code, '59'), 'SILVA & ASSOCIADOS ADVOCA');
  assert.ok(campoEmv(code, '59').length <= 25);
  assert.ok(campoEmv(code, '60').length <= 15);
  assert.equal(campoEmv(code, '54'), '1500.00');
  const acento = cobrancaPix({beneficiario: 'José Ávila'}).ctx.pix(10, '');
  assert.equal(campoEmv(acento, '59'), 'JOSE AVILA');
  const vazio = cobrancaPix({beneficiario: '', escritorio: '', titular: ''});
  assert.equal(vazio.ctx.pix(1500, 'Honorarios'), null, 'não gera PIX com nome do recebedor vazio (59 00)');
  const r = await vazio.ctx.cobrar('Maria Silva', '5561988887777@s.whatsapp.net', 1500, 'Honorários');
  assert.equal(r.ok, false);
  assert.match(r.erro, /nome do recebedor/i);
  assert.equal(vazio.registro.whatsapp.length, 0);
});

// ── 5. Retorno de 5 minutos: a frase à equipe diz o que aconteceu com o cliente ──
async function retornoCincoMinutos({permitido, enviou}) {
  const timers = [], equipe = [], central = [];
  const ctx = vm.createContext({
    CRYPTO: require('node:crypto'), _agoraIso: () => '2026-12-23T12:00:00Z',
    _estadoSecretarioWhatsApp: {escalonamentos_memoria: []}, SECRETARIO_WHATSAPP_CONFIG: {numero_advogado: ''},
    _notificarEquipe: async t => { equipe.push(t); }, logAtividade: async () => {},
    _titularCliente: () => 'o Dr. Fulano',
    whatsappAutomaticAllowed: async () => permitido,
    envWhatsApp: async () => enviou,
    _registrarMsgCentral: (...a) => central.push(a),
    setTimeout: (fn, ms) => timers.push({fn, ms}), console: {warn() {}, log() {}, error() {}}
  });
  vm.runInContext(doBot('_escalarParaAdvogado') + '\nthis.f=_escalarParaAdvogado;', ctx);
  await ctx.f({nome: 'Proc'}, {nome: 'Maria Silva', whatsapp_jid: '5561988887777@s.whatsapp.net'}, 'dúvida', []);
  await timers.find(t => t.ms === 5 * 60 * 1000).fn();
  return {aviso: equipe.find(t => /RETORNO PENDENTE/.test(t)), central};
}
test('5. Retorno de 5 min: só diz "Já avisei" quando o envio ao cliente saiu', async () => {
  const optout = await retornoCincoMinutos({permitido: false, enviou: true});
  assert.doesNotMatch(optout.aviso, /Já avisei/);
  assert.match(optout.aviso, /pediu para não receber mensagens automáticas/);
  assert.equal(optout.central.length, 0);
  const falhou = await retornoCincoMinutos({permitido: true, enviou: false});
  assert.doesNotMatch(falhou.aviso, /Já avisei/);
  assert.match(falhou.aviso, /não consegui avisar o cliente/i);
  assert.equal(falhou.central.length, 0, 'não registra saída que não houve');
  const ok = await retornoCincoMinutos({permitido: true, enviou: true});
  assert.match(ok.aviso, /Já avisei/);
  assert.equal(ok.central.length, 1);
});

// ── 6. /esquecer (LGPD) ──────────────────────────────────────────────────────
async function esquecer(resposta, cid = '5561999') {
  const msgs = [], pedidos = [];
  const sbReq = async (...a) => { pedidos.push(a); return resposta; };
  const corpo = entre(BOT, "if(low.startsWith('/esquecer ')) {", '// ── AGENTE COBRADOR');
  const ctx = vm.createContext({console, low: '/esquecer ' + cid, txt: '/esquecer ' + cid, ctx: {}, env: async m => { msgs.push(m); }, sbReq});
  vm.runInContext(talvezDoBot('_esquecerClientePendente') + '\n' + talvezDoBot('sbDelete'), ctx);
  await vm.runInContext('(async()=>{' + corpo + '\n})()', ctx);
  return {msgs, pedidos};
}
test('6. /esquecer confere o banco e diz quantos registros saíram', async () => {
  const recusou = await esquecer({ok: false, status: 500, body: null});
  assert.doesNotMatch(recusou.msgs[0], /removid/i);
  assert.match(recusou.msgs[0], /Não consegui apagar/);
  const nada = await esquecer({ok: true, status: 200, body: []});
  assert.match(nada.msgs[0], /não achei cliente com esse número/i);
  assert.doesNotMatch(nada.msgs[0], /removid/i);
  const dois = await esquecer({ok: true, status: 200, body: [{chat_id: '5561999'}, {chat_id: '5561999'}]});
  assert.match(dois.msgs[0], /2 registros/);
  const [metodo, tabela, , filtro, cabecalhos] = dois.pedidos[0];
  assert.equal(metodo, 'DELETE');
  assert.equal(tabela, 'clientes_pendentes');
  assert.deepEqual({...filtro}, {chat_id: 'eq.5561999'});
  assert.match(cabecalhos?.Prefer || '', /return=representation/);
});

// ── 7. /status mostra o estado real da IA ────────────────────────────────────
async function status({disponivel, teto = false, semCredito = false, provedor = 'anthropic'}) {
  const msgs = [];
  const corpo = entre(BOT, "if(low==='/status') {", "if(low==='/fila')");
  const ctx = vm.createContext({
    console, low: '/status', ctx: {}, env: async m => { msgs.push(m); }, processos: [], MEMORIA: {},
    horaBrasilia: () => new Date('2026-12-23T12:00:00Z'), aiAvailable: () => disponivel, aiBloqueadaPorTeto: () => teto,
    IA_PROVIDER: provedor, process: {env: semCredito ? {LEX_AI_NO_CREDIT: '1'} : {}}
  });
  vm.runInContext(talvezDoBot('_statusIaTexto'), ctx);
  await vm.runInContext('(async()=>{' + corpo + '\n})()', ctx);
  return msgs[0];
}
test('7. /status: IA fora não aparece como "IA: OK" e o motivo aparece', async () => {
  const semChave = await status({disponivel: false});
  assert.doesNotMatch(semChave, /IA: OK/);
  assert.match(semChave, /IA: fora.*chave/);
  assert.match(await status({disponivel: false, teto: true}), /IA: fora.*teto/);
  assert.match(await status({disponivel: true, semCredito: true}), /IA: fora.*crédito/);
  assert.match(await status({disponivel: true}), /IA: OK/);
});

// ── 8. Texto de preenchimento não vai ao cliente ─────────────────────────────
test('8. Nenhum "escritório configurado no LEX" em bot.js; a cobrança assina com o nome real', async () => {
  const linhas = BOT.split('\n').map((l, i) => (i + 1) + ': ' + l.trim()).filter(l => /escrit[oó]rio configurado no LEX/i.test(l));
  assert.deepEqual(linhas, [], 'texto de preenchimento no bot.js');
  const {ctx, registro} = cobrancaPix({escritorio: 'Silva Advocacia'});
  await ctx.cobrar('Maria Silva', '5561988887777@s.whatsapp.net', 1500, 'Honorários');
  assert.match(registro.whatsapp[0].split('\n').pop(), /^— Lex, Silva Advocacia$/);
  const semNome = cobrancaPix({escritorio: ''});
  await semNome.ctx.cobrar('Maria Silva', '5561988887777@s.whatsapp.net', 1500, 'Honorários');
  assert.equal(semNome.registro.whatsapp[0].split('\n').pop(), '— Lex');
});

// ── 9. Prazos urgentes enxergam prazo ISO e prazo confirmado ─────────────────
test('9. getPrazos: prazo em AAAA-MM-DD e prazo confirmado (prazos_abertos / prazoReal) entram nos urgentes', () => {
  const dia = n => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Sao_Paulo'}).format(new Date(Date.now() + n * 86400000));
  const amanha = dia(1), [y, m, d] = amanha.split('-');
  const processos = [
    {nome: 'A', prazo: amanha},                                                      // gravado pelo LEX vivo
    {nome: 'B', prazo: '', prazoReal: amanha, prazos_abertos: [{djen_id: '9', due_at: amanha}]}, // confirmado
    {nome: 'C', prazo: d + '/' + m + '/' + y},                                         // antigo dd/mm/aaaa
    {nome: 'D', prazo: '', prazoReal: dia(2)},                                         // confirmado, processo antigo
    {nome: 'E', prazo: dia(60), prazos_abertos: [{djen_id: '7', due_at: dia(2)}]},     // confirmado vale mais que a anotação
    {nome: 'F', prazo: '', prazoReal: dia(1), prazos_abertos: []},                     // todos os prazos cumpridos
    {nome: 'G', prazo: '', prazoReal: dia(1), prazo_baixa: {ativa: true}},             // baixa total
    {nome: 'H', prazo: dia(40)}
  ];
  const ctx = vm.createContext({processos, PrazosAbertos: require('../lib/prazos-abertos')});
  vm.runInContext(['horaBrasilia', 'calcDias', '_prazoEfetivo', 'getPrazos', 'formatPrazos'].map(talvezDoBot).join('\n') + '\nthis.f=getPrazos;this.fmt=formatPrazos;this.calc=calcDias;', ctx);
  const urgentes = ctx.f(3);
  assert.deepEqual(urgentes.map(p => p.nome).sort(), ['A', 'B', 'C', 'D', 'E']);
  assert.equal(urgentes.find(p => p.nome === 'E').dias, 2);
  assert.equal(ctx.calc(amanha), 1);
  assert.equal(ctx.calc(d + '/' + m + '/' + y), 1);
  assert.equal(ctx.calc('sem data'), null);
  assert.match(ctx.fmt(urgentes), /1d: A \(/);
});

// ── 10. Confirmar prazo com data impossível ──────────────────────────────────
async function confirmar(due) {
  const {confirmDjenDeadline} = require('../lib/deadline-authorization');
  const KEY = '0123456789abcdef0123456789abcdef';
  const r = {djen_id: 'dj1', numero_oab: '123456', uf_oab: 'MG', cnj: '50000000020268130001', tribunal: 'TJMG', tipo: 'Intimação',
    data_disponibilizacao: '2026-09-20', texto: 'Intimação', payload: {id: 'dj1', texto: 'Intimação'}, status: 'casada', processo_id: 'p1',
    requisitado_em: '2026-09-20T08:00:00.000Z', observado_em: '2026-09-20T08:00:01.000Z', endpoint: 'https://gateway.example/comunicacao', request_id: 'r',
    raw_receipt: '{"count":1}', receipt_item_key: 'dj1', receipt_page: 1, prazo_cunhado: false, motivo_cancelamento: null};
  let procs = [{id: 'p1', numero: '5000000-00.2026.8.13.0001', status: 'ATIVO'}];
  const ps = {async read() { return {processes: structuredClone(procs)}; }, async mutate(fn) { const n = structuredClone(procs); const v = await fn(n); procs = n; return {value: v, processes: n, version: 2}; }};
  const sbReq = async (m, t, data) => m === 'GET' ? {ok: true, status: 200, body: [structuredClone(r)]} : (Object.assign(r, data), {ok: true, status: 200, body: [structuredClone(r)]});
  try {
    await confirmDjenDeadline({processStore: ps, sbReq, djenId: 'dj1', dueAt: due, humanId: 'admin', integrityKey: KEY, now: new Date('2026-09-20T18:00:00Z')});
    return {aceito: true, prazoReal: procs[0].prazoReal};
  } catch (e) { return {aceito: false, erro: e.message, status: e.status, prazoReal: procs[0].prazoReal}; }
}
test('10. Confirmar prazo recusa data antes da disponibilização ou mais de 1 ano depois', async () => {
  const antes = await confirmar('2025-09-25');
  assert.equal(antes.aceito, false);
  assert.match(antes.erro, /anterior à disponibilização/);
  assert.match(antes.erro, /NÃO foi confirmado/);
  assert.equal(antes.prazoReal, undefined);
  const longe = await confirmar('2062-09-25');
  assert.equal(longe.aceito, false);
  assert.match(longe.erro, /mais de 1 ano/);
  const certo = await confirmar('2026-10-13');
  assert.equal(certo.aceito, true, certo.erro);
  assert.equal(certo.prazoReal, '2026-10-13');
});

// ── 11. Conversa com o LEX espera até 4 minutos ──────────────────────────────
test('11. Conversa com o LEX: /api/vivo/conversar com 240 s e aviso "O LEX ainda está trabalhando…"', async () => {
  const fonte = ler('office-ui-v2.js');
  const linha = fonte.split('\n').find(l => l.startsWith('window.lexSendChat='));
  assert.ok(linha, 'lexSendChat');
  const els = {}, chamadas = [], timers = [];
  const el = id => (els[id] ||= {id, value: '', html: [], textContent: '', removed: false, scrollTop: 0, scrollHeight: 0,
    insertAdjacentHTML(_, h) { this.html.push(h); if (h.includes('id="lex-pending"')) { const p = el('#lex-pending'); p.removed = false; p.textContent = 'LEX está analisando…'; } },
    remove() { this.removed = true; }});
  el('#lex-chat-input').value = 'Analise o caso';
  let liberar;
  const ctx = vm.createContext({
    window: {lexSelectChatProcess() {}}, $: id => el(id), procs: () => [], loadChatHistory: () => [], saveChatHistory() {},
    esc: s => String(s), lexPropostaHtml: () => '',
    lexApi: (url, opcoes) => { chamadas.push({url, opcoes}); return new Promise(r => { liberar = r; }); },
    setTimeout: (fn, ms) => { timers.push({fn, ms}); return timers.length; }, clearTimeout: id => { if (timers[id - 1]) timers[id - 1].limpo = true; },
    setInterval: (fn, ms) => { timers.push({fn, ms}); return timers.length; }, clearInterval: id => { if (timers[id - 1]) timers[id - 1].limpo = true; }
  });
  vm.runInContext(linha, ctx);
  const enviando = ctx.window.lexSendChat({preventDefault() {}});
  await new Promise(r => setImmediate(r));
  assert.equal(chamadas[0].url, '/api/vivo/conversar');
  assert.ok(chamadas[0].opcoes.timeoutMs >= 240000, 'timeoutMs ' + chamadas[0].opcoes.timeoutMs);
  const aviso = timers.find(t => t.ms > 0 && t.ms < 240000);
  assert.ok(aviso, 'agenda o aviso de espera');
  aviso.fn();
  assert.match(el('#lex-pending').textContent, /O LEX ainda está trabalhando…/);
  liberar({texto: 'Pronto.'});
  await enviando;
  assert.ok(timers.every(t => t.limpo), 'limpa o aviso ao terminar');
  assert.ok(el('#lex-conversation').html.some(h => h.includes('Pronto.')));
});
test('11b. Gestor da tela antiga também espera até 4 minutos pela conversa', () => {
  const idx = ler('index.html');
  assert.match(entre(idx, 'async function chamarServidor(', '\n}'), /timeoutMs = 60000[\s\S]*\}, timeoutMs\);/);
  assert.match(entre(idx, "await chamarServidor('/api/vivo/conversar'", "getElementById('gestor-pensando')"), /\}, 240000\)/);
});

// ── 12. Contatos: número limpo e nome com apóstrofo ──────────────────────────
const IDX = ler('index.html');
const escHtmlIdx = IDX.split('\n').find(l => l.startsWith('function _escHtml('));
function desescapar(s) { return s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'); }
test('12. Contatos: WhatsApp manda só os dígitos; nome com apóstrofo não quebra o botão nem vira HTML', async () => {
  const lista = entre(IDX, 'function _renderListaAgenda(', '\nfunction filtrarAgenda(');
  const envio = entre(IDX, 'async function enviarMsgAgenda(', '\n// ═══════════════ CENTRAL DE MENSAGENS');
  const botaoFn = IDX.includes('function enviarMsgAgendaBotao(') ? entre(IDX, 'function enviarMsgAgendaBotao(', '\nasync function enviarMsgAgenda(') : '';
  const box = {innerHTML: ''}, enviados = [], perguntas = [];
  const ctx = vm.createContext({
    document: {getElementById: id => id === 'agenda-lista' ? box : null},
    prompt: p => { perguntas.push(p); return 'Bom dia'; }, getAuthToken: () => 't', SERVIDOR: '',
    fetchComTimeout: async (url, op) => { enviados.push(JSON.parse(op.body)); return {ok: true, json: async () => ({ok: true})}; },
    toast() {}, console
  });
  vm.runInContext(escHtmlIdx + '\n' + lista + '\n' + botaoFn + '\n' + envio + '\nthis.lista=_renderListaAgenda;this.envio=enviarMsgAgenda;this.botao=typeof enviarMsgAgendaBotao==="function"?enviarMsgAgendaBotao:null;', ctx);
  ctx.lista([{id: 7, nome: "Maria D'Ávila <b>x</b>", telefone: '(61) 99999-0000', telegram_id: '123'}], []);
  assert.doesNotMatch(box.innerHTML, /<b>x<\/b>/, 'nome entra escapado');
  assert.doesNotMatch(box.innerHTML, /onclick="enviarMsgAgenda\('/, 'onclick não monta texto do contato');
  const botoes = [...box.innerHTML.matchAll(/<button([^>]*)>/g)].map(m => m[1]).filter(a => /data-canal=/.test(a));
  assert.equal(botoes.length, 2);
  assert.ok(ctx.botao, 'função do clique lê os data-*');
  for (const attrs of botoes) {
    const dados = Object.fromEntries([...attrs.matchAll(/data-(\w+)="([^"]*)"/g)].map(m => [m[1], desescapar(m[2])]));
    assert.equal(dados.nome, "Maria D'Ávila <b>x</b>");
    assert.match(attrs, /onclick="enviarMsgAgendaBotao\(this\)"/);
    await ctx.botao({dataset: dados});
  }
  assert.equal(enviados[0].canal, 'whatsapp');
  assert.equal(enviados[0].destino, '5561999990000@s.whatsapp.net');
  assert.equal(enviados[1].canal, 'telegram');
  assert.equal(enviados[1].destino, '123');
  assert.match(perguntas[0], /Maria D'Ávila/);
});

// ── 13. Peça por e-mail: andamento só com envio confirmado ───────────────────
async function enviarEmailPeca(resposta) {
  const fn = entre(IDX, 'async function _epEnviarEmail(', '\nasync function _epEnviarWhatsapp(');
  const andamentos = [], status = [], loc = {href: ''};
  const ctx = vm.createContext({
    document: {getElementById: id => id === 'ep-email-to' ? {value: 'cliente@exemplo.com'} : {disabled: false, textContent: ''}},
    getAuthToken: () => 't', SERVIDOR: '', window: {location: loc}, encodeURIComponent,
    fetch: async () => ({ok: resposta.status < 300, status: resposta.status, json: async () => resposta.body}),
    _ep_cache: {titulo: 'Contestação', conteudo: 'texto', tipo: 'peticao', procId: 'p1'},
    _epSetStatus: (t, c) => status.push(t), _epRegistrarAndamento: (...a) => andamentos.push(a), console
  });
  vm.runInContext(fn + '\nthis.f=_epEnviarEmail;', ctx);
  await ctx.f();
  return {andamentos, status, loc};
}
test('13. Peça "Enviar por e-mail": andamento só quando o servidor confirma; texto em português', async () => {
  const smtp = await enviarEmailPeca({status: 501, body: {error: 'SMTP nao configurado no servidor'}});
  assert.equal(smtp.andamentos.length, 0, 'sem SMTP não houve envio pelo LEX');
  assert.match(smtp.loc.href, /^mailto:/);
  assert.match(smtp.status.join('\n'), /e-mail/);
  const erro = await enviarEmailPeca({status: 400, body: {error: 'tipo deve ser peticao|pericia'}});
  assert.equal(erro.andamentos.length, 0);
  const recusado = await enviarEmailPeca({status: 200, body: {ok: false, error: 'falhou'}});
  assert.equal(recusado.andamentos.length, 0);
  const ok = await enviarEmailPeca({status: 200, body: {ok: true}});
  assert.equal(ok.andamentos.length, 1);
  assert.equal(ok.andamentos[0][1], 'enviado_email');
  const reg = entre(IDX, 'function _epRegistrarAndamento(', '\n}');
  assert.match(reg, /Peça enviada por e-mail/);
  assert.doesNotMatch(reg, /Peca enviada por email/);
});

// ── 14. Celular: o "Mais" leva a todas as telas ──────────────────────────────
function bootNav(window) {
  const doc = {readyState: 'complete', getElementById: () => null, querySelectorAll: () => [], addEventListener() {}, head: {appendChild() {}}, createElement: () => ({})};
  window.addEventListener ||= () => {};
  vm.runInNewContext(ler('lex-nav.js'), {window, document: doc, location: {hash: ''}, history: {replaceState() {}}, setTimeout: () => 0, console}, {filename: 'lex-nav.js'});
  return window;
}
function maisNoCelular(ehAdmin) {
  const host = {innerHTML: ''};
  const window = bootNav({podeConfig: () => ehAdmin});
  vm.runInNewContext(ler('lex2-coordinator-ui.js'), {
    window, setTimeout: fn => fn(), getProcs: () => [], sessionStorage: {getItem: () => null},
    document: {readyState: 'complete', body: {classList: {add() {}}}, getElementById: id => id === 'content' ? host : null}
  }, {filename: 'lex2-coordinator-ui.js'});
  window.lexMais();
  return host.innerHTML;
}
test('14. "Mais" (☰ no celular) lista todas as telas do roteador e esconde as de administrador de quem não é', () => {
  const comum = maisNoCelular(false);
  for (const [id, titulo] of [['agenda', 'Contatos'], ['juris', 'Jurisprudência'], ['calendario', 'Calendário'], ['peticao', 'Peças'], ['mensagens', 'Histórico de mensagens']]) {
    assert.match(comum, new RegExp("onclick=\"ir\\('" + id + "'\\)\"[^>]*>[\\s\\S]*?" + titulo), titulo);
  }
  assert.doesNotMatch(comum, /Senhas e acesso/);
  assert.doesNotMatch(comum, /ir\('senhas'\)/);
  const admin = maisNoCelular(true);
  assert.match(admin, /onclick="ir\('senhas'\)"[^>]*>[\s\S]*?Senhas e acesso/);
  assert.match(admin, /onclick="ir\('escritorio'\)"/);
  assert.match(admin, /Equipe e acessos/, 'mantém os atalhos que já existiam');
});

// ── 15. "Configurações" abre o formulário do escritório, que grava no servidor ─
test('15a. Rota "escritorio" (Configurações / Meu escritório) abre o formulário (renderEscritorio), não o quadro de agentes', () => {
  const abertos = [];
  const window = bootNav({podeConfig: () => true, renderEscritorio: () => abertos.push('formulario'), lexEscritorio: () => abertos.push('agentes')});
  window.lexNav.ir('escritorio');
  assert.deepEqual(abertos, ['formulario']);
  // Sem o formulário carregado, o quadro continua como reserva (nunca tela em branco).
  const reserva = [];
  bootNav({podeConfig: () => true, lexEscritorio: () => reserva.push('agentes')}).lexNav.ir('escritorio');
  assert.deepEqual(reserva, ['agentes']);
  const ajustes = entre(ler('lex2-coordinator-ui.js'), 'function settings(){', 'function patch(){');
  assert.match(ajustes, /<button onclick="goLex\(\\'escritorio\\'\)"><b>Configurações<\/b>/, 'Configurações vai para a rota escritorio');
});
test('15b. Salvar do formulário antigo grava no servidor e só diz "salvas" com o OK dele', async () => {
  const ini = IDX.includes('async function salvarEscritorio(') ? 'async function salvarEscritorio(' : 'function salvarEscritorio(';
  const fn = entre(IDX, ini, '\n// ── SISTEMA PIX');
  async function salvar(api) {
    const campos = {'esc-nome': 'Silva Advocacia', 'esc-resp': 'Maria Silva', 'esc-reg': 'OAB/MG 1', 'esc-end': 'Unaí/MG', 'esc-tel': 'contato@silva.adv.br', 'esc-seg': 'juridico'};
    const chamadas = [], toasts = [], gravado = [];
    const ctx = vm.createContext({
      document: {getElementById: id => id in campos ? {value: campos[id]} : null},
      lexApi: async (url, op) => { chamadas.push({url, op}); return api(); }, setEscritorio: d => gravado.push(d),
      toast: (t, tipo) => toasts.push([t, tipo]), renderGestaoSenhas() {}, console
    });
    vm.runInContext(fn + '\nthis.f=salvarEscritorio;', ctx);
    await ctx.f();
    return {chamadas, toasts, gravado};
  }
  const ok = await salvar(async () => ({ok: true, escritorio: {nome: 'Silva Advocacia', responsavel: 'Maria Silva', registro: 'OAB/MG 1', email: 'contato@silva.adv.br'}}));
  assert.equal(ok.chamadas[0].url, '/api/escritorio');
  assert.equal(ok.chamadas[0].op.method, 'POST');
  const corpo = JSON.parse(ok.chamadas[0].op.body);
  assert.equal(corpo.nome, 'Silva Advocacia');
  assert.equal(corpo.email, 'contato@silva.adv.br');
  assert.equal(ok.gravado.at(-1).nome, 'Silva Advocacia');
  assert.match(ok.toasts.at(-1)[0], /salv/i);
  const falhou = await salvar(async () => { throw new Error('Somente administrador configura o escritório'); });
  assert.equal(falhou.gravado.length, 0, 'não grava local como se tivesse salvo');
  assert.equal(falhou.toasts.at(-1)[1], 'erro');
  assert.match(falhou.toasts.at(-1)[0], /Somente administrador/);
});

// ── 16. Evolução da dívida: taxa anual vira mensal equivalente; sem série, recusa ─
function indices() {
  const codigo = entre(IDX, 'const SELIC_HISTORICA', '// Formata número como moeda brasileira');
  const ctx = vm.createContext({console});
  vm.runInContext(codigo + '\nthis.f=calcularFatorCorrecao;this.SELIC=SELIC_HISTORICA;this.IPCA=IPCA_ANUAL;', ctx);
  return ctx;
}
test('16. Evolução da dívida: Selic anual em mensal equivalente, proporção por dias e recusa sem série', () => {
  const x = indices();
  // Um mês de Selic com a meta de 10,75% a.a. = (1,1075)^(1/12), não 1,1075.
  assert.ok(Math.abs(x.f('2024-01-01', '2024-02-01', 'selic') - Math.pow(1.1075, 1 / 12)) < 1e-9);
  // 2023 inteiro: em torno de 13% (o código antigo dava ~4,7 vezes o valor).
  const ano = x.f('2023-01-01', '2024-01-01', 'selic');
  const esperado = x.SELIC['2023'].reduce((f, a) => f * Math.pow(1 + a / 100, 1 / 12), 1);
  assert.ok(Math.abs(ano - esperado) < 1e-9, ano + ' x ' + esperado);
  assert.ok(ano > 1.12 && ano < 1.15);
  // Meio mês = metade do expoente mensal.
  assert.ok(Math.abs(x.f('2024-01-01', '2024-01-16', 'selic') - Math.pow(1.1075, 15 / 31 / 12)) < 1e-9);
  // IPCA de 2 dias não vira o IPCA do ano inteiro.
  const doisDias = x.f('2024-06-01', '2024-06-03', 'ipca');
  assert.ok(Math.abs(doisDias - Math.pow(1 + x.IPCA['2024'] / 100, 2 / 366)) < 1e-9, String(doisDias));
  assert.equal(x.f('2024-03-10', '2024-03-10', 'selic'), 1);
  // Ano fora da tabela: recusa em vez de contar 0%.
  assert.throws(() => x.f('2024-12-01', '2025-02-01', 'ipca'), /2025/);
  assert.throws(() => x.f('2025-01-01', '2026-12-01', 'selic'), /2025/);
  // IGP-M, INPC e TR sem série real: recusa em vez de inventar.
  for (const idx of ['igpm', 'inpc', 'tr']) assert.throws(() => x.f('2023-01-01', '2023-06-01', idx), /série/i, idx);
  // A tela mostra a recusa em vez de um número.
  const tela = entre(IDX, 'function calcularEvolucaoDivida() {', '// Nome do tipo de cálculo');
  assert.match(tela, /try\s*\{[\s\S]*calcularFatorCorrecao[\s\S]*\}\s*catch/);
});
