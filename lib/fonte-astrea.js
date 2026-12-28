'use strict';
// =====================================================================
// FONTE DE INTIMAÇÕES: ASTREA (serviço contratado)
// ---------------------------------------------------------------------
// Quem entra no portal do tribunal é o Astrea, com o acesso que o advogado cadastra LÁ, no site deles. O LEX não
// vê nem guarda a senha do tribunal: recebe só uma autorização para ler as publicações que o Astrea já capturou.
//
// Documentação lida em 28/12/2026 (docs.api.astrea.net.br):
//  - POST /v1/api/clippings/query e GET /v1/api/clippings/{id}: "leitura de publicações", escopo clipping:read.
//    Não existe chamada para abrir, tratar ou descartar intimação. "opened" diz se ela já foi aberta;
//  - o texto da lista vem cortado em 500 letras; não há campo de prazo nem estado da captura por tribunal;
//  - autorização por código (device code). O token dura 10 minutos; o de renovação, 30 dias, muda a cada uso.
//
// Travas deste arquivo: só saem as quatro chamadas da lista CHAMADAS, todas para api.astrea.net.br, e o único
// escopo pedido é o de leitura. Autorização que venha com direito de escrever é recusada.
//
// Outro fornecedor entra no mesmo lugar: basta um módulo com id, nome, ligada(), coletar({desde,ate}) e texto(id)
// (ver lib/intimacoes-portal.js).
// =====================================================================
const {cifrar,decifrar,chaveDoCofre}=require('./cofre');
const {tribunalDoCnj}=require('./tribunal-do-cnj');
const KEY='lex_fonte_astrea',ID='astrea',NOME='Astrea',BASE='https://api.astrea.net.br',ESCOPO='clipping:read';
const CHAMADAS=[['POST',/^\/auth\/device$/],['POST',/^\/token$/],['POST',/^\/v1\/api\/clippings\/query$/],['GET',/^\/v1\/api\/clippings\/\d{1,19}$/]];
const PODE=new Set(['admin','advogado']),PAGINA=100,MAX_PAGINAS=60,DIAS=31;
const DEVICE='urn:ietf:params:oauth:grant-type:device_code';

class FonteErro extends Error{constructor(code,message,extra={}){super(message);this.code=code;Object.assign(this,extra)}}
const erro=(m,status=400)=>Object.assign(new Error(m),{status});
const FALHA={
  autorizacao:'O Astrea não aceita mais a autorização do LEX. É preciso autorizar de novo.',
  sem_api:'A conta do Astrea está sem a ligação com outros programas (API). Fale com o suporte deles.',
  limite:'O Astrea pediu para esperar: muitas consultas.',
  fora:'O Astrea não respondeu.',
  resposta_invalida:'O Astrea respondeu algo que o LEX não entendeu.'
};
const falha=(code,extra)=>new FonteErro(code,FALHA[code],extra);
const emSigilo=t=>/sigilos|sob sigilo|segredo de justi/i.test(t);
const dia=v=>(String(v||'').match(/^\d{4}-\d{2}-\d{2}/)||[null])[0];

// Uma publicação do Astrea no formato que o LEX usa para qualquer fornecedor.
function daPublicacao(p={}){
  const texto=String(p.content||'').replace(/\s+/g,' ').trim(),cnj=String(p.lawsuitNumber||'').replace(/\D/g,''),g=p.gazette||{};
  return{id:String(p.id||''),cnj:cnj.length===20?cnj:null,numero:String(p.lawsuitNumber||'').slice(0,40)||null,tribunal:tribunalDoCnj(cnj)||String(g.name||'').slice(0,60)||null,
    orgao:[g.division,g.court].filter(Boolean).join(', ').slice(0,120)||null,avisada_em:dia(p.releaseDate)||dia(p.clippingDate),
    // Só "true" é aberta; campo ausente fica sem resposta, e a tela diz isso.
    aberta:p.opened===true?true:p.opened===false?false:null,sigilosa:emSigilo(texto),texto,texto_cortado:texto.length>=490,
    descartada:p.status==='DISCARDED'};
}

