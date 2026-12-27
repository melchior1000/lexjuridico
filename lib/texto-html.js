'use strict';
// O Diário manda parte dos textos com os códigos de letra do HTML ("audi&ecirc;ncia"). Na tela isso
// aparece cru e, no leitor de prazo, esconde palavras com acento. Aqui viram letra. O resultado é
// texto: quem mostra na tela continua escapando.
const LETRAS={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ordm:'º',ordf:'ª',deg:'°',sect:'§',ndash:'–',mdash:'—',hellip:'…',lsquo:'‘',rsquo:'’',ldquo:'“',rdquo:'”',laquo:'«',raquo:'»',bull:'•',middot:'·',euro:'€',copy:'©',reg:'®',sup2:'²',sup3:'³',frac12:'½',times:'×',ccedil:'ç',Ccedil:'Ç',ntilde:'ñ',Ntilde:'Ñ'};
const MARCAS={acute:'\u0301',grave:'\u0300',circ:'\u0302',tilde:'\u0303',uml:'\u0308'};
function decodificarHtml(texto){
  const t=String(texto??'');
  if(!t.includes('&'))return t;
  return t.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}\d?));/gi,(tudo,dec,hex,nome)=>{
    if(dec||hex){const n=dec?Number(dec):parseInt(hex,16);return n===160?' ':n>=32&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):' '}
    if(Object.prototype.hasOwnProperty.call(LETRAS,nome))return LETRAS[nome];
    const m=/^([A-Za-z])(acute|grave|circ|tilde|uml)$/.exec(nome);
    return m?(m[1]+MARCAS[m[2]]).normalize('NFC'):tudo;
  });
}
module.exports={decodificarHtml};
