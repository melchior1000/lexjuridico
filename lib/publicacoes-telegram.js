'use strict';
// =====================================================================
// O PRAZO NA MÃO, NO DIA DA PUBLICAÇÃO
// ---------------------------------------------------------------------
// O aviso do Diário no Telegram dizia o prazo estimado, mas para confirmar era preciso digitar
// "CONFIRMO PRAZO nº dd/mm/aaaa". Aqui cada publicação vira um cartão com botões: confirmar a data
// mostrada, dar outra data, dizer que é da outra parte ou sem prazo, e ler o texto.
//  - até 3 publicações novas: um cartão para cada; mais que isso, o resumo de sempre e um botão para
//    decidir uma por uma, para a conversa não encher;
//  - confirmar passa pelo MESMO caminho da frase digitada (mesmas travas: perfil, releitura do Diário,
//    texto conferido, assinatura). O botão só vale para a data que estava escrita nele: se a proposta
//    ou o texto mudou desde o aviso, mostra de novo e pergunta outra vez;
//  - nada aqui calcula prazo nem escolhe pela pessoa. "Depois" deixa a publicação na lista.
// =====================================================================
const T=require('./djen-tratamento');
const {sourceHash}=require('./deadline-suggestion');
const Calendar=require('./forensic-calendar');
const Prazo=require('./prazo-conversa');
const Avisos=require('./avisos-publicacao');
const {PORTAL}=require('./regra-prazo');

const CARTOES=3,FILA_MAX=200,PEDACO=3500,PEDACOS=4;
const DIA=['domingo','segunda','terça','quarta','quinta','sexta','sábado'];
const br=d=>d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4);
const semana=d=>DIA[new Date(d+'T12:00:00Z').getUTCDay()];
const noRecesso=d=>Calendar.isRecess(new Date(d+'T12:00:00Z'));
// A data que vai no botão: a mais cedo entre a do tribunal e a segura, enquanto a segura não passou.
const dataDe=T.dataQueManda;
const COMANDO=/^(?:quero\s+)?(?:decidir|conferir|resolver)\s+(?:(?:as|os|minhas|meus)\s+)?(?:publica[cç][oõ]es|intima[cç][oõ]es|prazos)(?:\s+(?:uma\s+por\s+uma|um\s+por\s+um|pendentes|do\s+di[aá]rio))?\s*[.!]?$/i;

