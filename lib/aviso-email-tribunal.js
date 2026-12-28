'use strict';
// =====================================================================
// AVISO DE PRAZO QUE O TRIBUNAL MANDA POR E-MAIL
// ---------------------------------------------------------------------
// Lê a mensagem original (RFC 822, como o Gmail entrega) e devolve itens para lib/intimacoes-de-fora.js.
// Não abre caixa de e-mail e não guarda senha: quem já lê a caixa deixa a mensagem na bandeja (ENTRADA).
//
// DESLIGADO DE FÁBRICA (LEX_INTIMACOES_DE_FORA=1 liga). Hoje nada no LEX chama este módulo.
//
// Regras (cinto):
//  - só entra e-mail de tribunal da lista, conferido no endereço E na assinatura que o Gmail validou. O nome que
//    aparece ao lado do endereço não vale nada;
//  - nenhum link é aberto, e nenhum é guardado: a mensagem vira texto sem endereços;
//  - alerta de senha, de acesso e código de entrada não são guardados;
//  - o e-mail é informativo (Lei 11.419/2006, art. 5º, §4º): não é intimação e não conta prazo sozinho;
//  - o que chegou e não deu para entender vai para conferir, nunca some.
// O formato exato do aviso de prazo ainda não foi visto. A leitura é genérica até chegar um de verdade.
// =====================================================================
const Fora=require('./intimacoes-de-fora');
const {decodificarHtml}=require('./texto-html');

const ENTRADA='lex_aviso_email_entrada',GUARDADOS='lex_aviso_email';
const RAW_MAX=2*1024*1024,GUARDA_MAX=2000;
const TRIBUNAIS=Object.freeze({TRF6:['trf6.jus.br'],TRF1:['trf1.jus.br'],TRF2:['trf2.jus.br','jfes.jus.br','jfrj.jus.br'],TJMG:['tjmg.jus.br'],
  TJDFT:['tjdft.jus.br'],TJGO:['tjgo.jus.br'],TJTO:['tjto.jus.br'],TJSP:['tjsp.jus.br']});
const CNJ=/\b\d{7}-?\d{2}\.?\d{4}\.?\d\.?\d{2}\.?\d{4}\b/g;
const DE_CONTA=/novo dispositivo|2 fatores|dois fatores|c[óo]digo de (?:acesso|verifica)|(?:alter|redefini|recupera|inativ)\w*\s+(?:\S+\s+){0,3}senha/i;

const dentroDe=(d,base)=>d===base||d.endsWith('.'+base);
function tribunalDo(dominio){const d=String(dominio||'').toLowerCase();for(const [s,bs] of Object.entries(TRIBUNAIS)){const b=bs.find(x=>dentroDe(d,x));if(b)return{sigla:s,base:b}}return null}

function separar(txt){
  const i=txt.search(/\r?\n\r?\n/),topo=(i<0?txt:txt.slice(0,i)).replace(/\r?\n[ \t]+/g,' '),corpo=i<0?'':txt.slice(i).replace(/^\r?\n\r?\n/,'');
  return{campos:topo.split(/\r?\n/).map(l=>{const k=l.indexOf(':');return k>0?[l.slice(0,k).trim().toLowerCase(),l.slice(k+1).trim()]:null}).filter(Boolean),corpo};
}
const campos=(m,n)=>m.campos.filter(c=>c[0]===n).map(c=>c[1]);
function texto(buf,charset){const c=String(charset||'utf-8').toLowerCase();try{return new TextDecoder(c).decode(buf)}catch{return buf.toString('latin1')}}
function qp(s){return Buffer.from(s.replace(/=\r?\n/g,'').replace(/=([0-9A-F]{2})/gi,(_,h)=>String.fromCharCode(parseInt(h,16))),'latin1')}
function assuntoLegivel(s){
  return String(s||'').replace(/(\?=)\s+(=\?)/g,'$1$2').replace(/=\?([^?]+)\?([BQ])\?([^?]*)\?=/gi,(_,c,t,v)=>texto(t.toUpperCase()==='B'?Buffer.from(v,'base64'):qp(v.replace(/_/g,' ')),c)).slice(0,300);
}
// Só texto. Anexo não é lido; de "alternative" fica a versão em texto puro, se houver.
function corpoDe(m,nivel=0){
  const tipo=campos(m,'content-type')[0]||'text/plain',limite=tipo.match(/boundary="?([^";]+)"?/i);
  if(/^multipart\//i.test(tipo)&&limite&&nivel<5){
    const partes=m.corpo.split('--'+limite[1]).slice(1).filter(p=>!p.startsWith('--')).map(p=>separar(p.replace(/^\r?\n/,''))).map(p=>({p,t:campos(p,'content-type')[0]||'text/plain'}));
    const puro=/^multipart\/alternative/i.test(tipo)&&partes.find(x=>/^text\/plain/i.test(x.t));
    return(puro?[puro]:partes).map(x=>corpoDe(x.p,nivel+1)).filter(Boolean).join('\n');
  }
  if(!/^text\//i.test(tipo)||/^attachment/i.test(campos(m,'content-disposition')[0]||''))return'';
  const cod=(campos(m,'content-transfer-encoding')[0]||'').toLowerCase();
  const buf=cod==='base64'?Buffer.from(m.corpo,'base64'):cod==='quoted-printable'?qp(m.corpo):Buffer.from(m.corpo,'latin1');
  const t=texto(buf,(tipo.match(/charset="?([^";\s]+)/i)||[])[1]);
  return/^text\/html/i.test(tipo)?decodificarHtml(t.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi,'').replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi,'\n').replace(/<[^>]+>/g,' ')):t;
}
const semLinks=t=>t.replace(/\b(?:https?:\/\/|www\.)\S+/gi,'[link retirado]').replace(/[ \t]+/g,' ').replace(/\s*\n\s*/g,'\n').trim();

