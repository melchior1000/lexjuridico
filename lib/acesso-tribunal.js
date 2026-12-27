'use strict';
// =====================================================================
// O ACESSO DO ADVOGADO AO TRIBUNAL, LIGADO POR ELE MESMO, NA TELA DO LEX
// ---------------------------------------------------------------------
// O que este módulo garante:
//  - só aparece para ligar o tribunal que o escritório liberou, com o endereço oficial e a prova de que o
//    tribunal aceita (registro lex_tribunais_liberados). Nenhum vem liberado de fábrica: ver docs/PJE_MNI.md;
//  - CPF e senha são testados no tribunal e guardados cifrados (AES-256-GCM). A chave do cofre não fica no
//    banco. CPF e senha nunca voltam para a tela, nunca vão para registro, aviso ou mensagem de erro;
//  - com esse acesso o LEX só pede a LISTA de intimações pendentes. Abrir o texto dá ciência (Lei 11.419/2006,
//    art. 5º, §1º) e ler o processo pode valer como vista (art. 9º, §1º): as duas chamadas ficam bloqueadas;
//  - senha recusada para na hora, para não bloquear o acesso do advogado no tribunal;
//  - o advogado para ou apaga quando quiser. Apagar tira o CPF e a senha do banco.
// =====================================================================
const crypto=require('node:crypto');
const Mni=require('./pje-mni');
const Monitor=require('./pje-monitor');
const ACESSO='lex_acesso_tribunal',LIBERADOS='lex_tribunais_liberados';
const PODE=new Set(['admin','advogado']),VE=new Set(['admin','advogado','secretaria']);
const INTERVALO=2*60*60*1000,MAX_RECUSAS=2,JANELA_RECUSAS=60*60*1000;
const erro=(m,status=400)=>Object.assign(new Error(m),{status});
const digitos=v=>String(v||'').replace(/\D/g,'');

// O que se sabe de cada tribunal (fontes e data em docs/PJE_MNI.md). "falta" é o que a tela diz enquanto
// ele não está liberado.
const TRIBUNAIS=Object.freeze([
  {sigla:'TRF6',sistema:'eproc',nome:'Justiça Federal de Minas',falta:'Só com autorização do tribunal, pedida por ofício. A senha do advogado não serve.'},
  {sigla:'TRF1',sistema:'PJe',nome:'Justiça Federal do DF, Goiás e outros',falta:'Falta o tribunal confirmar se aceita escritório de advocacia.'},
  {sigla:'TJMG',sistema:'PJe',nome:'Justiça de Minas',falta:'Pede certificado digital, e o tribunal está trocando o PJe pelo eproc.'},
  {sigla:'TJDFT',sistema:'PJe',nome:'Justiça do Distrito Federal',falta:'Falta o tribunal confirmar se aceita escritório de advocacia.'},
  {sigla:'TJGO',sistema:'Projudi',nome:'Justiça de Goiás',falta:'Falta o tribunal confirmar se aceita escritório de advocacia.'},
  {sigla:'TJSP',sistema:'e-SAJ e eproc',nome:'Justiça de São Paulo',falta:'Falta o tribunal confirmar qual acesso ele aceita.'}
]);
const doTribunal=s=>TRIBUNAIS.find(t=>t.sigla===String(s||'').toUpperCase())||null;

function cpfValido(v){
  const d=digitos(v);if(d.length!==11||/^(\d)\1{10}$/.test(d))return false;
  const dv=n=>{let s=0;for(let i=0;i<n;i++)s+=Number(d[i])*(n+1-i);return(s*10)%11%10};
  return dv(9)===Number(d[9])&&dv(10)===Number(d[10]);
}