function cartao(i,{posicao=null,total=null,antes=''}={}){
  const orfa=i.situacao==='processo_nao_cadastrado',data=dataDe(i),l=[];
  if(antes)l.push(antes,'');
  if(i.sem_texto)return [...l,'PUBLICAÇÃO '+(posicao&&total>1?posicao+' de '+total:''),'⚠️ SIGILO OU TEOR INDISPONÍVEL','DJEN nº '+i.djen_id+' · '+(i.tribunal||'')+' · '+br(String(i.disponibilizada_em||'0000-00-00')),'ATENÇÃO: O Diário não mostrou o texto: abra os autos e confira o prazo.'].join('\n');
  l.push('PUBLICAÇÃO '+(posicao&&total>1?posicao+' de '+total+', ':'')+'saiu em '+br(String(i.disponibilizada_em||'0000-00-00').slice(0,10))+', '+(i.tribunal||'tribunal não informado')+', '+i.tipo.toLowerCase());
  l.push((i.processo?i.processo+(i.cnj_formatado?' ('+i.cnj_formatado+')':''):i.cnj_formatado||'Sem número de processo')+(orfa?', fora do LEX':i.situacao==='a_conferir'?', ainda não ligada ao processo':''));
  if(i.leitura){
    const a=i.leitura;
    l.push('',a.resumo);
    if(a.destino)l.push('Destinatário indicado — '+a.destino);
    if(a.prazo)l.push('Prazo no trecho — '+a.prazo+'. Conferir nos autos.');
    if(a.outras)l.push('Confira as demais determinações na íntegra.');
  }
  if(i.achada_pelo_numero)l.push('Achada pelo número do processo. A sua OAB não aparece nela: pode ser da outra parte.');
  if(i.achada_pelo_nome)l.push('Achada pelo nome do advogado, '+(i.inscricao_achada?'com a OAB '+i.inscricao_achada:'sem a sua OAB')+'. Confira se é sua.');
  l.push('');
  if(i.atraso_dias>1)l.push('ATRASO: chegou ao LEX '+i.atraso_dias+' dias depois de sair no Diário. O prazo pode já estar correndo.');
  if(i.alerta_texto)l.push('ATENÇÃO: '+i.alerta_texto);
  if(data&&i.conferir_portal)l.push('CONFERIR: o texto fala em intimação pessoal ou pelo sistema do tribunal, e o prazo pode contar de outro dia. Só pelo Diário seria '+br(data)+' ('+semana(data)+').');
  else if(data)l.push('Prazo estimado: '+(i.dias_prazo?i.dias_prazo+(i.dias_prazo===1?' dia útil, ':' dias úteis, '):'')+'até '+br(data)+' ('+semana(data)+').'+(i.prazo_proposto!==data?' Pelo calendário do tribunal seria '+br(i.prazo_proposto)+'; fica a mais cedo.':i.prazo_seguro&&i.prazo_seguro<data?' Atenção: sem contar os dias parados do tribunal, seria '+br(i.prazo_seguro)+', que já passou. Confira nos autos.':''));
  else if(!i.sem_texto)l.push(i.prazos_no_texto?.length?'O texto fala em '+i.prazos_no_texto.join(', ')+' dias. O LEX não escolhe sozinho: leia e informe a data.':'O LEX não achou prazo no texto. Isso não quer dizer que não há: leia antes de dispensar.');
  const trecho=i.sem_texto||i.leitura&&!i.previa_parcial&&i.texto?.length<600?'':String(i.leitura?.fonte||i.trecho||i.texto||'').trim();
  if(trecho)l.push('','“'+(trecho.length>320?trecho.slice(0,319).trim()+'…':trecho)+'”');
  if(i.texto&&!i.sem_texto&&i.leitura){
    const limite=Math.max(0,3300-l.join('\n').length);
    l.push('','Publicação do Diário',i.texto.slice(0,limite)+(i.previa_parcial||i.texto.length>limite?'… [Ver o texto para ler a íntegra]':''));
  }
  l.push('','Intimação nº '+i.djen_id+(data?'. '+PORTAL:'.'));
  return l.join('\n').replace(/\n{3,}/g,'\n\n');
}
function botoes(i,{resta=0}={}){
  const depois={v:'depois',r:resta?'Depois, próxima':'Depois'},ver=[...(i.sem_texto?[]:[{v:'texto',r:'Ver o texto'}]),...(i.link_oficial?[{v:'abrir',r:'Abrir no tribunal',url:i.link_oficial}]:[])],data=i.conferir_portal?null:dataDe(i);
  if(i.sem_texto)return [...(i.situacao==='prazo_a_confirmar'?[{v:'data',r:'Informar a data do prazo'}]:[]),{v:'tratei',r:'Já vi nos autos'},{v:'outra_parte',r:'Da outra parte'},{v:'sem_prazo',r:'Sem prazo'},depois];
  if(i.situacao==='processo_nao_cadastrado')return[...(i.cnj_formatado?[{v:'cadastrar',r:'Cadastrar processo'}]:[]),{v:'nao_nosso',r:'Não é nosso'},...ver,depois];
  if(i.situacao==='a_conferir')return[{v:'tratei',r:'Já tratei'},{v:'sem_prazo',r:'Sem prazo'},...ver,depois];
  return[data?{v:'confirmar',r:'Confirmar '+br(data)}:{v:'data',r:'Informar a data do prazo'},...(data?[{v:'data',r:'Outra data'}]:[]),...(i.sem_texto?[{v:'tratei',r:'Já vi nos autos'}]:[]),{v:'outra_parte',r:'Da outra parte'},{v:'sem_prazo',r:'Sem prazo'},...ver,depois];
}

