'use strict';
// Auditoria de citações de uma peça (tarefa 30): extrai TODAS as citações — julgados,
// súmulas, temas, artigos dos códigos, leis e números CNJ — numa lista obrigatória, e
// aponta erros objetivos que não dependem de IA:
//  - artigo além do último artigo do código (ex.: "art. 1.500 do CPC"; o CPC tem 1.072);
//  - número CNJ cujo dígito verificador não confere (número inexistente).
// Não afirma que um julgado é falso: isso exige conferir na fonte oficial.
// validarClassificacao() confere se a entrega da IA classificou cada citação da lista.
const {cnjValid,cnjCheckDigits,formatCnj}=require('./carteira-audit');

// Último artigo de cada código (texto original; artigos acrescidos com letra, ex. 1.071-A,
// não aumentam a numeração principal).
const ULTIMO_ARTIGO=Object.freeze({CPC:1072,CC:2046,CF:250,CDC:119,CTN:218,CLT:922,CPP:811,CP:361});
const NOME_CODIGO=[
  [/^c[óo]digo de processo civil$/i,'CPC'],[/^c[óo]digo civil$/i,'CC'],[/^constitui[çc][ãa]o(?: federal)?$/i,'CF'],
  [/^c[óo]digo de defesa do consumidor$/i,'CDC'],[/^c[óo]digo tribut[áa]rio nacional$/i,'CTN']
];
const num=s=>Number(String(s||'').replace(/\D/g,''));
const milhar=n=>Number(n).toLocaleString('pt-BR');
function codigo(nome){const t=String(nome||'').trim();for(const [rx,sigla] of NOME_CODIGO)if(rx.test(t))return sigla;return t.toUpperCase()}

// Julgados. Siglas longas aceitam qualquer caixa (RESP, resp); as curtas (RE, HC, MS, CC…)
// só na grafia oficial, para não confundir com palavras comuns.
const NUM_JULGADO=String.raw`\s*(?:n[º°o.]{1,2}\s*)?(\d{1,3}(?:\.\d{3})+|\d{2,7})(?:\s*([/-])\s*([A-Za-z]{2})(?![A-Za-zÀ-ú]))?`;
const PREFIXO=String.raw`(?:(?:AgInt|AgRg|EDcl)\s+n[oa]s?\s+)*`;
// Classe escrita por extenso vira a sigla oficial (a mais longa primeiro: "Agravo em Recurso Especial").
const POR_EXTENSO=[['Embargos de Diverg[êe]ncia em Recurso Especial','EREsp'],['Agravo em Recurso Especial','AREsp'],['Recurso Especial','REsp'],['Recurso Extraordin[áa]rio com Agravo','ARE'],['Recurso Extraordin[áa]rio','RE'],['A[çc][ãa]o Direta de Inconstitucionalidade','ADI']];
const RX_JULGADO_LONGO=new RegExp(String.raw`\b(`+PREFIXO+String.raw`(?:`+POR_EXTENSO.map(x=>x[0].replace(/ /g,String.raw`\s+`)).join('|')+String.raw`|REsp|AREsp|EREsp|ADI|ADPF|ADC))`+NUM_JULGADO,'gi');
const RX_JULGADO_CURTO=new RegExp(String.raw`\b(`+PREFIXO+String.raw`(?:RE|ARE|RMS|RHC|HC|MS|Rcl|CC|AI))`+NUM_JULGADO,'g');
const SIGLA=Object.freeze({agint:'AgInt',agrg:'AgRg',edcl:'EDcl',resp:'REsp',aresp:'AREsp',eresp:'EREsp',adi:'ADI',adpf:'ADPF',adc:'ADC',no:'no',na:'na',nos:'nos',nas:'nas'});
const classe=c=>{
  let t=String(c).trim().replace(/\s+/g,' ');
  for(const [rx,sigla] of POR_EXTENSO)t=t.replace(new RegExp(rx,'i'),sigla);
  return t.split(' ').map(w=>SIGLA[w.toLowerCase()]||w).join(' ');
};
const UFS=new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));
// "REsp 1.234.567 - RS" é UF; "REsp 1.234.567 - de relatoria" não é.
const ufDe=(sep,uf)=>!uf?'':sep==='-'&&!(uf===uf.toUpperCase()&&UFS.has(uf))?'':'/'+uf.toUpperCase();
// Número do TJMG (1.0000.25.123456-7/001).
const RX_TJMG=/\b1\.\d{4}\.\d{2}\.\d{6}-\d\/\d{3}\b/g;

