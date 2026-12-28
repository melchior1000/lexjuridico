'use strict';
// Mesa do escritório pela conversa: o documento chega, é registrado ANTES de qualquer leitura, lido, levado
// ao caso e ao setor certos (ou vira uma pergunta curta), e o que o setor devolve volta para a conversa.
//
// O que esta mesa garante, por código:
//  - nada se perde: cada arquivo tem um registro no banco; o que depende de IA espera na fila e é lido
//    quando o crédito volta; reiniciar o servidor retoma de onde parou;
//  - nada é inventado: o tipo e o caso saem do que está escrito; sem prova, pergunta;
//  - o que pesa espera o sim do advogado: prazo, conferência de cadastro, aprovar minuta, encerrar caso;
//  - texto de documento ou mensagem encaminhada é conteúdo, nunca ordem.
const crypto=require('node:crypto');
const T=require('./triagem-documentos');
const Documentos=require('./documentos-processo');
const Pipeline=require('./office-pipeline');
const Passagens=require('./passagens');
const Cadastro=require('./cadastro-conversa');
const Prazo=require('./prazo-conversa');
const Ordens=require('./ordens-conversa');
const {createPerguntas,escolher,lerBotao}=require('./perguntas-conversa');
const {applyInspection}=require('./process-intake');
const {isCreditError}=require('./ai-credit');
const Q=require('./qualificacao');
const DocsCliente=require('./documentos-cliente');
const Busca=require('./busca-conversa');
const Pasta=require('./pasta-conversa');

const REG='lex_entrada_doc:',ESPERA='lex_espera_ia';
const TIPO_TAREFA={peticao:'petição',contestacao:'contestação',recurso:'recurso',pericia:'perícia',quesitos:'quesitos',analise:'análise',decisao_adversa:'análise da decisão',auditoria_peca:'auditoria da peça contrária',auditoria_protocolo:'conferência antes do protocolo',revisao:'revisão'};
const FEMININO=new Set(['peticao','contestacao','pericia','analise','decisao_adversa','auditoria_peca','auditoria_protocolo','revisao']);
const a=(tipo)=>(FEMININO.has(tipo)?'a ':tipo==='quesitos'?'os ':'o ')+(TIPO_TAREFA[tipo]||tipo);
const SETOR_TAREFA={peticao:'pecas',contestacao:'pecas',recurso:'pecas',pericia:'pericia',quesitos:'pericia',revisao:'revisao',auditoria_protocolo:'revisao',auditoria_peca:'pecas',analise:'processos',decisao_adversa:'processos'};
const pontos=s=>String(s).replace(/([^.])\.\.(?=\s|$)/g,'$1.');   // "S.A." no fim da frase não vira "S.A.."
const nomeCaso=p=>String(p?.nome||p?.partes||p?.numero||'caso sem nome').slice(0,90);
const comNumero=p=>nomeCaso(p)+(p?.numero?' ('+String(p.numero).split(/\s/)[0]+')':'');
const curto=(s,n=44)=>{const t=String(s||'').trim();return t.length>n?t.slice(0,n-1).trim()+'…':t};
const hashDe=b=>crypto.createHash('sha256').update(b).digest('hex');
const COMO={numero:'achei pelo número do processo',cpf:'achei pelo CPF',nome:'achei pelo nome completo',voce:'é o que você escreveu',escolha:'é o que você escolheu',nova:'é cliente novo, com ficha aberta agora'};
const dataBr=iso=>new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit'}).format(new Date(iso));

