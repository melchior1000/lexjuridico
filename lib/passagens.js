'use strict';
// Passagem de um setor para o outro, com o que o anterior achou. Fica no próprio processo (as 30 mais
// novas) e entra como fonte do agente seguinte: quem recebe o caso não começa do zero.
const MAX=30;
const corta=(v,n)=>String(v||'').replace(/\s+/g,' ').trim().slice(0,n);
const ROTULO={recepcao:'Recepção',cadastro:'Cadastro',iniciais:'Iniciais',processos:'Processos',prazos:'Prazos',pecas:'Peças',pericia:'Perícia',revisao:'Revisão',concluidos:'Concluídos',titular:'Advogado'};
function registrar(processo,{de,para,agente=null,motivo='',achados=[],documento=null,tarefa_id=null,por='LEX',chave=null,em=null}){
  const lista=Array.isArray(processo?.passagens)?processo.passagens:[];
  if(chave&&lista.some(x=>x.chave===chave))return processo;
  const item={em:em||new Date().toISOString(),de,para,agente,motivo:corta(motivo,200),achados:(achados||[]).map(a=>corta(a,400)).filter(Boolean).slice(0,6),
    ...(documento?{documento:{nome:corta(documento.nome,200),sha256:documento.sha256||null,tipo:documento.tipo||null}}:{}),...(tarefa_id?{tarefa_id:String(tarefa_id)}:{}),por:corta(por,80),...(chave?{chave}:{})};
  return{...processo,passagens:[item,...lista].slice(0,MAX)};
}
const DIA=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric'});
const dia=v=>{const d=new Date(v);return Number.isNaN(d.getTime())?'sem data':DIA.format(d)};
function linha(x){return dia(x.em)+' · '+(ROTULO[x.de]||x.de)+' → '+(ROTULO[x.para]||x.para)+(x.agente?' ('+x.agente+')':'')+': '+x.motivo+(x.documento?' ['+x.documento.nome+']':'')+(x.achados?.length?' | '+x.achados.join(' | '):'')}
// Fonte para o agente: do mais novo para o mais antigo, em texto curto.
function fonte(processo,limite=6000){
  const l=Array.isArray(processo?.passagens)?processo.passagens:[];
  return l.length?l.map(linha).join('\n').slice(0,limite):'';
}
async function gravar(processStore,processoId,dados){
  if(!processStore?.mutate||processoId==null)return null;
  const r=await processStore.mutate(ps=>{const i=ps.findIndex(p=>String(p.id)===String(processoId));if(i<0)return null;ps[i]=registrar(ps[i],dados);return ps[i]},dados.por||'LEX');
  return r?.value||null;
}
module.exports={ROTULO,registrar,linha,fonte,gravar};
