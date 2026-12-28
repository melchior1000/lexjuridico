'use strict';
// O titular continua pelo app a conversa que tem com o LEX no Telegram.
//
// Quem pode: ser administrador não basta, porque a senha do administrador pode ser de mais de uma pessoa.
// O aparelho é ligado uma vez, com um código que o LEX manda só para o Telegram do titular. O aparelho
// guarda uma chave; aqui fica só o resumo dela. Sem a chave, nada é enviado, seja qual for o login.
//
// O que não passa por aqui: comando com barra e qualquer "sim" que valha como autorização (mensagem a
// cliente, prazo, ciência, mudança na ficha). A autorização continua no Telegram, ao lado do que ela autoriza.
const crypto=require('node:crypto');
const {escolher}=require('./perguntas-conversa');
const {ehOk}=require('./andamento-conversa');
const CODIGO='lex_app_titular_codigo',APARELHOS='lex_app_titular_aparelhos',PEDIDO='lex_app_titular_pedido:';
const VALE_MS=10*60000,ENTRE_MS=60000,TENTATIVAS=5,MAX_APARELHOS=5,MAX_TEXTO=3000;
const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/,CHAVE=/^[a-f0-9]{64}$/;
const resumo=v=>crypto.createHash('sha256').update(String(v)).digest('hex');
const erro=(status,msg)=>Object.assign(new Error(msg),{status});
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}/ ]+/gu,' ').replace(/\s+/g,' ').trim();
// Curta: qualquer frase de até quatro palavras que comece dizendo sim. Sempre: as frases que valem por si.
const CURTA=/^(?:sim|ok|okay|pode|podem|manda|mande|envia|envie|autorizado|confirma|confirmado|aprovado|aprovada|grava|gravar|isso|certo|correto|positivo|fechado|beleza|blz)\b/;
const SEMPRE=/^(?:autorizo|confirmo|aprovo|sem prazo|nao e noss[oa]|ja tratei|tratada fora|reabr\w+ (?:a )?intimacao)\b/;

// Devolve o motivo de não aceitar o texto, ou null.
function autorizacao(texto,abertas=[]){
  const t=String(texto||'').trim(),n=norm(t);
  if(/^[/!]/.test(t))return'Comando com barra vale só no Telegram.';
  if(!n||ehOk(t)||SEMPRE.test(n)||CURTA.test(n)&&n.split(' ').length<=4||/^(?:a |o |opcao |numero )?\d{1,2}$/.test(n)||abertas.some(p=>escolher(p,t)))return'Autorização e escolha de opção valem só no Telegram, ao lado da pergunta do LEX.';
  return null;
}

