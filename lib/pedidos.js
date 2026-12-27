'use strict';
// =====================================================================
// PEDIDO COM DOCUMENTOS
// ---------------------------------------------------------------------
// Um lugar só para juntar vários documentos, dizer o que quer e mandar, com ou sem processo. O rascunho, o
// texto dos documentos e a ordem ficam guardados no banco. O trabalho roda no mesmo motor de tarefas
// (lib/task-engine.js), com a mesma revisão, o mesmo Word e os mesmos avisos.
// Sem crédito na IA, o levantamento (lib/levantamento.js) sai na hora e a análise fica na fila.
// Imagem e PDF digitalizado: o arquivo fica guardado só até a IA ler; depois fica o texto.
// =====================================================================
const crypto=require('node:crypto');
const Documentos=require('./documentos-processo');
const Levantamento=require('./levantamento');
const Laudo=require('./laudo-docx');
const Varredura=require('./varredura');
const PREFIXO='lex_pedido:',ORIGINAL='lex_original:';
const MAX_ARQUIVO=18*1024*1024,MAX_DOCS=40,MAX_IMAGEM=8*1024*1024,MAX_ESPERA=60*1024*1024;
const FONTE_TOTAL=240000;
const erro=(m,status=422)=>Object.assign(new Error(m),{status});
const agora=()=>new Date().toISOString();
const lista=v=>Array.isArray(v)?v:[];
const limpo=(v,n)=>String(v??'').replace(/\u0000/g,'').trim().slice(0,n);
const caso=id=>'pedido-'+id;
const ID=/^[a-f0-9]{32}$/;
const TIPOS=Levantamento.TRABALHOS;
const semIA=()=>process.env.LEX_AI_NO_CREDIT==='1';

