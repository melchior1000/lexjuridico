'use strict';
// =====================================================================
// PUBLICAÇÕES EM MEMÓRIA, ATUALIZADAS SÓ PELO QUE MUDOU
// ---------------------------------------------------------------------
// Em 30/12/2026 o banco parou de atender o LEX: a franquia grátis de tráfego do mês (5 GB) acabou. O maior gasto era a
// lista de publicações abertas (2,7 MB em dezembro), baixada inteira umas dez vezes por hora por rotinas diferentes, e
// quase sempre igual. Aqui ela é baixada inteira ao ligar e a cada 12 horas; no meio, cada leitura pergunta ao banco o que
// mudou e traz só essas linhas.
//
// Regras (cinto):
//  - toda gravação do LEX em djen_comunicacoes passa por aqui (observar) e marca a linha para ser relida;
//  - gravação que não diz qual linha mudou derruba a memória inteira: a próxima leitura baixa tudo;
//  - mudança feita por fora (outro servidor) é achada pela coluna atualizado_em; o que nem isso mostrar, em até 12 horas;
//  - banco recusou: a leitura FALHA. Lista velha nunca é entregue como se fosse a de agora.
// =====================================================================
const {rowsFromResult}=require('./supabase');
const CAMPOS='link:payload->>link,classe_ato:payload->>nomeClasse,importado_em,djen_id,status,cnj,tribunal,tipo,data_disponibilizacao,data_publicacao,processo_id,prazo_cunhado,prazo_cunhado_por,prazo_cunhado_em,prazo_sugestao,motivo_cancelamento,numero_oab,uf_oab,texto,advogados:payload->destinatarioadvogados,inscricao:payload->lex_inscricao,'
  +'destinatarios:payload->destinatarios,classe:payload->>nomeClasse,orgao:payload->>nomeOrgao,documento:payload->>tipoDocumento,request_id,observado_em,atualizado_em';
const TABELA='djen_comunicacoes',PAGINA=500,MAX_PAGINAS=20,LOTE=80,RECENTES_DIAS=35,VALIDADE_MS=12*60*60*1000,FOLGA_MS=10*60*1000;
const ymd=ms=>new Date(ms-3*3600*1000).toISOString().slice(0,10);
const ID=/^[A-Za-z0-9_-]{1,40}$/;
const aberta=r=>r.status==='orfa'||r.status==='nova'||(r.status==='casada'&&r.prazo_cunhado!==true);
const ordem=(a,b)=>{const x=String(a.data_disponibilizacao||''),y=String(b.data_disponibilizacao||'');return x<y?-1:x>y?1:String(a.djen_id)<String(b.djen_id)?-1:String(a.djen_id)>String(b.djen_id)?1:0};

