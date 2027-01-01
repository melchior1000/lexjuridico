'use strict';
// =====================================================================
// ONDE PAROU A PUBLICAÇÃO
// ---------------------------------------------------------------------
// Responde, para um processo, em que etapa cada publicação está: Diário, LEX (banco), ficha, aviso no Telegram,
// aberta por alguém e conferida. O Diário é lido na hora, pelo número, e comparado com o que o LEX guardou.
//  - só lê: não grava, não avisa ninguém e não usa IA;
//  - o que não deu para ler sai como "não sei", nunca como "não há".
// =====================================================================
const Djen=require('./djen'),Tratamento=require('./djen-tratamento'),Avisos=require('./avisos-publicacao'),Numeros=require('./numeros-ficha');
const {rowsFromResult}=require('./supabase');
const DIAS=30,MOSTRAR=5;
const so=v=>String(v||'').replace(/\D/g,'');
const dia=v=>{const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(v||''));return m?m[3]+'/'+m[2]:null};
const hora=iso=>{const d=new Date(iso||'');return Number.isNaN(d.getTime())?null:new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(d).replace(', ',' às ')};
// A data do Diário vem como 2026-12-28 ou 28/12/2026.
const iso=v=>{const s=String(v||''),b=/^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);return b?b[3]+'-'+b[2]+'-'+b[1]:/^\d{4}-\d{2}-\d{2}/.test(s)?s.slice(0,10):null};
const tentar=async f=>{try{return{ok:true,valor:await f()}}catch(e){return{ok:false,erro:String(e?.message||e)}}};

