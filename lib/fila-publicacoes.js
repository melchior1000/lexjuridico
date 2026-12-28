'use strict';
// Outbox do Telegram. Guarda só identificadores e horários. O texto vem do Diário no momento do envio.
const {randomUUID}=require('node:crypto');
const {rowsFromResult}=require('./supabase');
const KEY='lex_djen_cartoes_v1';
const valido=id=>/^[A-Za-z0-9_-]{1,40}$/.test(id)&&!(id in Object.prototype);
async function fila({records,sbReq,rows,resgate,enviar,agora,desde,relogio=()=>new Date()}){
 const estado=await require('./djen-tratamento').lerEstado(records);
 const avisos=new Map(Object.entries((await records.read('lex_avisos_publicacao'))?.value?.itens||{}));
 const originais=new Set(resgate.map(x=>String(x.id)));
 const candidatos=new Map(resgate.map(x=>[String(x.id),{sigilo:!!x.sigilo,recuperada:true}]));
 const novo=r=>{
   const id=String(r.djen_id);
   if(!r.djen_id||!valido(id))return;
   if(r.motivo_cancelamento||r.prazo_cunhado||r.status==='cancelada'||estado.itens[id]){candidatos.delete(id);return}
   if(r.status==='nova'&&agora-Date.parse(r.observado_em)<900000)return;
   candidatos.set(id,{sigilo:require('./deadline-suggestion').semTexto(r),recuperada:originais.has(id)});
 };
 rows.forEach(novo);
 let parcial=false;
 try{
   for(let pag=0;pag<20;pag++){
     const lote=rowsFromResult(await sbReq('GET','djen_comunicacoes',null,{
       select:'djen_id,status,texto,prazo_cunhado,motivo_cancelamento,observado_em',
       importado_em:'gte.'+desde+'T00:00:00-03:00',data_disponibilizacao:'lt.'+desde,
       status:'in.(nova,casada,orfa)',order:'importado_em.asc,djen_id.asc',limit:'500',offset:String(pag*500)
     }),'Publicações recebidas com atraso');
     lote.forEach(novo);if(lote.length<500)break;if(pag===19)parcial=true;
   }
 }catch{parcial=true}
 const em=agora.toISOString();
 const base=await records.change(KEY,v=>{
   const itens={...v?.itens};let mudou=false;
   for(const [id,d] of candidatos)if(valido(id)&&!avisos.get(id)?.propria&&!itens[id]&&!estado.itens[id]){
     itens[id]={...d,entrou:em};mudou=true;
   }
   return mudou?{itens}:undefined;
 });
 const pendentes=Object.entries(base?.itens||{}).filter(([id,r])=>valido(id)&&!avisos.get(id)?.propria&&!r.enviado&&!r.encerrado&&!estado.itens[id]&&!(Date.parse(r.ate)>+agora))
   .sort(([a,x],[b,y])=>String(x.tentativa||'').localeCompare(y.tentativa||'')||Number(y.sigilo)-Number(x.sigilo)||Number(x.recuperada)-Number(y.recuperada)||x.entrou.localeCompare(y.entrou)||a.localeCompare(b));
 const atuais=pendentes.filter(([,x])=>!x.recuperada),recuperadas=pendentes.filter(([,x])=>x.recuperada);
 const lote=[...atuais.slice(0,5),...recuperadas.slice(0,Math.max(7,12-atuais.length)),...atuais.slice(5)].slice(0,12);
 let falhas=0,entregues=0;
 for(const [id] of lote){
   const uid=randomUUID();
   const mudar=fn=>records.change(KEY,v=>{
     const r=v?.itens?.[id];if(!r)return;
     const item=fn(r);if(item)return {itens:{...v.itens,[id]:item}};
   });
   const v=await mudar(r=>r.enviado||r.encerrado||Date.parse(r.ate)>+agora?undefined:{...r,uid,ate:new Date(+agora+600000).toISOString()});
   if(v?.itens?.[id]?.uid!==uid)continue;
   let retorno=false;
   try{retorno=await enviar('DJEN '+id+' — confira a publicação no LEX.',{individual:true,ids:[id],todas:[id],ultima:true})}catch{/* manter na fila */}
   const quando=relogio().toISOString();
   const entregue=retorno===true,fechado=retorno==='encerrado';
   await mudar(r=>r.uid!==uid?undefined:{...r,ate:null,tentativa:quando,...(entregue?{enviado:quando}:fechado?{encerrado:quando}:{})});
   if(entregue)entregues++;else if(!fechado)falhas++;
 }
 return {ok:!falhas&&!parcial,parcial,entregues,falhas,novas:pendentes.length};
}
module.exports={fila,KEY};
