'use strict';
// O caminho de cada publicação até a pessoa, uma por uma: quando o canal aceitou o aviso, se ela teve aviso só dela
// ou foi num resumo, e quando alguém a abriu (botão do Telegram ou tela). Quem conferiu fica no tratamento
// (lib/djen-tratamento.js) ou na confirmação do prazo.
//  - "avisada" é o que o Telegram confirma: que aceitou a mensagem, com o número dela. Ele não diz se a pessoa leu;
//  - "aberta" só existe quando alguém tocou num botão da publicação ou a abriu no LEX;
//  - vale sempre a PRIMEIRA vez. Fica guardado por 400 dias.
const KEY='lex_avisos_publicacao',GUARDA_MS=400*864e5,RESGATE='lex_resgate_publicacoes';
const ID=/^[A-Za-z0-9_-]{1,60}$/;
async function mudar(records,ids,now,fn){
  const l=[...new Set((ids||[]).map(String))].filter(x=>ID.test(x));if(!l.length||!records?.change)return;
  await records.change(KEY,cur=>{
    const itens={...(cur?.itens||{})};let mudou=false;
    for(const id of l){const novo=fn(itens[id]||{});if(novo){itens[id]=novo;mudou=true}}
    if(!mudou)return undefined;
    for(const [k,v] of Object.entries(itens))if(Date.parse(v.avisada||v.aberta)<now.getTime()-GUARDA_MS)delete itens[k];
    return{...(cur||{}),itens};
  });
}
// propria: a mensagem era só desta publicação; mensagem: o número que o Telegram devolveu.
const anotar=(records,ids,{propria=false,mensagem=null,now=new Date()}={})=>mudar(records,ids,now,x=>{
  const em=now.toISOString();if(x.avisada&&(!propria||x.propria))return null;
  return{...x,avisada:x.avisada||em,...(propria&&!x.propria?{propria:em,...(mensagem?{mensagem:String(mensagem)}:{})}:{})};
});
const abrir=(records,id,{por=null,onde=null,now=new Date()}={})=>mudar(records,[id],now,x=>x.aberta?null:{...x,aberta:now.toISOString(),...(por?{aberta_por:String(por)}:{}),...(onde?{onde}:{})});
// Sem registro, não inventa: a publicação sai sem a hora.
async function ler(records){
  try{
    const [a,r]=await Promise.all([records.read(KEY),records.read(RESGATE)]),fim=r?.value?.terminou_em,m=new Map();
    if(fim)for(const x of r.value.itens||[])m.set(String(x.id),{avisada:fim});
    for(const [k,v] of Object.entries(a?.value?.itens||{}))m.set(k,{...v,avisada:[v.avisada,m.get(k)?.avisada].filter(Boolean).sort()[0]||null});
    return m;
  }catch{return new Map()}
}
module.exports={KEY,anotar,abrir,ler};
