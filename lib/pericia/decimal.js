'use strict';
// Núcleo decimal proprietário do LEX Pericial.
//
// Regras:
// - valores em ponto fixo com 40 casas (BigInt), sem número de ponto flutuante em cálculo;
// - nenhuma entrada é arredondada em silêncio: mais de 40 casas é recusado;
// - todo arredondamento é explícito (modo obrigatório) e documentado no resultado;
// - raiz e potência fracionária são certificadas: a raiz inteira é verificada por
//   y^n <= N < (y+1)^n antes de ser aceita.
// Conferido contra implementação independente (Python decimal) em
// test/fixtures/pericia-decimal-oraculo.json (gerado por scripts/pericia/oraculo_decimal.py).

const CASAS = 40;
const ESCALA = 10n ** BigInt(CASAS);
const GUARDA = 10;
const MODOS = Object.freeze(['HALF_UP', 'HALF_EVEN', 'DOWN', 'UP']);
const LIMITE_EXPOENTE = 4000;

function falhar(mensagem) {
  throw new Error(mensagem);
}

function modoValido(modo) {
  if (!MODOS.includes(modo)) falhar('Modo de arredondamento obrigatório: ' + MODOS.join(', '));
  return modo;
}

function abs(n) {
  return n < 0n ? -n : n;
}

// Divisão inteira n/d (d > 0) com arredondamento explícito; funciona para n negativo.
function dividir(n, d, modo) {
  modoValido(modo);
  if (typeof n !== 'bigint' || typeof d !== 'bigint' || d <= 0n) falhar('Divisão inválida');
  const negativo = n < 0n;
  const a = abs(n);
  let q = a / d;
  const r = a % d;
  if (r !== 0n) {
    const dobro = r * 2n;
    if (modo === 'UP') q += 1n;
    else if (modo === 'HALF_UP' && dobro >= d) q += 1n;
    else if (modo === 'HALF_EVEN' && (dobro > d || (dobro === d && q % 2n === 1n))) q += 1n;
  }
  return negativo ? -q : q;
}

// Texto decimal -> unidades na escala de 40 casas. Exato ou recusado.
function ler(texto) {
  if (typeof texto !== 'string' || !/^-?\d{1,30}(\.\d{1,40})?$/.test(texto)) {
    falhar('Decimal deve ser texto com até 40 casas (ex.: "0.0125")');
  }
  const negativo = texto.startsWith('-');
  const [inteiro, fracao = ''] = (negativo ? texto.slice(1) : texto).split('.');
  const unidades = BigInt(inteiro) * ESCALA + BigInt(fracao.padEnd(CASAS, '0'));
  return negativo ? -unidades : unidades;
}

// Unidades -> texto. Sem "casas", devolve o valor exato (40 casas, zeros à direita removidos).
function escrever(unidades, casas, modo) {
  if (typeof unidades !== 'bigint') falhar('Valor interno inválido');
  let valor = unidades;
  let digitos = CASAS;
  if (casas !== undefined) {
    if (!Number.isSafeInteger(casas) || casas < 0 || casas > CASAS) falhar('Casas inválidas');
    valor = dividir(unidades, 10n ** BigInt(CASAS - casas), modo);
    digitos = casas;
  }
  const negativo = valor < 0n;
  const texto = abs(valor).toString().padStart(digitos + 1, '0');
  let inteiro = texto.slice(0, texto.length - digitos);
  let fracao = texto.slice(texto.length - digitos);
  if (casas === undefined) fracao = fracao.replace(/0+$/, '');
  inteiro = inteiro || '0';
  const corpo = fracao ? inteiro + '.' + fracao : inteiro;
  return (negativo && valor !== 0n ? '-' : '') + corpo;
}

const UM = ESCALA;

function somar(a, b) {
  return a + b;
}

function subtrair(a, b) {
  return a - b;
}

function multiplicar(a, b, modo) {
  return dividir(a * b, ESCALA, modo);
}

function dividirDecimal(a, b, modo) {
  if (b === 0n) falhar('Divisão por zero');
  const negativo = (a < 0n) !== (b < 0n);
  const q = dividir(abs(a) * ESCALA, abs(b), modo);
  return negativo ? -q : q;
}

// Fração exata p/q (inteiros) -> unidades.
function razao(p, q, modo) {
  if (typeof p !== 'bigint' || typeof q !== 'bigint' || q === 0n) falhar('Razão inválida');
  const negativo = (p < 0n) !== (q < 0n);
  const r = dividir(abs(p) * ESCALA, abs(q), modo);
  return negativo ? -r : r;
}

function mdc(a, b) {
  a = abs(a);
  b = abs(b);
  while (b) [a, b] = [b, a % b];
  return a;
}

// Raiz n-ésima inteira por baixo: maior y com y^n <= N. Certificada.
// "estimativa" (opcional) só acelera: é usada apenas se estiver comprovadamente acima da raiz.
function raizInteira(N, n, estimativa) {
  if (N < 0n || n < 1n) falhar('Raiz inválida');
  if (N < 2n || n === 1n) return N;
  // Newton decrescente a partir de um valor acima da raiz.
  const bits = BigInt(N.toString(2).length);
  let y = 1n << ((bits + n - 1n) / n + 1n);
  if (typeof estimativa === 'bigint' && estimativa > 0n && estimativa < y && estimativa ** n > N) y = estimativa;
  for (let guarda = 0; guarda < 100000; guarda++) {
    const proximo = ((n - 1n) * y + N / y ** (n - 1n)) / n;
    if (proximo >= y) break;
    y = proximo;
  }
  while (y ** n > N) y -= 1n;
  while ((y + 1n) ** n <= N) y += 1n;
  if (!(y ** n <= N && (y + 1n) ** n > N)) falhar('Raiz não certificada');
  return y;
}

