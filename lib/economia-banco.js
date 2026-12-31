'use strict';
// =====================================================================
// FRANQUIA GRÁTIS DO BANCO: MEDIR, PARAR DE INSISTIR E AVISAR
// ---------------------------------------------------------------------
// O banco (Supabase, plano grátis) entrega 5 GB por mês. Passou disso, recusa TUDO com o código 402 até o mês da conta virar.
// Aconteceu em 18/10 e em 30/12/2026, e nas duas vezes o LEX ficou parado calado: todo alarme dele começava lendo o banco.
// Aqui:
//  - conta o que cada pedido trouxe, por tabela e por dia, e guarda no próprio banco (sobrevive a reinício);
//  - avisa a 60%, 80% e 95% da franquia, e quando o ritmo do dia não fecha o mês;
//  - recusou com 402: para de insistir (de 1 a 10 minutos entre tentativas) e avisa o titular sem depender do banco;
//  - voltou: avisa e chama quem precisa se refazer (aoVoltar).
// A conta é a do LEX. A oficial, a que vale para o banco, é a do painel do Supabase e pode ser um pouco diferente.
// =====================================================================
const CHAVE='lex_consumo_banco',FRANQUIA=5e9,DEGRAUS=[95,80,60],ESPERA_MIN=60*1000,ESPERA_MAX=10*60*1000;
const FMT_DIA=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'});
const FMT_QUANDO=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const dia=ms=>FMT_DIA.format(new Date(ms)),br=d=>d.slice(8,10)+'/'+d.slice(5,7);
const quando=ms=>FMT_QUANDO.format(new Date(ms)).replace(',',' às');
const hora=ms=>Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(new Date(ms)));
const gb=n=>(n/1e9).toFixed(2).replace('.',',')+' GB';
const ultimoDia=(a,m)=>new Date(Date.UTC(a,m,0)).getUTCDate();
// Quando o mês da conta começou e quando vira. Mês mais curto que o dia da conta: vale o último dia dele.
function ciclo(hoje,diaDaConta){
  const [a,m,d]=hoje.split('-').map(Number),em=(x,y)=>{const n=new Date(Date.UTC(x,y-1,1)),A=n.getUTCFullYear(),M=n.getUTCMonth()+1;return A+'-'+String(M).padStart(2,'0')+'-'+String(Math.min(diaDaConta,ultimoDia(A,M))).padStart(2,'0')};
  const deste=em(a,m);return hoje>=deste?{de:deste,vira:em(a,m+1)}:{de:em(a,m-1),vira:deste};
}
const dias=(de,ate)=>Math.round((Date.parse(ate+'T12:00:00Z')-Date.parse(de+'T12:00:00Z'))/864e5);

