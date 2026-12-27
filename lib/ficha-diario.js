'use strict';
// Fichas criadas em massa a partir do Diário (lib/carteira-diario.js). São centenas, e quem cuida delas é a
// tela "O que fazer". Sem isto, as rotinas feitas para uma carteira pequena mandariam centenas de avisos de
// "processo parado", leriam centenas de processos por dia no Datajud e poriam a carteira inteira em cada
// conversa com a IA. A ficha passa a ser cuidada como as outras quando alguém marca acompanhar=true.
const soDoDiario=p=>p?.origem_cadastro==='diario'&&p.acompanhar!==true;
const simples=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
const COMUNS=new Set('processo processos cliente clientes prazo prazos inss instituto nacional seguro social sobre qual quais como para pela pelo esse essa este esta tem fazer quero preciso andamento sentenca pericia audiencia publicacao publicacoes diario hoje amanha silva santos souza sousa oliveira pereira'.split(' '));
// O que vai para a conversa: a carteira cuidada à mão inteira e, das fichas do Diário, só as que o texto cita
// (pelo nome ou pelo número). Diz quantas ficaram de fora, para a IA não concluir que não existem.
function recortar(processos,texto,{max=60}={}){
  const l=Array.isArray(processos)?processos:[];if(l.length<=max)return{processos:l,fora:0};
  const t=simples(texto),dig=(String(texto||'').match(/\d[\d.\-]{5,}/g)||[]).map(x=>x.replace(/\D/g,'')),palavras=[...new Set(t.split(/[^a-z0-9]+/).filter(w=>w.length>3&&!COMUNS.has(w)))];
  const nota=p=>{const n=simples([p.nome,p.cliente].join(' ')),c=String(p.numero||'').replace(/\D/g,'');return(dig.some(d=>c.includes(d))?10:0)+palavras.filter(w=>n.includes(w)).length};
  const meus=l.filter(p=>!soDoDiario(p)),achados=l.filter(soDoDiario).map(p=>[nota(p),p]).filter(x=>x[0]>0).sort((a,b)=>b[0]-a[0]).map(x=>x[1]);
  const vai=[...meus,...achados.slice(0,Math.max(10,max-meus.length))].slice(0,Math.max(max,meus.length));
  return{processos:vai,fora:l.length-vai.length};
}
const avisoFora=n=>n?'\n(Há mais '+n+' processos no LEX que não estão nesta lista. Não diga que um processo não existe: peça o nome ou o número.)':'';
// Tela antiga aberta num aparelho marcava "urgente" em centenas de fichas do Diário de uma vez, só pelos dias
// sem publicação, e gravava. Mudança em massa assim não é de pessoa: o servidor mantém o que estava.
function semUrgenciaEmMassa(atuais,novas,{max=10}={}){
  const era=new Map((atuais||[]).filter(p=>soDoDiario(p)&&p.status==='ATIVO').map(p=>[String(p.id),p]));
  const viraram=(novas||[]).filter(p=>p?.status==='URGENTE'&&era.has(String(p.id)));if(viraram.length<=max)return 0;
  for(const p of viraram)p.status='ATIVO';return viraram.length;
}
module.exports={soDoDiario,recortar,avisoFora,semUrgenciaEmMassa};
