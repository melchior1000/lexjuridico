/* LEX — ícones de linha, barra de baixo e cabeçalho: uma fonte só para todas as telas.
 * Carregado antes das telas (office-ui.js). Nada aqui lê dado do escritório. */
(function(){
  'use strict';
  const w=window;
  const P={
    inicio:'M3 11 12 4l9 7M5.5 9.5V20h13V9.5M10 20v-6h4v6',
    publicacoes:'M5 3.5h10l4 4V20.5H5zM15 3.5v4h4M8 11h8M8 14h8M8 17h5',
    conversas:'M4 5h16v11H9.5L5.5 19.5V16H4zM8 9h8M8 12h5',
    prazos:'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.5V12l3 2',
    lex:'M12 4v16M8 20h8M5 7h14M5 7l-3 7a3.2 3.2 0 0 0 6 0zM19 7l-3 7a3.2 3.2 0 0 0 6 0z',
    processos:'M3.5 6h6l2 2.5h9V19h-17z',
    peticao:'M6 3.5h12v17H6zM9 8h6M9 11.5h6M9 15h4',
    pericia:'M4 20h16M7 17v-5M12 17V7M17 17v-8',
    juris:'M4.5 4.5h6a2 2 0 0 1 1.5 1 2 2 0 0 1 1.5-1h6V18h-6a2 2 0 0 0-1.5 1 2 2 0 0 0-1.5-1h-6zM12 5.5V19',
    juizes:'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4.5 20c.8-4 3.8-6 7.5-6s6.7 2 7.5 6',
    recibos:'M4 12.5l5 5L20 6.5',
    trabalho:'M5 4.5h14v15H5zM8.5 9l1.5 1.5L13 7.5M8.5 14.5h7',
    recepcao:'M4 13l3-8h10l3 8v6H4zM4 13h5l1 2.5h4l1-2.5h5',
    autuacao:'M4 7.5h7l2 2h7V19H4zM12 12v5M9.5 14.5h5',
    processos_admin:'M4 20h16M5.5 20V9h13v11M3.5 9 12 4l8.5 5M9 12.5v4M12 12.5v4M15 12.5v4',
    agentes:'M9 5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM2.5 19.5c.6-3.6 3.200-5.500 6.500-5.500s5.900 1.900 6.500 5.500M16 5.500a3.200 3.200 0 0 1 0 6.200M18 14.500c2 .7 3.100 2.400 3.500 5',
    setores:'M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.500 13.500h6v6h-6zM13.500 13.500h6v6h-6z',
    mais:'M5 11.200a.8.8 0 1 0 0 1.600.8.8 0 0 0 0-1.600zM12 11.200a.8.8 0 1 0 0 1.600.8.8 0 0 0 0-1.600zM19 11.200a.8.8 0 1 0 0 1.600.8.8 0 0 0 0-1.600z',
    dados_escritorio:'M5 20.5V4h9v16.5M14 9h5v11.5M3 20.5h18M8 8h3M8 12h3M8 16h3',
    preparacao:'M5 12h.01M12 12h.01M19 12h.01',
    calendario:'M4 6h16v14H4zM4 10.5h16M8 3.5V8M16 3.5V8',
    agenda:'M6 3.5h13v17H6zM3.5 8H6M3.5 12H6M3.5 16H6M12.5 8.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM9 17c.4-2 1.8-3 3.5-3s3.1 1 3.5 3',
    mensagens:'M4 6h16v12H4zM4 7l8 6 8-6',
    estatisticas:'M4 19.5h16M5 15l4.5-4.5 3.5 3L19 7',
    escritorio:'M4.5 20.5V5h9v15.5M13.5 10h6v10.5M3 20.5h18M7.5 8.5h3M7.5 12h3M7.5 15.5h3',
    whatsapp:'M6.5 4h3l1.5 4-2 1.5a11 11 0 0 0 5.5 5.5l1.5-2 4 1.5v3a2 2 0 0 1-2 2A15.5 15.5 0 0 1 4.5 6a2 2 0 0 1 2-2z',
    telegram:'M21 4 3 11.5l6 2 2 6.5 3.5-4.5 4.5 3.5zM9 13.5 21 4',
    pje:'M9.5 14.5l5-5M8 11l-2.5 2.5a3.5 3.5 0 0 0 5 5L13 16M11 8l2.5-2.5a3.5 3.5 0 0 1 5 5L16 13',
    senhas:'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3M12 14.5v2',
    equipe:'M9 5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM2.5 19.5c.6-3.5 3-5.5 6.5-5.5s5.9 2 6.5 5.5M16 5.5a3 3 0 0 1 0 6M18 14.5c2 .7 3.2 2.5 3.5 5',
    dados:'M4.5 6.5c0-1.5 3.4-2.5 7.5-2.5s7.5 1 7.5 2.5-3.4 2.5-7.5 2.5-7.5-1-7.5-2.5zM4.5 6.5v11c0 1.5 3.4 2.5 7.5 2.5s7.5-1 7.5-2.5v-11M4.5 12c0 1.5 3.4 2.5 7.5 2.5s7.5-1 7.5-2.5',
    buscar:'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 20.5 20.5',
    menu:'M4 7h16M4 12h16M4 17h16',
    tema:'M12 3.5a8.5 8.5 0 1 0 0 17zM12 3.5a8.5 8.5 0 0 1 0 17',
    voltar:'M14.5 5l-7 7 7 7',
    seta:'M9.5 5l7 7-7 7',
    enviar:'M12 19V5M6 11l6-6 6 6',
    anexar:'M12 5v14M5 12h14',
    fechar:'M6 6l12 12M18 6L6 18',
    atualizar:'M19.5 12a7.5 7.5 0 1 1-2.2-5.300M19.5 4v4.5H15',
    sair:'M10 4.5H5v15h5M14 8l4 4-4 4M18 12H9.5'
  };
  function lexIcone(nome,t){const s=Number(t)||20;return '<svg class="lex-ic" width="'+s+'" height="'+s+'" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="'+(P[nome]||P.seta)+'"/></svg>'}
  // Barra de baixo do celular: o que se usa todo dia, a um toque.
  const BARRA=[['home','inicio','Início','lexHome()'],['publicacoes','publicacoes','Publicações','lexPublicacoes()'],['lex','lex','LEX','lexChat()'],['conversas','conversas','Conversas','lexChannel(\'all\')'],['prazos','prazos','Prazos','lexPrazos()']];
  function lexDock(on){return '<nav class="lex-dock" aria-label="Telas principais">'+BARRA.map(([id,ic,nome,acao])=>'<button type="button" class="'+(id==='lex'?'lex-main':'')+(on===id?' on':'')+'"'+(on===id?' aria-current="page"':'')+' onclick="'+acao+'"><b>'+lexIcone(ic,22)+'</b><span>'+nome+'</span></button>').join('')+'</nav>'}
  // Cabeçalho: marca, sinal de trabalho (só gira com o servidor respondendo a um pedido) e aviso legal.
  function lexTopo(op){
    const o=op||{},voltar=o.voltar?'<button type="button" class="lex-shell-back" onclick="'+o.voltar+'" aria-label="Voltar">'+lexIcone('voltar',20)+'</button>':'';
    return '<header class="lex-top"><div class="lex-brand">'+voltar+'<div><strong>LEX<i class="lex-sinal" aria-hidden="true"></i></strong>'+(typeof w.lexAvisoHtml==='function'?w.lexAvisoHtml():'')+'</div></div>'
      +'<div class="lex-top-actions"><button type="button" onclick="lexBuscar()" aria-label="Buscar processo">'+lexIcone('buscar',21)+'</button><button type="button" onclick="lexToggleTheme()" aria-label="Trocar entre modo claro e escuro">'+lexIcone('tema',21)+'</button><button type="button" onclick="lexMais()" aria-label="Todas as telas">'+lexIcone('menu',21)+'</button></div></header>';
  }
  Object.assign(w,{lexIcone,lexDock,lexTopo});
})();
