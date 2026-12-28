'use strict';
// Uma fala do titular de cada vez, venha do Telegram ou do app: a memória da conversa é uma só.
// O Telegram nunca fica preso: se a fala do app demorar mais que o limite, ele segue assim mesmo.
function criarTurno({now=()=>Date.now()}={}){
  let atual=null;
  return async function comTurno(fazer,{esperaMs=8000,desiste=false}={}){
    const ate=now()+esperaMs;
    while(atual){
      const falta=ate-now();if(falta<=0)break;
      let t;await Promise.race([atual,new Promise(r=>{t=setTimeout(r,falta)})]);clearTimeout(t);
    }
    if(atual&&desiste)throw Object.assign(new Error('O LEX está respondendo outra mensagem sua. Espere a resposta e mande de novo.'),{status:409});
    const p=Promise.resolve().then(fazer),meu=p.then(()=>{},()=>{});atual=meu;
    try{return await p}finally{if(atual===meu)atual=null}
  };
}
module.exports={criarTurno};