function createPublicacoes({sbReq,records,processStore,executar,perguntar,dizer,now=()=>new Date(),log=()=>{}}={}){
  const deps={sbReq,records,processStore},ligada=typeof sbReq==='function'&&typeof executar==='function';
  // Como a publicação está AGORA: item da tela, impressão digital do texto e se ainda espera alguém.
  async function ler(id){
    const row=await T.comProposta(await T.lerComunicacao(sbReq,id)),estado=await T.lerEstado(records);
    let nomes=new Map();try{nomes=new Map(((await processStore.read()).processes||[]).map(p=>[String(p.id),String(p.nome_oficial||p.nome||p.cliente||p.partes||'Processo')]))}catch{/* o número basta */}
    const t=estado.itens[String(id)],i=T.itemDe(row,{hoje:T.ymdSP(now()),nomes});
    const fechada=row.motivo_cancelamento||row.status==='cancelada'?'foi cancelada no Diário':row.prazo_cunhado===true?'já tem prazo confirmado':t?'já estava marcada: '+(t.descricao||'tratada'):null;
    return{item:i,marca:sourceHash(row)+'|'+(dataDe(i)||''),fechada};
  }
  // A hora do aviso é registro: se falhar, não desfaz a entrega nem trava a conversa.
  const registrar=async f=>{try{await f()}catch(e){log('[Publicações] registro: '+(e?.message||e))}};
  // Mostra a publicação da vez; a que alguém já resolveu é pulada.
  async function mostrar(ctx,{fila,i=0,antes=''}){
    for(let n=i;n<fila.length;n++){
      let x;try{x=await ler(fila[n])}catch(e){log('[Publicações] nº '+fila[n]+': '+(e?.message||e));antes=[antes,'Não consegui abrir a intimação nº '+fila[n]+' agora. Ela continua em Publicações.'].filter(Boolean).join('\n');continue}
      if(x.fechada)continue;
      const p=await perguntar(ctx,{tipo:'pub',dados:{fila,i:n,marca:x.marca,data:dataDe(x.item)},opcoes:botoes(x.item,{resta:fila.length-n-1}),texto:cartao(x.item,{posicao:n+1,total:fila.length,antes})});
      const foi=p?.enviada!==false;if(foi)await registrar(()=>Avisos.anotar(records,[fila[n]],{propria:true,mensagem:p?.mensagem||null,now:now()}));
      return foi;
    }
    if(antes||fila.length>1)await dizer(ctx,[antes,fila.length>1?'Não há mais nenhuma desta lista esperando você.':''].filter(Boolean).join('\n\n'));
    return true;
  }
  const seguir=(ctx,d,antes)=>mostrar(ctx,{fila:d.fila,i:d.i+1,antes});
  const idDe=d=>String(d.fila[d.i]);

  // O aviso do Diário. Devolve true só quando a pessoa recebeu; senão quem chamou manda o texto de sempre.
  // Entregou: anota a hora da primeira entrega de cada uma (lib/avisos-publicacao.js).
  async function avisar(ctx,texto,quais,mandarTexto){
    const foi=await entregar(ctx,texto,quais,mandarTexto);
    if(foi===true)await registrar(()=>Avisos.anotar(records,quais?.ids||quais?.todas,{now:now()}));
    return foi;
  }
  async function entregar(ctx,texto,quais,mandarTexto){
    const ids=(quais?.todas||[]).map(String).filter(x=>/^[A-Za-z0-9_-]{1,40}$/.test(x));
    if(quais?.individual){
      if(!ligada||ids.length!==1||ctx.tipoChat!=='private'||!/^[1-9]\d*$/.test(String(ctx.chatId)))return false;
      const x=await ler(ids[0]);if(x.fechada)return 'encerrado';
      const i=x.item;
      if(!i.sem_texto){
        const completa=await T.textoInteiro(deps,ids[0]);
        const leitura=require('./leitura-atos').interpretar({texto:completa.texto,importado_em:i.leitura?.entrada,data_disponibilizacao:i.disponibilizada_em});
        i.leitura=leitura;i.sem_texto=!!leitura.restrita;
        if(i.sem_texto||leitura.condicional)i.prazo_proposto=null;
        i.texto=i.sem_texto?'':completa.texto;i.previa_parcial=false;
      }
      const p=await perguntar(ctx,{tipo:'pub',dados:{fila:ids,i:0,marca:x.marca,data:dataDe(i)},opcoes:botoes(i),texto:cartao(i)});
      if(p?.enviada===true)await registrar(()=>Avisos.anotar(records,ids,{propria:true,mensagem:p.mensagem||null,now:now()}));
      return p?.enviada===true;
    }
    if(!ligada||!ids.length)return mandarTexto(texto);
    if(ids.length<=CARTOES&&!quais.resumo){
      try{let foi=true;for(const id of ids)foi=(await mostrar(ctx,{fila:[id]}))&&foi;if(foi)return true}
      catch(e){log('[Publicações] cartão: '+(e?.message||e))}
      return mandarTexto(texto);
    }
    if(await mandarTexto(texto)!==true)return false;
    // O botão vem depois do texto; se falhar, o aviso já foi entregue.
    if(quais.ultima!==false)await oferecer(ctx,ids).catch(e=>log('[Publicações] botão: '+(e?.message||e)));
    return true;
  }
  const oferecer=(ctx,ids)=>perguntar(ctx,{tipo:'pub_lista',dados:{fila:ids.slice(0,FILA_MAX)},opcoes:[{v:'decidir',r:'Decidir uma por uma'},{v:'depois',r:'Agora não'}],
    texto:'Quer decidir agora? Mostro uma publicação por vez, com o prazo e os botões.'+(ids.length>FILA_MAX?' Começo pelas '+FILA_MAX+' primeiras.':'')});

  // "decidir publicações": as que esperam a pessoa, a mais urgente e a de data mais próxima primeiro.
  async function comando(ctx,texto){
    if(!ligada||!COMANDO.test(String(texto||'').trim()))return false;
    const r=await T.listarPendentes(deps,{now:now()});
    if(!r.total){await dizer(ctx,'Nenhuma publicação do Diário esperando você.');return true}
    const vale=r.pendentes.filter(i=>i.sem_texto||!(i.dias_ate_prazo_proposto<0)),fila=(vale.length?vale:r.pendentes).slice(0,FILA_MAX).map(i=>i.djen_id);
    await mostrar(ctx,{fila,antes:r.total+(r.total===1?' publicação espera':' publicações esperam')+' você. Começo pelas mais urgentes.'});return true;
  }

  async function confirmar(ctx,d,data){
    const id=idDe(d),r=await executar(ctx,'CONFIRMO PRAZO '+id+' '+br(data)),ok=r?.result?.ok===true;
    const texto=r?.message||'Não tive resposta. O prazo não foi confirmado.';
    if(!ok){await dizer(ctx,texto);return mostrar(ctx,{fila:d.fila,i:d.i})}
    return seguir(ctx,d,texto);
  }
  async function marcar(ctx,d,acao,motivo){
    const r=await T.tratar(deps,{djenId:idDe(d),acao,motivo,autor:'Titular pelo Telegram',perfil:ctx.perfil||'admin',now:now()});
    return seguir(ctx,d,'Marquei a intimação nº '+idDe(d)+': '+(motivo==='o prazo é da outra parte'?motivo:r.tratamento.descricao)+'. Para desfazer, escreva: reabrir intimação '+idDe(d)+'.');
  }
  // A publicação mudou desde que o cartão foi mostrado? Mostra como está agora e pergunta de novo.
  async function mudou(ctx,d){
    const x=await ler(idDe(d));
    if(x.fechada){await seguir(ctx,d,'A intimação nº '+idDe(d)+' '+x.fechada+'. Nada mudou.');return true}
    if(x.marca!==d.marca){await mostrar(ctx,{fila:d.fila,i:d.i,antes:'Não gravei: o texto ou a data mudou desde o aviso. Veja como está agora.'});return true}
    return false;
  }
  const RESPOSTAS={
    async pub_lista(ctx,p,v){return v==='decidir'?mostrar(ctx,{fila:p.dados.fila}):dizer(ctx,'Certo. Elas ficam em Publicações. Para retomar aqui, escreva "decidir publicações".')},
    async pub(ctx,p,v){
      const d=p.dados;
      await registrar(()=>Avisos.abrir(records,idDe(d),{por:ctx.perfil||'admin',onde:'telegram',now:now()}));
      if(v==='depois')return d.i+1<d.fila.length?seguir(ctx,d,''):dizer(ctx,'Fica em Publicações, esperando você.');
      // No Telegram o botão já abre o site; quem responde escrevendo recebe o endereço.
      if(v==='abrir'){const x=await ler(idDe(d));return mostrar(ctx,{fila:d.fila,i:d.i,antes:x.item.link_oficial?'No tribunal: '+x.item.link_oficial:'O Diário não trouxe o endereço. Entre pelo site do tribunal.'})}
      if(v==='texto'){
        const {texto}=await T.textoInteiro(deps,idDe(d)),t=texto||'O Diário não trouxe o texto. Abra os autos no tribunal.';
        if(require('./leitura-atos').interpretar({texto}).restrita)return dizer(ctx,'Teor indisponível. Confira diretamente nos autos.');
        for(let n=0;n<Math.min(PEDACOS,Math.ceil(t.length/PEDACO));n++)await dizer(ctx,t.slice(n*PEDACO,(n+1)*PEDACO));
        return mostrar(ctx,{fila:d.fila,i:d.i,antes:t.length>PEDACO*PEDACOS?'O texto é longo. O resto está em Publicações.':''});
      }
      if(await mudou(ctx,d))return true;
      if(v==='confirmar'){
        if(noRecesso(d.data))return perguntar(ctx,{tipo:'pub_grava',dados:{...d,escolhida:d.data},opcoes:[{v:'grava',r:'Confirmar mesmo assim'},{v:'nao',r:'Voltar'}],texto:br(d.data)+' cai na suspensão de 20/12 a 20/01, quando prazo processual não vence. Só confirme se este prazo corre no recesso, como o de réu preso.'});
        return confirmar(ctx,d,d.data);
      }
      if(v==='data')return perguntar(ctx,{tipo:'pub_data',livre:true,dados:d,opcoes:[{v:'nao',r:'Voltar'}],texto:'Escreva o último dia do prazo da intimação nº '+idDe(d)+', com o ano. Exemplo: 05/02/2027.'});
      if(v==='cadastrar'){
        const x=await ler(idDe(d)),r=await executar(ctx,'cadastre o processo '+x.item.cnj_formatado);
        return mostrar(ctx,{fila:d.fila,i:d.i,antes:r?.message||'Não tive resposta do cadastro.'});
      }
      if(v==='outra_parte')return marcar(ctx,d,'sem_prazo','o prazo é da outra parte');
      if(v==='sem_prazo')return marcar(ctx,d,'sem_prazo','');
      if(v==='nao_nosso')return marcar(ctx,d,'nao_e_nosso','');
      if(v==='tratei')return marcar(ctx,d,'tratada_fora','');
    },
    async pub_data(ctx,p){return mostrar(ctx,{fila:p.dados.fila,i:p.dados.i})},
    async pub_grava(ctx,p,v){
      if(v!=='grava')return mostrar(ctx,{fila:p.dados.fila,i:p.dados.i});
      if(await mudou(ctx,p.dados))return true;
      return confirmar(ctx,p.dados,p.dados.escolhida);
    }
  };
  // Data escrita à mão: mostra o dia da semana e só grava com o toque.
  async function respostaLivre(ctx,p,texto,fechar){
    if(p.tipo!=='pub_data')return false;
    const m=String(texto).match(/(?<!\d)\d{1,2}\/\d{1,2}\/(?:\d{4}|\d{2})(?!\d)/),data=m?Prazo.lerData(m[0],{now:now()}):null;if(!data)return false;
    await fechar();
    const passou=data<T.ymdSP(now());
    await perguntar(ctx,{tipo:'pub_grava',dados:{...p.dados,escolhida:data},opcoes:[{v:'grava',r:'Confirmar '+br(data)},{v:'nao',r:'Voltar'}],
      texto:'Confirmo '+br(data)+' ('+semana(data)+') como último dia da intimação nº '+idDe(p.dados)+'?'+(passou?'\n\nAtenção: esse dia já passou.':noRecesso(data)?'\n\nAtenção: cai na suspensão de 20/12 a 20/01, quando prazo processual não vence.':'')});
    return true;
  }
  return{ligada,avisar,oferecer,comando,mostrar,RESPOSTAS,respostaLivre};
}
module.exports={createPublicacoes,cartao,botoes,COMANDO,CARTOES};
