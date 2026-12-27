'use strict';
// "Tabuão da Tora", "Lusinete", "5006900": o nome ou o número sozinho já é o pedido. Acha na carteira
// inteira sem IA, aceita plural, nome pela metade e grafia parecida (S/Z, letra trocada), e nunca escolhe
// por palpite: grafia parecida volta como "você quis dizer".
const {norm,palavras,numeros}=require('./triagem-documentos');
const {lexFixText}=require('../lex-text');
const LIGA=new Set('de da do das dos e o a os as um uma no na nos nas em com para pra pro por x vs contra sobre'.split(' '));
// Começo de pergunta que não muda o que se procura.
const PEDIDO=/^(?:lex[, ]+)?(?:por favor[, ]+)?(?:(?:me |pra mim )?(?:da|de|diz|diga|passa|passe|manda|mande|mostra|mostre|fala|fale|traz|traga|localiza|localize|acha|ache|busca|busque|procura|procure|pesquisa|pesquise|encontra|encontre|abre|abra|ver|veja|quero(?: ver| saber)?|preciso(?: ver| saber| d[aeo])?|cade|onde (?:esta|ta|anda)|como (?:esta|ta|anda|vai|estao|ficou)|qual (?:a |e a |o )?|quais (?:os |sao os )?|tem|resume|resuma|resumo d[aeo])\b[ ,:]*)+(?:(?:ai|aqui|pra mim|para mim|pra gente)\b[ ,:]*)?/;
const OBJETO=/^(?:(?:tudo|os?|as?|um|uma|d[aeo]s?|n[ao]s?|sobre|em relacao a[oa]?|(?:ultim[oa]s?|nov[oa]s?) )?\s*(?:andamentos?|situacao|status|informac(?:ao|oes)|processos?|casos?|acoes|acao|clientes?|fichas?|pastas?|numeros?|tudo)\b\s*)+/;
const LIGACAO=/^(?:(?:tudo|sobre|n[ao]s?|d[aeo]s?|os?|as?|em|com|cliente|processo|caso|sr|sra|senhor|senhora|dona)\b\.?\s*)+/;
// Assunto que tem resposta própria em outra parte do LEX.
const OUTRO=/\b(?:prazos?|intimac\w+|publicac\w+|resumo do dia|agenda|audiencias?|pericias?|tarefas?|minutas?|fila|honorarios|custas|jurisprudencia|sumula|relatorio|quant[oa]s?|credito|ajuda|menu|hoje|amanha|ontem|semana|mes|dia|noite|tarde|bom|boa|obrigad[oa]|valeu|oi|ola|ok|sim|nao|teste|certo|beleza|paradas?|parados?)\b/;
const limpo=s=>lexFixText(String(s||''));
const semVoz=w=>w.replace(/ph/g,'f').replace(/y/g,'i').replace(/w/g,'v').replace(/[zç]/g,'s').replace(/c(?=[eih])/g,'s').replace(/h/g,'').replace(/(.)\1+/g,'$1').replace(/n(?=[bp])/g,'m');
const raiz=w=>w.length>4?w.replace(/s$/,''):w;
function distancia(a,b,max){
  if(Math.abs(a.length-b.length)>max)return max+1;let ant=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){const at=[i];for(let j=1;j<=b.length;j++)at[j]=Math.min(ant[j]+1,at[j-1]+1,ant[j-1]+(a[i-1]===b[j-1]?0:1));if(Math.min(...at)>max)return max+1;ant=at}
  return ant[b.length];
}
const nomeDe=p=>limpo([p.nome,p.cliente,p.nome_completo,p.razao_social,p.nome_fantasia,p.partes,p.parte_contraria,...(Array.isArray(p.polos)?p.polos.flatMap(x=>x.partes||[]):[])].filter(Boolean).join(' '));
const digitos=v=>String(v||'').replace(/\D/g,'');

