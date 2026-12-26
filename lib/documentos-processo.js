'use strict';
// Texto dos documentos anexados na conversa do LEX.
//
// Antes, o ＋ da conversa guardava só o nome, o tamanho e a impressão digital do arquivo: o texto era
// jogado fora, e "audite esta peça" não tinha o que auditar. Aqui o texto é lido no próprio servidor
// (PDF com texto, Word .docx e .txt; sem IA e sem custo) e guardado à parte do cadastro do processo,
// em lex_documento:<processo>:<impressão digital>, para a lista de processos não ficar pesada.
// Digitalização sem texto não é adivinhada: volta como não lida, com o que a pessoa pode fazer.
const {extractPdfText}=require('./document-reader');
const {auditarCitacoes}=require('./citation-audit');
const {textoDaFonte,resumoDaFonte}=require('./conferir-na-fonte');
const {cnjDigits,hasCnj}=require('./pje-sync');
const {prazosAbertos}=require('./prazos-abertos');
const MAX_CARACTERES=400000;
const PREFIXO='lex_documento:';
const chave=(processoId,sha)=>PREFIXO+String(processoId)+':'+String(sha||'').slice(0,16);
const limpar=t=>String(t||'').replace(/\u0000/g,'').replace(/[ \t]+/g,' ').replace(/\n{3,}/g,'\n\n').trim();
const extensao=nome=>(String(nome||'').toLowerCase().match(/\.([a-z0-9]{1,5})$/)||[])[1]||'';

