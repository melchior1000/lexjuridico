'use strict';
// =====================================================================
// INTIMAÇÕES QUE CHEGAM DE FORA DO DIÁRIO
// ---------------------------------------------------------------------
// Junta às intimações do DJEN as que chegam por outra porta: o e-mail de prazos do próprio tribunal ou um serviço
// contratado. Não lê e-mail, não entra em tribunal e não chama serviço nenhum: recebe a lista já lida por quem lê.
//
// DESLIGADO DE FÁBRICA (LEX_INTIMACOES_DE_FORA=1 liga). Hoje nada no LEX chama este módulo.
//
// Regras (cinto):
//  - nada some: o que não dá para ligar com certeza aparece separado, para conferir;
//  - só junta quando há UM par possível dos dois lados (mesmo processo, datas próximas). Dois atos do mesmo
//    processo na mesma semana ficam separados: repetir na tela é melhor do que esconder um prazo;
//  - com duas datas, vale a mais cedo, e as duas ficam à vista (lib/regra-prazo.js);
//  - a data é proposta: confirmar prazo continua sendo ato do advogado;
//  - CPF não é guardado.
// =====================================================================
const JANELA_DIAS=5,TEXTO_MAX=4000;

function ligado(env=process.env){return String(env.LEX_INTIMACOES_DE_FORA||'')==='1'}
function digitos(v){return String(v||'').replace(/\D/g,'')}
function diaValido(v){
  const m=String(v||'').match(/^(\d{4}-\d{2}-\d{2})(?:$|[T ])/);if(!m)return null;
  const d=new Date(m[1]+'T12:00:00Z');return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===m[1]?m[1]:null;
}
function distancia(a,b){return Math.abs(Math.round((Date.parse(a+'T12:00:00Z')-Date.parse(b+'T12:00:00Z'))/86400000))}
function semCpf(t){return String(t||'').replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g,'[CPF]').replace(/(\bCPF\b\D{0,12})\d{11}\b/gi,'$1[CPF]')}
function maisCedo(datas){return datas.filter(Boolean).sort()[0]||null}

// Uma intimação de fora, no formato que o LEX entende. "faltou" diz o que não veio; não é motivo para descartar.
function normalizar(bruta={}){
  const b=bruta&&typeof bruta==='object'?bruta:{};
  const cnj=digitos(b.cnj),avisada=diaValido(b.avisada_em),prazo=diaValido(b.prazo_final);
  const fonte=String(b.fonte||'').trim().slice(0,60),id=String(b.id||'').trim().slice(0,200);
  const faltou=[];
  if(!fonte)faltou.push('fonte');
  if(!id)faltou.push('identificação');
  if(cnj.length!==20)faltou.push('número do processo');
  if(!avisada)faltou.push('data do aviso');
  if(b.prazo_final&&!prazo)faltou.push('data do prazo legível');
  return{chave:fonte&&id?fonte+':'+id:null,fonte:fonte||null,cnj:cnj.length===20?cnj:null,tribunal:String(b.tribunal||'').trim().slice(0,20)||null,
    avisada_em:avisada,prazo_final:prazo,sigilosa:b.sigilosa===true,texto:semCpf(b.texto).slice(0,TEXTO_MAX),
    duvidas:(Array.isArray(b.duvidas)?b.duvidas:[]).map(d=>String(d).slice(0,120)).slice(0,5),faltou};
}

// doDiario: itens de lib/djen-tratamento.js. deFora: lista lida por outra porta.
function juntar(doDiario=[],deFora=[],{janelaDias=JANELA_DIAS}={}){
  const vistas=new Map(),externas=[];let repetidas=0;
  for(const bruta of deFora){
    const x=normalizar(bruta);
    // Repetida só quando é a mesma coisa. Mesma identificação com data nova é retificação: as duas aparecem.
    const marca=JSON.stringify([x.cnj,x.avisada_em,x.prazo_final,x.texto]);
    if(x.chave){
      const antes=vistas.get(x.chave)||new Set();
      if(antes.has(marca)){repetidas++;continue}
      if(antes.size)x.faltou.push('certeza: o mesmo aviso chegou com dados diferentes');
      antes.add(marca);vistas.set(x.chave,antes);
    }
    externas.push(x);
  }
  const diario=doDiario.map(d=>({d,cnj:digitos(d?.cnj),dia:diaValido(d?.disponibilizada_em)||diaValido(d?.publicada_em)}));
  const paresDe=x=>x.faltou.length?[]:diario.filter(l=>l.dia&&l.cnj===x.cnj&&distancia(l.dia,x.avisada_em)<=janelaDias);
  const candidatos=externas.map(paresDe),usos=new Map();
  for(const c of candidatos)for(const l of c)usos.set(l,(usos.get(l)||0)+1);
  const par=new Map(),soltas=[];
  externas.forEach((x,i)=>{const c=candidatos[i];if(c.length===1&&usos.get(c[0])===1)par.set(c[0],x);else soltas.push({x,duvida:c.length>0})});

  const itens=diario.map(l=>{
    const x=par.get(l)||null,doDjen=maisCedo([diaValido(l.d?.prazo_proposto),diaValido(l.d?.prazo_seguro)]);
    return{origem:x?'diario_e_portal':'diario',djen_id:l.d?.djen_id??null,cnj:l.cnj||null,tribunal:l.d?.tribunal||x?.tribunal||null,
      data_que_vale:maisCedo([doDjen,x?.prazo_final]),data_do_diario:doDjen,data_do_portal:x?.prazo_final||null,
      datas_diferentes:!!(doDjen&&x?.prazo_final&&doDjen!==x.prazo_final),sigilosa:!!x?.sigilosa,conferir:x?[...x.duvidas]:[],de_fora:x};
  });
  for(const {x,duvida} of soltas){
    const conferir=[...x.faltou.map(f=>'falta '+f),...x.duvidas];
    if(duvida)conferir.push('pode ser a mesma do Diário');
    itens.push({origem:'portal',djen_id:null,cnj:x.cnj,tribunal:x.tribunal,data_que_vale:x.prazo_final,data_do_diario:null,data_do_portal:x.prazo_final,
      datas_diferentes:false,sigilosa:x.sigilosa,conferir,de_fora:x});
  }
  // Sem data primeiro: é o que ninguém sabe quando vence.
  itens.sort((a,b)=>(a.data_que_vale||'').localeCompare(b.data_que_vale||''));
  return{itens,repetidas,so_no_portal:soltas.length};
}
module.exports={JANELA_DIAS,ligado,normalizar,juntar};