// O que a pessoa quer achar. soNome: escreveu só o nome ou o número, sem verbo.
function entender(texto){
  const cru=String(texto||'').trim();if(!cru||cru.length>160||/\n/.test(cru))return null;
  const n=cru.match(/\d[\d.\-/]{4,}\d/);
  if(n&&digitos(n[0]).length>=5&&digitos(n[0]).length<=20){
    const resto=palavras(norm(cru.replace(n[0],' ')).replace(PEDIDO,'').replace(OBJETO,'').replace(LIGACAO,'')).split(' ').filter(w=>w&&!LIGA.has(w)&&!/^(?:numero|cnj|processo|n|no)$/.test(w));
    return resto.length>1?null:{numero:digitos(n[0]),escrito:n[0],termos:[],soNome:!resto.length};
  }
  const t=norm(cru).replace(/[?!.]+$/,'').trim();if(OUTRO.test(t))return null;
  const semPedido=t.replace(PEDIDO,''),corpo=palavras(semPedido.replace(OBJETO,'').replace(LIGACAO,'')),termos=corpo.split(' ').filter(w=>w.length>1&&!LIGA.has(w)&&!/^\d+$/.test(w));
  if(!termos.length||termos.length>7||!termos.some(w=>w.length>2))return null;
  // Nome como a pessoa escreveu, para mostrar de volta.
  const escrito=cru.replace(/[?!.]+$/,'').split(/\s+/).slice(-corpo.split(' ').length).join(' ');
  return{numero:null,termos,escrito,soNome:semPedido===t};
}
function procurar(q,processos=[]){
  const ps=(Array.isArray(processos)?processos:[]).filter(p=>p&&p.id!=null);
  if(q.numero){
    const casos=ps.filter(p=>String(limpo(p.numero)+' '+(Array.isArray(p.numeros)?p.numeros.join(' '):'')).split(/[^\d.\-/]+/).some(x=>digitos(x).includes(q.numero)));
    return{casos,certeza:'numero',parecidos:[]};
  }
  const campos=ps.map(p=>{const l=[...new Set(palavras(nomeDe(p)).split(' ').filter(Boolean))];return{p,l,r:l.map(raiz)}}),T=q.termos.map(raiz);
  const tem=(c,t)=>c.r.some(w=>w===t||(t.length>=4&&w.startsWith(t)));
  const inteiros=campos.filter(c=>T.every(t=>tem(c,t)));
  // O nome pode estar mais curto na ficha ("Tabuão" para "Tabuão da Tora"): entram as fichas com a palavra
  // que mais distingue, desde que ela seja rara na carteira.
  // e que tenham só ela no título ("Tabuão — Recursos") ou outra parte em comum com a que bateu inteira: senão "Marcos Souza" traria todo Marcos.
  let parciais=[];const so=c=>/\s[—–-]\s/.test(limpo(c.p.nome))&&raiz(palavras(limpo(c.p.nome).split(/\s[—–-]\s/)[0]))===T[0];
  const vezes=w=>campos.filter(c=>c.r.includes(w)).length;
  if(T.length===2&&T[0].length>=6&&campos.filter(c=>tem(c,T[0])).length<=10){
    const comum=new Set(inteiros.flatMap(c=>c.r).filter(w=>w.length>=5&&!T.some(t=>w.startsWith(t))&&vezes(w)<=30));
    parciais=campos.filter(c=>tem(c,T[0])&&!inteiros.includes(c)&&(!inteiros.length||so(c)||c.r.some(w=>comum.has(w))));
  }
  if(inteiros.length)return{casos:[...inteiros,...parciais].map(c=>c.p),inteiros:inteiros.length,certeza:'nome',parecidos:[]};
  // Grafia parecida: mesmo som ou uma letra trocada (duas em palavra comprida). Sempre como pergunta.
  const perto=(c,t)=>{const s=semVoz(t);return c.r.some(w=>w.length>=4&&t.length>=4&&(semVoz(w)===s||distancia(w,t,t.length>=8?2:1)<=(t.length>=8?2:1)))};
  const parecidos=campos.filter(c=>T.every(t=>t.length<4||tem(c,t)||perto(c,t)));
  const quase=parecidos.length?parecidos:parciais.length?parciais:T.length>2?campos.map(c=>({c,n:T.filter(t=>t.length>=4&&(tem(c,t)||perto(c,t))).length})).filter(x=>x.n>=2&&x.n>=T.length-1).map(x=>x.c):[];
  return{casos:[],certeza:null,parecidos:quase.map(c=>c.p)};
}
const CNJ=/\d{7}-?\d{2}\.?\d{4}\.?\d\.?\d{2}\.?\d{4}/g;
const numerosDe=p=>[...new Set((limpo(p?.numero).match(CNJ)||[]).map(n=>digitos(n).replace(/(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})/,'$1-$2.$3.$4.$5.$6')))];
const caso=p=>limpo(p?.nome||p?.partes||p?.numero||'caso sem nome').slice(0,90),corta=(s,n)=>{const t=String(s||'').trim();return t.length>n?t.slice(0,t.lastIndexOf(' ',n)>n/2?t.lastIndexOf(' ',n):n).trim()+'…':t};
function linhaCaso(p,i){
  const n=numerosDe(p),onde=limpo(p.vara||p.tribunal||'');
  return(i+1)+'. '+caso(p)+', '+(n.length?n[0]+(n.length>1?' e mais '+(n.length-1):''):'sem número completo na ficha')+(onde?', '+onde:'')+'.';
}
// Palavra solta que não é nome de ninguém: a frase não era busca.
const COMUM=new Set(('faz faca fazer feito quero quer queria preciso precisa pode posso manda mande mandar mensagem mensagens ajuda ajudar cria criar gera gerar escreve escrever liga ligar avisa avisar '+
  'responde responder resposta explica explicar porque por quando que quem qual onde como isso isto aquilo esse essa este esta estou estao ta to voce voces vc vcs eu ele ela eles elas nos mim meu minha seu sua me te se '+
  'funciona funcionar funcionando arruma arrume arrumar conserta falar fala falou conversar dizer entendi entendeu entende saber sei muito muita mais menos demais bem mal legal massa top show joia blz '+
  'hora horas sao foi ser era vamos vai vou indo agora depois antes ja ainda tambem taxa juros valor preco conta contas dinheiro perfeito otimo otima pronto feliz natal obg vlw nada algo alguma algum coisa '+
  'coisas gente pessoal amigo amiga deus certeza errado errada erro problema problemas parou parado nenhum nenhuma lembrete lembrar favor desculpa calma espera esperar continua continuar para cancela cancelar '+
  'novidade novidades aberto abertos processos processo cliente clientes todos todas tudo').split(' '));
