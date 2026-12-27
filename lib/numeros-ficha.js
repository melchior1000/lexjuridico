'use strict';
// =====================================================================
// OS NÚMEROS DE UMA FICHA E O CASO A QUE ELA PERTENCE
// ---------------------------------------------------------------------
// Ficha feita à mão guarda o número como a pessoa anotou: completo, pela metade ("5000001-xx.2024..."),
// dois processos na mesma linha, o número antigo do tribunal, ou nenhum. O LEX tratava tudo como "1
// processo" e, como só procurava número completo, criava outra ficha quando o Diário trazia o processo e
// dizia que a primeira não tinha publicação. Aqui cada número vira uma linha, com o estado dele à vista.
// Nada é deduzido: número pela metade só se liga ao do Diário quando há um único que serve.
// =====================================================================
const {cnjValid,formatCnj}=require('./carteira-audit');
const digitos=v=>String(v||'').replace(/\D/g,'');
const plano=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const palavras=v=>plano(v).replace(/[^a-z0-9]+/g,' ').trim();

const CNJ=/(\d{7})\s?-?\s?(\d{2}|[xX?_*]{2})\.?(\d{4}|[xX?_*]{4})\.?(\d)\.?(\d{2})\.?(\d{4})(?!\d)/;
const ANTIGO=/\b\d\.\d{4}\.\d{2}\.\d{6}-\d(?:\/\d{3})?/; // número próprio do TJMG
const DE_OUTRO=/\b(vinculad[oa]|apens[oa]d?[oa]?|ligad[oa]|dependente|referente)\b/;
const ADMINISTRATIVO=/^\s*(\d{5}\.\d{6}\/\d{4}-\d{2}|auto\b|notificac|processo adm)/;
const PAPEIS=[[/^(ai|agravo de instrumento)\b/,'Agravo de instrumento'],[/^(agint|agravo interno)\b/,'Agravo interno'],[/^(ap|apc|apel\w*)\b/,'Apelação'],[/^(edcl|eds?|embargos de declaracao)\b/,'Embargos de declaração'],[/^(aresp|agravo em recurso especial)\b/,'Agravo em recurso especial'],[/^(resp|recurso especial)\b/,'Recurso especial'],[/^(re|recurso extraordinario)\b/,'Recurso extraordinário'],[/^(embargos)\b/,'Embargos à execução'],[/^(inquerito|ip)\b/,'Inquérito'],[/^(execucao)\b/,'Execução']];
function papelDe(antes){const t=palavras(antes);for(const [r,n] of PAPEIS)if(r.test(t))return n;return null}

// estado: completo | incompleto | invalido | antigo | administrativo | falta
function numerosDaFicha(p){
  const texto=String(p?.numero||'').trim(),out=[],confirmar=new Set((Array.isArray(p?.numeros_a_confirmar)?p.numeros_a_confirmar:[]).map(digitos));
  const nota=x=>out.push({cnj:null,parte:null,papel:null,confirmar:false,...x});
  for(const pedaco of texto.split(/\s+[\/|]\s+|\s*;\s*|\n+/).map(x=>x.trim()).filter(Boolean)){
    const m=pedaco.match(CNJ);
    if(m){
      const antes=pedaco.slice(0,m.index);
      if(DE_OUTRO.test(plano(antes))){nota({numero:null,estado:'falta',texto:pedaco});continue}
      const inteiro=/^\d{2}$/.test(m[2])&&/^\d{4}$/.test(m[3]),cnj=inteiro?m.slice(1).join(''):null;
      if(cnj)nota({numero:formatCnj(cnj),estado:cnjValid(cnj)?'completo':'invalido',cnj:cnjValid(cnj)?cnj:null,papel:papelDe(antes),confirmar:confirmar.has(cnj)});
      else nota({numero:m[0],estado:'incompleto',parte:{seq:m[1],dv:/^\d{2}$/.test(m[2])?m[2]:null,ano:/^\d{4}$/.test(m[3])?m[3]:null,justica:m[4],tribunal:m[5],origem:m[6]},papel:papelDe(antes)});
      continue;
    }
    const a=pedaco.match(ANTIGO);if(a){nota({numero:a[0],estado:'antigo',papel:papelDe(pedaco.slice(0,a.index))});continue}
    if(ADMINISTRATIVO.test(plano(pedaco))){nota({numero:pedaco.slice(0,60),estado:'administrativo'});continue}
    const d=digitos(pedaco);if(d.length===20&&cnjValid(d)){nota({numero:formatCnj(d),estado:'completo',cnj:d,confirmar:confirmar.has(d)});continue}
    if(!out.some(x=>x.estado==='falta'))nota({numero:null,estado:'falta',texto:pedaco.slice(0,80)});
  }
  return out.length?out:[{numero:null,estado:'falta',cnj:null,parte:null,papel:null,confirmar:false}];
}
const serve=(parte,cnj)=>parte&&cnj.length===20&&cnj.slice(0,7)===parte.seq&&(!parte.dv||cnj.slice(7,9)===parte.dv)&&(!parte.ano||cnj.slice(9,13)===parte.ano)&&cnj[13]===parte.justica&&cnj.slice(14,16)===parte.tribunal&&cnj.slice(16)===parte.origem;