function createPublicacoesVivas(request,{now=()=>Date.now()}={}){
  let linhas=null,cheiaEm=0,visto=0,desdeRecentes='',tudo=true,vez=0;
  const sujos=new Set();
  const interessa=r=>aberta(r)||String(r.data_disponibilizacao||'')>=desdeRecentes;
  const ler=async(query,rotulo)=>rowsFromResult(await request('GET',TABELA,null,query),rotulo);

  // Quem gravou, e em qual linha. Chamado antes e depois da gravação: uma leitura no meio não deixa a linha velha.
  function observar(method,table,data,query){
    if(table!==TABELA||method==='GET')return;
    const alvo=String(query?.djen_id||''),ids=method==='POST'?(Array.isArray(data)?data:[data]).map(r=>r?.djen_id)
      :alvo.startsWith('eq.')?[alvo.slice(3)]:alvo.startsWith('in.(')?alvo.slice(4,-1).split(','):[];
    const bons=ids.map(x=>String(x??'')).filter(x=>ID.test(x));
    if(!ids.length||bons.length!==ids.length){tudo=true;return}
    for(const id of bons)sujos.add(id);
  }

  async function encher(inicio){
    const desde=ymd(inicio-RECENTES_DIAS*864e5),novas=new Map();
    // As marcas de agora saem desta leitura; as que chegarem durante ela ficam para a próxima.
    const marcas=[...sujos];sujos.clear();tudo=false;
    try{
      for(let p=0;;p++){
        if(p>=MAX_PAGINAS)throw new Error('Há mais de '+(PAGINA*MAX_PAGINAS)+' intimações na janela; a lista foi interrompida para não esconder nenhuma.');
        const lote=await ler({select:CAMPOS,or:'(status.eq.orfa,status.eq.nova,and(status.eq.casada,prazo_cunhado.not.is.true),data_disponibilizacao.gte.'+desde+')',
          order:'data_disponibilizacao.asc,djen_id.asc',limit:String(PAGINA),offset:String(p*PAGINA)},'Listar publicações do Diário');
        for(const r of lote)if(r?.djen_id!=null)novas.set(String(r.djen_id),r);
        if(lote.length<PAGINA)break;
      }
    }catch(e){for(const id of marcas)sujos.add(id);tudo=true;throw e}
    linhas=novas;desdeRecentes=desde;cheiaEm=visto=inicio;
  }
  async function mudancas(inicio){
    const marcas=[...sujos];sujos.clear();
    try{
      const ids=new Set(marcas);
      const mexidas=await ler({select:'djen_id,atualizado_em',atualizado_em:'gte.'+new Date(visto-FOLGA_MS).toISOString(),order:'atualizado_em.desc',limit:String(PAGINA)},'Ver o que mudou no Diário');
      if(mexidas.length>=PAGINA){for(const id of marcas)sujos.add(id);return encher(inicio)}
      for(const r of mexidas){const id=String(r?.djen_id??'');if(ID.test(id)&&String(linhas.get(id)?.atualizado_em||'')!==String(r.atualizado_em||''))ids.add(id)}
      const lista=[...ids];
      for(let i=0;i<lista.length;i+=LOTE){
        const parte=lista.slice(i,i+LOTE),veio=new Map((await ler({select:CAMPOS,djen_id:'in.('+parte.join(',')+')',limit:String(LOTE)},'Ler as publicações que mudaram')).map(r=>[String(r.djen_id),r]));
        for(const id of parte){const r=veio.get(id);if(r&&interessa(r))linhas.set(id,r);else linhas.delete(id)}
      }
      visto=inicio;
    }catch(e){for(const id of marcas)sujos.add(id);throw e}
  }
  async function sincronizar(){
    const inicio=now();
    if(!linhas||tudo||inicio-cheiaEm>=VALIDADE_MS||inicio<cheiaEm)return encher(inicio);
    return mudancas(inicio);
  }
  // Uma sincronização por vez. Quem chega com uma já em andamento espera a SEGUINTE (a atual pode ter lido antes da
  // gravação de quem chegou), e todos os que esperam dividem essa mesma.
  let atual=null,proxima=null;
  function emDia(){
    if(proxima)return proxima;
    const rodar=()=>{vez++;atual=sincronizar().finally(()=>{atual=null});return atual};
    if(!atual)return rodar();
    proxima=atual.catch(()=>{}).then(()=>{proxima=null;return rodar()});
    return proxima;
  }
  // Cada um recebe a sua cópia: mexer nela não estraga a dos outros.
  const copia=l=>l.sort(ordem).map(r=>structuredClone(r));
  return{
    observar,RECENTES_DIAS,
    // Tudo o que ainda pode precisar de decisão, de qualquer data.
    async abertas(){await emDia();return copia([...linhas.values()].filter(aberta))},
    // Tudo o que saiu de um dia para cá, tratado ou não. Só responde pela janela que guarda.
    cobre:desde=>String(desde||'')>=ymd(now()-(RECENTES_DIAS-1)*864e5),
    async recentes(desde){await emDia();return copia([...linhas.values()].filter(r=>String(r.data_disponibilizacao||'')>=String(desde)))},
    // O que já está na memória, sem falar com o banco: serve para saber o que já é conhecido quando ele está fora.
    conhecidas:()=>linhas?new Set(linhas.keys()):null,
    estado:()=>({linhas:linhas?.size||0,cheia_em:cheiaEm||null,sincronizacoes:vez})
  };
}
// Lê pela memória quando ela existe. undefined: não existe, ou este banco não aceitou o pedido dela (400); quem chama lê do
// jeito antigo. Qualquer outra falha segue como falha: nunca vira "nenhuma publicação".
async function pelaMemoria(sbReq,ler){
  const v=sbReq?.publicacoes;if(!v)return undefined;
  try{return await ler(v)}catch(e){if(e?.databaseStatus===400)return undefined;throw e}
}
module.exports={createPublicacoesVivas,pelaMemoria,CAMPOS};
