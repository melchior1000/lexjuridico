'use strict';
// Nome que chega de fora (nome do contato no WhatsApp, nome no Telegram, nome que a
// pessoa diz na conversa) vira nome de processo e aparece nas telas. Aqui ele perde
// o que poderia virar código na página: < > " ' ` e caracteres de controle
// (inclusive os que invertem a direção do texto). As telas também escapam; isto é
// a segunda trava, na entrada.
const PROIBIDOS = /[<>"'`\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g;

function limparNomeContato(valor, padrao = 'Contato', limite = 80) {
  const limpo = String(valor == null ? '' : valor)
    .replace(PROIBIDOS, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limite)
    .trim();
  return limpo || padrao;
}

module.exports = { limparNomeContato };