const pareceNome=q=>!!q.numero||(q.termos.length>0&&q.termos.length<=5&&q.termos.some(w=>w.length>=3)&&!q.termos.some(w=>COMUM.has(w)||!/[aeiouy]/.test(w)));
// O que uma secretária diria do processo: número, onde está, última publicação, o que fazer e prazo.
async function contar(p,{resumoProcesso=null,exigencias=null}={}){
  const Pipeline=require('./office-pipeline'),Passagens=require('./passagens'),Prazo=require('./prazo-conversa'),A=require('./andamentos'),{NOME_SETOR}=require('./triagem-documentos');
  const s=Pipeline.stageOf(p),n=numerosDe(p),l=[caso(p)+' está em '+NOME_SETOR[s]+'.',''];let r=null;
  if(typeof resumoProcesso==='function')for(const cnj of n.slice(0,4)){const x=await Promise.resolve().then(()=>resumoProcesso(cnj)).catch(()=>null);if(x?.publicacoes?.length&&(!r||x.publicacoes[0].data>r.publicacoes[0].data))r=x}
  const semProcesso=!n.length&&!p.numero&&['cadastro','iniciais'].includes(s);
  if(semProcesso)l.push('- Processo: ainda não protocolado.');else l.push('- Número: '+(n.length?n.join(', '):'incompleto na ficha'+(p.numero?' ('+limpo(p.numero)+')':''))+'.');
  const onde=limpo([p.vara,p.tribunal].filter(Boolean).join(', '));if(onde)l.push('- Onde está: '+onde+'.');
  if(r){const x=r.publicacoes[0];l.push('- Última publicação: '+Prazo.br(x.data)+(x.titulo?', '+x.titulo.charAt(0).toLowerCase()+x.titulo.slice(1):'')+'.');
    const f=(r.secoes||[]).find(y=>y.id==='o_que_fazer')?.linhas?.[0]?.texto;if(f)l.push('- O que fazer: '+corta(f,260))}
  else if(!semProcesso)l.push('- Última publicação: nenhuma no Diário lido pelo LEX.');
  if(p.prazoReal)l.push('- Prazo confirmado: '+Prazo.br(Prazo.civil(p.prazoReal)||p.prazoReal)+'.');else l.push('- Prazo: '+(p.prazo?p.prazo+', anotado, sem confirmação oficial.':'nenhum anotado.'));if(semProcesso&&!p.prazo&&!p.prazoReal)l.pop();
  const u=A.ultimosAndamentos(p,1)[0];if(u&&!(r&&u.origem==='djen'))l.push('- Último andamento: '+limpo(corta((A.dataLegivel(u)||u.data||'')+' '+A.textoDoAndamento(u),200)));
  const pas=(p.passagens||[])[0];if(pas)l.push('- Última passagem: '+corta(Passagens.linha(pas),220));
  if(s==='cadastro')l.push('- Cadastro: '+require('./cadastro-conversa').texto(p,exigencias).split('\n')[0]);
  return{texto:l.join('\n').replace(/([^.])\.\.(?=\n|$)/g,'$1.'),resumo:r};
}
// Mesma busca para o chat do aplicativo, onde a resposta é só texto. null: a frase não era busca.
async function responderTexto(texto,processos,opcoes={}){
  const q=entender(texto);if(!q)return null;const r=procurar(q,processos),dito='"'+q.escrito+'"';
  if(r.casos.length===1)return(await contar(r.casos[0],opcoes)).texto;
  if(r.casos.length)return'Achei '+r.casos.length+' processos com '+dito+'. Escreva o número do que você quer ver.\n\n'+r.casos.slice(0,8).map(linhaCaso).join('\n')+(r.casos.length>8?'\n\nMostro os oito primeiros.':'');
  if(!pareceNome(q))return null;
  if(r.parecidos.length)return'Não achei '+dito+' com essa grafia. Você quis dizer:\n\n'+r.parecidos.slice(0,6).map(linhaCaso).join('\n');
  return'Não achei '+dito+' na carteira'+(q.numero?'.':', nem com grafia parecida.')+' Mande "cadastre o processo" com o número inteiro que eu crio a ficha.';
}
module.exports={linhaCaso,pareceNome,contar,responderTexto,entender,procurar,numerosDe,limpo,numeros};
