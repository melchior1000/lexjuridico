'use strict';
// =====================================================================
// CORREÇÃO DE FICHAS, COM CÓPIA E VOLTA
// ---------------------------------------------------------------------
// Aplica de uma vez uma lista de correções que o dono aprovou: completar número, juntar a ficha repetida que
// o LEX criou à ficha feita à mão, abrir a ficha que faltava e consertar letra quebrada. A lista vem do
// pedido gravado no banco (os dados do escritório não ficam no programa). Ou tudo entra, ou nada: se uma
// ficha mudou desde a conferência, o LEX para. Antes de gravar, guarda a cópia inteira do que vai mudar;
// a ficha juntada não some, fica na cópia, e "desfazer" devolve tudo.
// =====================================================================
const crypto=require('node:crypto');
const Carteira=require('./carteira-diario');
const Numeros=require('./numeros-ficha');
const COPIA='lex_correcao_fichas';
const erro=(m,status=409)=>Object.assign(new Error(m),{status});
const copia=v=>JSON.parse(JSON.stringify(v));
const sha=p=>crypto.createHash('sha256').update(JSON.stringify(p)).digest('hex');
const acha=(ps,id)=>{const p=ps.find(x=>String(x?.id)===String(id));if(!p)throw erro('A ficha '+id+' não está mais na carteira; nada foi mudado.');return p};
const igual=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
const FIXOS=new Set(['id','ficha_sha']);