function criarRetomada({records,conversa,chatId,mandarCodigo,continuar,abertas=async()=>[],esperandoSim=async()=>false,turno,now=()=>Date.now(),sortear=()=>String(crypto.randomInt(0,1e6)).padStart(6,'0')}){
  const dono=()=>{const c=String(chatId?.()||'');if(!/^[1-9]\d*$/.test(c))throw erro(503,'O Telegram do titular não está ligado no LEX.');return c};
  // O aparelho só vale para o Telegram que o ligou: se o titular do servidor mudar, liga de novo.
  const daChave=async chave=>{
    if(typeof chave!=='string'||!CHAVE.test(chave))return null;
    const h=resumo(chave),l=(await records.read(APARELHOS))?.value?.itens||[];
    return l.find(a=>a.h===h&&a.dono===resumo(dono()))||null;
  };
  async function ligado(chave){return!!await daChave(chave)}
  async function pedirCodigo(){
    dono();const codigo=sortear(),sal=crypto.randomBytes(16).toString('hex'),em=now();let cedo=false;
    await records.change(CODIGO,old=>{cedo=em-(Number(old?.em)||0)<ENTRE_MS;return cedo?undefined:{h:resumo(sal+codigo),sal,em,erros:0}});
    if(cedo)throw erro(429,'Acabei de mandar um código. Espere um minuto para pedir outro.');
    if(await mandarCodigo(codigo)!==true){await records.change(CODIGO,()=>({em:0}));throw erro(502,'Não consegui mandar o código para o seu Telegram.')}
    return{ok:true};
  }
  async function ligar(codigo){
    const d=dono(),c=String(codigo||'').replace(/\D/g,'');let certo=false;
    // Conta a tentativa e queima o código na mesma gravação: dois pedidos juntos não acertam duas vezes.
    await records.change(CODIGO,old=>{
      if(!old?.h||now()-old.em>VALE_MS||old.erros>=TENTATIVAS)return undefined;
      certo=c.length===6&&crypto.timingSafeEqual(Buffer.from(resumo(old.sal+c)),Buffer.from(old.h));
      return certo?{em:old.em}:{...old,erros:old.erros+1};
    });
    if(!certo)throw erro(400,'Código errado ou vencido. Confira no Telegram ou peça outro.');
    const chave=crypto.randomBytes(32).toString('hex');
    await records.change(APARELHOS,old=>({itens:[...(old?.itens||[]),{h:resumo(chave),dono:resumo(d),em:new Date(now()).toISOString()}].slice(-MAX_APARELHOS)}));
    return{ok:true,chave};
  }
  async function desligar(chave){const a=await daChave(chave);if(a)await records.change(APARELHOS,old=>({itens:(old?.itens||[]).filter(x=>x.h!==a.h)}));return{ok:true}}

  async function enviar(b={}){
    const d=dono();
    if(!await ligado(b.chave))throw erro(403,'Este aparelho não está ligado ao Telegram do titular.');
    const texto=typeof b.texto==='string'?b.texto.trim():'';
    if(!texto||texto.length>MAX_TEXTO)throw erro(400,'Escreva uma mensagem de até '+MAX_TEXTO+' letras.');
    if(typeof b.request_id!=='string'||!UUID.test(b.request_id)||Object.keys(b).some(k=>!['texto','request_id','ultimo','chave'].includes(k)))throw erro(400,'Pedido inválido.');
    return turno(async()=>{
      const nao=autorizacao(texto,await abertas(d));if(nao)throw erro(409,nao);
      if(await esperandoSim(d))throw erro(409,'O LEX está esperando o seu sim ou não no Telegram. Responda lá primeiro.');
      const ultima=(await conversa.ler({canal:'telegram'})).mensagens.at(-1);
      if(!ultima||ultima.id!==b.ultimo)throw erro(409,'Chegou mensagem nova na conversa. Leia antes de enviar.');
      const uid=crypto.randomUUID(),id='app:'+b.request_id,key=PEDIDO+b.request_id;
      const v=await records.change(key,old=>old?undefined:{uid,estado:'recebido',em:new Date(now()).toISOString()});
      if(v?.uid!==uid)throw erro(409,'Esta mensagem já foi recebida.');
      // Primeiro guarda, depois faz: sem gravação, nada sai para o Telegram.
      if(!conversa.registrar({canal:'telegram',de:'titular',origem:'app',id,texto,topico:ultima.topico}))throw new Error('Registro indisponível');
      await conversa.persistir('telegram',id);
      let r='incerto';
      try{r=await continuar({chatId:d,threadId:ultima.topico||null,tipoChat:'private',canal:'telegram',eventId:id,nomeUsuario:'Titular'},texto)}
      finally{await records.change(key,old=>({...old,estado:r})).catch(()=>{})}
      if(r==='nao_saiu')throw erro(502,'A mensagem não chegou ao Telegram e o LEX não fez nada com ela. Tente de novo.');
      await conversa.persistir('telegram').catch(()=>{});
      return{ok:true,respondeu:r==='respondeu'};
    },{desiste:true});
  }
  return{ligado,pedirCodigo,ligar,desligar,enviar};
}
module.exports={criarRetomada,autorizacao};
