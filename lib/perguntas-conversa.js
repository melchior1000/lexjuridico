'use strict';
// Perguntas que o LEX fez na conversa e ainda esperam resposta: de qual caso é o documento, gravar o
// prazo, aprovar a minuta. Ficam no banco (um registro só), então reiniciar o servidor não perde
// nenhuma. A resposta vem por botão (diz exatamente qual pergunta) ou escrita (vale para a última).
const crypto=require('node:crypto');
const CHAVE='lex_perguntas_conversa',MAX=80,VALIDADE=14*24*60*60*1000;
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[.!?]+$/,'').replace(/\s+/g,' ').trim();
const ORDINAIS={primeiro:1,primeira:1,segundo:2,segunda:2,terceiro:3,terceira:3,quarto:4,quarta:4,quinto:5,quinta:5,ultimo:-1,ultima:-1};
const SIM=/^(sim|pode|pode sim|pode gravar|ok|isso|isso mesmo|confirmo|confirma|aprovo|aprovado|aprovada|grava|gravar|certo|correto|e esse|esse mesmo)$/;
const NAO=/^(nao|nao precisa|cancela|cancelar|deixa|deixa pra la|descarta|depois|agora nao)$/;

function createPerguntas({records,now=()=>Date.now()}){
  let memoria=null;
  async function carregar(){
    if(memoria)return memoria;
    const v=(await records.read(CHAVE))?.value;
    memoria=Array.isArray(v?.abertas)?v.abertas:[];
    return memoria;
  }
  // Toda mudança relê o banco e só depois troca a cópia da memória.
  async function mudar(fn){
    let saida;
    const v=await records.change(CHAVE,old=>{
      const vivas=(Array.isArray(old?.abertas)?old.abertas:[]).filter(p=>now()-Date.parse(p.em)<VALIDADE);
      saida=fn(vivas);
      return{abertas:saida.lista.slice(-MAX),atualizado_em:new Date(now()).toISOString()};
    });
    memoria=(v?.value?.abertas)||v?.abertas||saida.lista;
    return saida.retorno;
  }
  async function abrir({conversa,tipo,texto,opcoes=[],dados={},livre=false,substitui=null}){
    const p={id:crypto.randomBytes(5).toString('hex'),conversa:String(conversa),tipo,texto,opcoes:opcoes.map(o=>({v:String(o.v),r:String(o.r).slice(0,60),...(/^https:\/\/\S+$/.test(o.url||'')?{url:String(o.url)}:{})})),dados,livre,em:new Date(now()).toISOString(),message_id:null};
    return mudar(l=>({lista:[...l.filter(x=>!(substitui&&substitui(x))),p],retorno:p}));
  }
  const fechar=id=>mudar(l=>({lista:l.filter(p=>p.id!==id),retorno:l.find(p=>p.id===id)||null}));
  const atualizar=(id,fn)=>mudar(l=>({lista:l.map(p=>p.id===id?fn(p):p),retorno:true}));
  const marcar=(id,message_id)=>atualizar(id,p=>({...p,message_id}));
  const abertas=async conversa=>(await carregar()).filter(p=>p.conversa===String(conversa)&&now()-Date.parse(p.em)<VALIDADE);
  const achar=async id=>(await carregar()).find(p=>p.id===id)||null;
  const ultima=async conversa=>(await abertas(conversa)).at(-1)||null;
  return{abrir,fechar,marcar,atualizar,abertas,achar,ultima};
}
// O que a pessoa escreveu é uma das opções? Devolve a opção ou null (nunca aproxima).
function escolher(pergunta,texto){
  const t=norm(texto),op=pergunta?.opcoes||[];
  if(!t||!op.length)return null;
  const n=t.replace(/^(?:a |o |opcao |numero )/,'');
  if(/^\d{1,2}$/.test(n)){
    if(op[Number(n)-1])return op[Number(n)-1];
    const valor=op.filter(o=>new RegExp('^'+n+'\\b').test(o.r));return valor.length===1?valor[0]:null; // "15" para "15 dias úteis"
  }
  if(ORDINAIS[n])return ORDINAIS[n]<0?op.at(-1):op[ORDINAIS[n]-1]||null;
  const igual=op.filter(o=>norm(o.r)===t);if(igual.length===1)return igual[0];
  const sim=op.find(o=>o.v==='sim'),nao=op.find(o=>o.v==='nao'||o.v==='depois');
  if(sim&&SIM.test(t))return sim;
  // "sim" para "Gravo?" quando só há uma forma de dizer sim ("Gravar 03/02/2027").
  if(!sim&&nao&&SIM.test(t)){const positivas=op.filter(o=>o!==nao);if(positivas.length===1)return positivas[0]}
  if(nao&&NAO.test(t))return nao;
  if(t.length>=4){const parte=op.filter(o=>norm(o.r).startsWith(t));if(parte.length===1)return parte[0]}
  return null;
}
const dadoDoBotao=(id,i)=>'lx:'+id+':'+i;
function lerBotao(data){const m=String(data||'').match(/^lx:([a-f0-9]{10}):(\d{1,2})$/);return m?{id:m[1],indice:Number(m[2])}:null}
// Botões do Telegram: um por linha quando o texto é comprido, dois quando cabe.
function teclado(pergunta){
  const linhas=[];let atual=[];
  pergunta.opcoes.forEach((o,i)=>{
    const b=/^https:\/\//.test(o.url||'')?{text:o.r,url:o.url}:{text:o.r,callback_data:dadoDoBotao(pergunta.id,i)};
    if(o.r.length>18){if(atual.length){linhas.push(atual);atual=[]}linhas.push([b]);return}
    atual.push(b);if(atual.length===2){linhas.push(atual);atual=[]}
  });
  if(atual.length)linhas.push(atual);
  return linhas.length?{inline_keyboard:linhas}:null;
}
const comNumeros=p=>p.texto+(p.opcoes.length?'\n\n'+p.opcoes.map((o,i)=>(i+1)+'. '+o.r).join('\n'):'');
module.exports={CHAVE,createPerguntas,escolher,lerBotao,teclado,comNumeros,dadoDoBotao};