// x^(p/q) para x > 0, com p >= 0 e q >= 1 inteiros. Calcula em 50 casas e arredonda
// uma única vez para 40. Expoentes acima do limite são recusados.
function potenciaFracionaria(x, p, q, modo) {
  modoValido(modo);
  if (typeof x !== 'bigint' || x <= 0n) falhar('Base deve ser positiva');
  p = BigInt(p);
  q = BigInt(q);
  if (p < 0n || q < 1n) falhar('Expoente inválido');
  const g = mdc(p, q) || 1n;
  p /= g;
  q /= g;
  if (p > BigInt(LIMITE_EXPOENTE) || q > BigInt(LIMITE_EXPOENTE)) falhar('Expoente acima do limite suportado');
  if (p === 0n) return UM;
  const escalaFina = 10n ** BigInt(CASAS + GUARDA);
  // x^p = x^p / ESCALA^p ; resultado * escalaFina = raiz_q(x^p * escalaFina^q / ESCALA^p)
  const numerador = x ** p * escalaFina ** q;
  const denominador = ESCALA ** p;
  const radicando = numerador / denominador; // piso: floor(raiz(piso(z))) = floor(raiz(z))
  const raizFina = raizInteira(radicando, q, estimativaAcima(x, p, q, escalaFina));
  // A raiz por baixo tem erro menor que 10^-50; o arredondamento para 40 casas só
  // poderia divergir do valor exato se este caísse a menos de 10^-50 de um ponto de empate.
  return dividir(raizFina, 10n ** BigInt(GUARDA), modo);
}

// Estimativa em ponto flutuante usada SOMENTE como ponto de partida do Newton; o resultado
// é certificado em inteiros. Devolve undefined se a estimativa não for confiável.
function estimativaAcima(x, p, q, escalaFina) {
  const base = Number(x) / Number(ESCALA);
  const aproximado = Math.pow(base, Number(p) / Number(q));
  if (!Number.isFinite(aproximado) || aproximado <= 0 || aproximado > 1e15) return undefined;
  const mantissa = BigInt(Math.ceil(aproximado * 1e15 * (1 + 1e-9)) + 1);
  return mantissa * escalaFina / 10n ** 15n + 1n;
}

function potenciaInteira(x, k, modo) {
  return potenciaFracionaria(x, k, 1, modo);
}

// ---- Taxas e fatores ----

function taxa(texto) {
  const t = ler(texto);
  if (t <= -UM) falhar('Taxa deve ser maior que -100%');
  return t;
}

// Taxa equivalente: (1+i)^(p/q) - 1. Ex.: mensal->anual p=12,q=1; anual->mensal p=1,q=12.
function taxaEquivalente(taxaTexto, p, q, modo) {
  const fator = potenciaFracionaria(UM + taxa(taxaTexto), p, q, modo);
  return escrever(fator - UM);
}

// Fator de juros compostos pro rata: (1+i)^(dias/diasDoPeriodo).
function fatorComposto(taxaTexto, dias, diasDoPeriodo, modo) {
  inteiroNaoNegativo(dias, 'dias');
  inteiroPositivo(diasDoPeriodo, 'diasDoPeriodo');
  return escrever(potenciaFracionaria(UM + taxa(taxaTexto), dias, diasDoPeriodo, modo));
}

// Fator de juros simples pro rata: 1 + i * dias / diasDoPeriodo (exato até o arredondamento final).
function fatorSimples(taxaTexto, dias, diasDoPeriodo, modo) {
  inteiroNaoNegativo(dias, 'dias');
  inteiroPositivo(diasDoPeriodo, 'diasDoPeriodo');
  const i = taxa(taxaTexto);
  return escrever(UM + dividir(i * BigInt(dias), BigInt(diasDoPeriodo), modo));
}

// Centavos (texto inteiro) x fator (texto) -> centavos, com arredondamento explícito.
function aplicarFator(centavosTexto, fatorTexto, modo) {
  const c = centavos(centavosTexto);
  const f = ler(fatorTexto);
  return String(dividir(c * f, ESCALA, modo));
}

// Juros em centavos: base x (fator - 1).
function jurosEmCentavos(centavosTexto, fatorTexto, modo) {
  const c = centavos(centavosTexto);
  const f = ler(fatorTexto);
  return String(dividir(c * (f - UM), ESCALA, modo));
}

function centavos(texto) {
  if (typeof texto !== 'string' || !/^-?(0|[1-9]\d{0,17})$/.test(texto)) falhar('Centavos devem ser texto inteiro');
  return BigInt(texto);
}

function inteiroNaoNegativo(v, nome) {
  if (!Number.isSafeInteger(v) || v < 0) falhar(nome + ' deve ser inteiro não negativo');
}

function inteiroPositivo(v, nome) {
  if (!Number.isSafeInteger(v) || v < 1) falhar(nome + ' deve ser inteiro positivo');
}

module.exports = Object.freeze({
  CASAS, ESCALA, MODOS, LIMITE_EXPOENTE,
  dividir, ler, escrever, somar, subtrair, multiplicar, dividirDecimal, razao,
  raizInteira, potenciaFracionaria, potenciaInteira,
  taxaEquivalente, fatorComposto, fatorSimples, aplicarFator, jurosEmCentavos
});