// O remetente é o tribunal? Vale o endereço do campo De e o resultado que o Gmail escreveu no alto da mensagem.
function conferirRemetente(m){
  const de=campos(m,'from');if(de.length!==1)return{ok:false,motivo:'remetente ausente ou repetido'};
  const ends=de[0].replace(/"(?:\\.|[^"\\])*"/g,'').match(/[^\s<>,;:"()]+@[^\s<>,;:"()]+/g)||[];
  if(ends.length!==1)return{ok:false,motivo:'remetente ilegível'};
  const dominio=ends[0].split('@').pop().toLowerCase(),t=tribunalDo(dominio);
  // Outro tribunal (.jus.br) fica anotado: pode ser processo do escritório fora da lista. O resto não é assunto daqui.
  if(!t)return{ok:false,motivo:'tribunal fora da lista do LEX',estranho:!dentroDe(dominio,'jus.br')};
  // Só o primeiro: é o que o Gmail põe ao receber. Um mais abaixo pode ter vindo escrito por quem mandou.
  const res=String(campos(m,'authentication-results')[0]||'');
  if(!/^mx\.google\.com\s*;/i.test(res))return{ok:false,motivo:'sem a conferência de origem do Gmail',tribunal:t.sigla};
  const partes=res.replace(/\([^)]*\)/g,' ').split(';').map(x=>x.trim());
  const dmarc=partes.some(p=>/^dmarc=pass\b/i.test(p)&&(p.match(/header\.from=([^\s;]+)/i)||[])[1]?.toLowerCase()===dominio);
  const dkim=partes.some(p=>/^dkim=pass\b/i.test(p)&&dentroDe(String((p.match(/header\.[id]=@?([^\s;]+)/i)||[])[1]||'').toLowerCase().split('@').pop(),t.base));
  // Reprovado no DMARC é recusado mesmo com outra assinatura válida.
  if(partes.some(p=>/^dmarc=fail\b/i.test(p))||!(dmarc||dkim))return{ok:false,motivo:'a origem não foi confirmada',tribunal:t.sigla};
  return{ok:true,tribunal:t.sigla,endereco:ends[0].toLowerCase()};
}
const FMT=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'});
function prazosDe(t){
  const out=new Set();
  for(const x of t.matchAll(/(?:prazo final|data final|fim do prazo|final do prazo|t[ée]rmino do prazo|vencimento|vence|encerra\w*|at[ée])[^\d\n]{0,40}\n?[^\d\n]{0,20}(\d{2})\/(\d{2})\/(\d{4})/gi))out.add(x[3]+'-'+x[2]+'-'+x[1]);
  return[...out];
}