// Singular, plural e lista: "Súmula 7/STJ", "Súmulas 5 e 7 do STJ", "Temas 1.095 e 1.132 do STJ".
const LISTA=n=>String.raw`(`+n+String.raw`(?:\s*(?:,|e)\s*`+n+String.raw`)*)`;
const CORTE=String.raw`(?:\s*(?:,?\s*(?:ambas|ambos|todas|todos)?\s*d[oa]\s+|\/\s*|-\s*|,\s*)(STJ|STF|TST|TSE|TNU|TCU)\b)?`;
const RX_SUMULA=new RegExp(String.raw`S[úu]mulas?\s+(Vinculantes?\s+)?(?:n?[º°o.s]{1,3}\s*)?`+LISTA(String.raw`\d{1,3}(?!\d|\.\d)`)+CORTE,'gi');
const RX_TEMA=new RegExp(String.raw`\bTemas?\s+(?:Repetitivos?\s+|de Repercuss[ãa]o Geral\s+)?(?:n?[º°o.s]{1,3}\s*)?`+LISTA(String.raw`(?:\d{1,2}\.\d{3}|\d{1,4})(?!\d)`)+CORTE,'gi');

// Artigos, no singular, no plural ou em intervalo: "art. 422 do CC", "arts. 341 e 1.500 do CPC",
// "arts. 141, 492 e 1.022 do CPC", "arts. 1.000 a 1.500 do CPC" (registra as duas pontas).
// Número inteiro (nunca só o começo: "art. 12345" é lido como 12345 e acusado).
const NUM_ART=String.raw`(?:\d{1,3}(?:\.\d{3})+|\d+)\s*(?:º|°)?`;
const CODIGOS=String.raw`(CPC|CDC|CTN|CLT|CPP|CC|CF|CP|C[óo]digo de Processo Civil|C[óo]digo de Defesa do Consumidor|C[óo]digo Tribut[áa]rio Nacional|C[óo]digo Civil|Constitui[çc][ãa]o(?: Federal)?)`;
const RX_ARTIGO=new RegExp(String.raw`\bart(?:igo)?s?\.?\s*(`+NUM_ART+String.raw`(?:\s*(?:,|e|a|at[ée])\s*`+NUM_ART+String.raw`)*)[^.;\n]{0,40}?\b(?:do|da)\s+`+CODIGOS+String.raw`\b`,'gi');
const RX_NUM_ART=/\d{1,3}(?:\.\d{3})+|\d+/g;
// Código antes do artigo: "CPC, art. 1.200".
const RX_CODIGO_ANTES=new RegExp(String.raw`\b`+CODIGOS+String.raw`(?:\/\d{2,4})?\s*,?\s*arts?\.?\s*(`+NUM_ART+String.raw`(?:\s*(?:,|e|a|at[ée])\s*`+NUM_ART+String.raw`)*)`,'gi');

const LEI=String.raw`(Lei\s+Complementar|LC|Decreto-Lei|DL|Lei)\s+(?:n[º°o.]{0,2}\s*)?(\d{1,2}\.\d{3}|\d{3,5})(?:\s*\/\s*(\d{4}|\d{2}))?`;
const RX_LEI=new RegExp(String.raw`\b`+LEI,'gi');
const RX_ARTIGO_DE_LEI=new RegExp(String.raw`\bart(?:igo)?s?\.?\s*(`+NUM_ART+String.raw`(?:\s*(?:,|e|a|at[ée])\s*`+NUM_ART+String.raw`)*)[^.;\n]{0,40}?\b(?:do|da)\s+`+LEI,'gi');
const siglaLei=t=>/complementar|^lc$/i.test(t)?'LC ':/decreto|^dl$/i.test(t)?'DL ':'Lei ';
// Último artigo, lido no Planalto em 25/12/2026. Lei fora desta lista não é acusada.
const ULTIMO_ARTIGO_DA_LEI=Object.freeze({'Lei 9514':42,'Lei 6830':42,'DL 167':80});
// Ano das leis federais mais citadas: "Lei 13.105/2016" não existe, o CPC é de 2015.
const ANO_DA_LEI=Object.freeze({'Lei 13105':2015,'Lei 10406':2002,'Lei 8078':1990,'Lei 9514':1997,'Lei 6830':1980,'Lei 8906':1994,'Lei 9099':1995,'Lei 11101':2005,
  'Lei 10931':2004,'Lei 8009':1990,'Lei 5172':1966,'Lei 8213':1991,'Lei 13988':2020,'Lei 9430':1996,'Lei 12016':2009,'Lei 11419':2006,'Lei 4829':1965,'Lei 14905':2024,'DL 167':1967});
