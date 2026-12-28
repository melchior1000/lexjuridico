'use strict';
// A que horas cada publicação foi avisada. O LEX guardava quais já tinha avisado, mas não a hora: não dava para
// provar quanto tempo passou entre sair no Diário, o LEX ler e a pessoa receber. Aqui fica a PRIMEIRA entrega
// confirmada pelo canal, por publicação, durante 120 dias.
const KEY='lex_avisos_publicacao',GUARDA_MS=120*864e5,RESGATE='lex_resgate_publicacoes';
async function anotar(records,ids,now=new Date()){
  const l=[...new Set((ids||[]).map(String))].filter(x=>/^[A-Za-z0-9_-]{1,60}$/.test(x));if(!l.length)return;
  const em=now.toISOString();
  await records.change(KEY,cur=>{
    const q={...(cur?.quando||{})};let mudou=false;
    for(const id of l)if(!q[id]){q[id]=em;mudou=true}
    if(!mudou)return undefined;
    for(const [k,v] of Object.entries(q))if(Date.parse(v)<now.getTime()-GUARDA_MS)delete q[k];
    return{...(cur||{}),quando:q};
  });
}
// Sem registro da hora, não inventa: a publicação sai sem a hora do aviso.
async function ler(records){
  try{
    const [a,r]=await Promise.all([records.read(KEY),records.read(RESGATE)]),fim=r?.value?.terminou_em,m=new Map();
    if(fim)for(const x of r.value.itens||[])m.set(String(x.id),fim);
    for(const [k,v] of Object.entries(a?.value?.quando||{}))m.set(k,v);
    return m;
  }catch{return new Map()}
}
module.exports={KEY,anotar,ler};
