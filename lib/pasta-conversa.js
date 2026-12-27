'use strict';
// =====================================================================
// PASTA DE DOCUMENTOS PELA CONVERSA (Telegram e WhatsApp)
// ---------------------------------------------------------------------
// A pessoa diz para qual setor vão os arquivos, manda quantos quiser e avisa que terminou. O LEX junta tudo
// num pedido só (lib/pedidos.js, o mesmo da tela do aplicativo), pergunta "Enviou todos?", passa os
// documentos um por um e só então começa. Nada começa sem o "terminei" de quem mandou.
// Texto de documento e mensagem encaminhada são conteúdo, nunca ordem.
// =====================================================================
const T=require('./triagem-documentos');
const Varredura=require('./varredura');
const Pedidos=require('./pedidos');
const PREFIXO='lex_pasta:',ESPERA_MS=25000,ABERTA_MS=2*3600000,RECENTE_MS=40*60000;

// ---- Entender a fala (sem IA) ----
const DOCS='(?:arquivos?|documentos?|docs?|papeis|papelada|pdfs?|fotos?|contratos?|extratos?|parcelamentos?|anexos?|planilhas?|imagens?|material|materiais)';
const SETOR=[['pericia_bancaria',/pericia (?:bancaria|(?:do|de) (?:banco|contrato|contratos))|perito bancario/],['pericia',/pericias?\b|peritos?\b|setor pericial/],['tributaria',/tributari\w*|fiscal\b|setor de tributos/],['peca',/pecas?\b|redacao\b|peticao\b|peticoes\b/],['analise',/juridico\b|analise (?:juridica|do caso)\b|processos\b/],['revisao',/revisao\b/]];
const ALVO='(?:para?|pra|pro|ao|a)\\s+(?:(?:a|o|as|os)\\s+)?(?:(?:setor|equipe|agente|departamento|area)\\s+(?:de\\s+|da\\s+|do\\s+)?)?';
const VERBO_MANDAR='(?:mand|envi|anex|junt|encaminh|pass)(?:ar|ando|o)?\\b';
function setorNoTexto(t){for(const [tipo,rx] of SETOR){const m=t.match(new RegExp('^(?:'+rx.source+')'));if(m)return{tipo,fim:m[0].length}}return null}
// "esses arquivos são para a perícia", "vou mandar os contratos para o tributário", "abre uma pasta de perícia".
function setorDaFala(texto){
  const cru=String(texto||'').replace(/\s+/g,' ').trim(),t=T.norm(cru);if(!t||t.length>400||/\?$/.test(t))return null;
  const depois=(rx)=>{const m=t.match(rx);if(!m)return null;const i=m.index+m[0].length,s=setorNoTexto(t.slice(i));return s?{tipo:s.tipo,resto:cru.slice(i+s.fim)}:null};
  const dem='\\b(?:ess[ea]s?|est[ea]s?|isso|isto|tudo|todos|todas|os|as)\\b';
  const r=depois(new RegExp(dem+'[^.;]{0,50}?\\b(?:e|eh|sao|vao|vai|ficam?|seguem?)\\s+'+ALVO))
    ||depois(new RegExp('\\b(?:mand[ae]r?|envi[ae]r?|encaminh[ae]r?|pass[ae]r?|lev[ae]r?|jog[ae]r?|coloc[ae]r?|bot[ae]r?)\\s+(?:ess[ea]s?|est[ea]s?|isso|isto|tudo|todos)\\b[^.;]{0,40}?\\s'+ALVO))
    ||depois(new RegExp('\\b(?:vou|vamos|quero|preciso|posso|deixa eu|to|estou|irei)\\b[^.;]{0,20}?'+VERBO_MANDAR+'[^.;]{0,50}?\\s'+ALVO))
    ||depois(/\b(?:abr[aei]\w*|cri[ae]\w*|nov[ao]|inici\w*|comec\w*)\s+(?:uma?\s+|a\s+|o\s+)?(?:nov[ao]\s+)?(?:pasta|pedido)\s+(?:para?|pra|pro|de|da|do)\s+(?:a\s+|o\s+)?/);
  if(r)return{tipo:r.tipo,...dono(r.resto)};
  // Quer mandar documentos, mas não disse o setor: pergunta.
  if(new RegExp('^(?:lex[, ]+)?(?:vou|quero|preciso|posso|deixa eu|irei)\\s+(?:te\\s+)?'+VERBO_MANDAR+'\\s+(?:(?:uns|umas|os|as|alguns|varios|varias)\\s+)?'+DOCS+'(?:\\s+(?:aqui|agora|por aqui|para analise|para analisar|para voce(?: analisar)?))?$').test(t)||/^(?:abr[ae]|cri[ae]|nov[ao])\s+(?:uma?\s+)?(?:nov[ao]\s+)?(?:pasta|pedido)(?:\s+de documentos|\s+com documentos)?$/.test(t))return{tipo:null,resto:''};
  return null;
}
// Legenda do arquivo: "para a perícia", "perícia bancária", "tributário". Ordem de trabalho ("faz a perícia") segue o caminho dela.
function setorDaLegenda(texto){
  const cru=String(texto||'').replace(/\s+/g,' ').trim(),t=T.norm(cru);if(!t||t.split(' ').length>14||/\?$/.test(t))return null;
  const pela=setorDaFala(cru);if(pela?.tipo)return pela;
  const m=t.match(new RegExp('^(?:'+ALVO+')?'))[0].length,s=setorNoTexto(t.slice(m));
  if(s&&(m>0||/^[\s,.:;-]*(?:$|d[aeo]s?\s)/.test(t.slice(m+s.fim))))return{tipo:s.tipo,...dono(cru.slice(m+s.fim))};
  const f=t.match(new RegExp('\\s'+ALVO.replace('|a)','|ao)')+'(?=[a-z])'));if(f){const i=f.index+f[0].length,x=setorNoTexto(t.slice(i));if(x&&['pericia','pericia_bancaria','tributaria'].includes(x.tipo))return{tipo:x.tipo,...dono(cru.slice(i+x.fim))}}
  return null;
}
// O que sobra depois do setor: "do João da Silva" ou "analisar os juros".
function dono(resto){
  const r=String(resto||'').replace(/^[\s,.:;-]+/,'').trim(),n=r.match(/^(?:(?:é|e)\s+)?(?:d[aeo]|do cliente|da cliente|do caso(?: d[aeo])?|do processo(?: d[aeo])?)\s+(.{3,90})$/i);
  if(n)return{resto:n[1].trim(),quem:true};
  const o=r.replace(/^(?:para?|pra|e)\s+/i,'').replace(/^(?:ela|ele|eles|o lex)\s+/i,'').trim();return{resto:/^(?:analis\w+|ver|conferir|fazer|estudar|olhar)$/i.test(o)?'':o,quem:false};
}
const FIM=/^(?:(?:lex|ok|pronto|beleza|certo|sim|ja|bom)[, ]+)*(?:pronto|(?:terminei|acabei|finalizei|conclui|encerrei)(?: (?:de )?(?:enviar|mandar|anexar|juntar|passar)\w*)?(?: (?:tudo|todos|todas|os|as|o envio)(?: (?:os |as )?(?:arquivos?|documentos?|pdfs?|contratos?))?)?|(?:enviei|mandei|anexei|foram|estao|sao) (?:tudo|todos|todas|so (?:esses|estes|isso))(?: (?:os |as )?(?:arquivos|documentos))?|(?:e|eh|era|foi|sao) (?:so|tudo)(?: (?:isso|isto|esses|estes))?|so (?:isso|esses|estes)(?: mesmo)?|pode (?:comecar|iniciar|analisar|fazer|dar andamento)(?: (?:a |o )?(?:pericia|analise|trabalho|varredura))?|(?:comec[ae]|inici[ae]|analis[ae])(?: (?:a |o )?(?:pericia|analise|trabalho|varredura))?|tudo (?:enviado|certo|ai)|todos enviados)(?:[, ]+(?:pode (?:comecar|iniciar|analisar|fazer)(?: (?:a |o )?(?:pericia|analise|trabalho|varredura))?|obrigad[oa]|por favor|e so isso|faca (?:a|uma) varredura))*$/;
const terminei=t=>FIM.test(T.norm(t).replace(/[.!]+$/,'').replace(/[.!;]+ /g,', '));
const termineiClaro=t=>/\b(?:terminei|acabei|finalizei) (?:de )?(?:enviar|mandar|anexar|juntar)|\b(?:enviei|mandei|anexei) (?:tudo|todos)/.test(T.norm(t));
const desiste=t=>/^(?:cancela\w*|descarta\w*|apaga\w*|esquece)(?: (?:a |o |esse |essa |este |esta )?(?:pasta|pedido|envio))$/.test(T.norm(t).replace(/[.!]+$/,''));

