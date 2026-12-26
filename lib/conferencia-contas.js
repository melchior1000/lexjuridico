'use strict';
// Refaz as contas escritas por extenso num laudo ou memorial: "R$ 10.000,00 + R$ 1.200,00 = R$ 11.200,00",
// "12% de R$ 10.000,00 = R$ 1.200,00", "R$ 10.000,00 x 1,0483 = R$ 10.483,00".
// Só acusa o que está escrito e não fecha. Conta que não está no texto não é inventada nem presumida.
const VALOR=String.raw`(?:R\$\s*)?\d{1,3}(?:\.\d{3})+(?:,\d+)?|(?:R\$\s*)?\d+(?:,\d+)?`;
const TERMO='(?:'+VALOR+String.raw`)(?:\s*%)?`;
const RX=new RegExp('('+TERMO+String.raw`)((?:\s*(?:\+|-|−|–|x|X|×|\*|÷|\/|de|sobre)\s*`+TERMO+String.raw`)+)\s*=\s*(R\$\s*(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?)`,'g');
const RX_PARTE=new RegExp(String.raw`\s*(\+|-|−|–|x|X|×|\*|÷|\/|de|sobre)\s*(`+TERMO+')','g');
const OP={'+':'+','-':'-','−':'-','–':'-',x:'*',X:'*','×':'*','*':'*',de:'*',sobre:'*','÷':'/','/':'/'};
function ler(t){
  const s=String(t),pct=/%\s*$/.test(s),dinheiro=/R\$/.test(s),limpo=s.replace(/[R$%\s]/g,''),casas=(limpo.split(',')[1]||'').length;
  const v=Number(limpo.replace(/\./g,'').replace(',','.'));
  // Fator arredondado na escrita (1,0483) carrega meia unidade da última casa de incerteza.
  return{pct,v:pct?v/100:v,erro:dinheiro||!casas?0:0.5*10**-casas/(pct?100:1)};
}
const real=n=>'R$ '+n.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
function conferirContas(texto){
  const contas=[],erros=[];
  const t0=String(texto||'');
  for(const m of t0.matchAll(RX)){
    // Sem R$ do lado esquerdo não é conta de dinheiro (ex.: "de 10/2024 a 12/2024 = R$ 500,00").
    if(!/R\$/.test(m[1]+m[2]))continue;
    // Pedaço de conta maior (parêntese, "fator" no meio): conferir só o fim acusaria conta certa.
    if(/[\d)]/.test(t0.slice(Math.max(0,m.index-80),m.index).split(/[:;\n]|\.\s/).pop()))continue;
    const termos=[{op:'+',...ler(m[1])}];
    for(const p of m[2].matchAll(RX_PARTE))termos.push({op:OP[p[1]],...ler(p[2])});
    // Primeiro multiplica e divide, depois soma e subtrai.
    const parcelas=[];
    for(const t of termos){
      if(t.op==='*'||t.op==='/'){
        const a=parcelas.pop(),v=t.op==='*'?a.v*t.v:a.v/t.v,rel=(a.v?a.erro/Math.abs(a.v):0)+(t.v?t.erro/Math.abs(t.v):0);
        parcelas.push({...a,v,erro:Math.abs(v)*rel});
      }else if(t.pct&&parcelas.length){
        // "R$ 100,00 + 2%" é acréscimo sobre o que já foi somado.
        const ate=parcelas.reduce((s,p)=>s+(p.op==='-'?-p.v:p.v),0);
        parcelas.push({...t,v:ate*t.v,erro:Math.abs(ate)*t.erro});
      }else parcelas.push({...t});
    }
    const certo=parcelas.reduce((s,p)=>s+(p.op==='-'?-p.v:p.v),0),folga=0.02+parcelas.reduce((s,p)=>s+p.erro,0),dito=ler(m[3]).v;
    if(!Number.isFinite(certo))continue;
    contas.push(m[0].trim());
    if(Math.abs(certo-dito)>folga)erros.push({conta:m[0].replace(/\s+/g,' ').trim(),escrito:real(dito),certo:real(certo)});
  }
  return{total:contas.length,erros,ok:erros.length===0};
}
module.exports={conferirContas};