async function lerTexto({nome,mimeType,buffer,lerDocx,pdfParser}={}){
  const ext=extensao(nome),mime=String(mimeType||'').toLowerCase();
  const naoLido=motivo=>({ok:false,texto:'',paginas:null,motivo});
  if(ext==='pdf'||/pdf/.test(mime)){
    const r=await extractPdfText(buffer,pdfParser?{parser:pdfParser}:{});
    // Uma petição curta também vale: o corte por página do leitor é para extrato digitalizado.
    if(limpar(r.text).length>=180)return pronto(r.text,{paginas:r.pages||null});
    return naoLido(r.reason==='falha_extracao_pdf'?'Não consegui abrir este PDF. Ele pode estar protegido ou danificado. Mande o Word ou gere o PDF de novo.':'Este PDF é imagem (digitalizado), sem texto para eu ler. Mande o Word ou o PDF gerado direto do editor.');
  }
  if(ext==='docx'||/wordprocessingml/.test(mime)){
    // Mesmo leitor dos modelos do escritório: não parte palavra e separa texto oculto ou excluído.
    try{const r=await(lerDocx||require('./office-models').textoDocxDetalhado)(buffer);return limpar(r?.texto)?pronto(r.texto,{ocultos:Number(r.ocultos)||0}):naoLido('Não encontrei texto neste Word.')}
    catch(e){return naoLido(e?.status?e.message:'Não consegui abrir este Word. Salve de novo como .docx e mande.')}
  }
  if(ext==='doc'||mime==='application/msword')return naoLido('Não leio o formato antigo .doc. Salve como .docx ou PDF e mande de novo.');
  if(ext==='txt'||/^text\//.test(mime)){const texto=limpar(buffer.toString('utf8'));return texto?pronto(texto):naoLido('O arquivo está vazio.')}
  if(/^(png|jpe?g|webp)$/.test(ext)||/^image\//.test(mime))return naoLido('É uma imagem: guardei o registro, mas não li o que está escrito nela.');
  return naoLido('Não sei ler este tipo de arquivo.');
}
function pronto(texto,extra={}){const t=limpar(texto);return{ok:true,texto:t.slice(0,MAX_CARACTERES),caracteres:t.length,cortado:t.length>MAX_CARACTERES,paginas:null,ocultos:0,motivo:null,...extra}}

async function guardar(records,{processo_id,nome,mimeType,sha256,recebido_em,origem,leitura}){
  if(!records?.change||!leitura?.ok)return null;
  const doc={processo_id:String(processo_id),nome:String(nome||'documento').slice(0,300),mimeType:mimeType||null,sha256,recebido_em:recebido_em||new Date().toISOString(),origem:origem||null,
    paginas:leitura.paginas??null,caracteres:leitura.caracteres,cortado:!!leitura.cortado,ocultos:Number(leitura.ocultos)||0,confianca_extracao:leitura.confianca||'alta',...(leitura.tipo?{tipo:leitura.tipo}:{}),texto:leitura.texto};
  await records.change(chave(processo_id,sha256),()=>doc);
  return doc;
}
// Do mais novo para o mais antigo.
async function listar(records,processoId){
  if(!records?.list||processoId==null||String(processoId)==='')return[];
  const rows=await records.list(PREFIXO+String(processoId)+':');
  // No LIKE do banco o "_" vale por qualquer letra: confere o processo no próprio registro.
  return(Array.isArray(rows)?rows:[]).filter(d=>d&&String(d.processo_id)===String(processoId)&&d.texto).sort((a,b)=>String(b.recebido_em||'').localeCompare(String(a.recebido_em||'')));
}
// Só os nomes, sem trazer o texto do banco (a lista completa pesa na cota de tráfego).
async function nomes(records,processoId){
  if(records?.listFields){
    let rows=null;
    try{rows=await records.listFields(PREFIXO+String(processoId)+':',['processo_id','nome','recebido_em','caracteres'])}catch{rows=null}
    if(Array.isArray(rows)&&rows.length&&rows.every(r=>r.processo_id))
      return rows.filter(r=>String(r.processo_id)===String(processoId)).map(({nome,recebido_em,caracteres})=>({nome,recebido_em,caracteres:Number(caracteres)||0}));
    if(Array.isArray(rows)&&!rows.length)return[];
  }
  return(await listar(records,processoId)).map(({nome,recebido_em,caracteres})=>({nome,recebido_em,caracteres}));
}
const numerosDo=texto=>[...new Set((String(texto||'').match(/\d{7}-?\d{2}\.?\d{4}\.?\d\.?\d{2}\.?\d{4}/g)||[]).map(cnjDigits).filter(Boolean))];
// Processos da carteira que o documento cita pelo número, na ordem em que aparecem no texto.
function processosCitados(texto,processos){
  const out=[];
  for(const n of numerosDo(texto))for(const p of Array.isArray(processos)?processos:[])if(hasCnj(p,n)&&!out.includes(p))out.push(p);
  return out;
}
// Documento anexado num processo mas que só cita OUTRO processo da carteira: avisa, não decide.
function avisoDeOutroProcesso(texto,processo,processos){
  const citados=processosCitados(texto,processos);
  if(!citados.length||citados.some(p=>String(p.id)===String(processo?.id)))return null;
  const o=citados[0];
  return'Atenção: este documento cita o processo '+(o.numero||o.nome)+', e não o que está aberto na conversa. Confira se anexou no lugar certo.';
}

// ---- Auditoria antes do protocolo: a parte conferida por código, sem IA ----
const LACUNAS=/\[\[?[^\]\n]{2,80}\]\]?|_{4,}|\bX{3,}\b|\bfulano\b|\bNOME DO (?:CLIENTE|AUTOR|R[ÉE]U)\b/gi;
const NAO_LACUNA=/^\[\[?\s*(?:\.\.\.|…|sic|\d+|grifo|grifos|omissis|D\d+|C\d+|A\d+)/i;
// Escolhe a peça: a que a ordem cita pelo nome; sem isso, a última anexada.
function pecaDaOrdem(docs,instrucao){
  const alvo=String(instrucao||'').toLowerCase();
  return docs.find(d=>d.nome&&String(d.nome).length>4&&alvo.includes(String(d.nome).toLowerCase()))||docs[0]||null;
}
// fonte: resultado de lib/conferir-na-fonte.js (consulta à base do tribunal), quando houve consulta.
function conferirAntesDoProtocolo({peca,processo,instrucao,fonte=null}={}){
  const texto=String(peca?.texto||''),itens=[];
  const add=(item,situacao,detalhe)=>itens.push({item,situacao,detalhe});
  const doProcesso=cnjDigits(processo?.numero)||null,citados=numerosDo(texto);
  if(!doProcesso)add('Número do processo','nao_conferido','O processo não tem número no cadastro do LEX.');
  else if(citados.some(n=>hasCnj(processo,n)))add('Número do processo','ok','A peça traz o número '+processo.numero+', o mesmo do cadastro.');
  else add('Número do processo','atencao',citados.length?'A peça cita outro número e não traz o deste processo ('+processo.numero+').':'A peça não traz o número deste processo ('+processo.numero+').');
  const lacunas=[...new Set((texto.match(LACUNAS)||[]).filter(x=>!NAO_LACUNA.test(x)).map(x=>x.trim()))];
  if(lacunas.length)add('Campos por preencher','atencao','Ficou no texto: '+lacunas.slice(0,8).join(' · ')+(lacunas.length>8?' e mais '+(lacunas.length-8):'')+'.');
  else add('Campos por preencher','ok','Não encontrei colchete, traço ou XXX esquecido.');
  if(Number(peca?.ocultos)>0)add('Texto oculto no Word','atencao','Este arquivo guarda '+peca.ocultos+(peca.ocultos===1?' trecho oculto ou excluído':' trechos ocultos ou excluídos')+' (controle de alterações). Aceite as alterações e gere o PDF antes de protocolar.');
  const citacoes=auditarCitacoes(texto);
  if(citacoes.sinais.length)add('Citações com erro certo','atencao',citacoes.sinais.map(s=>s.chave+': '+s.motivo).join(' · ')+'.');
  else add('Citações com erro certo','ok',citacoes.total?'Das '+citacoes.total+' citações, nenhuma tem artigo além do fim do código nem número de processo inválido.':'A peça não tem citação para conferir.');
  if(fonte?.total){
    add('Citações na fonte do tribunal',fonte.difere?'atencao':fonte.nao_confirmado?'nao_conferido':'ok',resumoDaFonte(fonte)+'.\n'+textoDaFonte(fonte));
    if(citacoes.citacoes.some(c=>c.tipo==='artigo'||c.tipo==='lei'||c.tipo==='artigo_de_lei'))add('Texto das leis','nao_conferido','Não li o texto oficial dos artigos. Confira cada artigo antes de protocolar.');
  }else if(citacoes.total)add('Fonte das citações','nao_conferido','Não consultei os tribunais nem o texto oficial das leis. Confira na fonte cada julgado e cada artigo antes de protocolar.');
  const prazos=prazosAbertos(processo||{}),br=d=>String(d||'').replace(/^(\d{4})-(\d{2})-(\d{2}).*$/,'$3/$2/$1');
  if(prazos.length)add('Prazo','ok','Prazo aberto confirmado em fonte oficial: '+prazos.map(x=>br(x.due_at)).join(', ')+'.');
  else add('Prazo','nao_conferido',processo?.prazoReal||processo?.prazo?'Há um prazo anotado ('+br(processo.prazoReal||processo.prazo)+'), mas sem confirmação em fonte oficial.':'Não há prazo confirmado neste processo no LEX.');
  add('Texto lido',peca?.cortado?'atencao':'ok',peca?.cortado?'A peça é muito longa e o final não entrou na leitura.':(peca?.paginas?peca.paginas+(peca.paginas===1?' página, ':' páginas, '):'')+'peça lida inteira. Imagens, assinatura e anexos não entram nesta leitura.');
  return{documento:{nome:peca?.nome||null,sha256:peca?.sha256||null,recebido_em:peca?.recebido_em||null},itens,citacoes,...(fonte?{fonte}:{}),instrucao:String(instrucao||'').slice(0,300)};
}
const MARCA={ok:'✓ CONFERIDO',atencao:'⚠ ATENÇÃO',nao_conferido:'○ NÃO CONFERIDO'};
function textoDaConferencia(c){
  return['CONFERÊNCIA DO LEX, FEITA PELO PROGRAMA E SEM IA','Peça: '+(c.documento.nome||'sem nome'),'',...c.itens.map(i=>MARCA[i.situacao]+' · '+i.item+': '+i.detalhe)].join('\n');
}
// Documento que foi parar no caso errado: o texto sai deste processo (o registro fica, sem conteúdo).
async function retirar(records,processoId,sha256,motivo){
  let saiu=false;
  await records.change(chave(processoId,sha256),old=>{if(!old||!old.texto)return undefined;saiu=true;return{...old,texto:'',caracteres:0,retirado_em:new Date().toISOString(),retirado_motivo:String(motivo||'').slice(0,200)}});
  return saiu;
}
module.exports={PREFIXO,retirar,MAX_CARACTERES,chave,lerTexto,guardar,listar,nomes,processosCitados,avisoDeOutroProcesso,pecaDaOrdem,conferirAntesDoProtocolo,textoDaConferencia};