function createFonteAstrea({records,chave=chaveDoCofre(),fetchImpl=globalThis.fetch,now=()=>new Date(),log=()=>{},timeoutMs=45000}={}){
  let token=null,renovando=null;
  const ler=async()=>(await records.read(KEY))?.value||null;
  const exigir=p=>{if(!PODE.has(String(p||'')))throw erro('Só o advogado ou o administrador mexe nesta ligação.',403)};

  async function chamar(metodo,caminho,{form,json,bearer}={}){
    if(!CHAMADAS.some(([m,re])=>m===metodo&&re.test(caminho)))throw new FonteErro('proibida','Chamada fora da lista permitida.');
    let r,corpo=null;
    try{
      r=await fetchImpl(BASE+caminho,{method:metodo,redirect:'error',signal:AbortSignal.timeout(timeoutMs),
        headers:{Accept:'application/json',...(form?{'Content-Type':'application/x-www-form-urlencoded'}:json?{'Content-Type':'application/json'}:{}),...(bearer?{Authorization:'Bearer '+bearer}:{})},
        body:form?new URLSearchParams(form).toString():json?JSON.stringify(json):undefined});
    }catch{throw falha('fora')}
    try{corpo=await r.json()}catch{corpo=null}
    return{status:r.status,corpo,esperar:Number(r.headers?.get?.('retry-after'))||null};
  }
  // O que deu errado, sem repetir nada do que o serviço devolveu.
  function traduzir({status,corpo,esperar}){
    const c=String(corpo?.code||corpo?.error||'');
    if(c==='API_NOT_SUBSCRIBED')return falha('sem_api');
    if(status===401||c==='SESSION_REVOKED'||c==='INSUFFICIENT_SCOPE'||c==='invalid_grant'||c==='invalid_client')return falha('autorizacao',{definitivo:c!=='UNAUTHORIZED'&&!!c});
    if(status===429)return falha('limite',{esperar});
    if(status>=500)return falha('fora');
    return falha('resposta_invalida',{status});
  }
  const guardar=(segredos,extra)=>records.change(KEY,c=>({...(c||{}),...extra,cofre:cifrar(chave,ID,segredos)}));
  const abrir=c=>{try{return decifrar(chave,ID,c.cofre)}catch{throw falha('autorizacao',{definitivo:true})}};
  function conferirEscopo(corpo){
    const s=String(corpo?.scope||'').split(/\s+/);
    if(s.some(x=>/:write$/.test(x)))throw erro('O Astrea devolveu uma autorização que permite alterar dados. O LEX só aceita a de leitura. Nada foi ligado.',409);
    if(!s.includes(ESCOPO))throw erro('A autorização não inclui a leitura das publicações. Nada foi ligado.',409);
  }

  // Renova uma vez só, mesmo com duas leituras juntas: cada renovação mata o código anterior.
  function acesso(){
    if(token&&token.vale>now().getTime()+30000)return Promise.resolve(token.valor);
    return renovando||=(async()=>{
      const c=await ler();if(!c?.ligado||!c.cofre)throw falha('autorizacao',{definitivo:true});
      const s=abrir(c),r=await chamar('POST','/token',{form:{grant_type:'refresh_token',client_id:s.client_id,client_secret:s.client_secret,refresh_token:s.refresh_token}});
      if(r.status!==200||!r.corpo?.access_token){
        const e=r.status===400?falha('autorizacao',{definitivo:true}):traduzir(r);
        if(e.code==='autorizacao')await records.change(KEY,x=>x?{...x,ligado:false,motivo:e.message}:undefined);
        throw e;
      }
      // Guarda o código novo antes de usar o token: se cair aqui, a próxima leitura ainda entra.
      if(r.corpo.refresh_token)await guardar({...s,refresh_token:r.corpo.refresh_token},{renovado_em:now().toISOString()});
      token={valor:r.corpo.access_token,vale:now().getTime()+(Number(r.corpo.expires_in)||600)*1000};
      return token.valor;
    })().finally(()=>{renovando=null});
  }
  async function pedir(metodo,caminho,o={}){
    let r=await chamar(metodo,caminho,{...o,bearer:await acesso()});
    if(r.status===401){token=null;r=await chamar(metodo,caminho,{...o,bearer:await acesso()})}
    if(r.status!==200){
      const e=traduzir(r);
      if(e.code==='autorizacao'){token=null;await records.change(KEY,x=>x?{...x,ligado:false,motivo:e.message}:undefined)}
      throw e;
    }
    return r.corpo;
  }

  // As intimações do portal que o Astrea RECEBEU no período (e não as disponibilizadas): assim a que chegou lá com
  // atraso também entra. O período é cortado em 31 dias, o máximo deles.
  async function coletar({desde,ate}={}){
    const fim=dia(ate)||dia(now().toISOString()),limite=new Date(Date.parse(fim+'T12:00:00Z')-(DIAS-1)*864e5).toISOString().slice(0,10);
    const base={date:{field:'RECEIVED_DATE',from:desde&&dia(desde)>limite?dia(desde):limite,to:fim},source:'ELECTRONIC_SUBPOENA',limit:PAGINA},itens=new Map();
    let cursor=null,completa=false;
    for(let n=0;n<MAX_PAGINAS;n++){
      const r=await pedir('POST','/v1/api/clippings/query',{json:cursor?{...base,cursor}:base});
      if(!Array.isArray(r?.items))throw falha('resposta_invalida');
      for(const p of r.items){if(p?.source!=='ELECTRONIC_SUBPOENA')continue;const x=daPublicacao(p);if(x.id)itens.set(x.id,x)}
      if(!r.nextCursor){completa=true;break}
      cursor=r.nextCursor;
    }
    return{itens:[...itens.values()],completa,tribunais:null};
  }
  async function texto(id){
    if(!/^\d{1,19}$/.test(String(id)))throw erro('Intimação desconhecida.');
    const x=daPublicacao(await pedir('GET','/v1/api/clippings/'+id));return x.texto;
  }

  // ---- Ligar: as duas chaves nascem no Astrea; a pessoa autoriza na página deles ----
  async function ligar({client_id,client_secret,perfil}={}){
    exigir(perfil);if(!chave)throw erro('O cofre do LEX não está pronto neste servidor. Nada foi guardado.',503);
    const s={client_id:String(client_id||'').trim(),client_secret:String(client_secret||'').trim()};
    if(!s.client_id||!s.client_secret||s.client_id.length>300||s.client_secret.length>500)throw erro('Preencha as duas chaves que o Astrea mostra.');
    let r;try{r=await chamar('POST','/auth/device',{form:{...s,scope:ESCOPO}})}catch(e){throw erro(e.message+' Nada foi guardado.',502)}
    if(r.status!==200||!r.corpo?.device_code)throw erro('O Astrea não aceitou as chaves. Nada foi guardado.',422);
    // A pessoa só é mandada para a página do próprio Astrea.
    let u;try{u=new URL(r.corpo.verification_uri_complete||r.corpo.verification_uri)}catch{u=null}
    if(!u||u.protocol!=='https:'||u.hostname!=='api.astrea.net.br'||u.username||u.port)throw erro('O endereço de autorização não é do Astrea. Parei por segurança.',502);
    const vale=new Date(now().getTime()+(Number(r.corpo.expires_in)||600)*1000).toISOString();
    await records.change(KEY,c=>({...(c||{}),ligado:false,motivo:'Falta autorizar na página do Astrea.',esperando_ate:vale,pedido_por:String(perfil),cofre:cifrar(chave,ID,{...s,device_code:r.corpo.device_code})}));
    return{ok:true,endereco:u.href,codigo:String(r.corpo.user_code||'').slice(0,20),vale_ate:vale,esperar_segundos:Math.max(5,Number(r.corpo.interval)||5)};
  }
  async function concluir({perfil}={}){
    exigir(perfil);const c=await ler();if(!c?.cofre||!c.esperando_ate)throw erro('Nenhuma autorização em andamento. Comece de novo.',409);
    const s=abrir(c);let r;try{r=await chamar('POST','/token',{form:{grant_type:DEVICE,client_id:s.client_id,client_secret:s.client_secret,device_code:s.device_code}})}catch(e){throw erro(e.message,502)}
    const e=String(r.corpo?.error||'');
    if(e==='authorization_pending'||e==='slow_down')return{ok:true,esperando:true,devagar:e==='slow_down'};
    if(r.status!==200||!r.corpo?.access_token||!r.corpo?.refresh_token){
      await records.change(KEY,x=>x?{...x,esperando_ate:null,cofre:null,motivo:'A autorização não foi concluída.'}:undefined);
      throw erro(e==='expired_token'?'O código venceu. Comece de novo.':'O Astrea não concluiu a autorização. Comece de novo.',422);
    }
    try{conferirEscopo(r.corpo)}catch(x){await records.change(KEY,y=>y?{...y,esperando_ate:null,cofre:null,motivo:x.message}:undefined);throw x}
    await guardar({client_id:s.client_id,client_secret:s.client_secret,refresh_token:r.corpo.refresh_token},{ligado:true,motivo:null,esperando_ate:null,em:now().toISOString(),por:String(perfil)});
    token={valor:r.corpo.access_token,vale:now().getTime()+(Number(r.corpo.expires_in)||600)*1000};
    return{ok:true,ligado:true};
  }
  async function parar({perfil}={}){exigir(perfil);token=null;await records.change(KEY,c=>c?{...c,ligado:false,motivo:'Parado por você.'}:undefined);return{ok:true}}
  async function voltar({perfil}={}){exigir(perfil);await records.change(KEY,c=>c?.cofre&&!c.esperando_ate?{...c,ligado:true,motivo:null}:undefined);return{ok:true}}
  async function apagar({perfil}={}){exigir(perfil);token=null;await records.change(KEY,c=>c?{ligado:false,motivo:null,cofre:null}:undefined);return{ok:true}}
  async function status(){
    const c=await ler(),venceu=c?.esperando_ate&&Date.parse(c.esperando_ate)<now().getTime();
    return{id:ID,nome:NOME,situacao:c?.ligado?'ligada':c?.esperando_ate&&!venceu?'esperando_autorizacao':c?.cofre?'parada':'desligada',motivo:c?.motivo||null,em:c?.em||null};
  }
  const ligada=async()=>(await ler())?.ligado===true;
  void log;
  return{id:ID,nome:NOME,ligada,coletar,texto,ligar,concluir,parar,voltar,apagar,status};
}
module.exports={KEY,ID,NOME,BASE,ESCOPO,CHAMADAS,FonteErro,createFonteAstrea,daPublicacao};