function criarPedidos({records,processos=async()=>[],engine=()=>null,transcrever=null,iaLigada=()=>false,lerPlanilha=null,lerDocx,pdfParser,log=()=>{}}={}){
  const ler=async id=>{if(!ID.test(String(id||'')))throw erro('Pedido inválido.',400);const p=(await records.read(PREFIXO+id))?.value;if(!p||p.apagado_em)throw erro('Pedido não encontrado.',404);return p};
  const mudar=(id,f)=>records.change(PREFIXO+id,p=>{if(!p||p.apagado_em)throw erro('Pedido não encontrado.',404);const n=f(p);return n===undefined?undefined:{...n,atualizado_em:agora()}});
  const titulo=p=>TIPOS[p.tipo].nome+(p.cliente?' · '+p.cliente:'');

  async function processoDe(id){
    if(id==null||id==='')return null;
    const x=lista(await processos()).find(p=>String(p.id)===String(id));if(!x)throw erro('O processo escolhido não existe mais. Atualize a tela.',404);
    return{processo_id:String(x.id),processo_nome:x.nome_oficial||x.nome||x.partes||null,processo_numero:x.numero||null};
  }
  // Só o que veio no corpo muda; o resto fica como está.
  async function campos(b){
    const c={};
    if(b.tipo!==undefined){if(!Object.hasOwn(TIPOS,b.tipo))throw erro('Escolha o trabalho.');c.tipo=b.tipo;c.escolher=['tudo','pericia'].includes(b.escolher)?b.escolher:null}
    if(b.instrucao!==undefined)c.instrucao=limpo(b.instrucao,12000);
    if(b.cliente!==undefined)c.cliente=limpo(b.cliente,160);
    if(b.processo_id!==undefined)Object.assign(c,await processoDe(b.processo_id)||{processo_id:null,processo_nome:null,processo_numero:null});
    if(b.capa!==undefined)c.capa=Laudo.CAPAS.includes(b.capa)?b.capa:null;
    if(b.capa_titulo!==undefined)c.capa_titulo=limpo(b.capa_titulo,140).replace(/\s+/g,' ')||null;
    if(b.dispensados!==undefined)c.dispensados=lista(b.dispensados).map(x=>limpo(x,30)).slice(0,20);
    return c;
  }
  async function criar(b={},{perfil='admin',conta=null}={}){
    const id=crypto.randomUUID().replace(/-/g,''),c=await campos(b);
    // Sem trabalho escolhido, os próprios documentos dizem qual é (escolher: 'tudo').
    await records.change(PREFIXO+id,()=>({id,tipo:'outro',escolher:'tudo',instrucao:'',cliente:'',processo_id:null,docs:[],dispensados:[],...c,criado_em:agora(),atualizado_em:agora(),criado_por:perfil,criado_conta:conta?.nome||null,origem:b.origem==='telegram'||b.origem==='whatsapp'?b.origem:'app',tarefa_id:null}));
    return ver(id);
  }
  // Mudou o trabalho: os números que interessam são outros, então os documentos são relidos (o texto está guardado).
  async function salvar(id,b={}){
    const antes=await ler(id);if(antes.tarefa_id)throw erro('Este pedido já foi mandado. Abra um novo ou junte documentos nele.',409);
    const c=await campos(b);let relidos=null;
    if(c.tipo&&c.tipo!==antes.tipo)relidos=await reler(id,c.tipo);
    await mudar(id,p=>({...p,varredura:null,...(relidos?{dispensados:[]}:{}),...c,...(relidos?{docs:p.docs.map(d=>relidos.has(d.sha)?{...d,...relidos.get(d.sha)}:d)}:{})}));
    return ver(id);
  }
  async function reler(id,tipo){return new Map((await Documentos.listar(records,caso(id))).map(d=>[d.sha256,Levantamento.lerDocumento({texto:d.texto,tipo})]))}
  // Ninguém escolheu o trabalho: o que chegou decide, e a escolha fica à vista para a pessoa trocar.
  async function ajustarTipo(id){
    const p=await ler(id);if(!p.escolher||p.tarefa_id)return;const s=Levantamento.sugerir(p.docs);
    if(!s||s===p.tipo||p.escolher==='pericia'&&!['pericia','pericia_bancaria'].includes(s))return;
    const relidos=await reler(id,s);await mudar(id,x=>x.escolher?{...x,tipo:s,docs:x.docs.map(d=>relidos.has(d.sha)?{...d,...relidos.get(d.sha)}:d)}:undefined);
  }
  // Varredura: um por um, antes de começar. Fica guardada no pedido e cai quando os documentos mudam.
  async function conferir(id){
    const p=await ler(id),textos=new Map((await Documentos.listar(records,caso(id))).map(d=>[d.sha256,d.texto])),v=Varredura.varrer({pedido:p,textos,carteira:lista(await processos())});
    await mudar(id,x=>({...x,varredura:v}));return ver(id);
  }
  // A capa pode mudar a qualquer hora, até depois de pronto: só muda o Word, não o trabalho.
  async function capa(id,b={}){const c=await campos({...(b.capa!==undefined?{capa:b.capa}:{}),...(b.capa_titulo!==undefined?{capa_titulo:b.capa_titulo}:{})});await mudar(id,p=>({...p,...c}));return ver(id)}
  async function levantamentoEmWord(id,escritorio=null){const p=await ler(id),l=Levantamento.montar(p);if(!l.documentos.length)throw erro('Junte um documento que dê para ler antes de baixar o levantamento.');return Laudo.doLevantamento(l,p,escritorio)}
  async function lerArquivo({nome,mimeType,buffer}){
    if(/\.(xlsx|csv)$/i.test(nome)&&typeof lerPlanilha==='function'){
      try{const l=await lerPlanilha(buffer,nome),linhas=lista(l.linhas||l.rows).slice(0,5000).map(x=>(Array.isArray(x)?x:Object.values(x||{})).map(v=>String(v??'').trim()).join(' | ')).filter(x=>x.replace(/[| ]/g,''));
        const texto=linhas.join('\n');return texto?{ok:true,texto,caracteres:texto.length,paginas:null,cortado:false,ocultos:0}:{ok:false,motivo:'A planilha está vazia.'}}
      catch(e){return{ok:false,motivo:e.message}}
    }
    return Documentos.lerTexto({nome,mimeType,buffer,lerDocx,pdfParser});
  }
  const ehImagem=(nome,mime)=>/\.(png|jpe?g|webp)$/i.test(nome)||/^image\/(png|jpe?g|webp)$/i.test(mime||'');
  async function ocupado(){
    if(!records.listFields)return 0;
    try{return lista(await records.listFields(ORIGINAL,['bytes'],{limit:1000})).reduce((n,x)=>n+(Number(x.bytes)||0),0)}catch{return 0}
  }
  async function anexar(id,{nome,mimeType,base64}={}){
    const p=await ler(id);await podeJuntar(p);
    const n=limpo(nome,200)||'documento',buffer=Buffer.from(String(base64||''),'base64');
    if(!buffer.length)throw erro('O arquivo '+n+' está vazio.');if(buffer.length>MAX_ARQUIVO)throw erro('O arquivo '+n+' passa de 18 MB. Divida em partes ou mande uma versão menor.',413);
    if(/\.(rar|7z|zip)$/i.test(n))throw erro('Não abro arquivo compactado. Junte os documentos que estão dentro dele.');
    const sha=crypto.createHash('sha256').update(buffer).digest('hex');
    if(p.docs.some(d=>d.sha===sha))return{...await ver(id),repetido:n};
    if(p.docs.length>=MAX_DOCS)throw erro('Este pedido já tem '+MAX_DOCS+' documentos. Abra outro pedido para os demais.');
    const l=await lerArquivo({nome:n,mimeType,buffer}),base={sha,nome:n,bytes:buffer.length,em:agora()};let doc;
    if(l.ok){
      const info=Levantamento.lerDocumento({texto:l.texto,tipo:p.tipo});
      await Documentos.guardar(records,{processo_id:caso(id),nome:n,mimeType,sha256:sha,origem:'pedido',leitura:{...l,...(info.tipo_documento?{tipo:info.tipo_documento}:{})}});
      doc={...base,lido:true,paginas:l.paginas||null,caracteres:l.caracteres,cortado:!!l.cortado,...info};
    }else{
      const pdf=/\.pdf$/i.test(n)||/pdf/.test(mimeType||''),imagem=ehImagem(n,mimeType)||(pdf&&/imagem/.test(l.motivo||''));
      if(!imagem)throw erro(n+': '+(l.motivo||'não consegui ler.'));
      if(buffer.length>MAX_IMAGEM)throw erro(n+' é imagem e passa de 8 MB. Mande com menos páginas ou em qualidade menor.',413);
      if(await ocupado()+buffer.length>MAX_ESPERA)throw erro('Já há muitas imagens esperando a leitura da IA. Mande o PDF com texto ou o Word de '+n+'.',507);
      await records.change(ORIGINAL+id+':'+sha.slice(0,16),()=>({pedido_id:id,sha,nome:n,mime:pdf?'application/pdf':/png$/i.test(n)||/png/.test(mimeType||'')?'image/png':/webp/i.test(n+(mimeType||''))?'image/webp':'image/jpeg',bytes:buffer.length,base64:buffer.toString('base64')}));
      doc={...base,lido:false,imagem:true,espera_ia:true};
    }
    let entrou=true;
    await mudar(id,x=>{if(x.docs.some(d=>d.sha===sha)){entrou=false;return undefined}return{...x,docs:[...x.docs,doc],varredura:null}});if(entrou&&doc.lido)await ajustarTipo(id);
    if(doc.espera_ia&&iaLigada())lerImagens(id).catch(e=>log('[Pedidos] leitura de imagem: '+e.message));
    return{...await ver(id),...(entrou?{}:{repetido:n})};
  }
  async function podeJuntar(p){
    if(!p.tarefa_id)return;const t=await engine()?.get(p.tarefa_id);
    if(t&&['executando'].includes(t.status))throw erro('O LEX está trabalhando neste pedido agora. Espere terminar para mudar os documentos.',409);
    if(t?.status==='concluida')throw erro('Este pedido já foi concluído. Abra um novo.',409);
  }
  async function retirar(id,sha){
    const p=await ler(id);await podeJuntar(p);const d=p.docs.find(x=>x.sha===sha);if(!d)return ver(id);
    if(d.lido)await Documentos.retirar(records,caso(id),sha,'Retirado do pedido');else await soltarOriginal(id,sha);
    await mudar(id,x=>({...x,varredura:null,docs:x.docs.filter(y=>y.sha!==sha)}));return ver(id);
  }
  const soltarOriginal=(id,sha)=>records.change(ORIGINAL+id+':'+sha.slice(0,16),o=>o?.base64?{...o,base64:null,bytes:0,solto_em:agora()}:undefined);

  // Leitura das imagens pela IA. Uma rodada por pedido de cada vez; o que falhar fica para a próxima.
  const lendo=new Map();
  function lerImagens(id){if(!lendo.has(id))lendo.set(id,lerTodas(id).finally(()=>lendo.delete(id)));return lendo.get(id)}
  async function lerTodas(id){
    const p=await ler(id);
    for(const d of p.docs.filter(x=>x.espera_ia)){
      if(!iaLigada()||typeof transcrever!=='function')return false;
      const o=(await records.read(ORIGINAL+id+':'+d.sha.slice(0,16)))?.value;let novo;
      if(!o?.base64)novo={espera_ia:false,motivo:'O arquivo não está mais guardado. Mande de novo.'};
      else{
        const r=await transcrever({buffer:Buffer.from(o.base64,'base64'),mime:o.mime,nome:o.nome}),texto=String(r?.texto||'').trim();
        if(texto.replace(/\[ILEG[ÍI]VEL\]/gi,'').trim().length<15)novo={espera_ia:false,motivo:'A imagem não está legível. Mande outra mais nítida.'};
        else{
          const info=Levantamento.lerDocumento({texto,tipo:p.tipo});
          await Documentos.guardar(records,{processo_id:caso(id),nome:d.nome,mimeType:o.mime,sha256:d.sha,origem:'pedido',leitura:{ok:true,texto:texto.slice(0,Documentos.MAX_CARACTERES),caracteres:texto.length,cortado:!!r.cortado,confianca:'media',...(info.tipo_documento?{tipo:info.tipo_documento}:{})}});
          novo={lido:true,espera_ia:false,caracteres:texto.length,cortado:!!r.cortado,ilegivel:/\[ILEG[ÍI]VEL\]/i.test(texto),...info};
        }
      }
      await mudar(id,x=>({...x,varredura:null,docs:x.docs.map(y=>y.sha===d.sha?{...y,...novo}:y)}));await soltarOriginal(id,d.sha);await ajustarTipo(id);
    }
    return true;
  }
  // Leitura de imagem só entra em cálculo depois que uma pessoa confere os números com o original.
  async function conferi(id,sha,{perfil='admin'}={}){
    const p=await ler(id),d=p.docs.find(x=>x.sha===sha);if(!d?.lido||!d.imagem)throw erro('Este documento não precisa de conferência.');
    await records.change(Documentos.chave(caso(id),sha),x=>x?{...x,confianca_extracao:'alta',conferido_por:perfil,conferido_em:agora()}:undefined);
    await mudar(id,x=>({...x,docs:x.docs.map(y=>y.sha===sha?{...y,conferido:true}:y)}));return ver(id);
  }

  async function mandar(id,b={},{perfil='admin',conta=null}={}){
    if(['capa','tipo','instrucao','cliente','processo_id','dispensados'].some(k=>b[k]!==undefined)&&!(await ler(id)).tarefa_id)await salvar(id,b);
    let p=await ler(id);if(p.tarefa_id)return{...await ver(id),ja_mandado:true};
    if(!p.docs.length)throw erro('Junte pelo menos um documento.');
    let v=await conferir(id);
    if(v.levantamento.travam.length&&b.sem_o_que_falta===true){const sem=v.levantamento.travam.map(d=>d.id);await mudar(id,x=>({...x,dispensados:[...new Set([...x.dispensados,...sem])]}));v=await ver(id)}
    if(v.levantamento.travam.length)return{...v,falta_documento:true};
    // Sem ordem escrita, vale a do setor: quem só juntou e disse "terminei" também é atendido.
    if(p.instrucao.length<5)await mudar(id,x=>({...x,instrucao:TIPOS[x.tipo].instrucao,instrucao_padrao:true}));
    p=await ler(id);
    const E=engine();if(!E)throw erro('O motor de tarefas não está pronto neste servidor.',503);
    const tarefa=await E.submit({tipo:tarefaDe(p),instrucao:p.instrucao,processo_id:p.processo_id||null,pedido_id:id,processo_nome:p.processo_nome||titulo(p),request_id:'pedido:'+id},perfil,{conta});
    // Com processo escolhido, os documentos também entram na pasta dele.
    if(p.processo_id)for(const d of await Documentos.listar(records,caso(id)))await Documentos.guardar(records,{processo_id:p.processo_id,nome:d.nome,mimeType:d.mimeType,sha256:d.sha256,recebido_em:d.recebido_em,origem:'pedido',leitura:{ok:true,texto:d.texto,caracteres:d.caracteres,cortado:d.cortado,paginas:d.paginas,ocultos:d.ocultos,confianca:d.confianca_extracao,tipo:d.tipo}});
    await mudar(id,x=>({...x,tarefa_id:tarefa.id,mandado_em:x.mandado_em||agora(),mandado_por:x.mandado_por||perfil}));
    return{...await ver(id),tarefa_nova:tarefa};
  }
  function tarefaDe(p){const t=TIPOS[p.tipo].tarefa;return(typeof t==='function'?t(p):t)||require('./task-engine').legalCommand('Faça '+p.instrucao)||'analise'}
  // Volta a rodar: com documento novo, com um complemento da ordem, ou sem o que a pessoa disse que não tem.
  async function continuar(id,b={}){
    const p=await ler(id);if(!p.tarefa_id)throw erro('Este pedido ainda não foi mandado.');
    const extra=limpo(b.complemento,4000);
    await mudar(id,x=>({...x,...(b.seguir?{seguir:true}:{}),...(extra?{complemento:[x.complemento,extra].filter(Boolean).join('\n').slice(0,8000)}:{})}));
    const tarefa=await engine().retry(p.tarefa_id);return{...await ver(id),tarefa_nova:tarefa};
  }
  async function apagar(id){
    const p=await ler(id);if(p.tarefa_id)throw erro('Este pedido já foi mandado e fica guardado com o trabalho.',409);
    for(const d of p.docs)if(d.lido)await Documentos.retirar(records,caso(id),d.sha,'Rascunho descartado');else await soltarOriginal(id,d.sha);
    await mudar(id,x=>({id:x.id,tipo:x.tipo,docs:[],apagado_em:agora()}));return{ok:true,apagado:true};
  }

  const tipoT=(p,t)=>t?.tipo||tarefaDe(p);
  const publico=d=>({sha:d.sha,nome:d.nome,bytes:d.bytes,lido:!!d.lido,paginas:d.paginas||null,rotulo:d.rotulo||null,imagem:!!d.imagem,espera_ia:!!d.espera_ia,conferido:!!d.conferido,cortado:!!d.cortado,motivo:d.motivo||null});
  async function ver(id){
    const p=await ler(id);let t=null;if(p.tarefa_id)t=await engine()?.get(p.tarefa_id);
    return{ok:true,pedido:{id:p.id,tipo:p.tipo,titulo:titulo(p),instrucao:p.instrucao,escolhido:!p.escolher,setor:TIPOS[p.tipo].setor,cliente:p.cliente||'',complemento:p.complemento||null,processo_id:p.processo_id||null,processo_nome:p.processo_nome||null,processo_numero:p.processo_numero||null,dispensados:p.dispensados||[],seguir:!!p.seguir,capa:{cor:Laudo.capaDe(tipoT(p,t),p),titulo:Laudo.tituloDe(tipoT(p,t),p),escolhida:p.capa||null,arquivo:Laudo.nomeArquivo(tipoT(p,t),p)},docs:p.docs.map(publico),criado_em:p.criado_em,mandado_em:p.mandado_em||null},
      levantamento:Levantamento.montar(p),varredura:p.varredura||null,tarefa:t?{id:t.id,tipo:t.tipo,agente:t.agente,status:t.status,pendencia:t.pendencia||null,faltantes:lista(t.triagem?.faltantes).map(x=>typeof x==='string'?x:x?.nome||x?.item||JSON.stringify(x)).slice(0,15),criada_em:t.criada_em,iniciada_em:t.iniciada_em||null,atualizada_em:t.atualizada_em||null,revisado_em:t.revisado_em||null,sha256:t.sha256||null,tem_documento:!!t.resultado,resultado:t.resultado||null,correcao:t.correcao_solicitada||null}:null,ia:iaLigada()};
  }
  async function listar(){
    const ps=lista(await records.list(PREFIXO)).filter(p=>p?.id&&!p.apagado_em&&(p.tarefa_id||p.docs?.length||p.instrucao));
    let ts=null;if(ps.some(p=>p.tarefa_id)){try{ts=await records.listFields?.('lex_task:',['id','status'],{limit:300})}catch{ts=null}if(!ts?.length||!ts.every(t=>t.id))ts=await engine()?.list()||[]}
    const st=new Map(lista(ts).map(t=>[t.id,t.status]));
    return{ok:true,ia:iaLigada(),pedidos:ps.map(p=>({id:p.id,tipo:p.tipo,titulo:titulo(p),instrucao:String(p.instrucao||'').slice(0,160),documentos:p.docs.length,processo_numero:p.processo_numero||null,status:p.tarefa_id?st.get(p.tarefa_id)||'na_fila':'rascunho',em:p.mandado_em||p.criado_em})).sort((a,b)=>String(b.em).localeCompare(String(a.em)))};
  }

  // Material da tarefa: o processo escolhido (se houver) mais os documentos do pedido, com o levantamento.
  async function paraTarefa(id,{carteira=[]}={}){
    let p=await ler(id);if(p.docs.some(d=>d.espera_ia)&&iaLigada()){await lerImagens(id);p=await ler(id)}
    const real=p.processo_id?lista(carteira).find(x=>String(x.id)===String(p.processo_id)):null;
    if(p.processo_id&&!real)return{pendencia:'O processo escolhido neste pedido não está mais na carteira.'};
    const textos=await Documentos.listar(records,caso(id)),ordem=new Map(p.docs.map((d,i)=>[d.sha,i]));textos.sort((a,b)=>(ordem.get(a.sha256)??99)-(ordem.get(b.sha256)??99));
    const l=Levantamento.montar(p),ilegiveis=p.docs.filter(d=>!d.lido&&!d.espera_ia).map(d=>d.nome),esperando=p.docs.some(d=>d.espera_ia),conferir=p.docs.filter(d=>d.imagem&&d.lido&&!d.conferido).map(d=>d.nome);
    return{processo:real,titulo:p.processo_nome||titulo(p),documentos:textos,levantamento:l,levantamento_texto:Levantamento.emTexto(l)+'\n\n'+Varredura.emTexto(Varredura.varrer({pedido:p,textos:new Map(textos.map(d=>[d.sha256,d.texto])),carteira:lista(carteira)})),ilegiveis,esperando,conferir,seguir:!!p.seguir,
      instrucao:p.instrucao+(p.complemento?'\n\nCOMPLEMENTO DO ESCRITÓRIO: '+p.complemento:''),dispensados:l.lista.filter(d=>d.dispensado).map(d=>d.nome),faltam:l.faltam.map(d=>d.nome)};
  }
  return{registro:ler,conferir,capa,levantamentoEmWord,criar,salvar,anexar,retirar,conferi,mandar,continuar,apagar,ver,listar,paraTarefa,lerImagens};
}
// Fontes para a IA: cada documento recebe uma parte justa do espaço, e o corte é dito, nunca escondido.
function fontes(m,extras=[]){
  const docs=lista(m.documentos).filter(d=>d.texto);let livre=FONTE_TOTAL-extras.reduce((n,s)=>n+s.texto.length,0),out=[];
  const porTamanho=docs.map((d,i)=>({d,i})).sort((a,b)=>a.d.texto.length-b.d.texto.length);
  porTamanho.forEach(({d,i},k)=>{const vez=Math.max(2000,Math.floor(livre/(porTamanho.length-k))),texto=d.texto.slice(0,vez);livre-=texto.length;out.push({i,id:'D'+(i+1),origem:d.nome,texto,cortado:texto.length<d.texto.length||!!d.cortado,confianca_extracao:d.confianca_extracao||null})});
  return[...out.sort((a,b)=>a.i-b.i).map(({i,...s})=>s),{id:'C9',origem:'levantamento feito pelo programa, sem IA (contas conferidas)',texto:m.levantamento_texto.slice(0,30000)},...extras];
}
let servico=null;
module.exports={criarPedidos,fontes,PREFIXO,ORIGINAL,caso,TIPOS,semIA,MAX_ARQUIVO,configurar:o=>servico=criarPedidos(o),atual:()=>servico};
