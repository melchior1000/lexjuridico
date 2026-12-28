document.write('<script src="lex-text.js?v=20261228e"><\/script>');
document.write('<script src="lex-legacy-guard.js?v=20261228e"><\/script>');
document.write('<script src="lex-icones.js?v=20261228e"><\/script>');
document.write('<script src="office-ui-base.js?v=20261228e"><\/script>');
document.write('<script src="lex-abertura.js?v=20261228e"><\/script>');
(function(){
  function setPageTitle(text){const el=document.querySelector('.page-title');if(el)el.textContent=text;}
  function activate(btn){document.querySelectorAll('.nav-btn').forEach(b=>b.classList.remove('active'));if(btn)btn.classList.add('active');const sidebar=document.getElementById('sidebar'),overlay=document.getElementById('overlay');if(window.innerWidth<=900){sidebar?.classList.remove('open');overlay?.classList.remove('show')}}
  function openWhatsapp(btn){activate(btn||document.getElementById('lex-nav-whatsapp'));setPageTitle('WhatsApp do escritório');renderWhatsappCanal()}
  function renderWhatsappCanal(){if(typeof podeConfig==='function'&&!podeConfig()){document.getElementById('content').innerHTML='<div class="work-home"><p>Acesso restrito ao administrador.</p></div>';return}const wa=typeof getWhatsappCfg==='function'?getWhatsappCfg():{};const numero=wa?.numero?String(wa.numero):'Configure o número do escritório';const assistente=typeof getNomeEscritorio==='function'&&getNomeEscritorio()!=='Sistema de Gestão'?getNomeEscritorio():'LEX';document.getElementById('content').innerHTML=`<section class="work-home lex-canal"><div class="work-title"><div><div class="work-eyebrow">Canal dos clientes</div><h1>WhatsApp do escritório</h1><p>O cliente fala com ${lexEscape(assistente)} por este número. O atendimento mantém cada conversa separada e chama o titular quando precisa de decisão.</p></div><button class="btn-outline" onclick="typeof lexOpenReception==='function'?lexOpenReception(document.getElementById('lex-nav-recepcao')):ir('mensagens',null)">Ver fila</button></div><section class="work-command"><h2>Ligação do WhatsApp</h2><p id="wa-situacao" role="status">Conferindo...</p><div class="work-links" id="wa-ligar"></div><div id="wa-pareamento"></div></section><div class="lex-canal-hero"><div class="lex-canal-phone"><span>Entrada dos clientes</span><strong>${lexEscape(numero)}</strong><p>WhatsApp configurado para este escritório.</p></div><div class="lex-canal-phone"><span>Mesa privada</span><strong>Canal privado do titular</strong><p>O LEX reporta nome, contato e assunto. O titular autoriza o que for sensível.</p></div></div><section class="work-command"><h2>Fluxo do atendimento</h2><ol class="lex-canal-steps"><li>O cliente manda mensagem no número configurado do escritório.</li><li>O LEX recebe, organiza e responde o que é apenas recepção.</li><li>Quando precisa de decisão, o LEX encaminha nome, contato e assunto ao canal privado do titular.</li><li>No canal privado, <code>Oi</code> ou <code>mesa</code> mostra quem está aguardando.</li><li>Para responder uma pessoa: <code>/responder NUMERO TEXTO EXATO</code>.</li></ol><div class="lex-canal-rule"><strong>Regra do escritório</strong><p>Processo, estratégia, acordo, honorário, promessa ou posição jurídica não saem sem autorização do titular.</p></div><div class="work-links"><button class="btn-primary" onclick="typeof lexOpenReception==='function'?lexOpenReception(document.getElementById('lex-nav-recepcao')):ir('mensagens',null)">Abrir recepção</button><button class="btn-outline" onclick="ir('telegram',null)">Ir ao Telegram</button></div></section></section>`;situacaoWhatsapp()}
  // Diz a verdade sobre a ligação: se o serviço está fora do ar, nenhum botão daqui resolve.
  const waFora=d=>!!d&&d.conectado!==true&&['falha_na_verificacao','sem_resposta','tempo_esgotado','instancia_ausente','falha_autenticacao','nao_configurado'].includes(d.estado);
  function textoWhatsapp(d){
    if(!d)return'Não consegui conferir agora. Tente de novo em instantes.';
    if(d.conectado===true)return'O WhatsApp está ligado. As mensagens chegam ao LEX.';
    if(d.estado==='nao_configurado')return'O WhatsApp ainda não foi configurado no servidor do LEX.';
    if(waFora(d))return'O WhatsApp está desligado: o serviço que faz a ligação está fora do ar. Enquanto ele não voltar, não há código para ligar por aqui. O Telegram faz o mesmo trabalho.';
    if(d.estado==='numero_divergente')return'O WhatsApp está ligado em outro número, diferente do número do escritório.';
    if(d.estado==='desativado')return'O WhatsApp está desativado na configuração do LEX.';
    return'O serviço está no ar. Falta ligar o aparelho: gere o código e leia com o WhatsApp do escritório.';
  }
  window.lexWhatsappFora=waFora;window.lexTextoWhatsapp=textoWhatsapp;
  async function situacaoWhatsapp(){
    let d=null;try{d=(await lexApi('/api/integracoes/status',{timeoutMs:45000}))?.whatsapp||null}catch{d=null}
    const el=document.getElementById('wa-situacao'),b=document.getElementById('wa-ligar');if(!el||!b)return;
    el.textContent=textoWhatsapp(d);b.textContent='';
    if(!d||d.conectado===true||waFora(d)||['desativado','numero_divergente'].includes(d.estado)||typeof parearWhatsapp!=='function')return;
    const x=document.createElement('button');x.type='button';x.className='btn-primary';x.textContent='Gerar o código';x.onclick=()=>parearWhatsapp();b.append(x);
  }
  function renderTelegramCommercial(){if(typeof podeConfig==='function'&&!podeConfig()){document.getElementById('content').innerHTML='<div class="work-home"><p>Acesso restrito ao administrador.</p></div>';return}const cfg=typeof getTgConfig==='function'?getTgConfig():{};document.getElementById('content').innerHTML=`<section class="work-home lex-canal"><div class="work-title"><div><div class="work-eyebrow">Canal complementar</div><h1>Telegram do escritório</h1><p>Outra porta de atendimento do LEX. Cada pessoa permanece em seu fio e o responsável decide o que é sensível.</p></div><button class="btn-outline" onclick="window.lexOpenWhatsapp()">Ver WhatsApp</button></div><section class="work-command"><h2>Qual é a sua conversa</h2><p id="tg-identidade" role="status">Conferindo com o Telegram...</p><div class="work-links"><a class="btn-primary" id="tg-abrir" target="_blank" rel="noopener" hidden>Abrir no Telegram</a><button class="btn-outline" onclick="testarTelegram()">Mandar mensagem de teste</button></div></section><section class="work-command"><h2>O que mandar por lá</h2><ol class="lex-canal-steps"><li>Documento, foto ou áudio: o LEX lê, diz de qual caso é e leva ao setor.</li><li>Ordem escrita do seu jeito: "cadastre a cliente Maria Souza", "o que falta no cadastro dela", "faz a contestação do João".</li><li>"fila" mostra o que está esperando.</li></ol></section><section class="work-command"><h2>Quando um cliente escreve</h2><ol class="lex-canal-steps"><li>O contato fala com o bot do escritório em conversa privada.</li><li><code>/resumo</code> abre a mesa do Telegram.</li><li><code>/respondertg ID TEXTO EXATO</code> envia só para aquele contato.</li></ol><div class="work-links"><button class="btn-primary" onclick="window.lexOpenWhatsapp()">Ver WhatsApp</button><button class="btn-outline" onclick="enviarResumoGeral()">Resumo geral</button></div></section><details class="lex-canal-advanced work-command"><summary>Ajustes avançados do Telegram</summary><p>O token do bot e o chat do titular ficam somente no servidor (TELEGRAM_TOKEN e TELEGRAM_ADMIN); nada é digitado aqui.</p><label class="fl" for="tg-modo">Modo</label><select class="fs" id="tg-modo"><option value="alertas" ${cfg.modo!=='completo'?'selected':''}>Alertas de prazo</option><option value="completo" ${cfg.modo==='completo'?'selected':''}>Chat do assessor</option></select><div class="work-links"><button class="btn-primary" onclick="salvarTgConfig()">Salvar ajuste</button><button class="btn-outline" onclick="testarTelegram()">Testar alerta</button><button class="btn-outline" onclick="enviarAlertasPrazos()">Enviar prazos agora</button></div><div id="tg-status"></div><div id="tg-alerta-status"></div></details></section>`;identidadeTelegram()}
  // Diz qual é o robô e qual conversa é a do titular, sem mostrar token nem o número inteiro.
  function textoIdentidade(t){
    if(!t)return'Não consegui conferir agora. Tente de novo em instantes.';
    if(!t.conectado)return t.estado==='nao_configurado'?'O Telegram ainda não foi ligado neste LEX.':'O Telegram não está respondendo ao LEX agora.';
    const c=t.conversa||{},robo=t.bot?'@'+t.bot:'o robô do escritório';
    if(!c.encontrada)return'O robô é '+robo+', mas ele não encontra a conversa cadastrada (final '+(c.final||'?')+'). Abra '+robo+' no seu Telegram, toque em Iniciar e volte aqui.';
    const quando=t.ultima_mensagem_em?new Date(t.ultima_mensagem_em).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):null;
    return'No seu Telegram, a conversa é com '+robo+(t.bot_nome?' ('+t.bot_nome+')':'')+'. O LEX obedece só a '+(c.nome||'uma conversa')+(c.usuario?' (@'+c.usuario+')':'')+', final '+c.final+'. '+(t.lendo===false?'A leitura das mensagens está parada.':quando?'Última mensagem recebida: '+quando+'.':'Ainda não recebi mensagem sua.');
  }
  window.lexTextoIdentidadeTelegram=textoIdentidade;
  // Leva direto ao robô certo: ao tocar em Iniciar, o LEX responde e a pessoa vê que ele está ouvindo.
  const enderecoTelegram=t=>t?.conectado&&/^[A-Za-z0-9_]{5,32}$/.test(String(t.bot||''))?'https://t.me/'+t.bot+'?start=lex':'';
  window.lexEnderecoTelegram=enderecoTelegram;
  // No celular, o t.me aberto dentro de outro aplicativo para na página do Telegram e não chega ao aplicativo
  // (visto no iPhone em 27/12/2026). O toque chama o aplicativo direto; se em dois segundos o LEX continuar na
  // tela, aparece o que fazer. No computador o endereço t.me segue como antes.
  window.lexAbrirTelegram=function(ev,bot){
    if(!/^[A-Za-z0-9_]{5,32}$/.test(String(bot||''))||!/iPhone|iPad|iPod|Android/i.test(navigator.userAgent||''))return true;
    ev?.preventDefault?.();
    const caixa=ev?.currentTarget?.closest?.('.lex-minha-pe')||ev?.currentTarget?.parentElement,avisar=()=>{
      if(document.hidden||!caixa||caixa.querySelector('.lex-tg-ajuda'))return;
      const p=document.createElement('p');p.className='lex-tg-ajuda';p.setAttribute('role','status');p.append('O Telegram não abriu? O LEX está aberto dentro de outro aplicativo. Abra o Telegram, procure '+bot+' e escreva oi. ');
      const b=document.createElement('button');b.type='button';b.className='lex-btn';b.textContent='Copiar o nome';b.onclick=async()=>{try{await navigator.clipboard.writeText('@'+bot);b.textContent='Copiado'}catch{b.textContent='@'+bot}};
      p.append(b);caixa.append(p);
    };
    setTimeout(avisar,2000);
    location.href='tg://resolve?domain='+bot+'&start=lex';
    return false;
  };
  async function identidadeTelegram(){
    let t=null;try{t=(await lexApi('/api/integracoes/status',{timeoutMs:45000}))?.telegram||null}catch{t=null}
    const el=document.getElementById('tg-identidade');if(el)el.textContent=textoIdentidade(t);
    const a=document.getElementById('tg-abrir'),u=enderecoTelegram(t);if(a&&u){a.href=u;a.hidden=false;a.onclick=ev=>window.lexAbrirTelegram(ev,t.bot)}
  }
  function patchChannels(){document.body.classList.add('lex-commercial');window.renderWhatsappCanal=renderWhatsappCanal;window.lexOpenWhatsapp=()=>openWhatsapp(document.getElementById('lex-nav-whatsapp'));window.renderTelegram=renderTelegramCommercial;const nav=document.querySelector('#sidebar nav');if(nav){const tg=[...nav.querySelectorAll('.nav-btn')].find(b=>/Telegram/i.test(b.textContent||''));if(tg&&!tg.getAttribute?.('data-route')){tg.innerHTML='<span class="nav-icon">✈️</span> Telegram';tg.onclick=()=>{activate(tg);setPageTitle('Telegram');renderTelegramCommercial()};if(!document.getElementById('lex-nav-whatsapp')){const section=document.createElement('div');section.className='nav-section lex-canais-label';section.textContent='Canais';const btn=document.createElement('button');btn.id='lex-nav-whatsapp';btn.className='nav-btn';btn.innerHTML='<span class="nav-icon">📱</span> WhatsApp';btn.onclick=()=>openWhatsapp(btn);tg.before(section);section.after(btn)}}}}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',patchChannels);else patchChannels();
})();
document.write('<link rel="stylesheet" href="office-ui-v2.css?v=20261228e">');
document.write('<link rel="stylesheet" href="lex-bank-ui.css?v=20261228e">');
document.write('<link rel="stylesheet" href="office-ui-device.css?v=20261228e">');
document.write('<link rel="stylesheet" href="login-theme.css?v=20261228e">');
document.write('<link rel="stylesheet" href="office-flow-ui.css?v=20261228e">');
document.write('<link rel="stylesheet" href="office-dossier-ui.css?v=20261228e">');
document.write('<link rel="stylesheet" href="lex-polish.css?v=20261228e">');
// Aparência das telas (claro e escuro): sempre a última folha de estilo.
document.write('<link rel="stylesheet" href="lex-tema.css?v=20261228e">');
document.write('<script src="office-ui-device.js?v=20261228e"><\/script>');
document.write('<script src="office-ui-v2.js?v=20261228e"><\/script>');
document.write('<script src="office-fazer-ui.js?v=20261228e"><\/script>');
document.write('<script src="office-setores-ui.js?v=20261228e"><\/script>');
document.write('<script src="office-pedido-ui.js?v=20261228e"><\/script>');
document.write('<script src="office-conversa-ui.js?v=20261228e"><\/script>');
document.write('<script src="office-copias-ui.js?v=20261228e"><\/script>');
document.write('<script src="login-theme.js?v=20261228e"><\/script>');
document.write('<script src="office-flow-ui.js?v=20261228e"><\/script>');
document.write('<script src="lib/office-command.js?v=20261228e"><\/script>');
document.write('<script src="office-command-ui.js?v=20261228e"><\/script>');
document.write('<script src="reception-handoff-ui.js?v=20261228e"><\/script>');
document.write('<script src="office-attachment-ui.js?v=20261228e"><\/script>');
document.write('<script src="office-dossier-ui.js?v=20261228e"><\/script>');
document.write('<script src="lex2-interface-core.js?v=20261228e"><\/script>');
document.write('<script src="lex2-coordinator-ui.js?v=20261228e"><\/script>');
document.write('<script src="lex-telas.js?v=20261228e"><\/script>');
// Tela aberta há tempo troca sozinha para a versão no ar. Ao publicar, versao.json leva a mesma versão.
document.write('<script src="lex-versao.js?v=20261228e"><\/script>');
// Roteador único: carregado por último para prevalecer sobre as camadas antigas.
document.write('<script src="lex-legacy-frame.js?v=20261228e"><\/script>');
document.write('<script src="lex-nav.js?v=20261228e"><\/script>');