// De quem é cada processo: número completo -> ficha. A ficha feita à mão manda sobre a que o próprio LEX
// criou do Diário; quando as duas falam do mesmo processo, a do LEX é a repetida.
function donosDosNumeros(processos,cnjs=[]){
  const donos=new Map(),repetidas=new Map(),partes=[],todos=new Set(cnjs);
  const maoPrimeiro=[...(processos||[])].filter(Boolean).sort((a,b)=>(a.origem_cadastro==='diario')-(b.origem_cadastro==='diario'));
  for(const p of maoPrimeiro)for(const n of numerosDaFicha(p)){
    if(n.cnj){todos.add(n.cnj);const d=donos.get(n.cnj);if(!d)donos.set(n.cnj,{ficha:p,numero:n});else if(d.ficha!==p&&p.origem_cadastro==='diario')repetidas.set(String(p.id),d.ficha)}
    else if(n.parte)partes.push({ficha:p,numero:n});
  }
  for(const x of partes){
    const achados=[...todos].filter(c=>serve(x.numero.parte,c));if(achados.length!==1)continue;
    const c=achados[0],d=donos.get(c);
    if(d&&d.ficha.origem_cadastro!=='diario')continue; // já é de outra ficha feita à mão
    if(d)repetidas.set(String(d.ficha.id),x.ficha);
    donos.set(c,{...x,achado:c});x.numero.achado=c;
  }
  return{donos,repetidas};
}

// O caso: fichas do mesmo assunto que a pessoa já agrupou ("grupo"), quando o nome do grupo está no nome de
// alguma delas. Grupo que é só um tipo de assunto ("Tributário", "Família") não junta ninguém.
function casosDasFichas(processos){
  const nomes=new Map();
  for(const p of processos||[]){const g=palavras(p?.grupo);if(g&&palavras(p?.nome).includes(g))nomes.set(g,String(p.grupo).trim())}
  return nomes;
}
const casoDa=(p,casos)=>{const g=palavras(p?.grupo);return g&&casos.has(g)?g:null};
// Nome da parte contrária que começa com o nome do caso ("Loja Exemplo" em "Loja Exemplo Ltda").
const casoPelaParte=(nome,casos)=>{const n=palavras(nome)+' ';let melhor=null;for(const g of casos.keys())if(g.length>3&&n.startsWith(g+' ')&&(!melhor||g.length>melhor.length))melhor=g;return melhor};

// O que dizer da ficha que o Diário não trouxe. Só fala em "sem publicação" quando dava para procurar.
function semPublicacao(n,{desde}={}){
  const br=/^\d{4}-\d{2}-\d{2}$/.test(String(desde||''))?desde.slice(8,10)+'/'+desde.slice(5,7)+(desde.slice(0,4)!==String(new Date().getFullYear())?'/'+desde.slice(0,4):''):null;
  return n.estado==='incompleto'?'Número incompleto: o LEX não consegue procurar no Diário'
    :n.estado==='invalido'?'O número não confere: falta corrigir para o LEX procurar'
    :n.estado==='falta'?'Falta o número do processo'
    :n.estado==='antigo'?'Número antigo do tribunal: falta o número único'
    :n.estado==='administrativo'?'Processo administrativo: não sai neste Diário'
    :n.confirmar?'Número das anotações, a confirmar'
    :'Sem publicação'+(br?' desde '+br:' no período lido');
}
module.exports={numerosDaFicha,donosDosNumeros,casosDasFichas,casoDa,casoPelaParte,semPublicacao,palavras,plano,digitos};