// id: o número da mensagem na caixa. raw: a mensagem original, em base64 (comum ou da web).
function ler({id,raw}={}){
  const buf=Buffer.from(String(raw||'').replace(/-/g,'+').replace(/_/g,'/'),'base64');
  if(!id||!buf.length)return{situacao:'recusado',motivo:'mensagem vazia',itens:[]};
  if(buf.length>RAW_MAX)return{situacao:'recusado',motivo:'mensagem grande demais',itens:[]};
  const m=separar(buf.toString('latin1')),r=conferirRemetente(m);
  if(!r.ok)return{situacao:r.estranho?'alheio':'recusado',motivo:r.motivo,tribunal:r.tribunal||null,itens:[]};
  const assunto=semLinks(assuntoLegivel(campos(m,'subject')[0])),corpo=semLinks(corpoDe(m)),tudo=assunto+'\n'+corpo;
  const numeros=[...new Set((tudo.match(CNJ)||[]).map(n=>n.replace(/\D/g,'')))];
  if(!numeros.length&&DE_CONTA.test(tudo))return{situacao:'conta',motivo:'alerta de acesso ou senha',tribunal:r.tribunal,itens:[]};
  const quando=new Date(campos(m,'date')[0]||''),avisada=Number.isNaN(quando.getTime())?null:FMT.format(quando);
  const base={fonte:'email-'+r.tribunal.toLowerCase(),tribunal:r.tribunal,avisada_em:avisada};
  if(!numeros.length)return{situacao:'lido',tribunal:r.tribunal,itens:[{...base,id:String(id),cnj:null,prazo_final:null,sigilosa:false,texto:tudo,duvidas:[]}]};
  // Um aviso pode trazer vários processos: cada um fica com o trecho dele.
  const achados=[...corpo.matchAll(CNJ)].map(x=>({n:x[0].replace(/\D/g,''),i:x.index}));
  const itens=numeros.map(n=>{
    let trecho=corpo;
    if(numeros.length>1)trecho=achados.map((a,k)=>a.n===n?corpo.slice(a.i,achados.slice(k+1).find(b=>b.n!==n)?.i??corpo.length):'').filter(Boolean).join('\n');
    const ps=prazosDe(trecho),duvidas=ps.length>1?['mais de uma data de prazo no e-mail']:!ps.length?['o e-mail não traz data de prazo que o LEX entenda']:[];
    return{...base,id:String(id)+(numeros.length>1?':'+n:''),cnj:n,prazo_final:ps.length===1?ps[0]:null,sigilosa:/segredo de justi|sigilos/i.test(trecho),texto:assunto+'\n'+trecho,duvidas};
  });
  return{situacao:'lido',tribunal:r.tribunal,itens};
}

// Lê a bandeja, guarda o que é aviso e esvazia. A mensagem original não fica no banco.
async function processarEntrada({records,env=process.env,now=()=>new Date()}={}){
  if(!Fora.ligado(env))return{ligado:false};
  const fila=((await records.read(ENTRADA))?.value?.itens||[]).filter(x=>x&&typeof x==='object');
  if(!fila.length)return{ligado:true,lidos:0,novos:0,recusados:[]};
  const em=now().toISOString(),lidas=fila.map(x=>({id:String(x.id||''),r:ler(x)}));
  const itens=lidas.flatMap(({r})=>r.itens.map(i=>({...i,texto:Fora.normalizar(i).texto,lido_em:em})));
  const recusados=lidas.filter(({r})=>r.situacao==='recusado').map(({id,r})=>({id,tribunal:r.tribunal||null,motivo:r.motivo,em}));
  let novos=0;
  // Grava primeiro e só depois esvazia: se cair no meio, lê de novo e não repete.
  await records.change(GUARDADOS,cur=>{
    const tem=new Set((cur?.itens||[]).map(i=>i.fonte+':'+i.id)),entra=itens.filter(i=>!tem.has(i.fonte+':'+i.id));novos=entra.length;
    const total=[...(cur?.itens||[]),...entra];
    if(total.length>GUARDA_MAX)throw new Error('Há mais de '+GUARDA_MAX+' avisos por e-mail guardados. O LEX parou para não apagar nenhum.');
    const jaRec=new Set((cur?.recusados||[]).map(x=>x.id));
    return{itens:total,recusados:[...(cur?.recusados||[]),...recusados.filter(x=>!jaRec.has(x.id))].slice(-200),lido_em:em};
  });
  const feitas=new Set(fila.map(x=>JSON.stringify([x.id,x.raw])));
  await records.change(ENTRADA,cur=>({...(cur||{}),itens:(cur?.itens||[]).filter(x=>x&&!feitas.has(JSON.stringify([x.id,x.raw])))}));
  return{ligado:true,lidos:fila.length,novos,recusados};
}
module.exports={ENTRADA,GUARDADOS,TRIBUNAIS,ler,processarEntrada};