const LOCAL=/^\s*,?\s*(?:do|de|da|deste|desse)\s+(?:munic|estado|distrito|DF\b)/i;
const SUMULA_STF_MAX=736; // a numeração comum do STF parou em 736; depois só há súmulas vinculantes

// CNJ com máscara, ou 20 dígitos seguidos só quando o texto diz processo, autos, feito ou CNJ
// ("nº" sozinho não basta: nota fiscal, código de barras e protocolo também têm 20 dígitos).
const RX_CNJ=/\b\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}\b/g;
const RX_CNJ_SEM_MASCARA=/\b(?:processo|autos|feito|cnj)\s*(?:n[º°o]\.?\s*)?(?:de\s+)?(\d{20})\b/gi;

function extrairCitacoes(texto){
  const t=String(texto||''),vistos=new Set(),out=[];
  const add=(tipo,chave,trecho,extra)=>{const k=tipo+'|'+chave;if(vistos.has(k))return;vistos.add(k);out.push({tipo,chave,trecho:String(trecho).trim().slice(0,160),...(extra?.local?{local:true}:{})})};
  for(const rx of [RX_JULGADO_LONGO,RX_JULGADO_CURTO])
    for(const m of t.matchAll(rx))add('julgado',classe(m[1])+' '+num(m[2])+ufDe(m[3],m[4]),m[0]);
  for(const m of t.matchAll(RX_TJMG))add('julgado','TJMG '+m[0],t.slice(Math.max(0,m.index-40),m.index+m[0].length));
  for(const m of t.matchAll(RX_SUMULA))for(const n of m[2].match(/\d+/g))add('sumula',m[1]?'Súmula Vinculante '+Number(n):'Súmula '+Number(n)+(m[3]?' '+m[3].toUpperCase():''),m[0]);
  for(const m of t.matchAll(RX_TEMA))for(const n of m[1].match(RX_NUM_ART))add('tema','Tema '+num(n)+(m[2]?' '+m[2].toUpperCase():''),m[0]);
  for(const m of t.matchAll(RX_ARTIGO)){
    const sigla=codigo(m[2]);
    for(const n of m[1].match(RX_NUM_ART)||[])add('artigo','art. '+num(n)+' '+sigla,m[0]);
  }
  for(const m of t.matchAll(RX_CODIGO_ANTES))for(const n of m[2].match(RX_NUM_ART)||[])add('artigo','art. '+num(n)+' '+codigo(m[1]),m[0]);
  for(const m of t.matchAll(RX_ARTIGO_DE_LEI)){
    const lei=siglaLei(m[2])+num(m[3])+(m[4]?'/'+m[4]:'');
    for(const n of m[1].match(RX_NUM_ART)||[])add('artigo_de_lei','art. '+num(n)+(lei.startsWith('DL')?' do ':' da ')+lei,m[0]);
  }
  for(const m of t.matchAll(RX_LEI))add('lei',siglaLei(m[1])+num(m[2])+(m[3]?'/'+m[3]:''),m[0],{local:LOCAL.test(t.slice(m.index+m[0].length,m.index+m[0].length+30))});
  for(const m of t.matchAll(RX_CNJ))add('cnj',formatCnj(m[0]),m[0]);
  for(const m of t.matchAll(RX_CNJ_SEM_MASCARA))add('cnj',formatCnj(m[1]),m[0]);
  return out;
}

function auditarCitacoes(texto){
  const citacoes=extrairCitacoes(texto),sinais=[];
  for(const c of citacoes){
    if(c.tipo==='artigo'){
      const [,n,sigla]=c.chave.match(/^art\. (\d+) (\w+)$/)||[];
      const max=ULTIMO_ARTIGO[sigla];
      if(max&&Number(n)>max)sinais.push({chave:c.chave,motivo:'artigo inexistente: o '+sigla+' tem '+milhar(max)+' artigos',trecho:c.trecho});
    }
    if(c.tipo==='artigo_de_lei'){
      const [,n,lei]=c.chave.match(/^art\. (\d+) d[oa] (\w+ \d+)/)||[],max=ULTIMO_ARTIGO_DA_LEI[lei];
      if(max&&Number(n)>max)sinais.push({chave:c.chave,motivo:'artigo inexistente: '+(lei.startsWith('DL')?'o ':'a ')+lei+' tem '+max+' artigos',trecho:c.trecho});
    }
    if(c.tipo==='lei'&&!c.local){
      const [,lei,ano]=c.chave.match(/^(\w+ \d+)\/(\d{2,4})$/)||[],certo=ANO_DA_LEI[lei];
      if(certo&&String(certo)!==ano&&String(certo).slice(2)!==ano)sinais.push({chave:c.chave,motivo:'ano errado: a '+lei+' federal é de '+certo,trecho:c.trecho});
    }
    if(c.tipo==='sumula'){
      const n=Number((c.chave.match(/^Súmula (\d+) STF$/)||[])[1]);
      if(n>SUMULA_STF_MAX)sinais.push({chave:c.chave,motivo:'súmula inexistente: as súmulas comuns do STF vão até a '+SUMULA_STF_MAX,trecho:c.trecho});
    }
    if(c.tipo==='julgado'){
      const uf=(c.chave.match(/\/([A-Z]{2})$/)||[])[1];
      if(uf&&!UFS.has(uf))sinais.push({chave:c.chave,motivo:'sigla de estado inexistente: '+uf,trecho:c.trecho});
    }
    if(c.tipo==='cnj'&&!cnjValid(c.chave))
      sinais.push({chave:c.chave,motivo:'número inexistente: o dígito verificador não confere (deveria ser '+cnjCheckDigits(c.chave)+')',trecho:c.trecho});
  }
  return{citacoes,sinais,total:citacoes.length};
}