function createEconomiaBanco({now=()=>Date.now(),franquia=FRANQUIA,diaDaConta=2,log=()=>{},vivas=null}={}){
  const D=Number.isInteger(diaDaConta)&&diaDaConta>=1&&diaDaConta<=31?diaDaConta:2;
  // O que ainda não foi guardado no banco, e o total do mês como o banco o conhece.
  let novo={total:0,dias:{},tabelas:{}},guardado=null,pausa=null,sonda=false,mudou=[];
  function medir({table,bytes}){
    const n=Number(bytes)||0,h=dia(now());if(n<=0)return;
    novo.total+=n;novo.dias[h]=(novo.dias[h]||0)+n;novo.tabelas[table]=(novo.tabelas[table]||0)+n;
  }
  // Várias recusas chegam juntas (pedidos que já estavam a caminho): só a tentativa de volta aumenta a espera.
  function recusou(eSonda){
    const t=now();
    if(!pausa){pausa={desde:t,espera:ESPERA_MIN,ate:t+ESPERA_MIN,avisos:{}};log('[Banco] recusou por franquia (402). Paro de insistir e tento de novo aos poucos.')}
    else if(eSonda){pausa.espera=Math.min(ESPERA_MAX,pausa.espera*2);pausa.ate=t+pausa.espera}
  }
  function atendeu(){
    if(!pausa)return;
    const era=pausa;pausa=null;log('[Banco] voltou a atender. Parado desde '+quando(era.desde)+'.');
    mudou.push({desde:era.desde,avisado:Object.keys(era.avisos).length>0});
  }
  // Fica na frente do banco. Não muda pedido nem resposta: só deixa de mandar o que já se sabe que vai voltar recusado.
  function proteger(request){
    const f=async(method,table,data,query,headers)=>{
      if(pausa){
        if(sonda||now()<pausa.ate)return{ok:false,status:402,body:null,erro:'Banco sem franquia; nova tentativa em instantes.'};
        sonda=true;
      }
      const eSonda=sonda&&!!pausa;
      vivas?.()?.observar(method,table,data,query);
      try{
        const r=await request(method,table,data,query,headers),st=Number(r?.status)||0;
        if(st===402)recusou(eSonda);else if(st>0&&st<500)atendeu();else if(eSonda&&pausa)pausa.ate=now()+pausa.espera;
        return r;
      }finally{if(eSonda)sonda=false;vivas?.()?.observar(method,table,data,query)}
    };
    if(request.jsonFields)f.jsonFields=true;
    return f;
  }
  const somar=(a={},b={})=>{const o={...a};for(const[k,v]of Object.entries(b))o[k]=(Number(o[k])||0)+v;return o};
  function retrato(){
    const hoje=dia(now()),c=ciclo(hoje,D),mesmo=guardado?.ciclo===c.de?guardado:null,porDia=somar(mesmo?.dias,novo.dias);
    for(const k of Object.keys(porDia))if(k<c.de)delete porDia[k];
    const total=Object.values(porDia).reduce((s,n)=>s+n,0);
    // Ritmo: o maior dos últimos dois dias inteiros. Sem dia inteiro ainda, não arrisca.
    const inteiros=Object.keys(porDia).filter(k=>k<hoje&&k>c.de).sort().slice(-2).map(k=>porDia[k]),ritmo=inteiros.length?Math.max(...inteiros):null;
    const resta=franquia-total,acaba=ritmo&&resta>0?dia(now()+Math.floor(resta/ritmo)*864e5):null;
    return{ciclo:c.de,vira:c.vira,total,franquia,pct:Math.floor(total/franquia*100),ritmo,acaba:acaba&&acaba<c.vira?acaba:null,dias:porDia,
      tabelas:Object.entries(somar(mesmo?.tabelas,novo.tabelas)).sort((a,b)=>b[1]-a[1]).slice(0,6).map(([tabela,bytes])=>({tabela,bytes})),parado:pausa?{desde:new Date(pausa.desde).toISOString()}:null};
  }
  // Soma o que falta e guarda. Falhou: nada se perde, vai na próxima.
  async function guardar(records){
    const levar=novo;novo={total:0,dias:{},tabelas:{}};
    try{
      const c=ciclo(dia(now()),D);
      guardado=await records.change(CHAVE,cur=>{
        const base=cur?.ciclo===c.de?cur:{ciclo:c.de,avisos:{}},d=somar(base.dias,levar.dias);for(const k of Object.keys(d))if(k<c.de)delete d[k];
        return{ciclo:c.de,vira:c.vira,dias:d,tabelas:somar(base.tabelas,levar.tabelas),avisos:base.avisos||{},em:new Date(now()).toISOString()};
      });
      return true;
    }catch(e){novo={total:novo.total+levar.total,dias:somar(levar.dias,novo.dias),tabelas:somar(levar.tabelas,novo.tabelas)};log('[Banco] consumo não guardado agora: '+e.message);return false}
  }
  function createVigia({records,notify,semBanco=null,aoVoltar=async()=>{},intervalMs=60*1000,guardarMs=30*60*1000}={}){
    let rodando=false,timer=null,guardadoEm=0;
    const avisar=async t=>{try{return(await notify(t))===true}catch{return false}};
    async function tick(){
      if(rodando)return;rodando=true;
      try{
        const t=now(),h=hora(t),deDia=h>=7&&h<=21;
        while(mudou.length){
          const v=mudou[0];
          try{await aoVoltar(v)}catch(e){log('[Banco] ao voltar: '+e.message)}
          if(v.avisado&&!await avisar('O LEX voltou a ler o banco. Ficou parado desde '+quando(v.desde)+'. Agora leio no Diário o que saiu nesse intervalo e mando os avisos que ficaram para trás.'))log('[Banco] aviso de volta não entregue');
          mudou.shift();
        }
        if(pausa){
          const p=pausa,hoje=dia(t),c=ciclo(hoje,D);
          // A primeira recusa pode ser passageira: dois minutos antes de avisar. Depois, uma vez por dia enquanto durar.
          if(deDia&&t-p.desde>=2*60*1000&&!p.avisos[hoje]&&await avisar('Atenção: o banco do LEX parou de atender em '+quando(p.desde)+', porque a franquia grátis do mês acabou. '
            +'Enquanto isso o LEX não guarda nada e pode falhar nos lembretes. Confira as intimações em comunica.pje.jus.br, pela OAB. '
            +'Ele volta sozinho quando o mês da conta virar, por volta de '+br(c.vira)+'. Eu aviso.'))p.avisos[hoje]=true;
          if(typeof semBanco==='function')try{await semBanco({desde:p.desde})}catch(e){log('[Banco] leitura sem o banco: '+e.message)}
          return;
        }
        if(t-guardadoEm>=guardarMs&&(novo.total>0||!guardado)){if(await guardar(records))guardadoEm=t;else return}
        if(!guardado||!deDia)return;
        const r=retrato(),ja=guardado.avisos||{},degrau=DEGRAUS.find(x=>r.pct>=x&&!DEGRAUS.some(y=>y>=x&&ja['p'+y]));
        const ritmo=!degrau&&r.acaba&&r.pct>=10&&!ja.ritmo;
        if(!degrau&&!ritmo)return;
        const texto='Atenção: o LEX já usou '+gb(r.total)+' dos '+gb(franquia)+' grátis do banco neste mês ('+r.pct+'%). A conta zera em '+br(r.vira)+'. '
          +(r.acaba?'No ritmo de hoje, acaba em '+br(r.acaba)+', antes de zerar, e aí o LEX para. Peça ao Claude para ver o que está gastando.':'No ritmo de hoje, dá até lá.');
        if(await avisar(texto))guardado=await records.change(CHAVE,cur=>({...(cur||{}),avisos:{...(cur?.avisos||{}),[degrau?'p'+degrau:'ritmo']:new Date(t).toISOString()}}));
      }catch(e){log('[Banco] vigia: '+e.message)}
      finally{rodando=false}
    }
    function start(){if(timer)return;timer=setInterval(tick,intervalMs);timer.unref?.()}
    function stop(){clearInterval(timer);timer=null}
    return{tick,start,stop};
  }
  return{medir,proteger,retrato,createVigia,parado:()=>!!pausa};
}
module.exports={createEconomiaBanco,ciclo,dias,CHAVE,FRANQUIA};
