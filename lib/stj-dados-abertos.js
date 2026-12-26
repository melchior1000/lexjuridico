'use strict';
// Leitura das bases abertas e oficiais do STJ (sem IA, sem chave e sem custo):
//  - temas.csv e processos.csv: repetitivos (tese, situação, relator, processo principal);
//  - espelhos de acórdãos: um arquivo por órgão julgador e por mês, desde maio de 2022;
//  - verbetes das súmulas: PDF com o texto de todas, inclusive as canceladas.
// Formato conferido em 25/12/2026. O portal não lista tudo: decisão monocrática e acórdão anterior a
// maio de 2022 (fora os repetitivos) não estão aqui. Falha de rede é "não consultei", nunca "não existe".
const {extractPdfText}=require('./document-reader');
const BASE='https://dadosabertos.web.stj.jus.br/dataset/';
const PASTA=BASE+'4238da2f-c07b-4c1a-b345-4402accacdcf/resource/';
const URLS=Object.freeze({
  temas:PASTA+'df29da13-7d6b-41ba-ad96-cd1a5bbd191c/download/temas.csv',
  processos:PASTA+'7ed21202-0049-4fcb-aa7c-48d810d3c499/download/processos.csv',
  sumulas:'https://www.stj.jus.br/docs_internet/jurisprudencia/tematica/download/SU/Verbetes/VerbetesSTJ_asc.pdf',
  orgao:slug=>BASE+'espelhos-de-acordaos-'+slug
});
const ORGAOS=Object.freeze({'primeira-turma':'Primeira Turma','segunda-turma':'Segunda Turma','terceira-turma':'Terceira Turma','quarta-turma':'Quarta Turma','quinta-turma':'Quinta Turma','sexta-turma':'Sexta Turma','primeira-secao':'Primeira Seção','segunda-secao':'Segunda Seção','terceira-secao':'Terceira Seção','corte-especial':'Corte Especial'});
const PRIMEIRO_MES='2022-05',MB=1024*1024;
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
const ORDINAL=['primeir','segund','terceir','quart','quint','sext'];
// "3ª Turma", "Terceira Turma", "T3", "S2", "CE" → 'terceira-turma'…
function slugDoOrgao(texto){
  const t=norm(texto);
  if(/corte especial|^ce$/.test(t))return'corte-especial';
  const sigla=t.match(/^([ts])([1-6])$/);
  const tipo=sigla?(sigla[1]==='t'?'turma':'secao'):(t.match(/\b(turma|secao)\b/)||[])[1];if(!tipo)return null;
  let n=sigla?Number(sigla[2]):Number((t.match(/\b([1-6])\s*[ªa]?\s*(?:turma|secao)/)||[])[1])||0;
  if(!n)n=ORDINAL.findIndex(o=>new RegExp('\\b'+o+'[ao] '+tipo).test(t))+1;
  if(!n||(tipo==='secao'&&n>3))return null;
  return['primeira','segunda','terceira','quarta','quinta','sexta'][n-1]+'-'+tipo;
}
const hostSTJ=u=>{try{const x=new URL(u);return x.protocol==='https:'&&/(^|\.)stj\.jus\.br$/.test(x.hostname)}catch{return false}};
const falha=(m,code='FONTE_FORA_DO_AR')=>Object.assign(new Error(m),{code});
async function baixar(url,{fetchImpl=globalThis.fetch,timeoutMs=90000,maxBytes=80*MB}={}){
  if(!hostSTJ(url))throw falha('Endereço fora do site do STJ.','ENDERECO_RECUSADO');
  const c=new AbortController(),t=setTimeout(()=>c.abort(),timeoutMs);
  try{
    const r=await fetchImpl(url,{signal:c.signal,headers:{'User-Agent':'LEX/1.0 (consulta a dados abertos)'}});
    if(!r?.ok)throw falha('O site do STJ respondeu com erro '+(r?.status||'')+'.');
    if(r.url&&!hostSTJ(r.url))throw falha('O site do STJ desviou para outro endereço.','ENDERECO_RECUSADO');
    if(Number(r.headers?.get?.('content-length'))>maxBytes)throw falha('Arquivo do STJ grande demais para ler agora.');
    const b=Buffer.from(await r.arrayBuffer());
    if(b.length>maxBytes)throw falha('Arquivo do STJ grande demais para ler agora.');
    return b;
  }catch(e){throw typeof e.code==='string'&&/^(FONTE|ENDERECO)_/.test(e.code)?e:falha(e.name==='AbortError'?'O site do STJ demorou demais para responder.':'Não consegui falar com o site do STJ.')}
  finally{clearTimeout(t)}
}
function decodificar(b){try{return new TextDecoder('utf-8',{fatal:true}).decode(b)}catch{return new TextDecoder('latin1').decode(b)}}
// CSV com aspas, vírgula e quebra de linha dentro do campo. Uma linha por vez: o arquivo tem vários megas e o servidor é pequeno.
function* linhasCsv(texto){
  const t=String(texto||''),n=t.length;let i=t.charCodeAt(0)===0xfeff?1:0,linha=[];
  while(i<n){
    let v;
    if(t[i]==='"'){let f=i+1;for(;;){f=t.indexOf('"',f);if(f<0){f=n;break}if(t[f+1]==='"'){f+=2;continue}break}v=t.slice(i+1,f).replace(/""/g,'"');i=f+1;while(i<n&&t[i]!==','&&t[i]!=='\n')i++}
    else{let f=i;while(f<n&&t[f]!==','&&t[f]!=='\n')f++;v=t.slice(i,f);i=f}
    linha.push(v.trim());
    if(i>=n||t[i]==='\n'){yield linha;linha=[]}else if(i===n-1)linha.push('');
    i++;
  }
  if(linha.length)yield linha;
}
function* registrosCsv(texto){let cab=null;for(const l of linhasCsv(texto)){if(!cab){cab=l;continue}if(l.length>1)yield Object.fromEntries(cab.map((k,i)=>[k,l[i]||'']))}}
const lerCsv=texto=>[...registrosCsv(texto)];
// Um pedaço de texto grande segura o texto inteiro na memória; a cópia solta.
const copia=s=>s?Buffer.from(String(s)).toString('utf8'):s;
const digitos=s=>String(s||'').replace(/\D/g,'');
// No arquivo, repetitivo vem com o tipo vazio; "Controvérsia 24" é outra coisa e não pode virar Tema 24.
const eTema=r=>!r.tipoPrecedente||/^tema|repetitiv/i.test(r.tipoPrecedente);
function lerTemas(csvTemas,csvProcessos){
  const mapa=new Map();let conferido=false;
  for(const r of registrosCsv(csvTemas)){
    if(!conferido){if(!('numeroPrecedente'in r)||!('teseFirmada'in r)||!('sequencialPrecedente'in r))break;conferido=true}
    if(!eTema(r))continue;
    const n=String(Number(digitos(r.numeroPrecedente)));if(n==='0'||mapa.has(n))continue;
    const slug=slugDoOrgao(r.orgaoJulgador);
    mapa.set(n,{numero:n,seq:r.sequencialPrecedente,situacao:copia(r.situacao)||null,questao:copia(r.questaoSubmetidaAJulgamento)||'',tese:copia(r.teseFirmada)||'',orgao:slug?ORGAOS[slug]:null,
      data_afetacao:r.dataPrimeiraAfetacao||null,data_julgamento:r.dataJulgamento||null,data_publicacao:r.dataPublicacaoAcordao||null,processos:[],url:urlDoTema(n)});
  }
  if(!conferido)throw falha('O arquivo de temas do STJ mudou de formato.','FORMATO_MUDOU');
  const porSeq=new Map([...mapa.values()].map(t=>[t.seq,t]));
  for(const p of registrosCsv(csvProcessos||'')){
    const t=porSeq.get(p.sequencialPrecedente);if(!t||!eTema(p))continue;
    const m=String(p.Processo||'').match(/^\s*([A-Za-z]+(?:\s+n[oa]s?\s+[A-Za-z]+)*)\s*([\d.]+)/);if(!m)continue;
    t.processos.push({classe:m[1],numero:digitos(m[2]),registro:digitos(p.numeroRegistro)||null,uf:(String(p.Processo).match(/\/([A-Z]{2})\b/)||[])[1]||p.origemUF||null,relator:copia(p.ministroRelator)||null,data_julgamento:p.dataJulgamento||null,data_publicacao:p.dataPbulicacaoAcordao||p.dataPublicacaoAcordao||null,principal:/^(s|sim|true|1)$/i.test(p.leadingCase||'')});
  }
  return mapa;
}
const urlDoTema=n=>'https://processo.stj.jus.br/repetitivos/temas_repetitivos/pesquisa.jsp?novaConsulta=true&tipo_pesquisa=T&cod_tema_inicial='+n+'&cod_tema_final='+n;
const data8=s=>{const m=digitos(s).match(/^(\d{4})(\d{2})(\d{2})/);return m?m[1]+'-'+m[2]+'-'+m[3]:null};
const dataBR=s=>{const m=String(s||'').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);return m?m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0'):null};
function doEspelho(e,url){
  const slug=slugDoOrgao(e.nomeOrgaoJulgador);
  return{tribunal:'STJ',classe:e.siglaClasse||null,numero:digitos(e.numeroProcesso),registro:digitos(e.numeroRegistro)||null,orgao:slug?ORGAOS[slug]:e.nomeOrgaoJulgador||null,relator:e.ministroRelator||null,
    data_julgamento:data8(e.dataDecisao),data_publicacao:dataBR(e.dataPublicacao),ementa:e.ementa||'',tese:e.teseJuridica||'',decisao:e.decisao||'',tema:e.tema||null,notas:e.notas||'',complemento:e.informacoesComplementares||'',
    legislacao:(Array.isArray(e.referenciasLegislativas)?e.referenciasLegislativas:[e.referenciasLegislativas]).filter(Boolean).map(String),url};
}
// Tira do arquivo só o acórdão procurado, sem montar os milhares de registros na memória (servidor pequeno).
function registrosNoArquivo(texto,numero){
  const out=[],alvo=new RegExp('"numeroProcesso"\\s*:\\s*"0*'+digitos(numero)+'"','g');
  for(const m of texto.matchAll(alvo)){
    const ini=inicioDoObjeto(texto,m.index);if(ini<0)continue;
    const fim=fimDoObjeto(texto,ini);if(fim<0)continue;
    try{out.push(JSON.parse(texto.slice(ini,fim+1)))}catch{/* registro cortado: ignora */}
  }
  return out;
}
function inicioDoObjeto(t,pos){let i=pos;for(let k=0;k<400;k++){i=t.lastIndexOf('{',i-1);if(i<0)return-1;if(/^\{\s*"[A-Za-z]+"\s*:/.test(t.slice(i,i+60)))return i}return-1}
function fimDoObjeto(t,ini){let n=0,s=false;for(let i=ini;i<t.length;i++){const c=t[i];if(s){if(c==='\\')i++;else if(c==='"')s=false;continue}if(c==='"')s=true;else if(c==='{')n++;else if(c==='}'&&--n===0)return i}return-1}
// Cada verbete começa em "SÚMULA n VEJA MAIS" e termina num parêntese com órgão e data, que o STJ escreve de
// vários jeitos. O texto é sempre lido; órgão ou data que não der para ler fica vazio, e vazio não acusa ninguém.
function lerSumulas(texto){
  const t=String(texto||'').replace(/\s+/g,' '),mapa=new Map(),inicios=[...t.matchAll(/S[ÚU]MULA\s+(\d{1,4})\s*(\([^)]{0,60}\))?\s*VEJA MAIS\s*/gi)];
  inicios.forEach((m,i)=>{
    const n=String(Number(m[1])),bloco=t.slice(m.index+m[0].length,inicios[i+1]?.index??t.length),p=[...bloco.matchAll(/\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)].find(x=>/\d{1,2}\/\d{1,2}\/\d{4}/.test(x[1])&&/SE[ÇC][ÃA]O|CORTE ESPECIAL|julgad/i.test(x[1]));
    const verbete=(p?bloco.slice(0,p.index):bloco.slice(0,1500)).trim(),ref=p?p[1]:'',slug=slugDoOrgao(ref);if(!verbete||mapa.has(n))return;
    mapa.set(n,{numero:n,texto:verbete,orgao:slug?ORGAOS[slug]:null,data_julgamento:dataBR((ref.match(/julgad[oa]\s*(?:em)?\s*(\d{1,2}\/\d{1,2}\/\d{4})/i)||[])[1]),data_publicacao:dataBR((ref.match(/DJ[eEnN]*\s*(?:de|em)?\s*(\d{1,2}\/\d{1,2}\/\d{4})/)||[])[1]),cancelada:/CANCELAD/i.test(m[2]||''),url:URLS.sumulas});
  });
  return mapa;
}
const mesMais=(m,n)=>{const[a,b]=m.split('-').map(Number),d=new Date(Date.UTC(a,b-1+n,1));return d.toISOString().slice(0,7)};