function createMesa(deps){
  const {records,processStore,engine,enviar,enviarArquivo,baixar,iaLigada=()=>false,transcrever=null,transcreverAudio=null,lerIA=null,rodarTarefa,conferirPorta,executar=null,receberPlanilha=null,receberModelo=null,docx=null,documento=null,oabs=()=>[],exigencias=null,lerDocx,pdfParser,log=()=>{},now=()=>new Date(),aoErroIA=()=>{}}=deps;
  const perguntas=deps.perguntas||createPerguntas({records,now:()=>now().getTime()});
  const conversaDe=ctx=>(ctx.canal||'telegram')+':'+ctx.chatId;
  // De qual caso a conversa está falando agora.
  const foco=new Map(),focar=(ctx,p)=>{foco.set(conversaDe(ctx),String(p.id));deps.aoFocar?.(ctx,p)};
  const ultimaSaida=new Map();           // conversa → última mensagem que a pessoa viu
  let correndo=Promise.resolve(),emEspera=null;
  const casos=async()=>(await processStore.read()).processes||[];
  const casoPorId=async id=>(await casos()).find(p=>String(p.id)===String(id))||null;

  // ---- Falar ----
  async function dizer(ctx,texto){const id=await enviar(ctx,pontos(texto),null);if(id)ultimaSaida.set(conversaDe(ctx),null);return id}
  async function perguntar(ctx,q){
    const p=await perguntas.abrir({conversa:conversaDe(ctx),...q,texto:pontos(q.texto)});
    const id=await enviar(ctx,p.texto,p);
    if(id&&id!==true)await perguntas.marcar(p.id,id);
    if(id)ultimaSaida.set(conversaDe(ctx),p.id);
    return{...p,enviada:!!id,mensagem:id&&id!==true?id:null};
  }
  // Outra parte do LEX falou nesta conversa: "1" ou "sim" escrito depois não é mais resposta à pergunta de antes.
  const perguntaNaTela=ctx=>ultimaSaida.get(conversaDe(ctx))||null;
  const voltarPergunta=(ctx,id)=>{ultimaSaida.set(conversaDe(ctx),id)};
  function outroAssunto(ctx){ultimaSaida.set(conversaDe(ctx),null)}
  const outroAssuntoNoCanal=canal=>{for(const k of ultimaSaida.keys())if(k.startsWith(canal+':'))ultimaSaida.set(k,null)};

  // ---- Fila do que depende de IA ----
  async function espera(){if(!emEspera)emEspera=(await records.read(ESPERA))?.value?.itens||[];return emEspera}
  async function mudarEspera(fn){const v=await records.change(ESPERA,old=>({itens:fn(Array.isArray(old?.itens)?old.itens:[]).slice(-300),atualizado_em:now().toISOString()}));emEspera=v?.itens||v?.value?.itens||[];return emEspera}
  // Falhou de novo com a IA ligada: espera meia hora, uma hora, duas... em vez de insistir (cada tentativa custa).
  const esperar=(item,falhas=0)=>mudarEspera(l=>[...l.filter(x=>x.chave!==item.chave),{...item,em:now().toISOString(),...(falhas?{depois:new Date(now().getTime()+30*60000*2**(falhas-1)).toISOString()}:{})}]);
  const naHora=x=>!x.depois||Date.parse(x.depois)<=now().getTime();
  const semEspera=chave=>mudarEspera(l=>l.filter(x=>x.chave!==chave));
  const motivoIA=()=>deps.motivoSemIA?.()||(iaLigada()?'a IA não respondeu agora':process.env.LEX_AI_SEM_IA_MOTIVO==='teto'?'a IA está pausada pelo teto de gasto do mês':'a IA está sem crédito');

  // ---- Registro do documento ----
  const chaveReg=id=>REG+id;
  const ler=async id=>(await records.read(chaveReg(id)))?.value||null;
  async function mudar(id,patch){let v;await records.change(chaveReg(id),old=>{if(!old)return undefined;v={...old,...patch,atualizado_em:now().toISOString()};return v});return v}

  // Porta de entrada. Só grava o recebimento e volta: a leitura segue em segundo plano, um por vez.
  async function receber(ctx,m){
    const id=crypto.createHash('sha256').update(conversaDe(ctx)+'|'+m.message_id).digest('hex').slice(0,20);
    let novo=false;
    await records.change(chaveReg(id),old=>{if(old)return undefined;novo=true;
      return{id,status:'recebido',conversa:conversaDe(ctx),ctx:{canal:ctx.canal||'telegram',chatId:String(ctx.chatId),threadId:ctx.threadId||null,numero:ctx.numero||null},perfil:ctx.perfil||'admin',
        nome:String(m.nome||'documento').slice(0,200),mime:m.mime||null,tamanho:Number(m.tamanho)||null,file_id:m.file_id||null,midia:m.midia||'documento',legenda:m.encaminhada?'':String(m.legenda||'').slice(0,1000),
        encaminhada:!!m.encaminhada,grupo:m.grupo||null,...(m.texto?{texto:String(m.texto).slice(0,100000)}:{}),processo_id:m.processo_id??null,casoAtualId:m.casoAtualId??null,recebido_em:now().toISOString()}});
    if(!novo)return{repetido:true,id};
    return agendar(ctx,id,m.buffer||null);
  }
  function agendar(ctx,id,buffer){
    correndo=correndo.then(()=>tratar(ctx,id,buffer)).catch(async e=>{
      log('[Mesa] '+id+': '+(e?.message||e));
      const antes=await ler(id).catch(()=>null);
      if(antes?.status==='encaminhado')return; // já está no caso; só a mensagem falhou
      const r=await mudar(id,{status:'falhou',erro:String(e?.message||e).slice(0,300)}).catch(()=>null);
      await dizer(ctx,'Não consegui tratar '+(r?.nome||'o arquivo')+': '+String(e?.message||e).slice(0,200)+' Ele ficou registrado; mande de novo se quiser que eu tente agora.').catch(()=>{});
    });
    return{id,feito:correndo};
  }

  async function tratar(ctx,id,buffer){
    let reg=await ler(id);if(!reg||['encaminhado','dispensado'].includes(reg.status))return;
    if(!require('./office-models').ehModelo(reg.nome)&&await pasta.recebe(ctx,reg,buffer))return;
    let leitura=null;
    if(reg.texto)leitura={ok:true,texto:reg.texto,caracteres:reg.texto.length,confianca:reg.confianca||'alta',paginas:reg.paginas||null};
    else{
      if(!buffer){
        if(!reg.file_id)return dizer(ctx,'Não tenho mais o arquivo '+reg.nome+'. Mande de novo, por favor.');
        buffer=await baixar(reg.file_id);
      }
      const sha=hashDe(buffer);
      const igual=reg.sha256?null:await jaRecebido(sha);
      if(igual){await mudar(id,{status:'dispensado',sha256:sha,motivo:'repetido'});return dizer(ctx,'Este arquivo já chegou em '+dataBr(igual.em)+' e está no caso '+igual.caso+'. Não dupliquei.')}
      reg=await mudar(id,{sha256:sha,tamanho:buffer.length});
      if(reg.midia==='audio')return tratarAudio(ctx,reg,buffer);
      if(receberModelo&&require('./office-models').ehModelo(reg.nome)){const r=await receberModelo({buffer,nome:reg.nome,perfil:reg.perfil});await mudar(id,{status:'encaminhado',setor:'modelos'});return dizer(ctx,r.ok?r.texto:'Não guardei o modelo: '+r.erro)}
      const Carteira=require('./carteira-import');
      if(Carteira.ehPlanilha(reg.nome,reg.mime)){
        // Planilha com processos é carteira; sem coluna de processo é documento do caso (dívida, cálculo).
        const r=receberPlanilha?await receberPlanilha({buffer,nome:reg.nome,perfil:reg.perfil}).catch(e=>({ok:false,erro:e.message})):{ok:false};
        if(r.ok){await mudar(id,{status:'encaminhado',setor:'carteira'});return dizer(ctx,r.texto)}
        leitura=await lerTabela(Carteira,buffer,reg.nome);
        if(!leitura.ok){await mudar(id,{status:'falhou',erro:r.erro||leitura.motivo});return dizer(ctx,'Não consegui usar a planilha '+reg.nome+': '+(r.erro||leitura.motivo))}
        reg=await mudar(id,{tipo:'planilha_divida'});
      }else leitura=await Documentos.lerTexto({nome:reg.nome,mimeType:reg.mime,buffer,lerDocx,pdfParser});
      if(!leitura.ok&&precisaDeIA(reg)){
        leitura=await lerImagem(reg,buffer);
        if(leitura.espera)return semLeitura(ctx,reg);
      }
      if(!leitura.ok){
        // Formato que não abre (Word antigo, PDF com senha): registra e diz o que fazer.
        await mudar(id,{status:'falhou',erro:leitura.motivo});
        return dizer(ctx,reg.nome+': '+leitura.motivo);
      }
    }
    return triar(ctx,reg,leitura);
  }
  const ehImagem=r=>/^image\//.test(r.mime||'')||/\.(png|jpe?g|webp|heic)$/i.test(r.nome);
  const precisaDeIA=r=>ehImagem(r)||/pdf/i.test(r.mime||'')||/\.pdf$/i.test(r.nome);
  async function lerTabela(Carteira,buffer,nome){
    try{
      const l=await Carteira.lerPlanilha(buffer,nome),linhas=(l.linhas||l.rows||[]).slice(0,2000).map(x=>(Array.isArray(x)?x:Object.values(x||{})).map(v=>String(v??'').trim()).join(' | ')).filter(x=>x.replace(/[| ]/g,''));
      const texto='Planilha '+nome+'\n'+linhas.join('\n');return linhas.length?{ok:true,texto,caracteres:texto.length,confianca:'alta',paginas:null}:{ok:false,motivo:'está vazia.'};
    }catch(e){return{ok:false,motivo:e.message}}
  }
  // Foto e PDF digitalizado viram texto pela IA; daí em diante valem as mesmas regras do PDF com texto.
  async function lerImagem(reg,buffer){
    if(!iaLigada()||typeof transcrever!=='function')return{ok:false,espera:true};
    try{
      const r=await transcrever({buffer,mime:ehImagem(reg)?(reg.mime||'image/jpeg'):'application/pdf',nome:reg.nome});
      const texto=String(r?.texto||'').trim();
      if(texto.replace(/\[ILEG[ÍI]VEL\]/gi,'').trim().length<15)return{ok:false,motivo:'Não consegui ler o que está escrito. Mande uma foto mais nítida, de perto e com luz.'};
      return{ok:true,texto,caracteres:texto.length,confianca:'media',cortado:!!r.cortado,paginas:null,ilegivel:/\[ILEG[ÍI]VEL\]/i.test(texto)};
    }catch(e){
      aoErroIA(e);log('[Mesa] leitura de imagem: '+(e?.message||e));
      if(!isCreditError(e))await mudar(reg.id,{tentativas:(reg.tentativas||0)+1});
      return{ok:false,espera:true};
    }
  }
  // Sem IA e sem texto: a legenda ainda pode dizer o que é e de quem é. Se disser, vai para o setor já.
  async function semLeitura(ctx,reg){
    await esperar({chave:'doc:'+reg.id,tipo:'doc',id:reg.id},(await ler(reg.id))?.tentativas||0);
    const tipo=reg.tipo||T.tipoPelaFala(reg.legenda),ps=await casos(),m=T.casar({legenda:reg.legenda,tipo,casoAtualId:reg.casoAtualId},ps);
    const caso=reg.processo_id!=null?ps.find(p=>String(p.id)===String(reg.processo_id)):m.processo;
    if(tipo&&caso)return encaminhar(ctx,reg,{processo:caso,como:'voce',tipo,leitura:null,semIA:true});
    reg=await mudar(reg.id,{status:'aguardando_ia',tipo:tipo||null});
    const nome=reg.midia==='foto'?'a foto':reg.nome;
    return pedirCaso(ctx,reg,m,{texto:'Guardei '+nome+'. É imagem, '+motivoIA()+', e eu leio sozinho quando ela voltar.\n\nPara já deixar no lugar certo, me diga o que é e de quem. Exemplo: "RG da Maria Souza".'});
  }

  // ---- Triagem ----
  async function triar(ctx,reg,leitura){
    const ps=await casos();
    let c=T.classificar(leitura.texto),tipo=reg.tipo||c.tipo||T.tipoPelaFala(reg.legenda),comoTipo=reg.tipo?'voce':c.tipo?'texto':tipo?'voce':null,ia=null;
    if(!reg.tipo&&Number(leitura.paginas)>=60){tipo='autos';comoTipo='texto'}
    // A IA complementa quando há crédito: tipo que as palavras não provam e um resumo curto. Número, caso,
    // CPF e prazo continuam saindo só do que está escrito.
    if(iaLigada()&&typeof lerIA==='function'&&(!tipo||['judicial','peca','tecnica','estudo'].includes(T.TIPOS[tipo]?.grupo))&&leitura.texto.length>=300){
      try{ia=await lerIA({texto:leitura.texto,nome:reg.nome,tipos:Object.keys(T.TIPOS)});if(!tipo&&T.TIPOS[ia?.tipo]){tipo=ia.tipo;comoTipo='ia'}}catch(e){aoErroIA(e);log('[Mesa] leitura com IA: '+(e?.message||e))}
    }
    const m=T.casar({texto:leitura.texto,legenda:reg.legenda,tipo,casoAtualId:reg.casoAtualId},ps);
    const caso=reg.processo_id!=null?ps.find(p=>String(p.id)===String(reg.processo_id))||null:m.processo;
    reg=await mudar(reg.id,{texto:leitura.texto.slice(0,Documentos.MAX_CARACTERES),confianca:leitura.confianca||'alta',cortado:!!leitura.cortado,ocultos:leitura.ocultos||0,paginas:leitura.paginas||null,tipo:tipo||null,como_tipo:comoTipo,resumo_ia:ia?.resumo?String(ia.resumo).slice(0,600):null});
    if(!caso)return pedirCaso(ctx,reg,m);
    if(!tipo)return pedirTipo(ctx,reg,caso,c);
    return encaminhar(ctx,reg,{processo:caso,como:reg.processo_id!=null?(reg.como||'escolha'):m.como,tipo,leitura});
  }
  async function pedirCaso(ctx,reg,m,{texto=null}={}){
    const pessoa=T.dadosPessoais(reg.texto||'',{tipo:reg.tipo});
    // Identidade legível, com nome e CPF válidos, de quem não está na carteira: é cliente novo e a ficha já
    // nasce, como na mesa de uma secretária. Com cliente em cadastro na conversa, pode ser parente dele: pergunta.
    if(!texto&&['identidade','cpf'].includes(reg.tipo)&&pessoa.nome&&pessoa.cpf&&reg.confianca==='alta'&&['sem_pista'].includes(m.motivo)&&!m.invalidos?.length){
      const ps=await casos(),emCadastro=m.candidatos.some(p=>['cadastro','iniciais'].includes(Pipeline.stageOf(p)));
      if(!emCadastro&&!Cadastro.parecidos(ps,pessoa).length)return abrirFicha(ctx,{nome:nomeBonito(pessoa.nome),cpf:pessoa.cpf},{regs:[reg.id],porDocumento:reg.id});
    }
    await mudar(reg.id,{status:reg.status==='aguardando_ia'?'aguardando_ia':'pergunta'});
    // Mandado junto com um documento que já achou o caso: aquele caso é a primeira opção.
    if(reg.grupo){const irmao=(await records.list(REG)).find(r=>r?.grupo===reg.grupo&&r.id!==reg.id&&r.processo_id!=null&&r.conversa===reg.conversa),p=irmao&&await casoPorId(irmao.processo_id);if(p)m={...m,candidatos:[p,...m.candidatos.filter(x=>String(x.id)!==String(p.id))].slice(0,6)}}
    // Arquivos mandados juntos: uma pergunta só, a resposta vale para todos.
    if(reg.grupo){
      const aberta=(await perguntas.abertas(conversaDe(ctx))).find(p=>p.tipo==='doc_caso'&&p.dados.grupo===reg.grupo);
      if(aberta)return perguntas.atualizar(aberta.id,p=>({...p,dados:{...p.dados,regs:[...p.dados.regs,reg.id]}}));
    }
    const e=reg.tipo?'é '+T.comArtigo(reg.tipo):'li, mas não reconheci o tipo',op=m.candidatos.map(p=>({v:'p:'+p.id,r:curto(nomeCaso(p))}));
    const motivo={conflito:'Você falou de um caso e o documento traz o número de outro.',cita_outro_numero:'O primeiro número escrito nele ('+m.numero_fora+') não está na carteira, mas ele cita outro caso.',varios_numeros:'Ele traz o número de mais de um caso.',
      numero_fora:'O processo '+m.numero_fora+' não está na carteira.',mesmo_cliente:'Este cliente tem mais de um caso.',varios_nomes:'Achei mais de um caso com esse nome.',nome_parecido:'O nome que você escreveu não bate inteiro com nenhum caso.',nome_curto:'O nome bate, mas pode ser outra pessoa.'}[m.motivo]||'';
    const invalido=m.invalidos?.length?' O número '+m.invalidos[0]+' tem dígito errado.':'';
    const quem=pessoa.nome?nomeBonito(pessoa.nome):null;
    if(m.numero_fora&&m.motivo==='numero_fora')op.push({v:'cadastrar_numero',r:'Cadastrar o processo'});
    else op.push({v:'novo',r:quem?'Abrir ficha de '+curto(quem,28):'É cliente novo'});
    if(pasta.ligada&&T.TIPOS[reg.tipo]?.grupo!=='cadastro')op.push({v:'setor',r:'É para um setor analisar'});
    op.push({v:'depois',r:'Decidir depois'});
    return perguntar(ctx,{tipo:'doc_caso',livre:true,dados:{regs:[reg.id],grupo:reg.grupo||null,numero:m.numero_fora||null,nome:quem||null},opcoes:op,
      texto:texto||('De qual caso é '+reg.nome+'? '+(reg.tipo?'Li e '+e+'.':'Eu '+e+'.')+(motivo||invalido?'\n\n'+(motivo+invalido).trim():'')+'\n\nToque no caso ou escreva o nome do cliente.')});
  }
  async function pedirTipo(ctx,reg,caso,c){
    await mudar(reg.id,{status:'pergunta',processo_id:caso.id});
    const op=[...new Set([...(c?.candidatos||[]).slice(0,3)])].map(t=>({v:'t:'+t,r:T.rotulo(t)}));
    return perguntar(ctx,{tipo:'doc_tipo',livre:true,dados:{regs:[reg.id]},opcoes:[...op,{v:'t:',r:'Só guardar no caso'}],texto:'O que é '+reg.nome+'? É do caso '+nomeCaso(caso)+', mas não reconheci o tipo.\n\nPode escrever, por exemplo "extrato do banco".'});
  }

  // ---- Levar ao caso e ao setor ----
  async function encaminhar(ctx,reg,{processo,como,tipo,leitura,semIA=false}){
    const grupo=T.TIPOS[tipo]?.grupo;let autor=reg.autor||null;
    if(grupo==='peca'&&!autor&&reg.texto){
      if(/\bnossa?\b/i.test(T.norm(reg.legenda)))autor='nossa';
      else autor=T.autoria(reg.texto,await oabs());
      if(!autor){
        await mudar(reg.id,{status:'pergunta',processo_id:processo.id,como,tipo});
        return perguntar(ctx,{tipo:'doc_autor',dados:{regs:[reg.id]},opcoes:[{v:'nossa',r:'É nossa'},{v:'contraria',r:'É da outra parte'}],texto:'Esta peça é nossa ou da outra parte? '+maius(T.comArtigo(tipo))+' do caso '+nomeCaso(processo)+', em '+reg.nome+'. Não achei a OAB de quem assina.'});
      }
    }
    const setorAtual=Pipeline.stageOf(processo),d=tipo?T.destino({tipo,autor,setorAtual}):{setor:setorAtual,agente:null};
    const achados=reg.texto?T.achados(reg.texto,tipo):[],em=now().toISOString(),sha=reg.sha256||hashDe(reg.texto||reg.id);
    if(reg.resumo_ia)achados.push('Resumo da IA: '+reg.resumo_ia);
    if(reg.texto)await Documentos.guardar(records,{processo_id:processo.id,nome:reg.nome,mimeType:reg.mime,sha256:sha,recebido_em:reg.recebido_em,origem:reg.ctx.canal,leitura:{ok:true,texto:reg.texto,caracteres:reg.texto.length,cortado:reg.cortado,ocultos:reg.ocultos,paginas:reg.paginas,confianca:reg.confianca,tipo}});
    let cad=null;
    const salvo=await processStore.mutate(ps=>{
      const i=ps.findIndex(p=>String(p.id)===String(processo.id));if(i<0)throw new Error('O caso não está mais na carteira.');
      let p=ps[i];const de=Pipeline.stageOf(p);cad=null;
      const jaTem=(Array.isArray(p.entrada_processual)?p.entrada_processual:[]).some(x=>x.sha256===sha);
      if(!jaTem){p=applyInspection(p,{nome:reg.nome,mimeType:reg.mime,tamanho:reg.tamanho,sha256:sha,origem:reg.ctx.canal,recebido_em:reg.recebido_em,status:'recebido',motivo:tipo?T.rotulo(tipo):'sem tipo',novo_andamento:false});p.entrada_processual[0]={...p.entrada_processual[0],tipo:tipo||null,setor:d.setor,...(reg.file_id?{file_id:reg.file_id}:{})}}
      if(de==='cadastro'||grupo==='cadastro'){
        // Fora do Cadastro, procuração ou RG novo só completa a ficha; não reabre exigência nenhuma.
        const r=Cadastro.receber(p,{tipo,nome:reg.nome,sha256:sha,dados:reg.texto?T.dadosPessoais(reg.texto,{tipo,cliente:p.nome_completo||p.cliente||null}):{},catalogo:exigencias,now:now()});
        if(p.entrada_processual?.[0]?.sha256===sha&&Object.keys(r.preencheu).length)r.processo.entrada_processual[0].preencheu=r.preencheu;
        cad=r;p=de==='cadastro'?r.processo:{...r.processo,cadastro:p.cadastro,docsFaltantes:p.docsFaltantes};
        if(de!=='cadastro'){if(p.cadastro===undefined)delete p.cadastro;if(p.docsFaltantes===undefined)delete p.docsFaltantes}
      }
      // Ato judicial tira o caso de Processos e leva para Prazos. Nos outros setores o caso fica onde está.
      if(d.setor==='prazos'&&de==='processos'){p=Pipeline.handoff(p,'prazos',{actor:reg.perfil,agent:'LEX Recepção',reason:maius(T.rotulo(tipo))+' recebida pelo '+(reg.ctx.canal==='telegram'?'Telegram':'WhatsApp'),intentId:'doc:'+reg.id})}
      p=Passagens.registrar(p,{de:'recepcao',para:d.setor,agente:d.agente,motivo:'Chegou '+(tipo?T.comDono(tipo,autor):'um documento')+(semIA?', ainda sem leitura':'')+'.',achados,documento:{nome:reg.nome,sha256:sha,tipo},por:reg.perfil,chave:'doc:'+reg.id+(semIA?':semia':''),em});
      ps[i]=p;return p;
    },reg.perfil);
    const p=salvo.value;
    await mudar(reg.id,{status:semIA?'aguardando_ia':'encaminhado',processo_id:p.id,processo_nome:nomeCaso(p),como,tipo,autor,setor:d.setor,agente:d.agente,sha256:sha,encaminhado_em:em,...(semIA?{}:{texto:null})});
    if(!semIA)await semEspera('doc:'+reg.id).catch(()=>{});
    focar(ctx,p);
    return contar(ctx,{...reg,tipo,autor,setor:d.setor},p,{como,d,achados,cad,semIA});
  }
  const maius=s=>s.charAt(0).toUpperCase()+s.slice(1);
  async function contar(ctx,reg,p,{como,d,achados,cad,semIA}){
    const grupo=T.TIPOS[reg.tipo]?.grupo,l=[];
    const oque=reg.tipo?T.comDono(reg.tipo,reg.autor):'um documento sem tipo definido';
    l.push((semIA?'Guardei ':'Li ')+reg.nome+': é '+oque+' do caso '+nomeCaso(p)+'.','');
    l.push('- Caso: '+(COMO[como]||'achei pelo que está escrito')+'.');
    l.push('- Setor: '+T.NOME_SETOR[d.setor]+(d.agente&&d.agente!=='Cadastro'?', com o agente '+d.agente:'')+'.');
    if(semIA)l.push('- Leitura: é imagem e '+motivoIA()+'. Leio quando ela voltar.');
    else if(reg.confianca==='media')l.push('- Leitura: veio de imagem, confira os números no original.');
    if(reg.cortado)l.push('- Atenção: o arquivo é longo e o final não foi lido.');
    const mostrar=achados.filter(x=>!/^Resumo da IA/.test(x)).slice(0,2).map(x=>curto(x,260));
    for(const x of mostrar)l.push('- '+x);
    const resumo=achados.find(x=>/^Resumo da IA/.test(x));if(resumo)l.push('- Resumo da IA: '+curto(resumo.slice(14),320));
    if(cad?.semAssinatura)l.push('- Assinatura: veio em Word, então não marquei como recebida. Mande assinada, em foto ou PDF.');
    else if(cad&&!semIA&&['procuracao','hipossuficiencia','contrato_honorarios'].includes(reg.tipo))l.push('- Assinatura: não consigo ver se está assinada. Confira no original.');
    if(cad?.novos.length)l.push('- Pus na ficha: '+cad.novos.join(', ')+'.');
    if(cad?.diferencas.length)l.push('- Não bate: '+cad.diferencas.join('; ')+'. Não mudei a ficha.');
    const texto=l.join('\n');
    // Pedido que veio na legenda é cumprido agora; sem pedido, a próxima ação fica a um toque.
    const ordem=!reg.encaminhada&&!semIA?Ordens.ordemDaLegenda(reg.legenda):null;
    if(ordem){await dizer(ctx,texto);return cumprir(ctx,{...ordem,fala:''},p,{reg})}
    const op=[];
    if(grupo==='judicial'){op.push({v:'prazo',r:'Contar o prazo'});op.push({v:'tarefa:analise',r:'Analisar'})}
    else if(grupo==='peca'&&reg.autor==='nossa')op.push({v:'tarefa:auditoria_protocolo',r:'Conferir antes do protocolo'});
    else if(grupo==='peca'){op.push({v:'tarefa:peticao',r:'Preparar a resposta'});op.push({v:'tarefa:auditoria_peca',r:'Auditar a peça deles'})}
    else if(Pipeline.stageOf(p)==='cadastro'){
      const s=Cadastro.situacao(p,exigencias);
      if(s.completo){op.push({v:'conferi',r:'Conferi, mandar para Iniciais'})}
      else op.push(...fazer(p,s));
      return perguntar(ctx,{tipo:'proximo',dados:{reg:reg.id,processo_id:p.id},opcoes:[...op,{v:'errado',r:'Não é deste caso'}],texto:texto+'\n\n'+(s.completo?Cadastro.texto(p,exigencias):Cadastro.texto(p,exigencias).split('\n')[0]+(!p.descricao&&!p.area?'\n\nQual é o caso? Escreva com as suas palavras.':''))});
    }
    else if(grupo==='tecnica'&&!semIA){op.push({v:'tarefa:pericia',r:'Pedir a perícia'});op.push({v:'tarefa:quesitos',r:'Preparar quesitos'})}
    else if(reg.tipo==='autos')op.push({v:'tarefa:analise',r:'Analisar o processo'});
    op.push({v:'errado',r:'Não é deste caso'});
    return perguntar(ctx,{tipo:'proximo',dados:{reg:reg.id,processo_id:p.id},opcoes:op,texto});
  }
  async function jaRecebido(sha){
    for(const p of await casos()){const x=(Array.isArray(p.entrada_processual)?p.entrada_processual:[]).find(e=>e.sha256===sha);if(x)return{em:x.recebido_em,caso:nomeCaso(p)}}
    return null;
  }
  // Documento no caso errado: sai do caso (texto, registro e ficha) e a pergunta volta.
  async function desfazer(ctx,regId){
    const reg=await ler(regId);if(!reg?.processo_id)return dizer(ctx,'Esse documento já não está em nenhum caso.');
    const de=reg.processo_id,doc=(await Documentos.listar(records,de)).find(d=>d.sha256===reg.sha256);
    await processStore.mutate(ps=>{
      const i=ps.findIndex(p=>String(p.id)===String(de));if(i<0)return null;let p=structuredClone(ps[i]);
      // O que este documento tinha posto na ficha sai com ele; o que alguém corrigiu depois fica.
      const saiu=(p.entrada_processual||[]).find(x=>x.sha256===reg.sha256);
      for(const [k,v] of Object.entries(saiu?.preencheu||{}))if(p[k]===v){delete p[k];if(k==='cpf'&&p.documento===v)delete p.documento}
      p.entrada_processual=(p.entrada_processual||[]).filter(x=>x.sha256!==reg.sha256);
      // Ficha que nasceu só deste documento, e ninguém mais usou, sai junto.
      if(p.preparacao?.por_documento===regId&&!p.entrada_processual.length&&Pipeline.stageOf(p)==='cadastro'&&!p.descricao){ps.splice(i,1);return p}
      for(const [k,v] of Object.entries(p.cadastro?.recebidos||{}))if(v.sha256===reg.sha256)delete p.cadastro.recebidos[k];
      if(p.cadastro){const f=Cadastro.faltando(p).map(x=>x.nome);if(Pipeline.stageOf(p)==='cadastro')p.docsFaltantes=[...f,...(p.cadastro.lista_da_tela?[p.cadastro.lista_da_tela]:[])].join(', ')}
      p=Passagens.registrar(p,{de:reg.setor||'processos',para:'recepcao',motivo:'Documento retirado: era de outro caso.',documento:{nome:reg.nome,sha256:reg.sha256},por:reg.perfil});
      ps[i]=p;return p;
    },reg.perfil);
    await Documentos.retirar(records,de,reg.sha256,'Era de outro caso').catch(()=>{});
    const novo=await mudar(regId,{status:'pergunta',processo_id:null,processo_nome:null,setor:null,texto:doc?.texto||reg.texto||null,legenda:''});
    const m=T.casar({texto:novo.texto||'',tipo:novo.tipo},(await casos()).filter(p=>String(p.id)!==String(de)));
    return pedirCaso(ctx,novo,{...m,candidatos:m.processo?[m.processo]:m.candidatos,motivo:'outro',invalidos:[]},{texto:'Tirei '+novo.nome+' do caso. De qual caso é?\n\nToque no caso ou escreva o nome do cliente.'});
  }

  // ---- Áudio ----
  async function tratarAudio(ctx,reg,buffer){
    const r=typeof transcreverAudio==='function'?await transcreverAudio(buffer,reg.mime,reg.nome).catch(e=>({ok:false,erro:e.message})):{ok:false,erro:'sem_transcricao'};
    const dito=String(r?.texto||'').trim();
    if(!r?.ok||!dito){
      await mudar(reg.id,{status:'aguardando_ia',tentativas:(reg.tentativas||0)+1});await esperar({chave:'audio:'+reg.id,tipo:'audio',id:reg.id},(reg.tentativas||0)+1);
      return reg.tentativas?null:dizer(ctx,'Guardei o áudio, mas não consegui ouvir agora. A transcrição depende da IA de voz. Escreva a ordem que eu cumpro já.');
    }
    await mudar(reg.id,{status:'encaminhado',transcricao:dito.slice(0,4000),setor:'ordem'});await semEspera('audio:'+reg.id);
    // Áudio encaminhado é fala de outra pessoa: vira documento, não ordem.
    if(reg.encaminhada)return receber({...ctx,perfil:reg.perfil},{message_id:'transcricao:'+reg.id,nome:'áudio encaminhado de '+dataBr(reg.recebido_em),texto:dito,encaminhada:true});
    if(reg.tentativas)return perguntar(ctx,{tipo:'audio',dados:{texto:dito},opcoes:[{v:'sim',r:'Cumprir agora'},{v:'nao',r:'Deixar para lá'}],texto:'Ouvi o áudio de '+dataBr(reg.recebido_em)+': "'+curto(dito,600)+'"'});
    await dizer(ctx,'Entendi: "'+curto(dito,400)+'"');
    return typeof deps.ordemPorVoz==='function'?deps.ordemPorVoz(ctx,dito):mensagem(ctx,dito);
  }

  // ---- Pasta: vários documentos para um setor, começando só no "terminei" ----
  const pasta=deps.pedidos?Pasta.createPasta({records,pedidos:deps.pedidos,perguntar,dizer,perguntas,conversaDe,casos,nomeProprio,nomeCaso,lerReg:ler,mudarReg:mudar,listarRegs:()=>records.list(REG),semEspera,baixar,enviarArquivo,
    rodar:(c,t)=>rodar(c,t),escritorio:deps.escritorio,iaLigada,motivoIA,now,log,esperaMs:deps.esperaPastaMs})
    :{RESPOSTAS:{},recebe:async()=>false,comando:async()=>false,conversa:async()=>false,respostaLivre:async()=>false,retomar:async()=>0};
  pasta.ligada=!!deps.pedidos;
  // ---- Publicação do Diário com botões: confirmar o prazo, dispensar, ler o texto ----
  const publicacoes=require('./publicacoes-telegram').createPublicacoes({sbReq:deps.sbReq,records,processStore,executar,perguntar,dizer,now,log});

  // ---- Respostas ----
  async function botao(ctx,data,message_id){
    const b=lerBotao(data);if(!b)return{ok:false,aviso:'Botão antigo.'};
    const p=await perguntas.achar(b.id);
    if(!p||p.conversa!==conversaDe(ctx))return{ok:false,aviso:'Isso já foi respondido.'};
    const op=p.opcoes[b.indice];if(!op)return{ok:false,aviso:'Opção inválida.'};
    return{ok:true,aviso:op.r,feito:responder(ctx,p,op)};
  }
  // Mensagem escrita. Devolve true quando era com a mesa; false deixa a conversa seguir.
  // iaDirige: com crédito, só as ordens que não deixam dúvida ficam aqui; o resto é da conversa com a IA.
  async function mensagem(ctx,texto,{iaDirige=false,respondeA=null,casoAtualId=null}={}){
    await Promise.race([correndo,new Promise(r=>setTimeout(r,8000).unref?.())]);
    if(await pasta.comando(ctx,texto)||await publicacoes.comando(ctx,texto))return true;
    const conv=conversaDe(ctx),abertas=await perguntas.abertas(conv);let naTela=null;
    if(abertas.length){
      // Vale para a pergunta que a pessoa citou (responder) ou para a última que ela viu.
      const citada=respondeA?abertas.find(p=>String(p.message_id)===String(respondeA)):null,idade=x=>now()-Date.parse(x.em);
      // Depois de reiniciar não sei o que ela viu por último: só a pergunta da última hora. E "sim" de um dia para o outro não vale; o botão vale.
      const vista=ultimaSaida.has(conv)?ultimaSaida.get(conv):idade(abertas.at(-1))<3600000?abertas.at(-1).id:null;
      const p=citada||abertas.find(x=>x.id===vista&&idade(x)<86400000);
      if(p){
        naTela=p.tipo;const op=escolher(p,texto);if(op){await responder(ctx,p,op);return true}
        if(p.livre&&!(!citada&&ehOutraCoisa(p,texto))){const ok=await responderLivre(ctx,p,texto);if(ok)return true}
      }
    }
    const o=Ordens.interpretar(texto,{now:now()});
    if((!o||['tarefa','ver_caso'].includes(o.acao)&&!o.direta||o.acao==='enviar_documento'&&/^(?:eu )?quero\b/i.test(texto.trim()))&&await pasta.conversa(ctx,texto,{naTela:/^pasta_/.test(naTela||'')}))return true;
    // Nome ou número, sozinho ou com "como está o processo...": acha na carteira e abre pela última publicação,
    // com a IA ligada ou não. O que não for achado, com a IA ligada, segue para a conversa.
    if(!o||o.acao==='ver_caso'){const q=Busca.entender(texto);if(q&&await buscar(ctx,q,{iaDirige}))return true;if(o&&q&&!iaDirige&&!Busca.pareceNome(q))return false}
    if(!o&&!iaDirige&&await contouOCaso(ctx,texto,casoAtualId))return true;
    if(!o||(iaDirige&&!o.direta))return false;
    return cumprir(ctx,o,null,{casoAtualId});
  }
  // "faz a contestação do João" não é resposta para "de qual caso é este documento?".
  function ehOutraCoisa(p,texto){
    if(p.tipo==='minuta_motivo')return false;
    if(p.tipo==='dados_cliente'){const o=Ordens.interpretar(texto,{now:now()});return!!o||/\?\s*$/.test(texto)}
    if(String(texto).trim().split(/\s+/).length>14)return true;
    const o=Ordens.interpretar(texto,{now:now()});
    return!!o&&!(/^(prazo|pub)_data$/.test(p.tipo)&&o.acao==='prazo');
  }
  async function responder(ctx,p,op){
    await perguntas.fechar(p.id);
    if(ultimaSaida.get(conversaDe(ctx))===p.id)ultimaSaida.set(conversaDe(ctx),null);
    const f=RESPOSTAS[p.tipo];
    try{return await f(ctx,p,op.v,op)}
    catch(e){log('[Mesa] resposta '+p.tipo+': '+(e?.message||e));return dizer(ctx,'Não concluí: '+String(e?.message||e).slice(0,300))}
  }
  async function reabrir(ctx,ids,patch){
    const lista=[];for(const id of ids){const r=await mudar(id,patch);if(r)lista.push(r)}
    for(const r of lista){
      if(r.texto)await triar(ctx,r,{ok:true,texto:r.texto,caracteres:r.texto.length,confianca:r.confianca,paginas:r.paginas,cortado:r.cortado,ocultos:r.ocultos});
      else if(r.processo_id!=null&&r.tipo)await encaminhar(ctx,r,{processo:await casoPorId(r.processo_id),como:'escolha',tipo:r.tipo,leitura:null,semIA:true});
      else if(r.processo_id!=null)await pedirTipo(ctx,r,await casoPorId(r.processo_id),null);
      else await pedirCaso(ctx,r,{candidatos:[],motivo:'sem_pista',invalidos:[]},{texto:'E de quem é '+(r.tipo?T.comArtigo(r.tipo):r.nome)+'? Escreva o nome do cliente.'});
    }
    return true;
  }
  const RESPOSTAS={
    ...pasta.RESPOSTAS,...publicacoes.RESPOSTAS,
    async doc_caso(ctx,p,v){
      if(v==='setor'){const l=[];for(const id of p.dados.regs){const r=await ler(id);if(r)l.push(r)}return pasta.perguntarSetor(ctx,l)}
      if(v.startsWith('p:'))return reabrir(ctx,p.dados.regs,{processo_id:v.slice(2),como:'escolha'});
      if(v==='depois'){for(const id of p.dados.regs)await mudar(id,{status:'guardado'});return dizer(ctx,'Está guardado e aparece quando você escrever "fila".')}
      if(v==='cadastrar_numero'){
        if(typeof executar!=='function')throw new Error('Não consigo cadastrar pelo número daqui.');
        const antes=(await casos()).length,r=await executar(ctx,'cadastre o processo '+p.dados.numero);
        await dizer(ctx,r?.message||'Não tive resposta do cadastro.');
        const novo=(await casos()).find(x=>String(x.numero||'').replace(/\D/g,'').startsWith(p.dados.numero.replace(/\D/g,'')));
        if(novo&&(await casos()).length>=antes)return reabrir(ctx,p.dados.regs,{processo_id:novo.id,como:'numero'});
        for(const id of p.dados.regs)await mudar(id,{status:'guardado'});
        return dizer(ctx,'O documento continua guardado. Escreva "fila" para retomar.');
      }
      if(p.dados.nome)return abrirFicha(ctx,{nome:p.dados.nome},{regs:p.dados.regs});
      return perguntar(ctx,{tipo:'novo_nome',livre:true,dados:{regs:p.dados.regs},texto:'Qual o nome completo do cliente novo? Se tiver, mande o CPF junto.'});
    },
    async doc_tipo(ctx,p,v){
      if(v==='t:'){for(const id of p.dados.regs){const r=await ler(id);await encaminhar(ctx,r,{processo:await casoPorId(r.processo_id),como:'escolha',tipo:null,leitura:null})}return}
      return reabrir(ctx,p.dados.regs,{tipo:v.slice(2),como_tipo:'voce'});
    },
    async doc_autor(ctx,p,v){for(const id of p.dados.regs){const r=await mudar(id,{autor:v});await encaminhar(ctx,r,{processo:await casoPorId(r.processo_id),como:r.como||'escolha',tipo:r.tipo,leitura:null})}},
    async proximo(ctx,p,v){
      if(v==='errado')return desfazer(ctx,p.dados.reg);if(v==='nao')return dizer(ctx,'Certo, ficam como estão.');
      const caso=await casoPorId(p.dados.processo_id);if(!caso)throw new Error('O caso não está mais na carteira.');
      const reg=await ler(p.dados.reg);
      if(v==='prazo')return iniciarPrazo(ctx,caso,reg);
      if(v==='conferi')return conferirCadastro(ctx,caso,{sim:true});
      if(v.startsWith('fazer:'))return fazerDocumentos(ctx,caso,v.slice(6).split(','));
      if(v==='falta')return dizer(ctx,Cadastro.texto(caso,exigencias));
      if(v.startsWith('tarefa:'))return criarTarefa(ctx,caso,v.slice(7),instrucaoPadrao(v.slice(7),reg));
    },
    async dados_cliente(ctx,p,v){return dizer(ctx,'Certo. Os espaços ficam em branco para preencher à mão.')},
    async doc_sem_ficha(ctx,p,v){
      if(v!=='sim')return dizer(ctx,'Certo, não abri ficha.');
      return fichaEDocumentos(ctx,p.dados.nome,p.dados.tipos);
    },
    async novo_nome(){return true},
    async ficha_parecida(ctx,p,v){
      if(v.startsWith('p:')){if(p.dados.regs?.length)return reabrir(ctx,p.dados.regs,{processo_id:v.slice(2),como:'escolha'});return dizer(ctx,Cadastro.texto(await casoPorId(v.slice(2)),exigencias))}
      return abrirFicha(ctx,p.dados.dados,{regs:p.dados.regs,forcar:true});
    },
    async conferir(ctx,p,v){if(v!=='sim')return dizer(ctx,'Certo, o cadastro continua aberto.');return conferirCadastro(ctx,await casoPorId(p.dados.processo_id),{sim:true})},
    async prazo_dias(ctx,p,v){return perguntarData(ctx,p.dados.processo_id,Number(v.slice(2)),p.dados.motivo)},
    async prazo_data(){return true},
    async prazo_marco(ctx,p,v){return mostrarPrazo(ctx,{...p.dados,marco:v})},
    async prazo_gravar(ctx,p,v){
      if(v==='nao')return dizer(ctx,'Não gravei nenhum prazo.');
      const data=v.slice(2);
      const r=await processStore.mutate(ps=>{const i=ps.findIndex(x=>String(x.id)===String(p.dados.processo_id));if(i<0)throw new Error('O caso não está mais na carteira.');
        ps[i]=Passagens.registrar(Prazo.anotar(ps[i],{data,motivo:p.dados.motivo||'anotado pelo advogado',conta:p.dados.conta||null,por:ctx.perfil||'admin',now:now()}),{de:'titular',para:'prazos',motivo:'Prazo anotado: '+Prazo.br(data)+(p.dados.motivo?' ('+p.dados.motivo+')':'')+'.',por:ctx.perfil||'admin'});return ps[i]},ctx.perfil||'admin');
      const oficial=r.value.prazoReal&&Prazo.civil(r.value.prazoReal)?' O prazo confirmado pelo Diário ('+Prazo.br(Prazo.civil(r.value.prazoReal))+') continua valendo.':'';
      return dizer(ctx,'Prazo gravado: '+Prazo.br(data)+', no caso '+nomeCaso(r.value)+'. Ficou como anotado por você, não como confirmado pelo Diário.'+oficial);
    },
    async minuta(ctx,p,v){
      if(v==='corrigir')return perguntar(ctx,{tipo:'minuta_motivo',livre:true,dados:p.dados,texto:'O que eu corrijo? Escreva tudo em uma mensagem.'});
      if(v!=='sim')return dizer(ctx,'Fica na Revisão. Para rever, escreva "minuta".');
      return aprovar(ctx,p.dados.tarefa);
    },
    async minuta_motivo(){return true},
    async status(ctx,p,v){if(v!=='sim')return dizer(ctx,'Não mudei nada.');return mudarStatus(ctx,p.dados.processo_id,p.dados.valor)},
    async ordem_caso(ctx,p,v){if(v==='nao')return dizer(ctx,'Certo, não fiz nada.');if(v==='novo')return fichaEDocumentos(ctx,nomeProprio(p.dados.ordem.fala),p.dados.ordem.tipos,true);const caso=await casoPorId(v.slice(2));if(!caso)throw new Error('O caso não está mais na carteira.');return cumprir(ctx,p.dados.ordem,caso)},
    async caso_contado(ctx,p,v){
      if(v!=='sim')return dizer(ctx,'Certo, não anotei.');
      const caso=await casoPorId(p.dados.processo_id);if(!caso)throw new Error('O caso não está mais na carteira.');return ORDENS.cadastro_caso(ctx,{texto:p.dados.texto},caso);
    },
    async busca(ctx,p,v){
      if(v==='nao')return dizer(ctx,'Certo. Me mande o número do processo, ou o nome como está nele.');
      const caso=await casoPorId(v.slice(2));if(!caso)throw new Error('O caso não está mais na carteira.');focar(ctx,caso);return contarCaso(ctx,caso);
    },
    async busca_criar(ctx,p,v){
      if(v!=='sim')return dizer(ctx,'Certo, não criei.');
      const r=await executar(ctx,'cadastre o processo '+p.dados.numero);return dizer(ctx,r?.message||'Não tive resposta do cadastro.');
    },
    async busca_resumo(ctx,p,v){
      const r=await deps.resumoProcesso(p.dados.cnj),{emPartes}=require('./ultima-publicacao');
      if(v==='texto'){const u=r.ultima;if(!u?.inteiro)return dizer(ctx,'O Diário não trouxe o texto desta publicação.');
        const l=emPartes('Publicação de '+Prazo.br(u.data)+', '+u.tipo+'.\n\n'+u.inteiro);for(const x of l)await dizer(ctx,x);
        return u.cortado?dizer(ctx,'O texto é maior que isso. O resto está no Diário e nos autos.'):true}
      const partes=[];let parte='';
      for(const x of String(r.texto).split('\n')){if(parte.length+x.length>3400){partes.push(parte.trim());parte=''}parte+=x+'\n'}
      partes.push(parte.trim());for(const x of partes.filter(Boolean))await dizer(ctx,x);
    },
    async audio(ctx,p,v){if(v!=='sim')return dizer(ctx,'Deixei para lá.');return typeof deps.ordemPorVoz==='function'?deps.ordemPorVoz(ctx,p.dados.texto):mensagem(ctx,p.dados.texto)}
  };
  async function responderLivre(ctx,p,texto){
    if(/^pasta_/.test(p.tipo))return pasta.respostaLivre(ctx,p,texto);
    const fechar=()=>perguntas.fechar(p.id);
    if(/^pub_/.test(p.tipo))return publicacoes.respostaLivre(ctx,p,texto,fechar);
    if(p.tipo==='doc_caso'){
      const ps=await casos(),r=T.casosPelaFala(texto,ps),tipo=T.tipoPelaFala(texto),reg=await ler(p.dados.regs[0]);
      const patch={...(tipo&&!reg?.tipo?{tipo,como_tipo:'voce'}:{})};
      if(r.casos.length===1&&r.seguro){await fechar();await reabrir(ctx,p.dados.regs,{...patch,processo_id:r.casos[0].id,como:'voce'});return true}
      if(r.casos.length){await fechar();for(const id of p.dados.regs)await mudar(id,patch);await perguntar(ctx,{...p,dados:p.dados,texto:(r.casos.length>1?'Qual deles?':'É este caso?')+' O nome não basta para eu decidir.',opcoes:[...r.casos.slice(0,6).map(c=>({v:'p:'+c.id,r:curto(nomeCaso(c))})),{v:'novo',r:'É cliente novo'},{v:'depois',r:'Decidir depois'}]});return true}
      if(tipo&&!r.termos.length){await fechar();return reabrir(ctx,p.dados.regs,patch)}
      const cand=nomeProprio(texto);
      if(!cand)return false;
      await fechar();for(const id of p.dados.regs)await mudar(id,patch);
      await perguntar(ctx,{tipo:'doc_caso',livre:true,dados:{...p.dados,nome:cand},opcoes:[{v:'novo',r:'Abrir ficha de '+curto(cand,28)},{v:'depois',r:'Decidir depois'}],texto:'Não achei '+cand+' na carteira. É cliente novo?\n\nSe não for, escreva o nome como está no processo.'});
      return true;
    }
    if(p.tipo==='doc_tipo'){const t=T.tipoPelaFala(texto);if(!t)return false;await fechar();return reabrir(ctx,p.dados.regs,{tipo:t,como_tipo:'voce'})}
    if(p.tipo==='novo_nome'){const cpf=T.documentosDePessoa(texto).cpfs[0]||(texto.match(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/)||[])[0]||null,nome=nomeProprio(texto.replace(/cpf|[\d.\-,]/gi,' '));if(!nome)return false;await fechar();await abrirFicha(ctx,{nome,cpf},{regs:p.dados.regs});return true}
    if(p.tipo==='prazo_dias'){const n=Number((T.norm(texto).match(/^(\d{1,3})(?: dias?(?: uteis)?)?$/)||[])[1]);if(!(n>=1&&n<=365))return false;await fechar();await perguntarData(ctx,p.dados.processo_id,n,p.dados.motivo);return true}
    if(p.tipo==='prazo_data'){
      const data=Prazo.lerData(texto,{now:now()});if(!data)return false;
      await fechar();const marco=Prazo.lerMarco(texto);
      if(marco)await mostrarPrazo(ctx,{...p.dados,data,marco});else await perguntarMarco(ctx,{...p.dados,data});
      return true;
    }
    if(p.tipo==='dados_cliente'){
      let {dados,nao}=Q.daFala(texto);const f=p.dados.faltam||[];
      // Faltava um dado só e a resposta veio solta ("ajudante de obras").
      if(!Object.keys(dados).length&&f.length===1&&texto.trim().split(/\s+/).length<=(f[0]==='endereco'?30:6)&&!/\?/.test(texto)){const x=Q.valorDe(f[0],texto);if(x){dados=x;nao=[]}}
      if(!Object.keys(dados).length)return false;
      await fechar();const caso=await gravarDados(ctx,p.dados.processo_id,dados);
      if(nao.length)await dizer(ctx,'Não entendi "'+nao.join('", "')+'" e deixei de fora. Diga com o nome do campo, por exemplo "profissão '+nao[0]+'".');
      await fazerDocumentos(ctx,caso,p.dados.tipos);return true;
    }
    if(p.tipo==='minuta_motivo'){await fechar();await devolver(ctx,p.dados.tarefa,texto);return true}
    return false;
  }
  function nomeProprio(texto){const m=String(texto||'').replace(/\s+/g,' ').trim().match(/([A-Za-zÀ-ÿ']{2,}(?:\s+[A-Za-zÀ-ÿ']{2,}){1,7})\s*$/);if(!m)return null;const n=m[1].replace(/^(?:(?:é|e|eh|o|a|os|as|de|do|da|dos|das|cliente|rg|cpf|contrato|extrato|procuração|procuracao|laudo|novo|nova|para|foto|documento|comprovante|endereço|endereco)\s+)+/i,'');return n.split(' ').length>=2?n.split(' ').map(w=>/^(d[aeo]s?|e)$/i.test(w)?w.toLowerCase():w.charAt(0).toUpperCase()+w.slice(1)).join(' '):null}

  // ---- Prazo ----
  async function iniciarPrazo(ctx,caso,reg){
    const motivo=reg?.tipo?T.rotulo(reg.tipo)+' ('+reg.nome+')':'',doc=reg?(await Documentos.listar(records,caso.id)).find(d=>d.sha256===reg.sha256):null,achou=T.prazosDoTexto(doc?.texto||''),hora=T.horasDoTexto(doc?.texto||'')[0];
    if(hora)await dizer(ctx,'Atenção: há prazo em horas neste documento, e eu não conto horas. Leia agora: "'+hora.trecho+'"');
    if(hora&&!achou.length)return;
    const nao=Prazo.motivoParaNaoContar(caso,{modo:achou[0]?.modo,tipo:reg?.tipo});
    if(nao)return dizer(ctx,nao+(achou[0]?' No documento está: "'+achou[0].trecho+'".':'')+'\n\nMe diga a data final que eu anoto. Exemplo: "anota prazo 20/01/2027 no caso '+nomeCaso(caso)+'".');
    if(achou.length===1)return perguntarData(ctx,caso.id,achou[0].dias,motivo);
    return perguntar(ctx,{tipo:'prazo_dias',livre:true,dados:{processo_id:caso.id,motivo},opcoes:(achou.length?achou.map(x=>x.dias):[15,5]).map(n=>({v:'d:'+n,r:n+' dias úteis'})).concat([{v:'d:10',r:'10 dias úteis'}]).filter((o,i,l)=>l.findIndex(x=>x.v===o.v)===i),
      texto:achou.length?'Qual prazo eu conto? O documento fala em mais de um.':'Quantos dias eu conto? O documento não diz o prazo, e eu não escolho por você.\n\nEm regra, recurso e contestação têm 15 dias úteis (CPC, arts. 335 e 1.003, § 5º) e embargos de declaração, 5 (CPC, art. 1.023).'});
  }
  const perguntarData=(ctx,processo_id,dias,motivo)=>perguntar(ctx,{tipo:'prazo_data',livre:true,dados:{processo_id,dias,motivo:motivo||''},texto:'Quando saiu? Escreva a data para eu contar os '+dias+' dias úteis.\n\nExemplos: "Diário 10/12", "publicado 11/12" ou "ciência ontem".'});
  const perguntarMarco=(ctx,dados)=>perguntar(ctx,{tipo:'prazo_marco',dados,opcoes:[{v:'diario',r:'Saiu no Diário'},{v:'publicacao',r:'Publicação'},{v:'ciencia',r:'Ciência ou intimação'}],texto:'O dia '+Prazo.br(dados.data)+' é o quê? Isso muda o começo da contagem.'});
  async function mostrarPrazo(ctx,dados){
    const caso=await casoPorId(dados.processo_id);if(!caso)throw new Error('O caso não está mais na carteira.');
    const c=Prazo.calcular({dias:dados.dias,data:dados.data,marco:dados.marco,processo:caso});
    const op=[{v:'g:'+c.recomendada,r:'Gravar '+c.recomendada_br}];if(c.segura)op.push({v:'g:'+c.vence,r:'Gravar '+c.vence_br});op.push({v:'nao',r:'Não gravar'});
    return perguntar(ctx,{tipo:'prazo_gravar',dados:{processo_id:caso.id,motivo:dados.motivo,conta:{dias:c.dias,marco:c.marco,data_informada:c.data_informada}},opcoes:op,texto:'O prazo vence em '+c.recomendada_br+', no caso '+nomeCaso(caso)+'. Gravo?\n\n'+Prazo.explicar(c)});
  }

  // ---- Cadastro ----
  const nomeBonito=n=>/[a-zà-ÿ]/.test(n)?n:n.toLowerCase().replace(/(^|\s)(\S+)/g,(_,s,w)=>s+(/^(?:d[aeo]s?|e)$/.test(w)?w:w.charAt(0).toUpperCase()+w.slice(1)));
  // O que o LEX pode fazer já por este cadastro, a um toque.
  function fazer(p,s=Cadastro.situacao(p,exigencias)){
    const op=[],semProc=s.faltam.includes('procuração')&&!s.prontos.includes('procuração');
    if(semProc&&s.gratuidade)op.push({v:'fazer:procuracao,hipossuficiencia',r:'Fazer procuração e declaração'});
    if(semProc)op.push({v:'fazer:procuracao',r:s.gratuidade?'Só a procuração':'Fazer a procuração'});
    else if(s.gratuidade)op.push({v:'fazer:hipossuficiencia',r:'Fazer a declaração'});
    return op;
  }
  async function gravarDados(ctx,id,dados){
    return(await processStore.mutate(ps=>{const i=ps.findIndex(x=>String(x.id)===String(id));if(i<0)throw new Error('O caso não está mais na carteira.');
      ps[i]={...ps[i],...dados,...(dados.cpf?{documento:dados.cpf,tipo_pessoa:'PF'}:{}),atualizado_em:now().toISOString()};return ps[i]},ctx.perfil||'admin')).value;
  }
  // Procuração e declaração: modelo fixo, preenchido com a ficha. Sem IA. O que falta sai em branco e é dito.
  async function fazerDocumentos(ctx,caso,tipos){
    const escritorio=typeof deps.escritorio==='function'?await Promise.resolve(deps.escritorio()).catch(()=>({})):{},feitos=[],avisos=new Set(),faltam=new Set(),faltaEsc=new Set();
    for(const tipo of tipos){
      const d=DocsCliente.montar(tipo,caso,{escritorio:escritorio||{},now:now()});
      if(!d.ok){await dizer(ctx,d.motivo);continue}
      if(!await enviarArquivo(ctx,DocsCliente.docx(d),d.arquivo)){await dizer(ctx,'O envio de '+d.arquivo+' falhou. Peça de novo, por favor.');continue}
      feitos.push(tipo);d.avisos.forEach(x=>avisos.add(x));d.faltam.forEach(x=>faltam.add(x));d.falta_escritorio.forEach(x=>faltaEsc.add(x));
    }
    if(!feitos.length)return true;focar(ctx,caso);
    caso=(await processStore.mutate(ps=>{const i=ps.findIndex(x=>String(x.id)===String(caso.id));if(i<0)throw new Error('O caso não está mais na carteira.');let p=ps[i];
      if(Pipeline.stageOf(p)==='cadastro')for(const t of feitos)p=Cadastro.gerado(p,t,exigencias,now());
      p=Passagens.registrar(p,{de:'cadastro',para:Pipeline.stageOf(p),agente:'Cadastro',motivo:'Fiz '+feitos.map(t=>'a '+DocsCliente.TIPOS[t].nome).join(' e ')+', para o cliente assinar.',por:ctx.perfil||'admin',em:now().toISOString()});ps[i]=p;return p},ctx.perfil||'admin')).value;
    const l=[maius(feitos.map(t=>'a '+DocsCliente.TIPOS[t].nome).join(' e '))+' de '+Cadastro.quem(caso)+(feitos.length>1?' estão prontas':' está pronta')+(faltam.size||faltaEsc.size?', com espaço em branco.':' para assinar.'),''];
    if(faltam.size)l.push('- Falta do cliente: '+[...faltam].join(', ')+'.');
    if(faltaEsc.size)l.push('- Falta do escritório: '+[...faltaEsc].join(', ')+'.');
    for(const x of avisos)l.push('- Atenção: '+x);
    if(feitos.includes('hipossuficiencia'))l.push('- O juiz pode pedir prova da renda (CPC, art. 99, § 2º).');
    if(feitos.includes('procuracao')&&!faltam.size&&!faltaEsc.size)l.push('- Confira os poderes especiais antes de assinar.');
    if(faltaEsc.size)l.push('','Para o escritório, escreva: "'+(faltaEsc.has('nome do advogado')||faltaEsc.has('OAB do advogado')?'advogado: nome, OAB/UF número, endereço':'endereço do escritório: rua, número, bairro e cidade')+'".');
    const campos=Q.faltam(caso).map(x=>x.campo);
    if(faltam.size&&campos.length)return perguntar(ctx,{tipo:'dados_cliente',livre:true,dados:{processo_id:caso.id,tipos:feitos,faltam:campos},opcoes:[{v:'assim',r:'Deixar em branco'}],texto:l.join('\n')+'\n\nMe diga em uma linha o que falta do cliente que eu refaço. Exemplo: "casada, lavradora, RG MG-1.234.567 SSP/MG".'});
    if(!faltaEsc.size)l.push('','Depois de assinada, mande a foto ou o PDF aqui.');
    return dizer(ctx,l.join('\n'));
  }
  const semAssinar=p=>['procuracao','hipossuficiencia'].filter(t=>p.cadastro?.gerados?.[T.TIPOS[t].chave]&&!p.cadastro.recebidos?.[T.TIPOS[t].chave]);
  async function fichaEDocumentos(ctx,nome,tipos,forcar=false){
    await abrirFicha(ctx,{nome},{forcar});const caso=(await casos()).find(x=>x.cliente===nome);
    return caso?fazerDocumentos(ctx,caso,tipos):null;
  }
  // Documentos que esperavam o dono: aberta a ficha dele, vão sozinhos para lá.
  async function puxarPendentes(ctx,ficha){
    for(const r of (await records.list(REG)).filter(x=>x?.status==='pergunta'&&x.processo_id==null&&x.texto&&x.conversa===conversaDe(ctx))){
      const m=T.casar({texto:r.texto,legenda:r.legenda,tipo:r.tipo},await casos());if(String(m.processo?.id)!==String(ficha.id))continue;
      for(const q of await perguntas.abertas(r.conversa))if(q.dados?.regs?.includes(r.id)){if(q.dados.regs.length===1)await perguntas.fechar(q.id);else await perguntas.atualizar(q.id,z=>({...z,dados:{...z.dados,regs:z.dados.regs.filter(i=>i!==r.id)}}))}
      await triar(ctx,r,{ok:true,texto:r.texto,caracteres:r.texto.length,confianca:r.confianca,paginas:r.paginas,cortado:r.cortado,ocultos:r.ocultos});
    }
  }
  async function abrirFicha(ctx,dados,{regs=[],forcar=false,porDocumento=null}={}){
    const ps=await casos(),iguais=forcar?[]:Cadastro.parecidos(ps,dados);
    if(iguais.length)return perguntar(ctx,{tipo:'ficha_parecida',dados:{dados,regs},opcoes:[...iguais.slice(0,5).map(p=>({v:'p:'+p.id,r:curto(nomeCaso(p))})),{v:'novo',r:'Abrir caso novo'}],texto:'Já existe '+(iguais.length>1?'mais de um caso':'um caso')+' de '+dados.nome+'. É dele ou abro um novo?'});
    const ficha=Cadastro.criarFicha({...dados,area:Cadastro.areaDe(dados.descricao||''),catalogo:exigencias,origem:ctx.canal||'telegram',por:ctx.perfil||'admin',now:now()});
    const pronta=Passagens.registrar(ficha,{de:'recepcao',para:'cadastro',agente:'Cadastro',motivo:porDocumento?'Ficha aberta com a identidade que chegou na conversa.':'Ficha aberta pelo advogado na conversa.',por:ctx.perfil||'admin',em:now().toISOString()});
    if(porDocumento)pronta.preparacao={...pronta.preparacao,por_documento:porDocumento};
    await processStore.mutate(l=>{l.push(pronta);return pronta},ctx.perfil||'admin');
    if(regs.length){await dizer(ctx,porDocumento?'Cliente novo: abri a ficha de '+ficha.cliente+' no Cadastro.':'Abri a ficha de '+ficha.cliente+' no Cadastro.');await reabrir(ctx,regs,{processo_id:ficha.id,como:porDocumento?'nova':'escolha'});return puxarPendentes(ctx,ficha)}
    return dizer(ctx,'Abri a ficha de '+ficha.cliente+' no Cadastro'+(ficha.cpf||ficha.cnpj?', com '+(ficha.cpf?'CPF '+ficha.cpf:'CNPJ '+ficha.cnpj):'')+'.\n\n'+Cadastro.texto(pronta,exigencias)+'\n\nPode mandar os documentos aqui, eu vou marcando.');
  }
  async function conferirCadastro(ctx,caso,{sim=false}={}){
    if(Pipeline.stageOf(caso)!=='cadastro')return dizer(ctx,'O caso '+nomeCaso(caso)+' já saiu do Cadastro. Está em '+T.NOME_SETOR[Pipeline.stageOf(caso)]+'.');
    const s=Cadastro.situacao(caso,exigencias);
    if(!s.completo)return comOpcoes(ctx,caso,Cadastro.texto(caso,exigencias)+'\n\nMande o que falta, ou diga por exemplo "'+(s.faltam[0]||s.lista_da_tela)+' não se aplica para '+Cadastro.quem(caso)+'".');
    if(!sim)return perguntar(ctx,{tipo:'conferir',dados:{processo_id:caso.id},opcoes:[{v:'sim',r:'Conferi, mandar para Iniciais'},{v:'nao',r:'Ainda não'}],texto:'Você conferiu os documentos de '+Cadastro.quem(caso)+'? Eu só marquei que chegaram.\n\n- Chegou: '+s.recebidos.join(', ')+'.'+(s.dispensados.length?'\n- Dispensado: '+s.dispensados.join(', ')+'.':'')});
    const p=await Cadastro.conferirEEncaminhar(processStore,caso.id,{por:ctx.perfil||'admin',catalogo:exigencias});
    return perguntar(ctx,{tipo:'proximo',dados:{processo_id:p.id},opcoes:[{v:'tarefa:analise',r:'Estudar o caso'},{v:'tarefa:peticao',r:'Preparar a inicial'}],texto:'O caso de '+Cadastro.quem(p)+' foi para Iniciais, com a conferência no seu nome. O que faço agora?'});
  }

  // ---- Tarefas dos agentes ----
  const instrucaoPadrao=(tipo,reg)=>({analise:reg?'Analise o documento "'+reg.nome+'": o que foi decidido ou pedido, riscos, prazo e próxima providência.':'Estude o caso e diga o caminho, os riscos e o que falta.',peticao:reg?'Prepare a resposta à peça "'+reg.nome+'".':'Prepare a petição inicial com os fatos e documentos do caso.',auditoria_peca:'Audite a peça da parte contrária "'+(reg?.nome||'')+'".',auditoria_protocolo:'Audite a nossa peça "'+(reg?.nome||'')+'" antes do protocolo.',pericia:'Faça a perícia do documento "'+(reg?.nome||'')+'".',quesitos:'Prepare quesitos a partir do documento "'+(reg?.nome||'')+'".'}[tipo]||TIPO_TAREFA[tipo]);
  async function criarTarefa(ctx,caso,tipo,instrucao){
    if(!['admin','advogado'].includes(ctx.perfil||'admin'))return dizer(ctx,'Seu perfil não cria tarefa jurídica. Peça ao advogado.');
    const entrada={tipo,processo_id:caso.id,instrucao,request_id:crypto.randomUUID()};
    try{await conferirPorta(entrada)}
    catch(e){
      if(Pipeline.stageOf(caso)==='cadastro')return dizer(ctx,'Ainda não dá para fazer '+a(tipo)+'. '+Cadastro.texto(caso,exigencias)+'\n\nQuando estiver completo, escreva "cadastro de '+Cadastro.quem(caso)+' conferido".');
      throw e;
    }
    if(tipo==='auditoria_protocolo'&&!(await Documentos.nomes(records,caso.id)).length)return dizer(ctx,'Mande a peça aqui (Word ou PDF com texto) que eu confiro. Ainda não li nenhum documento do caso '+nomeCaso(caso)+'.');
    if(!iaLigada()&&tipo!=='auditoria_protocolo'){
      await esperar({chave:'ordem:'+entrada.request_id,tipo:'ordem',entrada,perfil:ctx.perfil||'admin',ctx:semBuffer(ctx),caso:nomeCaso(caso)});
      return dizer(ctx,'Anotei: '+a(tipo)+' do caso '+nomeCaso(caso)+'. Ainda não comecei, porque '+motivoIA()+'. Faço assim que voltar e mando aqui.\n\nPara desistir, escreva "cancela a fila".');
    }
    const t=await engine.submit(entrada,ctx.perfil||'admin');
    await dizer(ctx,'Comecei '+a(tipo)+' do caso '+nomeCaso(caso)+', com o agente '+(t.agente||'do setor')+'. Mando aqui para você revisar.');
    rodar(ctx,t);
    return true;
  }
  const semBuffer=({canal,chatId,threadId,numero,perfil})=>({canal,chatId,threadId:threadId||null,numero:numero||null,perfil});
  let rodando=Promise.resolve();
  function rodar(ctx,t){const r=Promise.resolve().then(()=>rodarTarefa(t,ctx.perfil||'admin',(_n,res)=>entregar(ctx,res))).catch(e=>log('[Mesa] tarefa '+t.id+': '+(e?.message||e)));rodando=Promise.all([rodando,r]);return r}
  // O que o agente devolveu chega na conversa com o arquivo e a decisão a um toque.
  async function entregar(ctx,t){
    if(!t?.status)return false;
    const caso=t.processo_nome||(t.processo_id!=null?nomeCaso(await casoPorId(t.processo_id)):''),de=caso?' do caso '+caso:'',nome=maius(a(t.tipo));
    if(t.status==='aguardando_revisao'){
      const w=documento&&t.resultado?await documento(t):null,arq=w?await enviarArquivo(ctx,w.buffer,/^LEX_/.test(w.nome)?arquivoDe(t,caso):w.nome):docx&&t.resultado?await enviarArquivo(ctx,await docx(caso||t.tipo,t.resultado,'Minuta para revisão'),arquivoDe(t,caso)):false;
      const cit=t.controle_citacoes?.total||t.controle_citacoes?.citacoes?.length||0,l=[nome+de+' está '+(FEMININO.has(t.tipo)?'pronta':t.tipo==='quesitos'?'prontos':'pronto')+' para sua revisão.',''];
      if(t.fontes?.length)l.push('- Usou: '+t.fontes.length+(t.fontes.length===1?' fonte':' fontes')+' do caso.');
      if(cit)l.push('- Citações: '+cit+', nenhuma conferida no tribunal. Confira antes de usar.');
      if(t.dados_atualizados_apos_inicio)l.push('- Atenção: o caso mudou enquanto eu escrevia.');
      if(docx&&!arq)l.push('- Arquivo: o envio falhou; a minuta está em Trabalho, no LEX.');
      l.push('','Nada foi protocolado.');
      await perguntar(ctx,{tipo:'minuta',dados:{tarefa:t.id},opcoes:[{v:'sim',r:'Aprovar'},{v:'corrigir',r:'Corrigir'},{v:'depois',r:'Ver depois'}],texto:l.join('\n')});
      return true;
    }
    if(t.status==='aguardando_configuracao'){
      await esperar({chave:'tarefa:'+t.id,tipo:'tarefa',id:t.id,perfil:t.ator||'admin',ctx:semBuffer(ctx),caso});
      if(t.resultado)return!!await dizer(ctx,curto(t.resultado,3000)+'\n\nA análise jurídica ficou para quando a IA voltar.');
      return!!await dizer(ctx,nome+de+' ficou na fila, porque '+motivoIA()+'. Faço quando voltar.');
    }
    // Pedido com documentos: quem guarda a fila é o motor (recoverStale), e a pessoa já foi avisada ao mandar.
    if(t.pedido_id&&t.status==='aguardando_ia'){if(iaLigada())return false;return ctx.jaAvisado?true:!!await dizer(ctx,nome+de+' está na fila, porque '+motivoIA()+'. Começo sozinho quando ela voltar.')}
    if(t.status==='aguardando_ia'||t.status==='falhou'&&(isCreditError({message:t.pendencia})||!iaLigada())){aoErroIA({message:t.pendencia});await esperar({chave:'tarefa:'+t.id,tipo:'tarefa',id:t.id,perfil:t.ator||'admin',ctx:semBuffer(ctx),caso});return!!await dizer(ctx,'Parei '+a(t.tipo)+de+', porque '+motivoIA()+'. A ordem está guardada e eu retomo quando voltar.')}
    if(t.status==='falhou')return!!await dizer(ctx,nome+de+' falhou: '+String(t.pendencia||'sem detalhe')+' Para tentar de novo, mande a ordem outra vez.');
    if(/^aguardando_/.test(t.status))return!!await dizer(ctx,'Parei '+a(t.tipo)+de+'. '+String(t.pendencia||'Falta um dado seu.'));
    return false;
  }
  const arquivoDe=(t,caso)=>[(TIPO_TAREFA[t.tipo]||t.tipo),String(caso||'').split(/\s+x\s+/i)[0]].filter(Boolean).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9 ]+/g,'').trim().replace(/\s+/g,'_').slice(0,60)+'.docx';
  async function acharMinuta(ctx,{id=null,fala=''}={}){
    const l=(await engine.list()).filter(t=>t?.status==='aguardando_revisao'&&(!id||String(t.id).startsWith(id)));
    if(!l.length)return{erro:'Não há minuta esperando revisão'+(id?' com esse código':'')+'.'};
    const r=T.casosPelaFala(fala,await casos()),doCaso=r.casos.length?l.filter(t=>r.casos.some(c=>String(c.id)===String(t.processo_id))):l;
    if(r.casos.length&&!doCaso.length)return{erro:'Não há minuta desse caso esperando revisão.'};
    if(doCaso.length>1)return{varias:doCaso};
    return{tarefa:doCaso[0]};
  }
  async function aprovar(ctx,id){
    if(!['admin','advogado'].includes(ctx.perfil||'admin'))return dizer(ctx,'Só o advogado aprova minuta.');
    const t=await engine.get(id);if(!t)throw new Error('Não achei essa minuta.');
    if(t.status==='concluida')return dizer(ctx,'Essa minuta já estava aprovada.');
    if(t.status!=='aguardando_revisao')throw new Error('Essa minuta não está esperando revisão.');
    const ok=await engine.review(t.id,t.sha256,ctx.perfil||'admin'),p=await Pipeline.syncTaskReview(processStore,ok,ctx.perfil||'admin'),setor=p?Pipeline.stageOf(p):null;
    if(p)await Passagens.gravar(processStore,p.id,{de:'revisao',para:setor,motivo:maius(TIPO_TAREFA[t.tipo]||t.tipo)+' aprovad'+(FEMININO.has(t.tipo)?'a':'o')+' pelo advogado.',tarefa_id:t.id,por:ctx.perfil||'admin',em:now().toISOString()});
    return dizer(ctx,'Aprovado. '+(setor?'O caso foi para '+T.NOME_SETOR[setor]+'. ':'')+'O protocolo continua com você.');
  }
  async function devolver(ctx,id,motivo){
    const t=await engine.returnForCorrection(id,motivo,ctx.perfil||'admin'),destino=SETOR_TAREFA[t.tipo]==='pericia'?'pericia':'pecas';
    if(t.processo_id!=null){
      if(!['analise','decisao_adversa','auditoria_protocolo','auditoria_peca'].includes(t.tipo))await Pipeline.moveProcess(processStore,t.processo_id,destino,{actor:ctx.perfil||'admin',agent:'LEX Revisão',taskId:t.id,reason:'Correção pedida pelo advogado'}).catch(e=>log('[Mesa] devolução: '+e.message));
      await Passagens.gravar(processStore,t.processo_id,{de:'revisao',para:SETOR_TAREFA[t.tipo]||destino,agente:t.agente,motivo:'Correção pedida: '+motivo,tarefa_id:t.id,por:ctx.perfil||'admin'});
    }
    if(!iaLigada()){await esperar({chave:'tarefa:'+t.id,tipo:'tarefa',id:t.id,perfil:ctx.perfil||'admin',ctx:semBuffer(ctx),caso:t.processo_nome||''});return dizer(ctx,'Anotei a correção. Refaço quando a IA voltar, porque '+motivoIA()+'.')}
    await dizer(ctx,'Devolvi para corrigir, com o que você escreveu. Mando a versão nova aqui.');rodar(ctx,t);return true;
  }

  // ---- Ordens ----
  async function cumprir(ctx,o,caso=null,{casoAtualId=null,reg=null}={}){
    const semCaso={fila:mostrarFila,cancelar_fila:cancelarFila,cadastrar:()=>abrirFicha(ctx,o).catch(e=>dizer(ctx,e.message)),casos_do_setor:()=>casosDoSetor(ctx,o.setor),advogado_dado:()=>gravarAdvogado(ctx,o),aprovar:()=>comMinuta(ctx,o,t=>o.vaga?entregar(ctx,t):aprovar(ctx,t.id)),
      corrigir:()=>comMinuta(ctx,o,t=>o.motivo?devolver(ctx,t.id,o.motivo):perguntar(ctx,{tipo:'minuta_motivo',livre:true,dados:{tarefa:t.id},texto:'O que eu corrijo? Escreva tudo em uma mensagem.'})),minuta:()=>comMinuta(ctx,o,t=>entregar(ctx,t))};
    if(semCaso[o.acao]){await semCaso[o.acao](ctx,o);return true}
    if(!caso){
      const ps=await casos(),r=T.casosPelaFala(o.fala||'',ps);
      // Documento e dado de cliente: se o nome dito tem palavra que a ficha não tem, é outra pessoa até prova em contrário.
      const novo=['documento_cliente','cadastro_dados'].includes(o.acao)?nomeProprio(o.fala):null;
      const outro=novo&&r.casos.length&&!r.casos.some(p=>{const c=' '+T.palavras([p.nome,p.cliente,p.nome_completo,p.razao_social,p.partes].filter(Boolean).join(' '))+' ';return T.palavras(novo).split(' ').every(w=>w.length<3||c.includes(' '+w+' '))});
      if(r.casos.length===1&&r.seguro&&!outro)caso=r.casos[0];
      else{
        const atual=!r.termos.length&&casoAtualId!=null?ps.find(p=>String(p.id)===String(casoAtualId)):null,lista=atual?[atual]:r.casos;
        if(!lista.length){
          if(!o.direta&&!r.termos.length)return false;
          const quase=r.termos.length?Busca.procurar({termos:r.termos},ps).parecidos.slice(0,6):[];
          if(quase.length){await perguntar(ctx,{tipo:'ordem_caso',dados:{ordem:o},opcoes:[...quase.map(opcaoCaso),...(novo&&o.acao==='documento_cliente'?[{v:'novo',r:'É cliente novo'}]:[]),{v:'nao',r:'Nenhum destes'}],texto:'Não achei "'+r.termos.join(' ')+'" com essa grafia. Você quis dizer '+(quase.length>1?'um destes?':'este?')});return true}
          if(novo&&o.acao==='documento_cliente'){await perguntar(ctx,{tipo:'doc_sem_ficha',dados:{nome:novo,tipos:o.tipos},opcoes:[{v:'sim',r:'Abrir ficha e fazer'},{v:'nao',r:'Não'}],texto:'Não achei '+novo+' na carteira. Abro a ficha e faço '+o.tipos.map(t=>'a '+DocsCliente.TIPOS[t].nome).join(' e ')+'?'});return true}
          await dizer(ctx,r.termos.length?'Não achei esse caso na carteira ("'+r.termos.join(' ')+'"). Confira o nome ou mande o número do processo.':'De qual caso? Escreva a ordem com o nome do cliente ou o número do processo.');return true;
        }
        await perguntar(ctx,{tipo:'ordem_caso',dados:{ordem:o},opcoes:[...lista.slice(0,7).map(p=>({v:'p:'+p.id,r:curto(nomeCaso(p))})),...(outro&&o.acao==='documento_cliente'?[{v:'novo',r:'É cliente novo'}]:[]),{v:'nao',r:'Nenhum destes'}],texto:lista.length>1?'Qual caso? Achei '+lista.length+' que combinam.'+(lista.length>7?' Mostro os sete primeiros; o número do processo resolve.':''):outro?'Não achei '+novo+' na carteira. É '+Cadastro.quem(lista[0])+' ou é cliente novo?':'É no caso '+comNumero(lista[0])+'?'});return true;
      }
    }
    const f=ORDENS[o.acao];if(!f)return false;
    try{await f(ctx,o,caso,reg)}catch(e){await dizer(ctx,'Não concluí: '+String(e?.message||e).slice(0,300))}
    return true;
  }
  async function comMinuta(ctx,o,fn){
    const r=await acharMinuta(ctx,o);
    if(r.erro)return dizer(ctx,r.erro);
    if(r.varias)return dizer(ctx,'Qual minuta? Há '+r.varias.length+' esperando você.\n\n'+r.varias.slice(0,8).map(t=>'- '+(TIPO_TAREFA[t.tipo]||t.tipo)+', '+(t.processo_nome||'sem caso')+': "minuta '+String(t.id).slice(0,8)+'"').join('\n'));
    return fn(r.tarefa);
  }
  const ORDENS={
    async tarefa(ctx,o,caso,reg){return criarTarefa(ctx,caso,o.tipo,o.instrucao||instrucaoPadrao(o.tipo,reg))},
    async prazo(ctx,o,caso,reg){
      if(o.final)return perguntar(ctx,{tipo:'prazo_gravar',dados:{processo_id:caso.id,motivo:'data informada pelo advogado'},opcoes:[{v:'g:'+o.final,r:'Gravar '+Prazo.br(o.final)},{v:'nao',r:'Não gravar'}],texto:'Gravo o prazo '+Prazo.br(o.final)+' no caso '+comNumero(caso)+'?'+(caso.prazo?'\n\nHoje está anotado '+caso.prazo+'. Os dois ficam na lista.':'')});
      const nao=Prazo.motivoParaNaoContar(caso,{modo:o.corridos?'corridos':null,tipo:reg?.tipo});if(nao)return dizer(ctx,nao+' Me diga a data final que eu anoto.');
      const dados={processo_id:caso.id,dias:o.dias,motivo:reg?T.rotulo(reg.tipo)+' ('+reg.nome+')':'pedido do advogado'};
      if(!o.data)return perguntarData(ctx,caso.id,o.dias,dados.motivo);
      return o.marco?mostrarPrazo(ctx,{...dados,data:o.data,marco:o.marco}):perguntarMarco(ctx,{...dados,data:o.data});
    },
    async cadastro_ver(ctx,o,caso){
      if(Pipeline.stageOf(caso)!=='cadastro')return dizer(ctx,'O caso '+nomeCaso(caso)+' já passou do Cadastro e está em '+T.NOME_SETOR[Pipeline.stageOf(caso)]+'.'+(caso.docsFaltantes?' Está anotado que falta: '+caso.docsFaltantes+'.':''));
      const s=Cadastro.situacao(caso,exigencias);if(s.completo)return conferirCadastro(ctx,caso);return comOpcoes(ctx,caso,Cadastro.texto(caso,exigencias));
    },
    async documento_cliente(ctx,o,caso){
      if(!caso.nome_completo&&!caso.razao_social&&!caso.cliente){
        // A ficha não diz quem é o nosso cliente: vale o nome que o escritório escreveu no pedido, se ele está no caso.
        const dito=nomeProprio(o.fala);
        if(dito&&(' '+T.palavras([caso.nome,caso.partes].join(' '))+' ').includes(' '+T.palavras(dito)+' '))caso=await gravarDados(ctx,caso.id,{nome_completo:dito,cliente:dito});
        else if(DocsCliente.montar(o.tipos[0],caso).sem_nome)return dizer(ctx,'A ficha '+nomeCaso(caso)+' não diz quem é o nosso cliente. Peça com o nome completo dele, por exemplo "faz a procuração de Nome Sobrenome".');
      }
      return fazerDocumentos(ctx,caso,o.tipos);
    },
    async cadastro_caso(ctx,o,caso){
      if(Pipeline.stageOf(caso)!=='cadastro')return dizer(ctx,'O caso '+nomeCaso(caso)+' já saiu do Cadastro. Para anotar nele, escreva "andamento '+Cadastro.quem(caso)+': ...".');
      const p=(await processStore.mutate(ps=>{const i=ps.findIndex(x=>String(x.id)===String(caso.id));ps[i]=Cadastro.definirCaso(ps[i],o.texto,exigencias);return ps[i]},ctx.perfil||'admin')).value;
      return comOpcoes(ctx,p,'Anotei do que é o caso'+(p.area?', área '+AREA_NOME(p.area):'')+'. '+Cadastro.texto(p,exigencias));
    },
    async cadastro_dados(ctx,o,caso){
      const ks=Object.keys(o.dados||{});if(!ks.length)return dizer(ctx,'Não entendi "'+(o.nao||[]).join(', ')+'". Não gravei nada.');
      const p=await gravarDados(ctx,caso.id,o.dados),l='Gravei em '+nomeCaso(p)+': '+ks.map(k=>Q.NOME_CAMPO[k]+' '+o.dados[k]+(caso[k]&&caso[k]!==o.dados[k]?' (antes '+caso[k]+')':'')).join(', ')+'.'+(o.nao?.length?' Não entendi "'+o.nao.join('", "')+'".':'');
      const refazer=semAssinar(p);
      if(refazer.length)return perguntar(ctx,{tipo:'proximo',dados:{processo_id:p.id},opcoes:[{v:'fazer:'+refazer.join(','),r:'Refazer com o dado novo'}],texto:l});
      return dizer(ctx,l);
    },
    async cadastro_conferir(ctx,o,caso){return conferirCadastro(ctx,caso)},
    async cadastro_dispensar(ctx,o,caso){
      if(Pipeline.stageOf(caso)!=='cadastro')return dizer(ctx,'O caso '+nomeCaso(caso)+' já saiu do Cadastro.');
      const r=Cadastro.dispensar(caso,o.item,{por:ctx.perfil||'admin',catalogo:exigencias,now:now()});if(!r)return dizer(ctx,'Não achei "'+o.item+'" na lista deste cadastro. '+Cadastro.texto(caso,exigencias));
      const p=(await processStore.mutate(ps=>{const i=ps.findIndex(x=>String(x.id)===String(caso.id));ps[i]=Cadastro.dispensar(ps[i],r.item.chave,{por:ctx.perfil||'admin',catalogo:exigencias,now:now()}).processo;return ps[i]},ctx.perfil||'admin')).value;
      await dizer(ctx,'Marquei que '+r.item.nome+' não se aplica. '+Cadastro.texto(p,exigencias));
    },
    async cadastro_dado(ctx,o,caso){
      const campo={cpf:'cpf',telefone:'telefone',celular:'telefone',whatsapp:'telefone',email:'email',endereco:'endereco'}[o.campo];
      if(campo==='cpf'&&!require('./party-profile').cpfValid(o.valor))return dizer(ctx,'Esse CPF não confere (dígito verificador). Não gravei.');
      await processStore.mutate(ps=>{const i=ps.findIndex(x=>String(x.id)===String(caso.id));ps[i]={...ps[i],[campo]:o.valor.slice(0,200),...(campo==='cpf'?{documento:o.valor,tipo_pessoa:'PF'}:{}),atualizado_em:now().toISOString()};return ps[i]},ctx.perfil||'admin');
      return dizer(ctx,'Gravei '+(campo==='cpf'?'o CPF':campo==='email'?'o e-mail':campo==='endereco'?'o endereço':'o telefone')+' em '+nomeCaso(caso)+': '+o.valor+(caso[campo]?'. Antes estava '+caso[campo]:'')+'.');
    },
    async andamento(ctx,o,caso){
      await processStore.mutate(ps=>{const i=ps.findIndex(x=>String(x.id)===String(caso.id));ps[i]={...ps[i],andamentos:[{data:new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo'}).format(now()),txt:o.texto.slice(0,4000),origem:'telegram'},...(Array.isArray(ps[i].andamentos)?ps[i].andamentos:[])]};return ps[i]},ctx.perfil||'admin');
      return dizer(ctx,'Anotei no caso '+nomeCaso(caso)+': "'+curto(o.texto,200)+'".');
    },
    async status(ctx,o,caso){
      if(!/ARQUIV|CONCLU|GANHO|PERDIDO/.test(o.valor))return mudarStatus(ctx,caso.id,o.valor);
      return perguntar(ctx,{tipo:'status',dados:{processo_id:caso.id,valor:o.valor},opcoes:[{v:'sim',r:'Encerrar o caso'},{v:'nao',r:'Não encerrar'}],texto:'Encerro o caso '+comNumero(caso)+' como '+o.valor.toLowerCase()+'?'+(caso.prazo||caso.prazoReal?'\n\nEle tem prazo anotado: '+(caso.prazo||caso.prazoReal)+'.':'')+'\n\nEncerrado, ele sai da vigia de prazos.'});
    },
    async documentos_do_caso(ctx,o,caso){
      const l=(Array.isArray(caso.entrada_processual)?caso.entrada_processual:[]);
      if(!l.length)return dizer(ctx,'O caso '+nomeCaso(caso)+' ainda não tem documento recebido no LEX.');
      return dizer(ctx,'O caso '+nomeCaso(caso)+' tem '+l.length+(l.length===1?' documento':' documentos')+'.\n\n'+l.slice(0,15).map(d=>'- '+dataBr(d.recebido_em)+': '+(d.tipo?T.rotulo(d.tipo)+' ('+d.nome+')':d.nome)).join('\n')+'\n\nPara receber um, escreva por exemplo "manda '+(l[0].tipo?'a '+T.rotulo(l[0].tipo):'o documento')+' do caso".');
    },
    async enviar_documento(ctx,o,caso){
      const l=(Array.isArray(caso.entrada_processual)?caso.entrada_processual:[]).filter(d=>d.tipo===o.tipo),d=l.find(x=>x.file_id);
      if(!l.length&&DocsCliente.TIPOS[o.tipo])return perguntar(ctx,{tipo:'proximo',dados:{processo_id:caso.id},opcoes:[{v:'fazer:'+o.tipo,r:'Fazer agora'}],texto:'Não chegou '+T.rotulo(o.tipo)+' assinada no caso '+nomeCaso(caso)+'. Faço para o cliente assinar?'});
      if(!l.length)return dizer(ctx,'Não tenho '+T.rotulo(o.tipo)+' no caso '+nomeCaso(caso)+'.');
      if(!d)return dizer(ctx,'O arquivo '+l[0].nome+' entrou pelo aplicativo. Tenho o texto, mas não o arquivo original para mandar.');
      const ok=await enviarArquivo(ctx,await baixar(d.file_id),d.nome);return ok?true:dizer(ctx,'O Telegram não confirmou o envio de '+d.nome+'. Tente de novo.');
    },
    async ver_caso(ctx,o,caso){return contarCaso(ctx,caso)}
  };
  const AREA_NOME=x=>({previdenciario:'previdenciária',trabalhista:'trabalhista',bancario_cdc:'bancária',tributario:'tributária',familia:'família',penal:'penal',comercial:'empresarial',administrativo:'administrativa',civil:'cível'}[x]||x);
  // Texto do cadastro com o que dá para fazer agora a um toque.
  function comOpcoes(ctx,caso,texto){const op=fazer(caso);return op.length?perguntar(ctx,{tipo:'proximo',dados:{processo_id:caso.id},opcoes:op,texto}):dizer(ctx,texto)}
  // Quem assina a procuração. Só o administrador muda, e a resposta mostra o que ficou.
  async function gravarAdvogado(ctx,o){
    if((ctx.perfil||'admin')!=='admin')return dizer(ctx,'Só o administrador muda o advogado do escritório.');
    if(typeof deps.salvarEscritorio!=='function')return dizer(ctx,'Mude no LEX, em Configurar, "Dados do escritório".');
    const patch={};
    if(o.endereco)patch.endereco=o.endereco.slice(0,300);
    else{
      const oab=o.texto.match(/\bOAB\s*[\/-]?\s*([A-Z]{2})?\s*(?:n[º°o.]*\s*)?([\d.]{3,9})(?:\s*[\/-]\s*([A-Z]{2}))?/i),uf=oab&&(oab[1]||oab[3]);
      if(oab&&uf)patch.registro='OAB/'+uf.toUpperCase()+' '+oab[2].replace(/\.$/,'');
      const nome=o.texto.split(/[,;]|\bOAB\b/i)[0].trim();if(nome.split(/\s+/).length>=2&&!/\d/.test(nome))patch.responsavel=nome.slice(0,160);
      const resto=(oab?o.texto.slice(oab.index+oab[0].length):o.texto.split(',').slice(1).join(',')).replace(/^[\s,;.-]*(?:endere[çc]o\s*:?)?\s*/i,'').trim();if(resto.length>=12&&/\d/.test(resto))patch.endereco=resto.slice(0,300);
    }
    if(!Object.keys(patch).length)return dizer(ctx,'Não entendi. Escreva assim: "advogado: nome completo, OAB/UF número, endereço do escritório".');
    const e=await deps.salvarEscritorio(patch),d=DocsCliente.advogado(e||patch);
    await dizer(ctx,'Gravei. A procuração sai em nome de '+(d.nome||'(sem nome)')+', '+(d.oab||'(sem OAB)')+', com endereço em '+(d.endereco||'(sem endereço)')+'.'+(d.falta.length?' Ainda falta: '+d.falta.join(', ')+'.':''));
    const aberta=(await perguntas.abertas(conversaDe(ctx))).filter(p=>p.tipo==='dados_cliente').at(-1),caso=aberta&&await casoPorId(aberta.dados.processo_id);
    if(caso){await perguntas.fechar(aberta.id);return fazerDocumentos(ctx,caso,aberta.dados.tipos)}
    const feito=foco.has(conversaDe(ctx))?await casoPorId(foco.get(conversaDe(ctx))):null,t=feito?semAssinar(feito):[];
    if(t.length)return perguntar(ctx,{tipo:'proximo',dados:{processo_id:feito.id},opcoes:[{v:'fazer:'+t.join(','),r:'Sim, refazer'},{v:'nao',r:'Não'}],texto:'Refaço os documentos de '+Cadastro.quem(feito)+' com esse dado?'});
    return true;
  }
  // Cliente recém-aberto, e a pessoa conta a história sem dizer "o caso de fulano é": pergunta se é isso e anota.
  async function contouOCaso(ctx,texto,casoAtualId){
    if(texto.trim().split(/\s+/).length<4||/\?\s*$/.test(texto)||!Cadastro.areaDe(texto))return false;
    const id=foco.get(conversaDe(ctx))??casoAtualId,p=id!=null?await casoPorId(id):null;
    if(!p||Pipeline.stageOf(p)!=='cadastro'||p.descricao)return false;
    await perguntar(ctx,{tipo:'caso_contado',dados:{processo_id:p.id,texto:texto.trim().slice(0,1500)},opcoes:[{v:'sim',r:'Sim, anotar'},{v:'nao',r:'Não'}],texto:'Isso é o caso de '+Cadastro.quem(p)+'? Se for, anoto e digo o que falta.'});return true;
  }
  // ---- Achar processo ----
  const opcaoCaso=p=>({v:'p:'+p.id,r:curto(Busca.limpo(nomeCaso(p)))});
  const linhaCaso=Busca.linhaCaso;
  async function buscar(ctx,q,{iaDirige=false}={}){
    const ps=await casos(),r=Busca.procurar(q,ps),dito='"'+q.escrito+'"';
    if(r.casos.length===1){focar(ctx,r.casos[0]);await contarCaso(ctx,r.casos[0]);return true}
    if(r.casos.length){
      const l=r.casos.slice(0,8);
      await perguntar(ctx,{tipo:'busca',dados:{},opcoes:l.map(opcaoCaso),texto:'Achei '+r.casos.length+' processos com '+dito+'. Qual você quer ver?\n\n'+l.map(linhaCaso).join('\n')+(r.casos.length>8?'\n\nMostro os oito primeiros. Escreva o nome mais completo ou o número.':'')});return true;
    }
    // Só responde "não achei" ou "você quis dizer" quando parece mesmo nome; senão a conversa segue.
    if(!Busca.pareceNome(q))return false;
    if(r.parecidos.length&&!(iaDirige&&!q.soNome)){
      const l=r.parecidos.slice(0,6);
      await perguntar(ctx,{tipo:'busca',dados:{},opcoes:[...l.map(opcaoCaso),{v:'nao',r:'Nenhum destes'}],texto:'Não achei '+dito+' com essa grafia. Você quis dizer '+(l.length>1?'um destes?':'este?')+'\n\n'+l.map(linhaCaso).join('\n')});return true;
    }
    if(q.numero){
      const cheio=q.numero.length===20&&T.numeros(q.numero).validos.length===1,numero=cheio?q.numero.replace(/(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})/,'$1-$2.$3.$4.$5.$6'):q.escrito;
      if(cheio&&typeof executar==='function'){await perguntar(ctx,{tipo:'busca_criar',dados:{numero},opcoes:[{v:'sim',r:'Criar a ficha'},{v:'nao',r:'Agora não'}],texto:'O processo '+numero+' não está na carteira. Crio a ficha dele?'});return true}
      await dizer(ctx,cheio?'O processo '+numero+' não está na carteira.':q.numero.length===20?'O número '+q.escrito+' tem dígito errado. Confira e mande de novo.':'Não achei processo com '+dito+' na carteira. Se quiser criar a ficha, mande o número inteiro, com 20 dígitos.');return true;
    }
    if(iaDirige)return false;
    await dizer(ctx,'Não achei '+dito+' entre os '+ps.length+' processos da carteira, nem com grafia parecida.\n\nMe mande o número do processo que eu crio a ficha.');return true;
  }
  async function contarCaso(ctx,caso){
    const r=await Busca.contar(caso,{resumoProcesso:deps.resumoProcesso,explicar:deps.explicarPublicacao,periodoLido:deps.periodoDoDiario,exigencias});
    if(r.resumo?.texto)return perguntar(ctx,{tipo:'busca_resumo',dados:{cnj:r.cnj||r.resumo.cnj,processo_id:caso.id},opcoes:[...(r.ultima?.inteiro&&!r.ultima.sigilosa?[{v:'texto',r:'Ler a publicação inteira'}]:[]),{v:'resumo',r:'Resumo do processo'}],texto:r.texto});
    return Pipeline.stageOf(caso)==='cadastro'?comOpcoes(ctx,caso,r.texto):dizer(ctx,r.texto);
  }
  async function mudarStatus(ctx,id,valor){
    const p=(await processStore.mutate(ps=>{const i=ps.findIndex(x=>String(x.id)===String(id));if(i<0)throw new Error('O caso não está mais na carteira.');
      let x={...ps[i],status:valor,atualizado_em:now().toISOString()};
      if(/ARQUIV|CONCLU|GANHO|PERDIDO/.test(valor)&&Pipeline.stageOf(ps[i])!=='concluidos')x={...Pipeline.handoff(ps[i],'concluidos',{actor:ctx.perfil||'admin',agent:'LEX',reason:'Encerrado pelo advogado na conversa'}),status:valor};
      ps[i]=x;return x},ctx.perfil||'admin')).value;
    return dizer(ctx,'O caso '+nomeCaso(p)+' agora está '+valor.toLowerCase().replace('_',' ')+'.');
  }
  async function casosDoSetor(ctx,setor){
    const l=(await casos()).filter(p=>Pipeline.stageOf(p)===setor);
    if(!l.length)return dizer(ctx,'Nenhum caso em '+T.NOME_SETOR[setor]+' agora.');
    return dizer(ctx,(l.length===1?'Há 1 caso em ':'Há '+l.length+' casos em ')+T.NOME_SETOR[setor]+'.\n\n'+l.slice(0,20).map(p=>'- '+nomeCaso(p)+(p.docsFaltantes&&setor==='cadastro'?': falta '+curto(p.docsFaltantes,90):p.prazo||p.prazoReal?': prazo '+(p.prazoReal?Prazo.br(Prazo.civil(p.prazoReal)||''):p.prazo):'')).join('\n')+(l.length>20?'\n\nMais '+(l.length-20)+' no aplicativo.':''));
  }
  async function mostrarFila(ctx){
    const regs=(await records.list(REG)).filter(r=>r?.conversa===conversaDe(ctx)),abertos=regs.filter(r=>['pergunta','guardado','aguardando_ia','recebido','falhou'].includes(r.status)),hoje=regs.filter(r=>r.status==='encaminhado'&&dataBr(r.recebido_em)===dataBr(now().toISOString()));
    const ordens=(await espera()).filter(x=>x.tipo!=='doc'&&x.tipo!=='audio');
    // Pedido com documentos esperando a IA também está na fila.
    if(deps.pedidos)for(const p of (await deps.pedidos.listar().catch(()=>({pedidos:[]}))).pedidos)if(p.status==='aguardando_ia')ordens.push({pedido:p.titulo});
    const l=[!abertos.length&&!ordens.length?'Não há nada parado na fila.':[abertos.length?abertos.length+(abertos.length===1?' documento espera':' documentos esperam'):null,ordens.length?ordens.length+(ordens.length===1?' ordem espera':' ordens esperam')+' a IA':null].filter(Boolean).join(' e ')+'.',''];
    const falta={pergunta:'falta dizer o caso ou o tipo',guardado:'guardado sem caso',aguardando_ia:'espera a leitura da IA',recebido:'lendo agora',falhou:'não consegui abrir'};
    for(const r of abertos.slice(0,10))l.push('- '+r.nome+': '+falta[r.status]+(r.processo_nome?', no caso '+curto(r.processo_nome):'')+'.');
    for(const o of ordens.slice(0,8))l.push(o.pedido?'- '+o.pedido+': espera a IA.':'- '+(o.entrada?maius(TIPO_TAREFA[o.entrada.tipo]||o.entrada.tipo):'Minuta')+(o.caso?' do caso '+curto(o.caso):'')+': espera a IA.');
    if(hoje.length)l.push('','Hoje já foram para o setor: '+hoje.slice(0,12).map(r=>r.nome+' ('+(T.NOME_SETOR[r.setor]||r.setor)+')').join(', ')+'.');
    await dizer(ctx,l.join('\n').trim());
    // O que ficou para depois volta como pergunta, um de cada vez.
    const parado=abertos.find(r=>r.status==='guardado');
    if(parado){const m=T.casar({texto:parado.texto||'',tipo:parado.tipo},await casos());await pedirCaso(ctx,parado,m.processo?{...m,candidatos:[m.processo]}:m)}
  }
  async function cancelarFila(ctx){const antes=(await espera()).filter(x=>x.tipo==='ordem').length;await mudarEspera(l=>l.filter(x=>x.tipo!=='ordem'));return dizer(ctx,antes?'Cancelei '+antes+(antes===1?' ordem':' ordens')+' que esperava'+(antes===1?'':'m')+' a IA. Os documentos continuam guardados.':'Não havia ordem esperando a IA.')}

  // ---- Retomada (crédito voltou ou servidor reiniciou) ----
  let retomando=null;
  async function retomar({partida=false}={}){
    if(retomando)return retomando;
    retomando=(async()=>{
      let feitos=0;
      if(partida){
        // Arquivo registrado e não lido (o servidor caiu no meio): lê agora.
        for(const r of (await records.list(REG)).filter(x=>x?.status==='recebido'&&now()-Date.parse(x.recebido_em)>60000&&(x.file_id||x.texto))){agendar(comPerfil(r),r.id,null);feitos++}
        await correndo;feitos+=await pasta.retomar();
      }
      if(!iaLigada())return{feitos};
      for(const x of (await espera()).filter(naHora)){
        if(!iaLigada())break;
        if(x.tipo==='doc'){
          const r=await ler(x.id);await semEspera(x.chave);if(!r)continue;
          if((r.tentativas||0)>=5){await mudar(r.id,{status:'falhou',erro:'a IA não conseguiu ler'});await dizer(comPerfil(r),'Tentei ler '+r.nome+' cinco vezes e a IA não conseguiu. Mande de novo, de preferência o PDF original.');continue}
          // Já tinha sido guardado pela legenda: relê com a IA no mesmo caso, sem perguntar de novo.
          await fecharDo(r.id);await mudar(r.id,{status:'recebido'});agendar(comPerfil(r),r.id,null);await correndo;feitos++;
        }else if(x.tipo==='audio'){
          const r=await ler(x.id);await semEspera(x.chave);if(!r)continue;if((r.tentativas||0)>=5){await mudar(r.id,{status:'falhou',erro:'sem transcrição'});await dizer(comPerfil(r),'Não consegui ouvir o áudio de '+dataBr(r.recebido_em)+' depois de cinco tentativas. Escreva a ordem, por favor.');continue}agendar(comPerfil(r),r.id,null);await correndo;feitos++;
        }else if(x.tipo==='ordem'){
          await semEspera(x.chave);
          const ctx={...x.ctx,perfil:x.perfil},caso=await casoPorId(x.entrada.processo_id);
          if(!caso){await dizer(ctx,'Não fiz '+a(x.entrada.tipo)+': o caso '+x.caso+' não está mais na carteira.');continue}
          await criarTarefa(ctx,caso,x.entrada.tipo,x.entrada.instrucao).catch(e=>dizer(ctx,'Não concluí '+a(x.entrada.tipo)+': '+e.message));feitos++;
        }else if(x.tipo==='tarefa'){
          await semEspera(x.chave);const ctx={...x.ctx,perfil:x.perfil};let t=await engine.get(x.id);if(!t)continue;
          if(t.status!=='na_fila'){try{t=await engine.retry(x.id)}catch{continue}}
          rodar(ctx,t);feitos++;
        }
      }
      return{feitos};
    })();
    try{return await retomando}finally{retomando=null}
  }
  const comPerfil=r=>({...r.ctx,perfil:r.perfil});
  async function fecharDo(regId){const r=await ler(regId);for(const p of await perguntas.abertas(r.conversa))if(p.dados?.regs?.length===1&&p.dados.regs[0]===regId)await perguntas.fechar(p.id)}
  async function resumoDaFila(){const regs=(await records.list(REG)).filter(r=>['pergunta','guardado','aguardando_ia','recebido'].includes(r?.status));return{aguardando:regs.length,itens_aguardando:regs.map(r=>({arquivo:r.nome,canal:r.ctx?.canal||null,situacao:r.status,recebido_em:r.recebido_em})),ordens_esperando_ia:(await espera()).filter(x=>x.tipo==='ordem'||x.tipo==='tarefa').length}}
  const temEspera=async()=>(await espera()).some(naHora);
  return{pasta,publicacoes,fazerDocumentos,receber,mensagem,botao,entregar,criarTarefa,retomar,temEspera,outroAssunto,outroAssuntoNoCanal,perguntaNaTela,voltarPergunta,perguntas,ocioso:async()=>{let x;do{x=correndo;await x;await rodando}while(x!==correndo)},cumprir,mostrarFila,resumoDaFila};
}
module.exports={createMesa,REG,ESPERA,TIPO_TAREFA};
