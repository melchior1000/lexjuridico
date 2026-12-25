'use strict';
// Agenda de contatos do escritório, guardada no registro lex_contatos (tabela configuracoes).
// Antes a tela dizia "Contato salvo!" e guardava só no aparelho; o servidor gravava numa tabela que
// não existe no banco e respondia "ok" assim mesmo; e a leitura seguinte, vazia, apagava a cópia do
// aparelho. Aqui, gravou é porque o banco confirmou; falha vira erro para a tela dizer a verdade.
const crypto=require('node:crypto');
const CHAVE='lex_contatos',MAX=5000;
const CAMPOS={nome:160,telefone:40,telegram_id:40,cpf:20,email:160,processo_id:80,processo_nome:300,obs:1000};
const erro=(msg,status=422)=>Object.assign(new Error(msg),{status});
const digitos=v=>String(v||'').replace(/\D/g,'');
// (61) 99999-0000, 61999990000 e 5561999990000 são o mesmo telefone.
const telefoneChave=v=>{const d=digitos(v);return d.length>=12&&d.startsWith('55')?d.slice(2):d};
function limpar(entrada){
  const c={};
  for(const [k,max] of Object.entries(CAMPOS)){
    const v=entrada?.[k];
    if(v===undefined||v===null)continue;
    c[k]=String(v).replace(/[\u0000-\u001f]+/g,' ').trim().slice(0,max);
  }
  return c;
}
const mesmo=(a,b)=>{const t=telefoneChave(b.telefone);return!!(t&&telefoneChave(a.telefone)===t)||!!(!t&&b.telegram_id&&a.telegram_id===b.telegram_id)};
const ordenar=l=>l.sort((x,y)=>String(x.nome||'').localeCompare(String(y.nome||''),'pt-BR'));
async function listar(records){
  const v=(await records.read(CHAVE))?.value;
  return ordenar(Array.isArray(v?.contatos)?v.contatos.slice():[]);
}
async function salvar(records,entradas,{por=null,agora=()=>new Date().toISOString()}={}){
  const novos=(Array.isArray(entradas)?entradas:[entradas]).map(limpar);
  if(!novos.length)throw erro('Nenhum contato informado.');
  for(const c of novos){
    if(!c.nome)throw erro('Informe o nome do contato.');
    if(!digitos(c.telefone)&&!c.telegram_id)throw erro('Informe o WhatsApp ou o Telegram de '+c.nome+'.');
  }
  const salvos=[];
  await records.change(CHAVE,old=>{
    salvos.length=0;
    const lista=Array.isArray(old?.contatos)?old.contatos.slice():[];
    for(const c of novos){
      const i=lista.findIndex(x=>mesmo(x,c)),em=agora();
      // Campo em branco não apaga o que já estava anotado.
      const cheios=Object.fromEntries(Object.entries(c).filter(([,v])=>v!==''));
      if(i>=0)lista[i]={...lista[i],...cheios,atualizado_em:em};
      else lista.push({id:'ct_'+crypto.randomUUID().replace(/-/g,'').slice(0,16),...cheios,criado_em:em,criado_por:por});
      salvos.push(i>=0?lista[i]:lista[lista.length-1]);
    }
    if(lista.length>MAX)throw erro('A agenda chegou ao limite de '+MAX+' contatos.');
    return{contatos:lista,atualizado_em:agora()};
  });
  return salvos;
}
async function remover(records,id){
  let achou=false;
  await records.change(CHAVE,old=>{
    const lista=Array.isArray(old?.contatos)?old.contatos:[],resta=lista.filter(c=>String(c.id)!==String(id));
    achou=resta.length<lista.length;
    return achou?{...old,contatos:resta,atualizado_em:new Date().toISOString()}:undefined;
  });
  return achou;
}
async function doProcesso(records,processoId){return(await listar(records)).filter(c=>String(c.processo_id||'')===String(processoId))}
module.exports={CHAVE,listar,salvar,remover,doProcesso,telefoneChave};