// Um leitor por servidor: guarda em memória o que é pequeno (temas, súmulas, lista de arquivos).
function criarLeitorSTJ({fetchImpl,agora=Date.now,validadeMs=12*3600*1000,pdfParser}={}){
  const cache=new Map();let aberto=null; // último arquivo de acórdãos lido: vale para a citação seguinte do mesmo mês
  const guardar=async(k,ler)=>{const c=cache.get(k);if(c&&agora()-c.em<validadeMs)return c.v;const v=await ler();cache.set(k,{v,em:agora()});return v};
  const pegar=(u,o)=>baixar(u,{fetchImpl,...o});
  const temas=()=>guardar('temas',async()=>lerTemas(decodificar(await pegar(URLS.temas)),decodificar(await pegar(URLS.processos))));
  const sumulas=()=>guardar('sumulas',async()=>{
    const r=await extractPdfText(await pegar(URLS.sumulas),pdfParser?{parser:pdfParser}:{}),m=lerSumulas(r.text);
    if(!m.size)throw falha('Não consegui ler o arquivo de súmulas do STJ.','FORMATO_MUDOU');return m});
  // [{mes:'2024-11', url}] do mais novo para o mais antigo.
  const arquivos=slug=>guardar('arquivos:'+slug,async()=>{
    if(!ORGAOS[slug])throw falha('Órgão desconhecido.','ENDERECO_RECUSADO');
    const pagina=decodificar(await pegar(URLS.orgao(slug))),mapa=new Map();
    for(const m of pagina.matchAll(/https:\/\/dadosabertos\.web\.stj\.jus\.br\/dataset\/[0-9a-f-]{36}\/resource\/[0-9a-f-]{36}\/download\/(\d{4})(\d{2})\d{2}\.json/g))mapa.set(m[1]+'-'+m[2],m[0]);
    if(!mapa.size)throw falha('A página de acórdãos do STJ mudou de formato.','FORMATO_MUDOU');
    return[...mapa].map(([mes,url])=>({mes,url})).sort((a,b)=>b.mes.localeCompare(a.mes))});
  // Procura o acórdão pelo número, no órgão e nos meses seguintes ao julgamento (o espelho sai depois).
  async function acharAcordao({numero,orgao,data,meses=4}){
    const slug=slugDoOrgao(orgao),mes=String(data||'').slice(0,7);
    if(!slug||!/^\d{4}-\d{2}$/.test(mes))return{situacao:'sem_dados',consultados:[]};
    if(mes<PRIMEIRO_MES)return{situacao:'antes_da_base',consultados:[]};
    const quer=Array.from({length:meses},(_,i)=>mesMais(mes,i)),lista=(await arquivos(slug)).filter(a=>quer.includes(a.mes)).reverse(),consultados=[];
    for(const a of lista){
      if(aberto?.url!==a.url){aberto=null;aberto={url:a.url,texto:decodificar(await pegar(a.url))}}
      const texto=aberto.texto;consultados.push(a.mes);
      const achados=registrosNoArquivo(texto,numero).map(e=>doEspelho(e,a.url));
      if(achados.length)return{situacao:'achado',acordaos:achados,consultados};
    }
    return{situacao:consultados.length?'nao_achado':'sem_arquivo',consultados};
  }
  // Um registro por vez, para não montar o mês inteiro na memória.
  async function percorrerMes(slug,mes,cada){
    const a=(await arquivos(slug)).find(x=>x.mes===mes);if(!a)return 0;
    const texto=decodificar(await pegar(a.url));let i=texto.indexOf('{'),n=0;
    while(i>=0){const f=fimDoObjeto(texto,i);if(f<0)break;let e=null;try{e=JSON.parse(texto.slice(i,f+1))}catch{e=null}if(e?.numeroProcesso){n++;cada(doEspelho(e,a.url))}i=texto.indexOf('{',f+1)}
    return n;
  }
  return{temas,sumulas,arquivos,acharAcordao,percorrerMes,liberar:()=>{aberto=null}};
}
module.exports={criarLeitorSTJ,lerCsv,lerTemas,lerSumulas,registrosNoArquivo,doEspelho,slugDoOrgao,urlDoTema,baixar,URLS,ORGAOS,norm};