function trocarTexto(v,trocas){
  if(typeof v==='string'){for(const [de,para] of trocas)if(v.includes(de))v=v.split(de).join(para);return v}
  if(Array.isArray(v))return v.map(x=>trocarTexto(x,trocas));
  if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,FIXOS.has(k)?x:trocarTexto(x,trocas)]));
  return v;
}
// Muda a lista de processos no lugar e devolve o que precisa para voltar atrás.
function aplicar(ps,ops){
  const antes=new Map(),removidas=[],criadas=[],religar=[];let de_volta=0;
  const mexer=id=>{const p=acha(ps,id);if(!antes.has(String(id)))antes.set(String(id),copia(p));return p};
  const guardar=(p,novo)=>{const doLex=p.ficha_sha&&Carteira.marca(p)===p.ficha_sha;for(const k of Object.keys(p))delete p[k];Object.assign(p,novo);if(doLex)p.ficha_sha=Carteira.marca(p)};
  if(!Array.isArray(ops)||!ops.length)throw erro('Correção sem lista do que mudar.',400);
  for(const o of ops){
    if(o?.op==='status_do_diario'){
      // Ficha do Diário em que só o status mudou, por uma rotina e não por alguém: volta ao que era.
      for(const p of ps)if(p?.ficha_sha&&p.status!=='ATIVO'&&Carteira.marca(p)!==p.ficha_sha&&Carteira.marca({...p,status:'ATIVO'})===p.ficha_sha){p.status='ATIVO';de_volta++}
    }else if(o?.op==='alterar'){
      const p=mexer(o.id);
      for(const [k,v] of Object.entries(o.se||{}))if(!igual(p[k],v))throw erro('A ficha '+o.id+' mudou depois da conferência (campo '+k+'); nada foi mudado.');
      const novo={...p};for(const [k,v] of Object.entries(o.campos||{})){if(FIXOS.has(k))throw erro('Campo que não se altera: '+k,400);if(v===null)delete novo[k];else novo[k]=copia(v)}
      guardar(p,novo);
    }else if(o?.op==='texto'){const p=mexer(o.id);guardar(p,trocarTexto({...p},o.trocas||[]))}
    else if(o?.op==='juntar'){
      const de=acha(ps,o.de),para=mexer(o.para);
      if(de.origem_cadastro!=='diario'||!de.ficha_sha||Carteira.marca(de)!==de.ficha_sha)throw erro('A ficha '+o.de+' já tem trabalho de alguém; não junto sozinho.');
      const cnjs=Numeros.numerosDaFicha(de).map(n=>n.cnj).filter(Boolean),tem=new Set(Numeros.numerosDaFicha(para).map(n=>n.cnj));
      if(!cnjs.length||!cnjs.every(c=>tem.has(c)))throw erro('A ficha '+o.para+' não tem o número da ficha '+o.de+'; não junto.');
      const ja=new Set((para.andamentos||[]).map(a=>String(a?.djen_id||'')));
      para.andamentos=[...(Array.isArray(para.andamentos)?para.andamentos:[]),...(de.andamentos||[]).filter(a=>!ja.has(String(a?.djen_id||'x')))];
      removidas.push(copia(de));ps.splice(ps.indexOf(de),1);for(const c of cnjs)religar.push({cnj:c,de:String(de.id),para:String(para.id)});
    }else if(o?.op==='criar'){
      const f=copia(o.ficha||{});if(f.id==null||!f.nome)throw erro('Ficha nova sem código ou nome.',400);
      if(ps.some(p=>String(p?.id)===String(f.id)))throw erro('Já existe a ficha '+f.id+'.');
      const {donos}=Numeros.donosDosNumeros(ps);for(const n of Numeros.numerosDaFicha(f))if(n.cnj&&donos.has(n.cnj))throw erro('O processo '+n.numero+' já tem ficha.');
      ps.push(f);criadas.push(String(f.id));
    }else throw erro('Correção desconhecida: '+String(o?.op),400);
  }
  return{antes:[...antes.values()],removidas,criadas,religar,de_volta};
}
async function corrigir(deps={},ops,{perfil='admin',now=new Date()}={}){
  if((await deps.records.read(COPIA))?.value?.status==='feito')throw erro('Já há uma correção guardada. Arquive a cópia dela antes de fazer outra.');
  let feito=null;
  // Ensaio numa cópia da carteira: se algo não bate, para antes de gravar qualquer coisa.
  const ensaio=copia((await deps.processStore.read()).processes);const previa=aplicar(ensaio,ops);
  await deps.records.change(COPIA,()=>({status:'gravando',em:now.toISOString(),...previa}));
  await deps.processStore.mutate(ps=>{feito=aplicar(ps,ops);const mudou=new Set([...feito.antes.map(p=>String(p.id)),...feito.criadas]);feito.depois=Object.fromEntries(ps.filter(p=>mudou.has(String(p?.id))).map(p=>[String(p.id),sha(p)]));return feito.antes.length+feito.criadas.length},String(perfil));
  await deps.records.change(COPIA,()=>({status:'feito',em:now.toISOString(),por:String(perfil),...feito}));
  const falhas=await Carteira.ligar(deps,feito.religar.map(x=>({cnj:x.cnj,patch:{processo_id:x.para},filtro:{processo_id:'eq.'+x.de}})));
  // Ficha que recebeu publicação antiga entra na vigia como recém-chegada: não vira aviso de novidade.
  const mexidas=new Set(feito.religar.map(x=>x.para));
  if(mexidas.size)await deps.records.change('lex_andamento_estado',e=>e&&Array.isArray(e.conhecidos)?{...e,conhecidos:e.conhecidos.filter(id=>!mexidas.has(String(id)))}:undefined);
  return{ok:true,alteradas:feito.antes.length,juntadas:feito.removidas.length,abertas:feito.criadas.length,status_de_volta:feito.de_volta,falhas_ao_ligar:falhas};
}
async function desfazerCorrecao(deps={},{perfil='admin',now=new Date()}={}){
  const r=(await deps.records.read(COPIA))?.value;if(r?.status!=='feito')throw erro('Não há correção para desfazer.',404);
  let voltaram=0,ficaram=[];
  await deps.processStore.mutate(ps=>{
    voltaram=0;ficaram=[];const intacta=id=>{const p=ps.find(x=>String(x?.id)===String(id));return p&&sha(p)===r.depois?.[String(id)]?p:null};
    for(const id of r.criadas||[]){const p=intacta(id);if(p){ps.splice(ps.indexOf(p),1);voltaram++}else ficaram.push(id)}
    for(const a of r.antes||[]){const p=intacta(a.id);if(p){for(const k of Object.keys(p))delete p[k];Object.assign(p,copia(a));voltaram++}else ficaram.push(a.id)}
    const {donos}=Numeros.donosDosNumeros(ps);
    for(const d of r.removidas||[])if(!ps.some(p=>String(p?.id)===String(d.id))&&!Numeros.numerosDaFicha(d).some(n=>donos.get(n.cnj)&&!donos.get(n.cnj).achado)){ps.push(copia(d));voltaram++}
    return voltaram;
  },String(perfil));
  await deps.records.change(COPIA,x=>({...x,status:'desfeito',desfeito_em:now.toISOString()}));
  const falhas=await Carteira.ligar(deps,(r.religar||[]).map(x=>({cnj:x.cnj,patch:{processo_id:x.de},filtro:{processo_id:'eq.'+x.para}})));
  return{ok:true,voltaram,ficaram,falhas_ao_ligar:falhas};
}
module.exports={COPIA,aplicar,corrigir,desfazerCorrecao};