const NOME={pericia_bancaria:'a perícia bancária',pericia:'a perícia',tributaria:'a análise tributária',peca:'a petição ou recurso',analise:'a análise jurídica',revisao:'a conferência da peça',outro:'a análise'};
const LUGAR={pericia:'pericia',pecas:'pecas',revisao:'revisao',processos:'processos'};
const plural=(n,um,varios)=>n+' '+(n===1?um:varios);

function createPasta({records,pedidos,perguntar,dizer,perguntas,conversaDe,casos,nomeProprio,nomeCaso,lerReg,mudarReg,listarRegs,semEspera,baixar,enviarArquivo,rodar,escritorio,iaLigada,motivoIA,now=()=>new Date(),log=()=>{},esperaMs=ESPERA_MS}){
  const P=()=>typeof pedidos==='function'?pedidos():pedidos;
  const chave=ctx=>PREFIXO+conversaDe(ctx),relogios=new Map();
  const ler=async ctx=>{const v=(await records.read(chave(ctx)))?.value;return v?.pedido_id?v:null};
  const mudar=(ctx,f)=>records.change(chave(ctx),f);
  const fecharPasta=ctx=>{parar(ctx);return mudar(ctx,old=>old?.pedido_id?{fechada_em:now().toISOString(),ultimo:old.pedido_id}:undefined)};
  const recente=p=>now()-Date.parse(p.ultimo_em)<ABERTA_MS;
  const aberta=async ctx=>{if(!P())return null;const p=await ler(ctx);return p&&recente(p)?p:null};
  const semBuffer=({canal,chatId,threadId,numero,perfil})=>({canal,chatId,threadId:threadId||null,numero:numero||null,perfil});
  function parar(ctx){const k=conversaDe(ctx),t=relogios.get(k);if(t)clearTimeout(t);relogios.delete(k)}
  // Chegam vários de uma vez: uma pergunta só, depois do último.
  function agendarPergunta(ctx){
    parar(ctx);const c=semBuffer(ctx),t=setTimeout(()=>{relogios.delete(conversaDe(ctx));enviouTodos(c).catch(e=>log('[Pasta] '+(e?.message||e)))},esperaMs);t.unref?.();relogios.set(conversaDe(ctx),t);
  }

  async function abrir(ctx,{tipo,resto='',quem=false,regs=[]}={}){
    if(!tipo)return perguntarSetor(ctx,regs);
    const antes=await ler(ctx),corpo={tipo,escolher:tipo==='pericia'?'pericia':null,origem:ctx.canal||'telegram'};
    let id,ja=null;
    // Já havia pasta aberta e sem mandar: a mesma, no setor que a pessoa disse agora.
    if(antes&&recente(antes)){id=antes.pedido_id;try{ja=await P().salvar(id,{tipo,escolher:corpo.escolher})}catch{id=null}}
    if(!id)id=(await P().criar(corpo,{perfil:ctx.perfil||'admin'})).pedido.id;
    await mudar(ctx,()=>({pedido_id:id,ctx:semBuffer(ctx),aberta_em:now().toISOString(),ultimo_em:now().toISOString(),avisada:true}));
    if(quem)await identificar(ctx,id,resto);else if(resto&&resto.split(/\s+/).length>=3)await P().salvar(id,{instrucao:maius(resto)});
    let n=0;for(const r of regs)if(await juntar(ctx,r,null))n++;
    if(n||ja?.pedido.docs.length)return enviouTodos(ctx);
    const v=await P().ver(id),l=v.levantamento.lista.filter(d=>d.essencial).map(d=>d.nome.toLowerCase());
    return dizer(ctx,'Pode mandar os arquivos. Vão todos para '+NOME[tipo]+(deQuem(v)?' '+deQuem(v):'')+'.\n\nServe PDF, Word, planilha e foto, quantos quiser.'+(l.length?' Preciso pelo menos de: '+l.join(' e ')+'.':'')+'\n\nQuando acabar, escreva "terminei de enviar".');
  }
  const deQuem=v=>v.pedido.processo_nome?'do processo '+v.pedido.processo_nome:v.pedido.cliente?'de '+v.pedido.cliente:'';
  const maius=s=>s?s[0].toUpperCase()+s.slice(1):s;
  async function identificar(ctx,id,fala){
    const r=T.casosPelaFala(fala,await casos());
    if(r.casos.length===1&&r.seguro)return P().salvar(id,{processo_id:r.casos[0].id});
    const n=nomeProprio(fala);return n?P().salvar(id,{cliente:n}):null;
  }
  const OPCOES_SETOR=[{v:'pericia',r:'Perícia'},{v:'tributaria',r:'Tributário'},{v:'peca',r:'Petição ou recurso'},{v:'analise',r:'Análise jurídica'}];
  const perguntarSetor=(ctx,regs=[])=>perguntar(ctx,{tipo:'pasta_setor',livre:true,dados:{regs:regs.map(r=>r.id||r)},opcoes:[...OPCOES_SETOR,{v:'guardar',r:'Só guardar no caso'}],texto:'Para qual setor vão '+(regs.length>1?'estes '+regs.length+' documentos':regs.length?'este documento':'os documentos')+'?'});

  // Um arquivo entra na pasta. Devolve true quando entrou (ou já estava).
  async function juntar(ctx,reg,buffer){
    const p=await ler(ctx);if(!p)return false;reg=await lerReg(reg.id)||reg;
    try{
      let nome=reg.nome,mime=reg.mime,b=buffer;
      if(!b&&reg.file_id)b=await baixar(reg.file_id).catch(e=>{if(reg.texto)return null;throw e});
      if(!b&&reg.texto){b=Buffer.from(reg.texto,'utf8');nome=nome.replace(/\.\w{2,4}$/,'')+'.txt';mime='text/plain'}
      if(!b)throw new Error('Não tenho mais o arquivo '+nome+'. Mande de novo, por favor.');
      if(!/\.\w{2,5}$/.test(nome)&&/^image\//.test(mime||''))nome+='.jpg';
      const r=await P().anexar(p.pedido_id,{nome,mimeType:mime,base64:b.toString('base64')});
      await mudarReg(reg.id,{status:'encaminhado',setor:LUGAR[r.pedido.setor]||'processos',pedido_id:p.pedido_id,texto:null,encaminhado_em:now().toISOString()});await semEspera('doc:'+reg.id).catch(()=>{});
      await mudar(ctx,old=>old?.pedido_id?{...old,ultimo_em:now().toISOString(),avisada:false}:undefined);
      return true;
    }catch(e){
      await mudarReg(reg.id,{status:'falhou',erro:String(e.message).slice(0,300)});await dizer(ctx,String(e.message));return false;
    }
  }
  // Chegou arquivo na conversa. Devolve true quando é da pasta.
  async function recebe(ctx,reg,buffer){
    if(!P()||reg.midia==='audio'||reg.processo_id!=null)return false;
    const s=reg.encaminhada?null:setorDaLegenda(reg.legenda),p=await aberta(ctx);
    if(!p&&!s)return false;
    if(s&&!p){await abrirMudo(ctx,s)}
    else if(s&&p){const v=await P().ver(p.pedido_id);if(v.pedido.escolhido&&v.pedido.tipo!==s.tipo&&!(v.pedido.tipo==='pericia_bancaria'&&s.tipo==='pericia'))await P().salvar(p.pedido_id,{tipo:s.tipo,escolher:s.tipo==='pericia'?'pericia':null});if(s.quem)await identificar(ctx,p.pedido_id,s.resto)}
    // Escrito junto do arquivo, sem ser setor: é o que a pessoa quer que se faça.
    else if(!reg.encaminhada&&String(reg.legenda||'').trim().split(/\s+/).length>=3)await instruir(p.pedido_id,reg.legenda);
    await juntar(ctx,reg,buffer);agendarPergunta(ctx);return true;
  }
  async function abrirMudo(ctx,s){
    const id=(await P().criar({tipo:s.tipo,escolher:s.tipo==='pericia'?'pericia':null,origem:ctx.canal||'telegram'},{perfil:ctx.perfil||'admin'})).pedido.id;
    await mudar(ctx,()=>({pedido_id:id,ctx:semBuffer(ctx),aberta_em:now().toISOString(),ultimo_em:now().toISOString(),avisada:true}));
    if(s.quem)await identificar(ctx,id,s.resto);else if(s.resto&&s.resto.split(/\s+/).length>=3)await instruir(id,s.resto);
    // Mandados juntos: os irmãos que chegaram antes da legenda também são da pasta.
    for(const r of await pendentes(ctx,{ms:120000}))await juntar(ctx,r,null);
  }
  async function instruir(id,texto){const a=(await P().registro(id)).instrucao||'';if(a.includes(texto.trim()))return;return P().salvar(id,{instrucao:[a,maius(texto.trim())].filter(Boolean).join('\n')})}
  // O que chegou há pouco nesta conversa e ainda espera destino.
  async function pendentes(ctx,{ms=RECENTE_MS,jaNoCaso=false,olhar=false}={}){
    const c=conversaDe(ctx),l=(await listarRegs()).filter(r=>r?.conversa===c&&r.midia!=='audio'&&!r.pedido_id&&now()-Date.parse(r.recebido_em)<ms&&(['pergunta','aguardando_ia','guardado'].includes(r.status)||jaNoCaso&&r.status==='encaminhado'&&r.processo_id!=null&&r.file_id&&now()-Date.parse(r.recebido_em)<15*60000));
    if(olhar)return l;const ids=new Set(l.map(r=>r.id));
    for(const q of await perguntas.abertas(c)){const rs=q.dados?.regs||(q.dados?.reg?[q.dados.reg]:[]);if(rs.length&&rs.every(i=>ids.has(i)))await perguntas.fechar(q.id)}
    return l.sort((a,b)=>String(a.recebido_em).localeCompare(String(b.recebido_em)));
  }

  async function fecharPerguntas(ctx){for(const q of await perguntas.abertas(conversaDe(ctx)))if(/^pasta_/.test(q.tipo))await perguntas.fechar(q.id)}
  // antes: o que acabei de anotar; aí a lista de documentos, que a pessoa já viu, não se repete.
  async function enviouTodos(ctx,{antes=''}={}){
    const p=await ler(ctx);if(!p)return null;parar(ctx);
    const v=await P().conferir(p.pedido_id);await fecharPerguntas(ctx);await mudar(ctx,old=>old?.pedido_id?{...old,avisada:true}:undefined);
    if(!v.pedido.docs.length)return dizer(ctx,'A pasta para '+NOME[v.pedido.tipo]+' está aberta. Mande os arquivos aqui.');
    const w=v.varredura,falta=v.levantamento.travam,bom=v.levantamento.faltam.filter(d=>!d.essencial&&!/, se h/.test(d.nome)),l=[plural(w.total,'documento','documentos')+' para '+NOME[v.pedido.tipo]+(deQuem(v)?' '+deQuem(v):'')+'. Enviou todos?','',...Varredura.linhas(w)];
    if(antes)l.splice(0,l.length,antes+' Enviou todos os documentos?');
    if(falta.length)l.push('','Falta: '+falta.map(d=>d.nome.toLowerCase()).join(' e ')+'.');
    if(bom.length&&!antes)l.push((falta.length?'':'\n')+'Ajuda, se tiver: '+bom.map(d=>d.nome.toLowerCase()).join(', ')+'.');
    if(w.avisos.length)l.push('',...w.avisos.map(a=>'Atenção: '+a));
    if(w.processos.length===1&&!v.pedido.cliente)l.push('','Cita o processo '+w.processos[0].numero+', de '+w.processos[0].nome+'.');
    if(!v.pedido.instrucao&&!antes)l.push('','Se quiser algo específico, escreva aqui.');
    return perguntar(ctx,{tipo:'pasta_fim',dados:{pedido:p.pedido_id},opcoes:[{v:'sim',r:'Terminei, pode começar'},{v:'nao',r:'Vou mandar mais'},...(w.processos.length===1&&!v.pedido.processo_id?[{v:'ligar:'+w.processos[0].id,r:'É deste processo'}]:[]),{v:'setor',r:'Mudar o setor'},{v:'cancelar',r:'Cancelar'}],texto:l.join('\n')});
  }
  async function terminar(ctx,{semOQueFalta=false}={}){
    const p=await ler(ctx);if(!p)return dizer(ctx,'Não há documentos esperando. Diga para qual setor vão, por exemplo "vou mandar os contratos para a perícia", e mande os arquivos.');
    parar(ctx);await fecharPerguntas(ctx);const id=p.pedido_id,antes=await P().ver(id);
    if(!antes.pedido.docs.length)return dizer(ctx,'Ainda não chegou nenhum arquivo. Mande aqui que eu junto.');
    if(!['admin','advogado'].includes(ctx.perfil||'admin'))return dizer(ctx,'Os documentos estão guardados. Quem manda começar é o advogado, em Pedidos, no aplicativo.');
    const v=await P().mandar(id,{...(semOQueFalta?{sem_o_que_falta:true}:{})},{perfil:ctx.perfil||'admin'});
    if(v.falta_documento)return perguntar(ctx,{tipo:'pasta_falta',dados:{pedido:id},opcoes:[{v:'mandar',r:'Vou mandar'},{v:'sem',r:'Não tenho, siga sem ele'}],texto:'Antes de começar, falta '+v.levantamento.travam.map(d=>d.nome.toLowerCase()+', para '+d.para).join('; e ')+'.'});
    await fecharPasta(ctx);
    const w=v.varredura,parado=!iaLigada(),s=w.documentos.filter(d=>d.obs.length),l=['Conferi '+(w.total===1?'o documento':'os '+w.total+' documentos')+(parado?' e guardei o pedido. '+maius(motivoIA())+', então '+NOME[v.pedido.tipo]+' fica na fila e começa sozinha quando ela voltar.':' e comecei '+NOME[v.pedido.tipo]+'. Mando aqui para você revisar.')];
    if(s.length)l.push('',...Varredura.linhas({documentos:s},{limite:8}));
    if(w.avisos.length)l.push('',...w.avisos.map(a=>'- Atenção: '+a));
    const contas=v.levantamento.documentos.flatMap(d=>d.contas),alerta=contas.filter(c=>c.atencao).slice(0,3);
    if(alerta.length)l.push('','O que já dá para ver, sem IA:',...alerta.map(c=>'- '+c.titulo+': '+c.resultado));
    await dizer(ctx,l.join('\n'));
    if(contas.length||v.levantamento.documentos.some(d=>d.achados.length)){
      try{const casa=typeof escritorio==='function'?await Promise.resolve(escritorio()).catch(()=>null):null,a=await P().levantamentoEmWord(id,casa);await enviarArquivo(ctx,a.buffer,a.nome)}catch(e){log('[Pasta] levantamento: '+(e?.message||e))}
    }
    if(v.tarefa_nova)rodar({...ctx,jaAvisado:true},v.tarefa_nova);
    return true;
  }
  async function cancelar(ctx){const p=await ler(ctx);if(!p)return dizer(ctx,'Não há pasta aberta.');await fecharPerguntas(ctx);await fecharPasta(ctx);await P().apagar(p.pedido_id).catch(e=>log('[Pasta] '+e.message));return dizer(ctx,'Cancelei. Os documentos saíram e nada foi feito.')}

  // Mensagem escrita que é claramente da pasta. Vem antes de qualquer outra interpretação.
  async function comando(ctx,texto){
    if(!P())return false;const p=await ler(ctx);
    if(p&&terminei(texto)){await terminar(ctx);return true}
    if(p&&desiste(texto)){await cancelar(ctx);return true}
    if(!p&&termineiClaro(texto)){const l=await pendentes(ctx);if(l.length)await perguntarSetor(ctx,l);else await terminar(ctx);return true}
    const s=setorDaFala(texto);
    // Só o nome do setor ("para a perícia") vale quando há documento esperando destino.
    if(!s){const c=setorDaLegenda(texto),l=c&&!p?await pendentes(ctx,{olhar:true}):[];if(!l.length)return false;await abrir(ctx,{...c,regs:await pendentes(ctx)});return true}
    await abrir(ctx,{...s,regs:/\b(?:ess[ea]s?|est[ea]s?|isso|isto|tudo|todos|sao|vao)\b/.test(T.norm(texto))?await pendentes(ctx,{jaNoCaso:true}):s.tipo?await pendentes(ctx):[]});return true;
  }
  // Texto solto com a pasta aberta: é o que a pessoa quer que se faça, ou de quem são os documentos.
  async function conversa(ctx,texto,{naTela=false}={}){
    const p=await aberta(ctx);if(!p||/\?\s*$/.test(texto))return false;const t=String(texto).trim(),n=t.split(/\s+/).length,v=await P().ver(p.pedido_id);
    const nome=/^(?:(?:é|e|eh|são|sao)\s+)?(?:d[aeo]\s+|cliente:?\s+)?[A-ZÀ-Ý][\wÀ-ÿ']+(?:\s+(?:d[aeo]s?|e|[A-ZÀ-Ý][\wÀ-ÿ']+)){1,7}$/.test(t)||T.numeros(t).validos.length&&n<=4;
    if(nome&&naTela&&!v.pedido.processo_id&&!v.pedido.cliente){await identificar(ctx,p.pedido_id,t.replace(/^(?:(?:é|e|eh|são|sao)\s+)?(?:d[aeo]\s+|cliente:?\s+)?/i,''));const d=deQuem(await P().ver(p.pedido_id));await enviouTodos(ctx,{antes:d?'Anotei: são '+d+'.':''});return true}
    if(nome||n<3)return false;
    await instruir(p.pedido_id,t.slice(0,4000));
    if(v.pedido.docs.length)await enviouTodos(ctx,{antes:'Anotei o que você quer.'});else await dizer(ctx,'Anotei o que você quer. Pode mandar os arquivos e, no fim, escreva "terminei de enviar".');
    return true;
  }
  const RESPOSTAS={
    async pasta_setor(ctx,q,v){
      const regs=[];for(const i of q.dados.regs||[]){const r=await lerReg(i);if(r)regs.push(r)}
      if(v==='guardar'){return dizer(ctx,regs.length?'Certo, ficam guardados. Escreva "fila" para dizer de qual caso é cada um.':'Pode mandar os documentos aqui. Eu separo cada um pelo caso.')}
      return abrir(ctx,{tipo:v,regs});
    },
    async pasta_fim(ctx,q,v){
      const p=await ler(ctx);if(p?.pedido_id!==q.dados.pedido)return dizer(ctx,'Essa pasta já foi fechada.');
      if(v==='sim')return terminar(ctx);
      if(v==='nao'){await mudar(ctx,old=>old?.pedido_id?{...old,ultimo_em:now().toISOString(),avisada:true}:undefined);return dizer(ctx,'Pode mandar. Quando acabar, escreva "terminei de enviar".')}
      if(v==='cancelar')return cancelar(ctx);
      if(v.startsWith('ligar:')){await P().salvar(p.pedido_id,{processo_id:v.slice(6)});return enviouTodos(ctx)}
      return perguntar(ctx,{tipo:'pasta_setor',livre:true,dados:{regs:[]},opcoes:OPCOES_SETOR,texto:'Para qual setor vão?'});
    },
    async pasta_falta(ctx,q,v){
      const p=await ler(ctx);if(p?.pedido_id!==q.dados.pedido)return dizer(ctx,'Essa pasta já foi fechada.');
      if(v==='sem')return terminar(ctx,{semOQueFalta:true});await mudar(ctx,old=>old?.pedido_id?{...old,ultimo_em:now().toISOString(),avisada:true}:undefined);return dizer(ctx,'Pode mandar aqui. Depois escreva "terminei de enviar".');
    }
  };
  async function respostaLivre(ctx,q,texto){
    if(q.tipo!=='pasta_setor')return false;const s=setorNoTexto(T.norm(texto).replace(new RegExp('^(?:'+ALVO+')'),''));if(!s)return false;
    await perguntas.fechar(q.id);const regs=[];for(const i of q.dados.regs||[]){const r=await lerReg(i);if(r)regs.push(r)}await abrir(ctx,{tipo:s.tipo,regs});return true;
  }
  // O servidor reiniciou entre o último arquivo e a pergunta: pergunta agora.
  async function retomar(){let n=0;for(const p of await records.list(PREFIXO))if(p?.pedido_id&&p.avisada===false&&p.ctx&&!relogios.has(conversaDe(p.ctx))){await enviouTodos(p.ctx).catch(e=>log('[Pasta] '+e.message));n++}return n}
  return{aberta,ler,abrir,recebe,comando,conversa,terminar,enviouTodos,perguntarSetor,respostaLivre,RESPOSTAS,retomar,esperando:ctx=>relogios.has(conversaDe(ctx))};
}
module.exports={createPasta,setorDaFala,setorDaLegenda,terminei,desiste,PREFIXO,NOME};