// ---- Cofre ----
// A chave nasce de um segredo que só existe no servidor: quem tiver só uma cópia do banco não abre nada.
function chaveDoCofre(env=process.env){
  const base=String(env.LEX_COFRE_KEY||env.SUPABASE_KEY||'');
  return base.length>=16?Buffer.from(crypto.hkdfSync('sha256',base,'lex-cofre-v1','acesso-tribunal',32)):null;
}
const rotulo=sigla=>Buffer.from('lex|acesso-tribunal|v1|'+sigla,'utf8');
function cifrar(chave,sigla,dado){
  const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',chave,iv);c.setAAD(rotulo(sigla));
  const corpo=Buffer.concat([c.update(JSON.stringify(dado),'utf8'),c.final()]);
  return{v:1,iv:iv.toString('base64'),marca:c.getAuthTag().toString('base64'),dado:corpo.toString('base64')};
}
function decifrar(chave,sigla,x){
  const d=crypto.createDecipheriv('aes-256-gcm',chave,Buffer.from(String(x?.iv||''),'base64'),{authTagLength:16});
  d.setAAD(rotulo(sigla));d.setAuthTag(Buffer.from(String(x?.marca||''),'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(String(x?.dado||''),'base64')),d.final()]).toString('utf8'));
}

const FALHA={
  autenticacao:'O tribunal não aceitou o CPF ou a senha.',
  rede:'O tribunal não respondeu. Tente mais tarde.',
  timeout:'O tribunal demorou demais para responder. Tente mais tarde.',
  http:'O endereço do tribunal não respondeu como devia. Avise quem cuida do LEX.',
  resposta_invalida:'O tribunal respondeu algo que o LEX não entendeu. Avise quem cuida do LEX.'
};
const motivoDe=e=>FALHA[e?.code]||'O tribunal recusou a consulta.';

function createAcessoTribunal({records,processStore,chave=chaveDoCofre(),transport,notify=async()=>{},now=()=>new Date(),log=()=>{}}={}){
  let rodando=false,relogio=null;const recusas=new Map();
  const ler=async k=>(await records.read(k))?.value||{};
  const mudar=(sigla,f)=>records.change(ACESSO,cur=>{const itens={...(cur?.itens||{})},novo=f(itens[sigla]||null);if(novo===undefined)return undefined;if(novo===null)delete itens[sigla];else itens[sigla]=novo;return{...(cur||{}),itens}});
  // Endereço liberado: só https em .jus.br (a senha não sai para outro lugar).
  async function liberados(){
    const out={};for(const [s,x] of Object.entries((await ler(LIBERADOS)).itens||{})){const t=doTribunal(s);if(!t||!x?.endereco)continue;try{out[t.sigla]=Mni.parseTribunais(t.sigla+'='+x.endereco)[0].endpoint}catch{log('[Tribunal] endereço liberado inválido: '+t.sigla)}}
    return out;
  }
  // Cliente que só sabe pedir a lista. O erro sai sem nada do que o tribunal devolveu.
  function cliente(sigla,endpoint,{cpf,senha}){
    const c=Mni.createMniClient({configurado:true,erro:null,faltando:[],tribunais:[{sigla,endpoint,sistema:'pje'}],credenciais:{cpf,senha,pfx:null,pfxSenha:''},ns:Mni.NS,timeoutMs:45000},{transport,now});
    return{tribunais:()=>[sigla],consultarAvisosPendentes:async()=>{
      try{const r=await c.consultarAvisosPendentes(sigla);return{...r,mensagem:null}}
      catch(e){throw new Mni.MniError(e?.code||'erro',motivoDe(e))}}};
  }
  const lerLista=(sigla,c)=>Monitor.syncPjeAvisos({client:c,records,processStore,now:now()});
  const exigir=(perfil,quem=PODE)=>{if(!quem.has(String(perfil||'')))throw erro('Só o advogado ou o administrador mexe no acesso ao tribunal.',403)};

  async function status({perfil='admin'}={}){
    exigir(perfil,VE);const [l,a]=await Promise.all([liberados(),ler(ACESSO)]),itens=a.itens||{},ligados=TRIBUNAIS.filter(t=>itens[t.sigla]).map(t=>t.sigla);
    const listas=ligados.length?await Monitor.listPjeAvisos({records,siglas:ligados,now:now()}):{avisos:[],estado:[]};
    return{ok:true,cofre:!!chave,tribunais:TRIBUNAIS.map(t=>{
      const x=itens[t.sigla],base={sigla:t.sigla,nome:t.nome,sistema:t.sistema};
      if(!x)return l[t.sigla]&&chave?{...base,situacao:'pode_ligar'}:{...base,situacao:'falta_tribunal',motivo:l[t.sigla]?'O cofre de senhas do LEX não está pronto neste servidor.':t.falta};
      const e=listas.estado.find(y=>y.sigla===t.sigla)||{};
      return{...base,situacao:x.ligado&&l[t.sigla]?'ligado':'parado',motivo:x.ligado&&!l[t.sigla]?t.falta:x.motivo||null,ligado_em:x.em||null,ultima_leitura:e.ultima_leitura_em||null,falha:e.ultimo_erro?.mensagem||null,esperando:listas.avisos.filter(y=>y.sigla===t.sigla&&y.status==='pendente').length};
    })};
  }
  async function ligar({sigla,cpf,senha,autorizo,perfil}={}){
    exigir(perfil);const t=doTribunal(sigla),end=(await liberados())[t?.sigla];
    if(!t)throw erro('Tribunal desconhecido.');if(!end)throw erro(t.sigla+': '+t.falta,409);
    if(!chave)throw erro('O cofre de senhas do LEX não está pronto neste servidor. Nada foi guardado.',503);
    if(autorizo!==true)throw erro('Marque a autorização para o LEX ler a lista das suas intimações.');
    const dados={cpf:digitos(cpf),senha:String(senha||'')};
    if(!cpfValido(dados.cpf))throw erro('Confira o CPF: ele não fecha.');if(!dados.senha||dados.senha.length>200)throw erro('Escreva a senha que você usa no tribunal.');
    const agora=now().getTime(),r=(recusas.get(t.sigla)||[]).filter(x=>agora-x<JANELA_RECUSAS);
    if(r.length>=MAX_RECUSAS)throw erro('O tribunal já recusou duas vezes. Espere uma hora e confira a senha no site dele, para não bloquear o seu acesso.',429);
    const c=cliente(t.sigla,end,dados);
    try{await c.consultarAvisosPendentes()}
    catch(e){if(e.code==='autenticacao')recusas.set(t.sigla,[...r,agora]);throw erro(e.message+' Nada foi guardado.',e.code==='autenticacao'?422:502)}
    recusas.delete(t.sigla);
    await mudar(t.sigla,()=>({ligado:true,em:now().toISOString(),por:String(perfil),cofre:cifrar(chave,t.sigla,dados)}));
    await lerLista(t.sigla,c);
    return status({perfil});
  }
  async function parar({sigla,perfil}={}){exigir(perfil);await mudar(String(sigla||'').toUpperCase(),x=>x?{...x,ligado:false,motivo:'Parado por você.'}:undefined);return status({perfil})}
  async function voltar({sigla,perfil}={}){exigir(perfil);await mudar(String(sigla||'').toUpperCase(),x=>x?{...x,ligado:true,motivo:null}:undefined);await tick({so:String(sigla||'').toUpperCase(),avisar:false});return status({perfil})}
  async function apagar({sigla,perfil}={}){exigir(perfil);await mudar(String(sigla||'').toUpperCase(),x=>x?null:undefined);return status({perfil})}

  async function tick({so=null,avisar=true}={}){
    if(rodando)return{skipped:'em_execucao'};rodando=true;const feito=[];
    try{
      const itens=(await ler(ACESSO)).itens||{},vez=Object.keys(itens).filter(s=>itens[s]?.ligado&&(!so||s===so));if(!vez.length)return{skipped:'nada_ligado'};
      const l=await liberados();
      for(const sigla of vez){
        if(!l[sigla]||!chave)continue;let dados;
        try{dados=decifrar(chave,sigla,itens[sigla].cofre)}
        catch{await mudar(sigla,x=>x?{...x,ligado:false,motivo:'O LEX não conseguiu abrir o acesso guardado. Apague e ligue de novo.'}:undefined);continue}
        const r=await lerLista(sigla,cliente(sigla,l[sigla],dados));feito.push({sigla,ok:r.ok,novos:r.novos.length});
        if(r.falhas.some(f=>f.codigo==='autenticacao')){
          const motivo='O tribunal recusou a senha. O LEX parou para não bloquear o seu acesso.';
          await mudar(sigla,x=>x?{...x,ligado:false,motivo}:undefined);if(avisar)await notify(sigla+': '+motivo+' Para voltar, apague e ligue de novo em Diário e tribunais.');
        }else if(avisar&&r.novos.length){
          const novos=new Set(r.novos.map(a=>a.id_aviso)),lista=(await Monitor.listPjeAvisos({records,siglas:[sigla],now:now()})).avisos.filter(a=>novos.has(a.id_aviso));
          await notify(sigla+': '+(lista.length===1?'1 intimação nova espera':lista.length+' intimações novas esperam')+' por você no tribunal.\n'+lista.slice(0,10).map(Monitor.avisoLine).join('\n')+'\n\nO LEX leu só a lista e não abriu o texto. O prazo do advogado conta da publicação no Diário.');
        }
      }
      return{ok:feito.every(x=>x.ok),feito};
    }catch(e){log('[Tribunal] leitura falhou: '+(e?.code||e?.message||'erro'));return{ok:false}}
    finally{rodando=false}
  }
  const naHora=()=>{const h=Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(now()));return h>=6&&h<=22?tick():null};
  function start(){if(relogio)return;setTimeout(naHora,3*60*1000).unref?.();relogio=setInterval(naHora,INTERVALO);relogio.unref?.()}
  function stop(){clearInterval(relogio);relogio=null}
  const listar=async()=>{const siglas=Object.keys((await ler(ACESSO)).itens||{});return{siglas,...await Monitor.listPjeAvisos({records,siglas,now:now()})}};
  return{status,ligar,parar,voltar,apagar,tick,start,stop,listar};
}
let emUso=null;
const configurar=o=>(emUso=createAcessoTribunal(o)),atual=()=>emUso;
module.exports={ACESSO,LIBERADOS,TRIBUNAIS,cpfValido,chaveDoCofre,cifrar,decifrar,createAcessoTribunal,configurar,atual};
