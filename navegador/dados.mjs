// Escritório inventado para o teste no navegador. Nenhum nome, número ou mensagem é de verdade.
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {contaDePrazo}=require('../lib/conta-prazo.js');
const {novoDiario}=require('./diario-inventado.js');
const HOJE=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date());
export const dia=n=>{const d=new Date(HOJE+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const br=d=>d.split('-').reverse().join('/');
const agora=n=>new Date(Date.now()-n*60000).toISOString();
export function cnj(seq,ano,seg){const s=String(seq).padStart(7,'0'),r=98n-BigInt(s+ano+seg+'0000'.slice(0,0)+'00')%97n;return s+'-'+String(r).padStart(2,'0')+'.'+ano+'.'+seg[0]+'.'+seg.slice(1,3)+'.'+seg.slice(3)}
const N=[cnj(1000101,'2026','8130001'),cnj(1000102,'2026','8070001'),cnj(1000103,'2025','8130002'),cnj(1000104,'2026','5030001'),cnj(1000105,'2024','8130001'),cnj(1000106,'2026','4060001')];
const nomes=[['Cliente Modelo Um','Banco Exemplo','TJMG','1ª Vara Cível','Ação revisional de contrato bancário'],['Cliente Modelo Dois','Loja Exemplo','TJDFT','3ª Vara Cível','Embargos à execução'],['Fazenda Modelo Três','Cooperativa Exemplo','TJMG','2ª Vara Cível','Prorrogação de dívida rural'],['Cliente Modelo Quatro','Empresa Exemplo','TRT3','1ª Vara do Trabalho','Reclamação trabalhista'],['Cliente Modelo Um','Seguradora Exemplo','TJMG','1ª Vara Cível','Cobrança de seguro'],['Cliente Modelo Cinco','Órgão Exemplo','TRF6','1ª Vara Federal','Mandado de segurança']];
export const processos=nomes.map(([c,r,t,v,a],i)=>({id:'p'+(i+1),nome:c+' x '+r,nome_oficial:c+' x '+r,cliente:c,partes:c+' x '+r,numero:N[i],tribunal:t,vara:v,assunto:a,area:'Cível',status:'ATIVO',tipo_processo:'judicial',setor:'processos',office_stage:'processos',
  ...(i<5?{last_court_sync_at:agora(300),partes_verificadas_em:agora(300)}:{}),polos:[{polo:'AT',partes:[c]},{polo:'PA',partes:[r]}],proxima_acao:'Conferir a última decisão',atualizado_em:agora(60*(i+1)),
  andamentos:[{data:br(dia(-3-i)),txt:'Decisão publicada. Vista à parte autora.',origem:'pje'},{data:br(dia(-20-i)),txt:'Juntada de petição.',origem:'pje'}],
  arquivos:[{nome:'inicial-modelo.pdf',status:'recebido',origem:'manual',criado_em:agora(9000)}]}));
const prazos=[['p2',-2],['p1',0],['p3',3],['p4',9],['p5',26]].map(([id,n])=>{const p=processos.find(x=>x.id===id);return{case_id:id,nome:p.nome,numero:p.numero,tribunal:p.tribunal,prazo:dia(n),days_to_due:n,deadline_legal_truth:true,djen_id_origem:'90'+id.slice(1)}});
// A publicação inventada também segue o calendário: saiu em dia útil e já foi publicada (fim de semana, feriado e recesso não servem).
const publicadaEm=d=>contaDePrazo({data_disponibilizacao:d,dias:5,regime:'cpc',tribunal:'TJMG'}).passos[1].data.split('/').reverse().join('-');
const SAIU=(()=>{for(let n=1;n<40;n++){const d=dia(-n);if(publicadaEm(dia(-n-1))===d&&publicadaEm(d)<=HOJE)return d}return dia(-1)})(),PUBLICADA=publicadaEm(SAIU);
const ate=ymd=>Math.round((Date.parse(ymd)-Date.parse(HOJE))/864e5);
const pub=(id,o)=>({djen_id:id,situacao:'prazo_a_confirmar',tipo:'Intimação',tribunal:'TJMG',disponibilizada_em:SAIU,publicada_em:PUBLICADA,oab:'100001/MG',advogados:[{nome:'ANA MODELO',oab:'100001/MG'}],texto:'Fica a parte autora intimada para se manifestar sobre a contestação no prazo de 15 (quinze) dias úteis.',...o,...(o.prazo_proposto?{dias_ate_prazo_proposto:ate(o.prazo_proposto)}:{})});
export const publicacoes=[
  // O aviso é o texto do servidor (lib/deadline-suggestion.js); test/telas-dia-a-dia.test.js confere que são iguais.
  pub('504',{processo_id:'p3',processo:processos[2].nome,cnj_formatado:N[2],urgente:true,alerta:'prazo_em_horas',alertas:['prazo_em_horas'],alerta_texto:'Há prazo em HORAS nesta intimação. O LEX não calcula hora: leia o texto agora.',trecho:'Manifeste-se a parte autora em 48 (quarenta e oito) horas.',texto:'Manifeste-se a parte autora em 48 (quarenta e oito) horas.'}),
  pub('501',{processo_id:'p1',processo:processos[0].nome,cnj_formatado:N[0],prazo_proposto:contaDePrazo({data_disponibilizacao:SAIU,dias:15,regime:'cpc',tribunal:'TJMG'}).vence,dias_ate_prazo_proposto:40,dias_prazo:15,regime:'cpc',trecho:'manifestar sobre a contestação no prazo de 15 (quinze) dias úteis',urgente:false}),
  pub('502',{processo_id:'p4',processo:processos[3].nome,cnj_formatado:N[3],tribunal:'TRT3',prazo_proposto:contaDePrazo({data_disponibilizacao:SAIU,dias:8,regime:'clt',tribunal:'TRT3'}).vence,dias_ate_prazo_proposto:30,dias_prazo:8,regime:'clt',oab:'200002/DF',advogados:[{nome:'BRUNO MODELO',oab:'200002/DF'}],texto:'Intime-se o reclamante para, querendo, apresentar recurso ordinário no prazo de 8 (oito) dias.',trecho:'apresentar recurso ordinário no prazo de 8 (oito) dias'}),
  pub('503',{situacao:'processo_nao_cadastrado',processo_id:null,processo:null,cnj_formatado:cnj(1000199,'2026','8130009'),texto:'Vista às partes sobre o laudo.',lida_em:agora(300),atraso_dias:9,atrasada:true,controle:{avisada:agora(290),propria:agora(290)}}),
];
const contatos=[{origem:'whatsapp',id:'5500000000001',numero:'5500000000001',nome:'Cliente Modelo Um',ultima_mensagem:'Boa tarde. Saiu alguma decisão no meu processo?',status:'aguardando_advogado',atualizado_em:agora(12),contador:2},{origem:'telegram',id:'700001',nome:'Cliente Modelo Dois',ultima_mensagem:'Enviei o contrato em PDF.',status:'urgente',urgente:true,atualizado_em:agora(45),contador:1},{origem:'whatsapp',id:'5500000000002',numero:'5500000000002',nome:'Contato Modelo',ultima_mensagem:'Vocês atendem caso de banco?',status:'administrativo',atualizado_em:agora(180),contador:1}];
export const TAREFA='a'.repeat(32);
const conferencia={documento:{nome:'peticao-modelo.pdf'},itens:[{situacao:'ok',item:'Número do processo',detalhe:'confere com o cadastro.'},{situacao:'atencao',item:'Pedido sem fundamento',detalhe:'o pedido de tutela não aparece na fundamentação.'},{situacao:'atencao',item:'Citação sem fonte',detalhe:'há 1 decisão citada sem número do processo.'},{situacao:'nao_conferido',item:'Documentos da inicial',detalhe:'os anexos citados não foram enviados.'}]};
// Carteira grande para a tela dos setores: as mesmas contas e a mesma regra do servidor, com 2.100 fichas inventadas.
function carteiraGrande(){
  const l=structuredClone(processos),mot=[['prazos','Recurso contra a sentença',12],['prazos','Prazo para se manifestar',5],['pericia','Perícia sem o dia no Diário',null],['pericia','Perícia marcada',9]];
  for(let i=1;i<=2100;i++){
    const m=i<=150?mot[i%2]:i<=240?(i<=155?mot[3]:mot[2]):null,ini=i>2095,t=['TRF6','TRF1','TJMG'][i%3];
    l.push({id:'g'+i,nome:'Pessoa Inventada '+i,cliente:'Pessoa Inventada '+i,numero:cnj(4000000+i,'2026',{TRF6:'4060001',TRF1:'4010001',TJMG:'8130001'}[t]),tribunal:t,vara:'Vara Modelo',status:ini?'EM_PREP':'ATIVO',setor:'judicial',
      ...(i===2090?{docsFaltantes:'comprovante de endereço'}:{}),...(m?{setor_auto:{setor:m[0],motivo:m[1],data:m[2]==null?null:dia(m[2]+i%20)}}:{}),andamentos:[{data:dia(-2-i%300),txt:'[DJEN] Intimação. Vista às partes.',origem:'djen'}]});
  }
  return l;
}
// Pedidos com documentos: os módulos de verdade (pedido, levantamento, fila e motor), com banco na memória e IA de mentira.
function novosPedidos(s){
  const {memoria}=require('../test/apoio-memoria.js'),{TaskEngine}=require('../lib/task-engine.js'),{criarPedidos}=require('../lib/pedidos.js'),R=require('../lib/office-routes.js'),records=memoria();
  const processStore={read:async()=>({processes:processos}),mutate:async f=>({value:f(processos),processes:processos})};let P;
  const ai=async(m,sistema)=>{if(s.ia!=='disponivel')throw new Error('Your credit balance is too low');return /conferência processual obrigatória/.test(sistema)?JSON.stringify(s.triagem||{cabivel:true,motivos:'',faltantes:[]}):s.entrega||'ANÁLISE TRIBUTÁRIA INVENTADA PARA O TESTE\n\nDocumentos recebidos: extrato do parcelamento (D1) e certidão (D2).\n\n'+'Texto inventado da análise, com base nas contas do levantamento (C9). '.repeat(12)};
  const engine=new TaskEngine({store:records,processes:async()=>processos,ai,available:()=>true,pedidos:(id,o)=>P.paraTarefa(id,o)});
  P=criarPedidos({records,processos:async()=>processos,engine:()=>engine,iaLigada:()=>s.ia==='disponivel',transcrever:async()=>({texto:s.imagem||'Texto inventado lido da imagem do teste.',cortado:false})});
  const deps={records,engine,processStore,pedidos:P,headers:{},authenticate:()=>'admin',aiAvailable:()=>true,docx:()=>Buffer.from('docx'),escritorio:async()=>({nome:'Escritório Modelo',responsavel:'Ana Modelo',registro:'OAB/MG 100.001'})};
  const comIA=f=>{const antes=process.env.LEX_AI_NO_CREDIT;if(s.ia==='disponivel')delete process.env.LEX_AI_NO_CREDIT;else process.env.LEX_AI_NO_CREDIT='1';return Promise.resolve(f()).finally(()=>{if(antes===undefined)delete process.env.LEX_AI_NO_CREDIT;else process.env.LEX_AI_NO_CREDIT=antes})};
  return{engine,recuperar:()=>comIA(()=>R.recoverAndRunTasks(deps)),rota:(metodo,url,b)=>comIA(async()=>{let cod=200,txt='',cab=null,bruto=null;await R.officeRoutes({method:metodo,url},{writeHead:(c,h)=>{cod=c;cab=h},end:t=>{bruto=t;txt=String(t||'')}},{...deps,body:async()=>b});await new Promise(r=>setTimeout(r,30));return[cod,cab?.['Content-Disposition']?(s.words.push({nome:cab['Content-Disposition'].match(/filename="([^"]+)/)[1],bytes:bruto}),{}):JSON.parse(txt)]})};
}
export const SENHA_CERTA='senha-de-mentira';
function novoAcesso(){
  const A=require('../lib/acesso-tribunal.js'),mapa=new Map([[A.LIBERADOS,{itens:{TJDFT:{endereco:'https://exemplo.jus.br/mni'}}}]]);
  const records={async read(k){return mapa.has(k)?{value:structuredClone(mapa.get(k))}:null},async change(k,f){const v=await f(mapa.has(k)?structuredClone(mapa.get(k)):null);if(v!==undefined)mapa.set(k,structuredClone(v));return mapa.get(k)}};
  const transport=async(_,xml)=>({status:200,body:'<Envelope><Body><consultarAvisosPendentesResposta>'+(xml.includes(SENHA_CERTA)?'<sucesso>true</sucesso><mensagem>ok</mensagem>'+[1,2].map(n=>'<aviso idAviso="'+n+'" tipoComunicacao="INT" dataDisponibilizacao="'+dia(-1).replace(/-/g,'')+'090000"><processo numero="'+N[1].replace(/\D/g,'')+'"/></aviso>').join(''):'<sucesso>false</sucesso><mensagem>senha inválida</mensagem>')+'</consultarAvisosPendentesResposta></Body></Envelope>'});
  return A.createAcessoTribunal({records,processStore:{read:async()=>({processes:processos})},chave:Buffer.alloc(32,7),transport});
}
// diario: quantos processos o Diário inventado tem.
export function novoServidor({diario=60}={}){
  let livro=null;const oDiario=()=>livro||=novoDiario({total:diario,hoje:HOJE,processos,caso:true,sigilo:true,peloNome:true,leitura:{oabs:[{oab:'100001/MG',ultima:agora(120),lida_hoje:true}]}});
  let grande=null;const aCarteira=()=>grande||=carteiraGrande();
  // Ligação com os tribunais: o módulo de verdade, com um tribunal inventado do outro lado. Só o TJDFT vem liberado.
  let acesso=null;const oAcesso=()=>acesso||=novoAcesso();
  // A conversa do titular com o LEX: o módulo de verdade, com um banco de brinquedo.
  const caixa=new Map(),registrosDaConversa={read:async k=>caixa.has(k)?{value:structuredClone(caixa.get(k))}:null,change:async(k,f)=>{const v=f(caixa.has(k)?structuredClone(caixa.get(k)):null);if(v!==undefined)caixa.set(k,v);return caixa.get(k)}};
  let conversa=null;const aConversa=()=>{
    if(conversa)return conversa;
    const C=require('../lib/conversa-titular.js');
    conversa=C.criarConversa({esperaMs:5,records:registrosDaConversa,
      antigas:async c=>c==='telegram'?C.daRecepcao({history:[{direcao:'entrada',texto:'Oi',criado_em:agora(140000)},{direcao:'saida_lex',texto:'Olá! Em que posso ajudar?',criado_em:agora(139999)}]}):[]});
    const diz=(de,texto,min,arquivo)=>conversa.registrar({canal:'telegram',de,texto,arquivo,em:agora(min)});
    diz('titular','Vou mandar os contratos para a perícia',1500);diz('lex','Pode mandar. Quando acabar, escreva "terminei de enviar".',1499);diz('titular','',1497,{nome:'contrato-modelo-assinado.pdf',tipo:'documento'});diz('titular','Terminei de enviar',1496);
    diz('lex','Recebi 1 documento para a perícia bancária.\n\nFalta a planilha do banco com as parcelas pagas.',1495);diz('titular','Oi está aí',6);diz('lex',require('../lib/cumprimento.js').resposta('oi',{nome:'Ana'}),6);
    return conversa;
  };
  let pedidos=null;const osPedidos=()=>pedidos||=novosPedidos(s);
  // Escrever pelo app: a regra é a do servidor (lib/retomada-app.js); só o Telegram e a resposta são de mentira.
  let retomada=null;const aRetomada=()=>retomada||(retomada=require('../lib/retomada-app.js').criarRetomada({records:registrosDaConversa,conversa:aConversa(),chatId:()=>'777',turno:require('../lib/turno-conversa.js').criarTurno(),sortear:()=>'123456',mandarCodigo:async()=>true,
    continuar:async()=>{aConversa().registrar({canal:'telegram',de:'lex',texto:'Nenhum prazo amanhã.'});return'respondeu'}}));
  const s={dizer:m=>aConversa().registrar({canal:'telegram',...m}),recuperar:()=>osPedidos().recuperar(),ia:'disponivel',ped:[],falhar:new Set(),consultas:0,words:[],tratadas:[],canais:{whatsapp:{conectado:true},telegram:{conectado:false}}};
  const tarefas=()=>[{id:'r'.repeat(32),tipo:'contestacao',agente:'LEX Redação',processo_nome:processos[1].nome,status:'aguardando_revisao',criada_em:agora(200),iniciada_em:agora(190),atualizada_em:agora(120),tentativas:1,tem_documento:true}];
  const pend=()=>publicacoes.filter(p=>!s.tratadas.includes(p.djen_id));
  s.responder=(metodo,url,corpo)=>{
    const u=new URL(url),p=u.pathname,b=corpo?JSON.parse(corpo):{};s.ped.push([metodo,p,b]);
    if([...s.falhar].some(x=>p.startsWith(x)))return[503,{error:'servidor em manutenção'}];
    if(metodo!=='OPTIONS'&&(p.startsWith('/api/escritorio/providencias')||p==='/api/escritorio/carteira/diario'||p==='/api/contatos'&&b.nome||p==='/api/escritorio/prazos/cunhar')&&oDiario().meu(p,b))return oDiario().responder(metodo,url,b);
    if(p==='/api/escritorio/pedidos')return osPedidos().rota(metodo,p+u.search,b);
    if(pedidos&&/^\/api\/tarefas(\/(revisar|devolver|retomar|documento))?$/.test(p)){const id=b.id||u.searchParams.get('id');return pedidos.engine.get(String(id)).then(t=>t?pedidos.rota(metodo,p+u.search,b):s.antiga(metodo,p,u,b),()=>s.antiga(metodo,p,u,b))}
    return s.antiga(metodo,p,u,b);
  };
  s.antiga=(metodo,p,u,b)=>{
    if(p==='/api/login')return b.senha==='senha-inventada'?[200,{ok:true,token:'token-inventado',perfil:'admin',label:'Administrador',podeEditar:true,podeConfig:true,podeExcluir:true,podeRelatorio:true,podePeticao:true,podeDocumentos:true,conta:{nome:'Ana Modelo'}}]:[401,{error:'Senha incorreta.'}];
    if(p==='/api/sync-status')return[200,{precisa_baixar:Number(u.searchParams.get('clientVersao')||0)<5,versao:5}];
    if(p==='/api/processos')return[200,{processos,versao:5}];
    if(p==='/api/trabalho')return[200,{ok:true,tarefas:tarefas(),contagens:{setores:{recepcao:3,cadastro:0,iniciais:0,processos:6,prazos:5,pecas:0,pericia:0,revisao:1,concluidos:0}},ia_configurada:true,ia_estado:'disponivel',prazos:{cunhar:[],correndo:prazos.filter(x=>x.days_to_due<=5),todos:prazos,intimacoes:{total:oDiario().pendentes(),orfas:pend().filter(x=>x.situacao==='processo_nao_cadastrado').length,urgentes:0}}}];
 // Documento de verdade: o modelo é o do servidor.
    if(p==='/api/escritorio/cadastro/documento'){const D=require('../lib/documentos-cliente.js'),i=processos.findIndex(x=>x.id===b.processo_id),x={...processos[i],...b.dados},d=D.montar(b.tipo,x,{escritorio:{nome:'Escritório Modelo',responsavel:'Ana Modelo',registro:'OAB/MG 100.001'}});return d.ok?[200,{ok:true,arquivo:d.arquivo,base64:D.docx(d).toString('base64'),faltam:d.faltam,falta_escritorio:d.falta_escritorio,avisos:d.avisos,processo:x}]:[422,{error:d.motivo}]}
    if(p.startsWith('/api/escritorio/conversa/')){
      const r=aRetomada();
      const f=p.endsWith('/continuar')?()=>r.enviar(b):{conferir:async()=>({ok:true,ligado:await r.ligado(b.chave)}),codigo:()=>r.pedirCodigo(),ligar:()=>r.ligar(b.codigo),desligar:()=>r.desligar(b.chave)}[b.acao];
      return f().then(d=>[200,d],e=>[e.status||503,{error:e.message}]);
    }
    if(p==='/api/escritorio/conversa'){const g=k=>u.searchParams.get(k)||undefined;return(g('canal')?aConversa().ler({canal:g('canal'),pagina:g('pagina'),versao:g('versao')}):aConversa().resumo()).then(r=>[200,r],e=>[e.status||500,{error:e.message}])}
    if(p==='/api/escritorio/setores'){const T=require('../lib/setores-tela.js'),g=k=>u.searchParams.get(k)||'';return g('setor')?[200,T.listar(aCarteira(),{setor:g('setor'),q:g('q'),filtro:g('filtro'),pagina:g('pagina')})]:[200,T.visao(aCarteira(),{tarefas:tarefas(),conversas:2,ia:s.ia})]}
    if(p==='/api/escritorio/mover'){const P=require('../lib/office-pipeline.js'),l=aCarteira(),i=l.findIndex(x=>x.id===b.processo_id);try{l[i]=P.handoff(l[i],b.destino,{reason:b.motivo,allowReopen:b.reabrir===true});return[200,{ok:true,setor:P.stageOf(l[i])}]}catch(e){return[422,{error:e.message}]}}
    if(p==='/api/escritorio/tribunais'){const A=oAcesso(),f={ligar:A.ligar,parar:A.parar,voltar:A.voltar,apagar:A.apagar}[b.acao];return(f?f({...b,perfil:'admin'}):A.status()).then(r=>[200,r],e=>[e.status||500,{error:e.message}])}
    if(p==='/api/escritorio/oab')return[200,{ok:true,diario:{numero:true,nome:true},oabs:[{oab:'100001',uf:'MG'},{oab:'200002',uf:'DF'}],pje:{configurado:true,tribunais:['TJMG','TRT3']}}];
    if(p==='/api/escritorio/intimacoes'){const l={oabs:[{oab:'100001/MG',ultima:agora(120),lida_hoje:true},{oab:'200002/DF',ultima:agora(118),lida_hoje:true}]};return u.searchParams.get('ver')==='recentes'?[200,{ok:true,publicacoes,leitura:l}]:[200,{ok:true,total:pend().length,orfas:1,urgentes:pend().filter(p=>p.urgente).length,pendentes:pend(),tratadas_recentes:[],leitura:l}]}
    if(p==='/api/escritorio/pendencias')return[200,{ok:true,...require('../lib/djen-tratamento.js').pendencias({pendentes:pend()}),leitura:{oabs:[]},semanas_sem_reler:0}];
    if(p==='/api/escritorio/prazos/estimados'){const e=pend().filter(x=>x.prazo_proposto).map(x=>({djen_id:x.djen_id,processo_id:x.processo_id,processo:x.processo,numero:x.cnj_formatado,tribunal:x.tribunal,tipo:x.tipo,saiu:x.disponibilizada_em,quando:x.prazo_proposto,falta:ate(x.prazo_proposto),dias:x.dias_prazo,sem_texto:false})).sort((a,b)=>a.falta-b.falta);
      return[200,{ok:true,estimados:e,sem_texto:[{djen_id:'505',processo_id:'p2',processo:processos[1].nome,numero:N[1],tribunal:'TJMG',tipo:'Intimação',saiu:SAIU,quando:null,falta:null,dias:null,sem_texto:true}],passaram:2,sem_data:1}]}
    if(p==='/api/escritorio/copias'){if(metodo==='POST'){s.voltou=b.chave;return[200,{ok:true,total:428}]}return[200,{ok:true,erro:null,copias:Array.from({length:5},(_,i)=>({chave:'lex_copia_diaria_2026-12-'+(27-i),criado_em:'2026-12-'+(27-i)+'T08:05:00Z',total:428-i,motivo:'cópia do dia'}))}]}
    if(p==='/api/escritorio/intimacoes/tratar'){s.tratadas.push(b.djen_id);return[200,{ok:true}]}
    if(p==='/api/escritorio/prazos/cunhar'){s.tratadas.push(b.djen_id);return[200,{ok:true,processo:processos[0]}]}
    if(p==='/api/escritorio/prazos/calcular'){try{return[200,{ok:true,conta:contaDePrazo(b)}]}catch(e){return[422,{error:e.message}]}}
    if(p==='/api/integracoes/status')return[200,{ok:true,...s.canais}];
    if(p==='/api/escritorio/recepcao'){const st=u.searchParams.get('status');return[200,{ok:true,contatos:contatos.filter(c=>!st||c.status===st)}]}
    if(p==='/api/escritorio/recepcao/historico')return[200,{ok:true,historico:[{direcao:'entrada',texto:'Boa tarde. Saiu alguma decisão no meu processo?',criado_em:agora(12)}]}];
    if(p==='/api/escritorio/recepcao/comandos')return[200,{ok:true,jobs:[]}];
    if(p==='/api/escritorio/recibos')return[200,{ok:true,contagens:{concluidas:2,em_andamento:0,aguardam_voce:1},falhas:[],recibos:[{tipo:'andamento_registrado',hora:'09:10',oque:'Decisão publicada',para:processos[0].nome,autorizado_por:'Ana Modelo',origem:'pje',ref:'p1'}]}];
    if(p==='/api/entrada-processual')return[200,b.processo_id?{ok:true,processo_id:b.processo_id,status:'recebido',leitura:{ok:true,paginas:4}}:{ok:true,precisa_processo:true,leitura:{ok:true,paginas:4},candidatos:[{id:'p1',nome:processos[0].nome,numero:N[0]}]}];
    if(p==='/api/vivo/conversar')return[200,/audit/i.test(b.mensagem||'')?{ok:true,texto:'Comecei a auditoria da peça. O relatório aparece aqui.',tarefa:{id:TAREFA}}:{ok:true,texto:'O processo está com vista à parte autora. O próximo passo é a manifestação sobre a contestação.'}];
    if(p==='/api/tarefas'&&metodo==='GET'){s.consultas++;return[200,{ok:true,tarefa:{id:TAREFA,tipo:'auditoria_peca',status:s.consultas<2?'executando':'aguardando_revisao',processo_nome:processos[0].nome,conferencia,resultado:'Falta ligar o pedido de tutela aos fatos. Indique o número da decisão citada antes de protocolar.'}}]}
    if(p==='/api/equipe')return[200,{ok:true,pode_gerenciar:true,login_compartilhado_desligado:false,contas:[{id:'c1',nome:'Ana Modelo',email:'ana@exemplo.invalid',papel:'admin',senior:true,oab:'100001/MG',ativo:true},{id:'c2',nome:'Carla Modelo',email:'carla@exemplo.invalid',papel:'secretaria',ativo:true}]}];
    if(p==='/api/indices-oficiais'){const v={};for(let a=2020;a<=2026;a++)for(let i=1;i<=12;i++){const m=a+'-'+String(i).padStart(2,'0');if(m<HOJE.slice(0,7))v[m]=0.5}return[200,{ok:true,indice:u.searchParams.get('indice'),nome:'Índice inventado para o teste',serie:0,fonte:'dado inventado',consultado_em:new Date().toISOString(),desatualizado:false,valores:v}]}
    if(p==='/api/contatos')return[200,[]];
    if(p==='/api/escritorio')return[200,{ok:true,configurado:true,escritorio:{nome:'Escritório Modelo',responsavel:'Ana Modelo',registro:'OAB/MG 100.001'}}];
    return[200,{ok:true}];
  };
  return s;
}