async function caminho({sbReq,records,processStore,porProcesso=Djen.porProcesso,clientOptions={}},numero,{now=new Date(),dias=DIAS}={}){
  const cnj=so(numero);if(cnj.length!==20)throw Object.assign(new Error('Informe o número completo do processo.'),{status:400});
  const hoje=Tratamento.ymdSP(now),janela={inicio:Djen.addDaysYmd(hoje,-dias),fim:hoje};
  const [diario,banco,avisos,fichas]=await Promise.all([
    tentar(async()=>{const r=await porProcesso(cnj,janela,{retries:1,...clientOptions});if(r.incompletas?.length)throw new Error(r.incompletas[0].erro);return r.items}),
    tentar(async()=>({rows:rowsFromResult(await sbReq('GET','djen_comunicacoes',null,{select:Tratamento.CAMPOS,cnj:'eq.'+cnj,data_disponibilizacao:'gte.'+janela.inicio,order:'data_disponibilizacao.desc,djen_id.desc',limit:'200'}),'Ler publicações'),
      estado:await Tratamento.lerEstado(records)})),
    // Avisos.ler devolve vazio quando o banco falha; aqui a diferença importa.
    tentar(async()=>{await records.read(Avisos.KEY);return Avisos.ler(records)}),
    tentar(async()=>((await processStore.read())?.processes||[]).filter(p=>Numeros.numerosDaFicha(p).some(x=>x.cnj&&so(x.cnj)===cnj)))
  ]);
  const nomes=new Map((fichas.valor||[]).map(p=>[String(p.id),String(p.nome_oficial||p.nome||p.cliente||'Processo')])),itens=new Map();
  for(const x of diario.valor||[]){
    const id=Djen.idDoItem(x);
    itens.set(id,{id,data:iso(x.data_disponibilizacao||x.dataDisponibilizacao||x.datadisponibilizacao),tipo:x.tipoComunicacao||'Publicação',tribunal:x.siglaTribunal||null,no_diario:true,no_lex:banco.ok?false:null});
  }
  for(const row of banco.valor?.rows||[]){
    const id=String(row.djen_id),i=Tratamento.itemDe(row,{hoje,nomes,tratamento:banco.valor.estado.itens[id],aviso:avisos.valor?.get(id)||null});
    itens.set(id,{id,data:row.data_disponibilizacao,tipo:i.tipo,tribunal:i.tribunal,no_diario:diario.ok?itens.has(id):null,no_lex:true,situacao:i.situacao,controle:i.controle,ligada:!!i.processo_id});
  }
  const publicacoes=[...itens.values()].sort((a,b)=>String(b.data||'').localeCompare(String(a.data||''))||b.id.localeCompare(a.id)).map(p=>({...p,...etapa(p,{avisos:avisos.ok})}));
  return{cnj,janela,diario:diario.ok,banco:banco.ok,avisos:avisos.ok,ficha:fichas.ok?fichas.valor.length>0:null,erros:[diario,banco].filter(x=>!x.ok).map(x=>x.erro),publicacoes};
}
// A primeira etapa que falta, na ordem em que a publicação anda.
function etapa(p,{avisos}){
  if(p.no_lex===null)return{parou:'desconhecida',diz:'está no Diário; não sei se entrou no LEX, porque o banco não respondeu'};
  if(!p.no_lex)return{parou:'leitura',diz:'PAROU NA LEITURA: está no Diário e não entrou no LEX. Abra no tribunal hoje'};
  const c=p.controle||{};
  if(p.situacao==='cancelada')return{parou:null,diz:'cancelada pelo próprio Diário'};
  if(c.conferida)return{parou:null,diz:'chegou ao fim: conferida em '+hora(c.conferida)+(c.conferida_por?' por '+c.conferida_por:'')};
  if(p.situacao==='guardada')return{parou:'lista',diz:'PAROU NA LISTA: o LEX leu e guardou fora do que falta conferir. Abra para ver se tem prazo'};
  if(!avisos)return{parou:'desconhecida',diz:'está no LEX; não consegui ler se o aviso saiu'};
  if(!c.avisada&&!c.aberta)return{parou:'aviso',diz:'PAROU NO AVISO: está no LEX, mas não há registro de aviso no Telegram nem de alguém ter aberto'};
  if(!c.aberta)return{parou:'pessoa',diz:'avisada em '+hora(c.avisada)+'; ninguém abriu ainda'};
  return{parou:'conferencia',diz:'aberta em '+hora(c.aberta)+'; falta marcar como conferida'};
}
function mensagem(r){
  const numero=Tratamento.cnjMask(r.cnj),de='de '+dia(r.janela.inicio)+' a '+dia(r.janela.fim),l=r.publicacoes,linhas=[];
  const falhou=[...(r.diario?[]:['o Diário']),...(r.banco?[]:['o banco do LEX'])];
  if(l.length){
    const paradas=l.filter(p=>p.parou).length;
    linhas.push(numero+': '+(l.length===1?'uma publicação':l.length+' publicações')+' '+de+(falhou.length?'':paradas?', '+(paradas===1?'uma ainda não chegou ao fim':paradas+' ainda não chegaram ao fim'):', e tudo chegou ao fim')+'.','');
    l.slice(0,MOSTRAR).forEach((p,i)=>linhas.push((i+1)+'. '+p.tipo+(p.data?' de '+dia(p.data):'')+(p.tribunal?' ('+p.tribunal+')':'')+(p.controle?.lida?', lida em '+hora(p.controle.lida):'')+': '+p.diz+'.'));
    if(l.length>MOSTRAR)linhas.push('Mais '+(l.length-MOSTRAR)+' na tela Publicações.');
  }else linhas.push(falhou.length?numero+': não sei dizer onde parou.':numero+': nenhuma publicação '+de+', nem no Diário nem no LEX. Conferi os dois agora.');
  if(falhou.length)linhas.push('','Não consegui ler '+falhou.join(' nem ')+' agora, então pode haver publicação que não aparece aqui. Confira em comunica.pje.jus.br.');
  else if(r.ficha===false&&l.length)linhas.push('','Este processo não tem ficha no LEX.');
  return linhas.join('\n');
}
module.exports={caminho,etapa,mensagem};
