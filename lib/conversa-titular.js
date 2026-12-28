'use strict';
// A conversa do titular com o LEX pelo Telegram e pelo WhatsApp, os dois lados, guardada no banco
// para a tela Conversas. Antes ela só existia no aplicativo: a mensagem chegava, o LEX respondia, e
// a tela não mostrava nada. A lista dos clientes (recepção) continua separada.
//
// Cada canal é um livro de páginas em `configuracoes`: lex_conversa:<canal>:<página>, com até 100
// mensagens; lex_conversa:<canal> diz qual é a página atual. Ler a tela não consulta o banco: a
// página atual fica na memória, e só "mensagens anteriores" busca uma página antiga.
const PREFIXO='lex_conversa:',POR_PAGINA=100,MAX_TEXTO=4000,MAX_ESPERA=500;
const CANAIS=Object.freeze(['telegram','whatsapp']);
const LADOS=new Set(['titular','lex']);
const canalOk=c=>CANAIS.includes(String(c||''));
const chave=(canal,n)=>PREFIXO+canal+(n?':'+String(n).padStart(5,'0'):'');
// Mesma mensagem gravada duas vezes (reinício no meio, dois servidores na troca de versão) vira uma só.
function juntar(a,b){
  const m=new Map();for(const x of [...(a||[]),...(b||[])])if(x?.id&&!m.has(x.id))m.set(x.id,x);
  return [...m.values()].sort((x,y)=>String(x.em).localeCompare(String(y.em)));
}
function criarConversa({records,now=()=>new Date(),esperaMs=700,novaTentativaMs=30000,antigas=null,log=()=>{}}={}){
  if(!records?.read||!records?.change)throw new Error('Conversa sem o banco.');
  const partida=Date.now().toString(36);let conta=0;
  const livros=new Map();
  const livro=c=>{if(!livros.has(c))livros.set(c,{canal:c,lido:null,pagina:1,gravadas:[],espera:[],ids:new Set(),relogio:null,gravando:Promise.resolve(),versao:0});return livros.get(c)};
  const mudou=l=>{l.versao=++conta};
  function abrir(l){
    if(l.lido&&l.lidoEm&&!l.espera.length&&Date.now()-l.lidoEm>30000){l.lido=null;l.lidoEm=0}
    if(l.lido)return l.lido;
    l.lido=(async()=>{
      const n=Number((await records.read(chave(l.canal)))?.value?.pagina)||1,p=(await records.read(chave(l.canal,n)))?.value;
      l.lidoEm=Date.now();
      l.gravadas=juntar(p?.mensagens,l.pagina===n?l.gravadas:[]);l.pagina=n;for(const m of l.gravadas)l.ids.add(m.id);
      l.espera=l.espera.filter(m=>!l.gravadas.some(g=>g.id===m.id));
      // Releitura sem novidade não muda a versão: a tela aberta não redesenha à toa.
      const agora=l.pagina+':'+l.gravadas.length+':'+(l.gravadas.at(-1)?.id||'');if(agora!==l.marca){l.marca=agora;mudou(l)}
    })();
    l.lido.catch(()=>{l.lido=null});
    return l.lido;
  }
  function agendar(l,ms){if(l.relogio)return;l.relogio=setTimeout(()=>{l.relogio=null;gravar(l)},ms);l.relogio.unref?.()}
  function gravar(l){
    l.gravando=l.gravando.then(async()=>{
      if(!l.espera.length)return;
      await abrir(l);
      while(l.espera.length){
        if(l.gravadas.length>=POR_PAGINA){
          const nova=l.pagina+1;
          await records.change(chave(l.canal),v=>({...(v||{}),pagina:Math.max(Number(v?.pagina)||1,nova)}));
          l.pagina=nova;l.gravadas=[];
        }
        const leva=l.espera.slice(0,POR_PAGINA-l.gravadas.length);
        const v=await records.change(chave(l.canal,l.pagina),old=>({canal:l.canal,pagina:l.pagina,mensagens:juntar(old?.mensagens,leva)}));
        l.gravadas=v?.mensagens||juntar(l.gravadas,leva);
        const ja=new Set(leva.map(m=>m.id));l.espera=l.espera.filter(m=>!ja.has(m.id));mudou(l);
      }
      if(l.ids.size>2000)l.ids=new Set([...l.gravadas,...l.espera].map(m=>m.id));
    }).catch(e=>{log('[Conversa] não gravei agora, tento de novo: '+e.message);agendar(l,novaTentativaMs)});
    return l.gravando;
  }
  // Nunca lança: guardar a conversa não pode impedir o LEX de responder.
  function registrar({canal,de,texto,arquivo,id,em,topico,origem}={}){
    try{
      if(!canalOk(canal)||!LADOS.has(de))return false;
      const t=String(texto??'').trim().slice(0,MAX_TEXTO),nome=String(arquivo?.nome||'').trim().slice(0,160);
      if(!t&&!nome)return false;
      const l=livro(canal),n=++conta,quando=Date.parse(em||'');
      const m={id:String(id||partida+'-'+n).slice(0,200),em:(Number.isFinite(quando)?new Date(quando):now()).toISOString(),de};
      if(Number.isSafeInteger(topico)&&topico>0)m.topico=topico;
      if(origem==='app')m.origem='app';
      if(t)m.texto=t;if(nome)m.arquivo={nome,tipo:String(arquivo.tipo||'documento').slice(0,20)};
      if(l.ids.has(m.id))return false;
      l.ids.add(m.id);l.espera.push(m);if(l.espera.length>MAX_ESPERA)l.espera.shift();
      mudou(l);agendar(l,esperaMs);return true;
    }catch(e){log('[Conversa] '+e.message);return false}
  }
  const etiqueta=l=>partida+'.'+l.versao;
  async function ler({canal,pagina,versao}={}){
    if(!canalOk(canal))throw Object.assign(new Error('Canal inválido.'),{status:400});
    const l=livro(canal);await abrir(l);
    const n=pagina===undefined||pagina===null||pagina===''?l.pagina:Number(pagina);
    if(!Number.isInteger(n)||n<0||n>l.pagina)throw Object.assign(new Error('Página inválida.'),{status:400});
    if(n===l.pagina){
      if(versao&&versao===etiqueta(l))return{ok:true,canal,igual:true,versao};
      const v=etiqueta(l),temAntiga=n>1||(await velhas(canal)).length>0;
      return{ok:true,canal,pagina:n,anterior:temAntiga?n-1:null,versao:v,mensagens:juntar(l.gravadas,l.espera)};
    }
    // Página 0: o que ficou no registro antigo da recepção, de antes de o LEX reconhecer o titular.
    if(n===0)return{ok:true,canal,pagina:0,anterior:null,mensagens:await velhas(canal)};
    const p=(await records.read(chave(canal,n)))?.value;
    return{ok:true,canal,pagina:n,anterior:n>1||(await velhas(canal)).length?n-1:null,mensagens:juntar(p?.mensagens)};
  }
  const guardadas=new Map();
  async function velhas(canal){
    if(typeof antigas!=='function')return[];
    if(!guardadas.has(canal)){try{guardadas.set(canal,juntar(await antigas(canal)))}catch{return[]}}
    return guardadas.get(canal);
  }
  // Última mensagem de cada canal, para a lista e o Início.
  async function resumo(){
    const canais={};
    for(const c of CANAIS){
      const l=livro(c);await abrir(l);
      const u=juntar(l.gravadas,l.espera).at(-1)||(l.pagina>1?null:(await velhas(c)).at(-1))||null;
      canais[c]=u?{em:u.em,de:u.de,texto:String(u.texto||'').replace(/\s+/g,' ').slice(0,180),arquivo:u.arquivo?.nome||null}:null;
    }
    return{ok:true,canais};
  }
  async function fechar(){for(const l of livros.values()){if(l.relogio){clearTimeout(l.relogio);l.relogio=null}await gravar(l)}}
  async function persistir(canal,id){
    const l=livro(canal);await gravar(l);
    if(l.espera.length||(id&&!l.gravadas.some(m=>m.id===id)))throw new Error('Gravação pendente');
  }
  return{registrar,ler,resumo,fechar,persistir};
}
// Registro antigo da recepção (o titular tratado como contato) no formato da conversa.
function daRecepcao(row){
  return(Array.isArray(row?.history)?row.history:[]).filter(h=>h&&Date.parse(h.criado_em)).map((h,i)=>({id:'recepcao-'+i,em:h.criado_em,de:h.direcao==='entrada'?'titular':'lex',texto:String(h.texto||'').slice(0,MAX_TEXTO)}));
}
// O que o titular mandou pelo Telegram, em uma linha da conversa.
function doTelegram(msg={}){
  const foto=msg.photo?.length,doc=msg.document;
  const arquivo=doc?{nome:doc.file_name||'documento',tipo:'documento'}:foto?{nome:'Foto',tipo:'foto'}:msg.voice||msg.audio?{nome:'Áudio',tipo:'audio'}:msg.video||msg.video_note?{nome:'Vídeo',tipo:'video'}:msg.sticker?{nome:'Figurinha',tipo:'outro'}:msg.location?{nome:'Localização',tipo:'outro'}:msg.contact?{nome:'Contato',tipo:'outro'}:null;
  const enc=msg.forward_origin||msg.forward_from||msg.forward_from_chat||msg.forward_sender_name||msg.forward_date,texto=msg.text||msg.caption||'';
  return{canal:'telegram',de:'titular',topico:msg.message_thread_id,id:'tg:'+msg.message_id,em:msg.date?new Date(msg.date*1000).toISOString():undefined,texto:enc?'Encaminhada: '+(texto||arquivo?.nome||''):texto,arquivo};
}
// E pelo WhatsApp.
function doWhatsapp(data={}){
  let m=data.message||{};m=m.ephemeralMessage?.message||m.viewOnceMessage?.message||m.viewOnceMessageV2?.message||m.documentWithCaptionMessage?.message||m;
  const d=m.documentMessage,arquivo=d?{nome:d.fileName||d.title||'documento',tipo:'documento'}:m.imageMessage?{nome:'Foto',tipo:'foto'}:m.audioMessage?{nome:'Áudio',tipo:'audio'}:m.videoMessage?{nome:'Vídeo',tipo:'video'}:null;
  const s=Number(data.messageTimestamp);
  return{canal:'whatsapp',de:'titular',id:data.key?.id?'wa:'+data.key.id:undefined,em:s>1e9&&s<1e11?new Date(s*1000).toISOString():undefined,
    texto:m.conversation||m.extendedTextMessage?.text||d?.caption||m.imageMessage?.caption||m.videoMessage?.caption||'',arquivo};
}
module.exports={PREFIXO,POR_PAGINA,CANAIS,criarConversa,daRecepcao,doTelegram,doWhatsapp};