// A entrega da IA termina com "CLASSIFICACAO_JSON: [{"chave":..., "classificacao":...}]".
// Sem ele, ou faltando citação, a auditoria fica incompleta. Erro objetivo do LEX tem de
// sair como ERRO_OBJETIVO.
const CLASSES=Object.freeze(['CONFIRMADA','FONTE_NAO_CONSULTADA','NAO_LOCALIZADA','CONTEUDO_DIVERGENTE','FORA_DE_CONTEXTO','ERRO_OBJETIVO']);
// textoAuditado: texto integral da peça; o "trecho" de cada erro objetivo tem de estar nele.
const normTrecho=s=>String(s||'').normalize('NFC').replace(/["“”'‘’]/g,'').replace(/\s+/g,' ').trim().toLowerCase();
function validarClassificacao(resultado,controle,textoAuditado){
  const texto=String(resultado||''),i=texto.lastIndexOf('CLASSIFICACAO_JSON:');
  if(i<0)return{ok:false,motivo:'a entrega não trouxe o bloco CLASSIFICACAO_JSON',faltando:(controle?.citacoes||[]).map(c=>c.chave),invalidas:[],erros_objetivos:[],achados_incompletos:[]};
  const resto=texto.slice(i),a=resto.indexOf('['),b=resto.lastIndexOf(']');
  let lista;
  try{lista=JSON.parse(resto.slice(a,b+1));if(!Array.isArray(lista))throw new Error('não é lista')}
  catch{return{ok:false,motivo:'o bloco CLASSIFICACAO_JSON não é uma lista válida',faltando:(controle?.citacoes||[]).map(c=>c.chave),invalidas:[],erros_objetivos:[],achados_incompletos:[]}}
  const dada=new Map(),itens=new Map();
  for(const item of lista)if(item&&typeof item.chave==='string'){dada.set(item.chave.trim(),String(item.classificacao||'').trim().toUpperCase());itens.set(item.chave.trim(),item);}
  const faltando=[],invalidas=[],erros_objetivos=[],achados_incompletos=[];
  const objetivos=new Set((controle?.sinais||[]).map(s=>s.chave));
  for(const c of controle?.citacoes||[]){
    const cls=dada.get(c.chave);
    if(!cls){faltando.push(c.chave);continue}
    if(!CLASSES.includes(cls)){invalidas.push(c.chave+' ('+cls+')');continue}
    if(objetivos.has(c.chave)){
      if(cls!=='ERRO_OBJETIVO'){erros_objetivos.push(c.chave);continue}
      // Achado do erro objetivo: trecho literal da peça e onde usar na nossa resposta.
      const it=itens.get(c.chave);
      const trecho=normTrecho(it?.trecho);
      const naPeca=textoAuditado==null||(trecho.length>=15&&normTrecho(textoAuditado).includes(trecho));
      if(!trecho||!String(it?.uso||'').trim()||!naPeca)achados_incompletos.push(c.chave);
    }
  }
  const ok=!faltando.length&&!invalidas.length&&!erros_objetivos.length&&!achados_incompletos.length;
  return{ok,motivo:ok?null:'classificação incompleta',faltando,invalidas,erros_objetivos,achados_incompletos};
}

module.exports={extrairCitacoes,auditarCitacoes,validarClassificacao,CLASSES,ULTIMO_ARTIGO,ULTIMO_ARTIGO_DA_LEI,ANO_DA_LEI};
