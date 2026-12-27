'use strict';
// =====================================================================
// RESUMO DO PROCESSO, COMO UMA SECRETÁRIA FARIA (por regra, sem IA)
// ---------------------------------------------------------------------
// Sempre na mesma ordem: O que é, Onde está, O que fazer, Se não fizer, Depois, Custas, e o aviso ao
// cliente em rascunho. Cada linha diz de onde saiu: a publicação do Diário (com a data) ou a lei (com o
// artigo). O que o Diário não trouxe aparece como "não consta nas publicações": nada é deduzido.
// Não é certidão de objeto e pé: essa quem emite é a secretaria do juízo.
// Lei conferida em 26 e 27/12/2026: Leis 9.099/1995, 10.259/2001, 9.289/1996 e 15.498/2026 no Planalto;
// Regimento da TNU no CJF; artigos do CPC no Planalto e nas páginas do TJDFT e do TJPR que os transcrevem.
// =====================================================================
const {plano,rascunho,superada,emSigilo}=require('./providencias');
const {cleanText}=require('./deadline-suggestion');
const NAO_CONSTA='Não consta nas publicações';
const AVISO='Resumo feito pelo LEX por regra, com o que saiu no Diário. Confira no texto. Não substitui a certidão de objeto e pé, que é emitida pela secretaria do juízo.';
const br=d=>/^\d{4}-\d{2}-\d{2}/.test(String(d||''))?d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4):'';
const maiuscula=s=>s?s.charAt(0).toUpperCase()+s.slice(1):s;
const lista=l=>l.length<2?l.join(''):l.slice(0,-1).join(', ')+' e '+l[l.length-1];

// Frases do texto original. "art. 5", "Dr. João", "nº 10" e "1. " não terminam frase.
function frases(texto){
  const out=[];let ini=0;
  for(const m of texto.matchAll(/[.;](?=\s)/g)){
    const antes=texto.slice(Math.max(ini,m.index-12),m.index);
    if(m[0]==='.'&&/(?:^|[\s(])(?:arts?|Drs?|Dras?|Srs?|Sras?|n|nº|MM|Exm[oa]|Av|Ed|Des|Min|p|fls?|inc|al|c|Lei n|[A-Z]|\d{1,2})$/i.test(antes))continue;
    const f=texto.slice(ini,m.index+1).trim();if(f)out.push(f);ini=m.index+1;
  }
  const f=texto.slice(ini).trim();if(f)out.push(f);
  return out;
}
const cortar=(s,n=230)=>{const t=s.replace(/^[\s\-–—•]*(?:\d{1,2}|[a-z]|[ivx]{1,4})\s*[).:–-]\s*/i,'').trim();return t.length<=n?t:t.slice(0,t.lastIndexOf(' ',n))+'…'};

// ---- Última publicação ----
// O trecho que decide, copiado da publicação: primeiro o que o juiz resolveu, depois o que ele mandou fazer,
// depois o aviso do que aconteceu. Uma regra só, para a tela e para a conversa do Telegram.
const PESO=[[6,/\b(ante o exposto|isto posto|isso posto|diante do exposto|pelo exposto|em face do exposto)\b|\b(julgo|homologo|extingo|nego provimento|dou (parcial )?provimento|nao conheco|acolho|rejeito|concedo|indefiro|antecipo)\b|(decidiu|acordam|acorda)[^.]{0,160}(provimento|conhec|acolh|rejeit)/],[5,/\b(defiro|determino|expeca-se|designo|nomeio)\b/],[4,/\bintim[a-z-]*[^.]{0,200}(para|prazo|manifest)|\bprazo( comum)? de \d|\bvista a parte|\bcite-se\b|\bfica[m]?\b[^.]{0,60}intimad/],[3,/evento: evento \d|refere-se ao seguinte evento|distribuid[oa]s?\b|publicacao de acordao|remessa para ciencia|migra(cao|do)|autos conclusos/]];
const CABECALHO=/^.*?\b(?:ATO ORDINAT[ÓO]RIO|SENTEN[ÇC]A(?: TIPO [A-Z])?|DESPACHO(?:\/DECIS[ÃA]O)?|DECIS[ÃA]O|AC[ÓO]RD[ÃA]O|CERTID[ÃA]O[A-ZÇÃÕÉÍÓÚÂÊÔ ]{0,40})\s+(?=[A-ZÀ-Ü§]|\d)/;
function trechoQueDecide(texto,max=330){
  const t=cleanText(texto||'').replace(/^\s+|\s+$/g,'');if(!t)return null;
  const fs=frases(t);let melhor=null;
  fs.forEach((f,i)=>{const p=plano(f),peso=(PESO.find(([,r])=>r.test(p))||[0])[0];if(peso&&(!melhor||peso>melhor.peso||(peso===melhor.peso&&peso>=6)))melhor={peso,i,f}});
  let s=melhor?melhor.f:t;s=s.replace(CABECALHO,'').trim();
  if(melhor&&melhor.i+1<fs.length&&s.length<90)s+=' '+fs[melhor.i+1];
  if(s.length>max){const r=PESO.map(([,x])=>x).find(x=>x.test(plano(s))),m=r?r.exec(plano(s)):null,ini=m&&plano(s).length===s.length&&m.index>60?s.lastIndexOf(' ',m.index)+1:0;s=(ini?'…':'')+s.slice(ini);if(s.length>max)s=s.slice(0,s.lastIndexOf(' ',max)).replace(/[,;:]$/,'')+'…'}
  return s||null;
}
// p: {id,data,texto,v,row}. A mais nova do processo, tratada ou não.
function ultimaPublicacao(p){
  if(!p)return null;const sigilosa=emSigilo(p.texto),trecho=sigilosa?null:trechoQueDecide(p.texto);
  return{id:p.id,data:p.data,tipo:p.row?.tipo||'Publicação',titulo:p.v?.titulo||null,trecho,sigilosa,
    frase:sigilosa?'Esta foi a última publicação no Diário, em '+br(p.data)+'. O processo corre em sigilo: o conteúdo só está nos autos, no PJe ou no eproc.':'Esta foi a última publicação no Diário, em '+br(p.data)+(trecho?': “'+trecho+'”':'.')};
}

// ---- O que é ----
const OBJETOS=[
  ['bpc','benefício assistencial (BPC/LOAS)',/\bbpc\b|\bloas\b|prestacao continuada|beneficio assistencial|amparo (social|assistencial)/],
  ['matern','salário-maternidade',/salario.?maternidade/],
  ['pensao','pensão por morte',/pensao por morte/],
  ['hibrida','aposentadoria por idade híbrida',/aposentadoria( por idade)? hibrida/],
  ['rural','aposentadoria por idade rural',/aposentadoria por idade (do trabalhador )?rural|aposentadoria rural/],
  ['idade','aposentadoria por idade',/aposentadoria por idade/],
  ['tempo','aposentadoria por tempo de contribuição',/tempo de contribuicao/],
  ['especial','aposentadoria especial',/aposentadoria especial/],
  ['pcd','aposentadoria da pessoa com deficiência',/aposentadoria d[ao] pessoa com deficiencia/],
  ['acidente','auxílio-acidente',/auxilio.?acidente/],
  ['doenca','auxílio-doença',/auxilio.?doenca|auxilio por incapacidade( temporaria)?|incapacidade temporaria/],
  ['invalidez','aposentadoria por invalidez',/aposentadoria por (invalidez|incapacidade)|incapacidade permanente/],
  ['incap','benefício por incapacidade',/beneficio( previdenciario)? por incapacidade/],
  ['reclusao','auxílio-reclusão',/auxilio.?reclusao/],
  ['alimentos','pensão de alimentos',/\balimentos\b/],
  ['interdicao','interdição',/\binterdicao\b/]
];
// Só vale o objeto escrito onde se pede, se julga ou se concede. Citação de lei e de julgado não vale.
const PEDE=/para obter|pretend|objetiv|requer|pleit|pedido|postul|conce(ss|der|dido)|restabelec|implant|acao (de|em|previdenciaria)|trata-se|condenar o inss|direito a|improcedente|procedente|remeter pericias|beneficio (concedido|deferido)|sum[uú]la do caso/;
const CITACAO=/\btema \d|sumula|\btnu\b|\bstj\b|\bstf\b|precedente|jurisprudencia|a lei n|exige, como regra|resolucao n/;
function objetoDe(pubs){
  for(const p of pubs){
    const fs=frases(p.texto).map(plano),titulo=/(?:direito (?:previdenciario|assistencial)(?: e processual civil)?|(?:\)|ementa:?) previdenciario)[ :.]([^:]{0,260})/.exec(plano(p.texto));
    const cand=[...fs.filter(f=>PEDE.test(f)&&!CITACAO.test(f)),...(titulo?[titulo[0]]:[])];
    let melhor=null;
    for(const f of cand){
      const oq=OBJETOS.filter(([,,r])=>r.test(f)).map(([id,nome])=>({id,nome}));if(!oq.length)continue;
      const peso=/para obter|pretend|objetiv|pleit|trata-se|remeter pericias|condenar o inss|requer/.test(f)?2:1;
      if(!melhor||peso>melhor.peso)melhor={peso,oq};
    }
    if(!melhor)continue;
    let ids=melhor.oq;
    const tem=x=>ids.some(o=>o.id===x);
    if(tem('hibrida')||tem('rural'))ids=ids.filter(o=>o.id!=='idade');
    if(tem('doenca')||tem('invalidez')||tem('acidente')){const inc=ids.filter(o=>['doenca','invalidez','acidente'].includes(o.id));ids=[{id:'incap',nome:inc.length>1?'benefício por incapacidade ('+lista(inc.map(o=>o.nome)).replace(/ e ([^,]*)$/,' ou $1')+')':inc[0].nome}]}
    if(ids.length>2)continue; // texto que fala de tudo não diz o pedido
    return{texto:lista(ids.map(o=>o.nome)),fonte:fonte(p)};
  }
  // Fora da previdência, vale o que o próprio juiz escreveu: "Trata-se de ação de...", o assunto ou o tipo.
  for(const p of pubs){
    const m=/\b[Tt]rata-se d[eo] ((?:a[çc][ãa]o|mandado de seguran[çc]a|execu[çc][ãa]o|embargos|cumprimento)[^.;]{0,220})/.exec(p.texto)||/ASSUNTO: ?\[([^\]]{4,120})\]/.exec(p.texto)||/TIPO DE A[ÇC][ÃA]O: ?(.{4,80}?)(?= RELATOR| [A-ZÀ-Ú]{5,} ?:)/.exec(p.texto);
    if(!m)continue;
    const t=m[1].split(/, (?:ajuizad|propost|impetrad|movid|com pedido|em que|na qual|promovid|interpost)| (?:ajuizad|propost|impetrad|movid|promovid)[oa]s? /)[0].replace(/\s+/g,' ').trim();
    if(t.length>12&&t.length<200&&!/conhecimento\/previdenci|em que se objetiva/i.test(t))return{texto:/^[A-ZÀ-Ú]/.test(t)&&!/^[A-ZÀ-Ú]{2}/.test(t)?'assunto '+t:t,fonte:fonte(p)};
  }
  return null;
}
const ORGAO=[[/instituto nacional do seguro social|\binss\b/,'o INSS'],[/^uniao\b/,'a União'],[/caixa economica/,'a Caixa Econômica Federal']];
const nomeDaParte=n=>{const p=plano(n);for(const [r,v] of ORGAO)if(r.test(p))return v;return n};
function outraParteDe(pubs,cliente,nomeBonito){
  const chave=v=>plano(v).replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim(),meu=chave(cliente?.nome||'');
  const outro=n=>{const c=chave(n);return c&&(!meu||(!c.startsWith(meu)&&!meu.startsWith(c)))&&!/^(os mesmos|usuario do sistema|ministerio publico|sigilo|segredo)/.test(c)};
  for(const p of pubs){
    const d=(Array.isArray(p.row.destinatarios)?p.row.destinatarios:[]).filter(x=>x?.nome&&['A','P'].includes(String(x.polo||'').toUpperCase())&&String(x.polo).toUpperCase()!==cliente?.polo&&outro(x.nome));
    if(d.length)return{nome:nomeDaParte(nomeBonito(String(d[0].nome).replace(/^\d+\.\s*/,'').replace(/\s*\([^)]*\)\s*$/,''))),mais:d.length-1,fonte:fonte(p)};
  }
  const R=/(?:POLO PASSIVO|R[ÉE]U|REQUERID[OA]|RECORRID[OA]|EXECUTAD[OA]|AGRAVAD[OA]|IMPETRAD[OA]|APELAD[OA])(?:\([A-Za-z]\))? ?: ?([^:]{3,90}?)(?= - INSS|\s+(?:ADVOGAD|SENTEN|DESPACH|ATO |DECIS|CPF|CNPJ|PROCURAD|Advogado|INTERESS|CLASSE|RELATOR|FINALIDADE)|\s*[(;]|$)/g;
  if(cliente?.polo!=='P')for(const p of pubs)for(const m of p.texto.slice(0,1800).matchAll(R))if(outro(m[1])&&!/^\W*$/.test(m[1]))return{nome:nomeDaParte(nomeBonito(m[1].trim())),mais:0,fonte:fonte(p)};
  // Sem o nome no cabeçalho: vale quando o texto trata o INSS como parte do processo.
  if(!cliente?.proprio)for(const p of pubs)if(/\b(conden\w+|cit[ea]\w*|cite-se|intim\w+|citacao d|em face d|contestacao d|vista a|manifestacao d|proposta d[eo] acordo (d|pel))[^.;]{0,24}\binss\b|\binss (para|devera|apresent|manifest)/.test(plano(p.texto)))return{nome:'o INSS',mais:0,fonte:fonte(p)};
  return null;
}

// ---- Onde está ----
const CADA={
  pericia:v=>'perícia marcada para '+br(v.data)+(v.hora?', às '+v.hora:''),
  pericia_sem_data:()=>'perícia marcada, falta ver o dia no processo',pericia_sem_teor:()=>'na fase da perícia, sem o teor no Diário',
  audiencia:v=>'audiência marcada para '+br(v.data)+(v.hora?', às '+v.hora:''),audiencia_sem_data:()=>'audiência marcada, falta ver o dia no processo',
  julgamento:v=>'recurso para julgar'+(v.data?', sessão de '+br(v.data):''),
  ata_favor:()=>'recurso da outra parte negado, falta sair o acórdão',ata_contra:()=>'nosso recurso negado, falta sair o acórdão',ata:()=>'recurso julgado, falta sair o acórdão',
  distribuicao:()=>'recurso ou processo distribuído, esperando o relator ou o juiz',
  acordo_homologado:()=>'acordo homologado, na fase do pagamento',acordo:()=>'proposta de acordo da outra parte, esperando a nossa resposta',
  pagamento:()=>'dinheiro depositado',rpv_conferir:()=>'na fase do pagamento, com a RPV ou o precatório para conferir',calculos:()=>'ganho, na hora de apresentar a conta',rpv_expedir:()=>'na fase do pagamento, com ordem para expedir a requisição',
  execucao_paga:()=>'execução encerrada por pagamento',impugnacao:()=>'no cumprimento, com a conta contestada pela outra parte',
  embargos:()=>'embargos de declaração decididos',sentenca_contra:()=>'sentença contra o cliente',sentenca_parcial:()=>'sentença a favor em parte',sentenca_favor:()=>'sentença a favor',extinto:()=>'extinto sem julgar o pedido',
  acordao_favor:()=>'recurso da outra parte negado pela turma ou câmara',acordao_contra:()=>'nosso recurso negado pela turma ou câmara',acordao:()=>'recurso julgado pela turma ou câmara',
  instrucao:()=>'na fase das provas, com convite para gravar os depoimentos',inicio:()=>'no começo: o juiz mandou o processo andar',emenda:()=>'no começo: falta completar a ação',
  replica_laudo:()=>'contestação e laudo juntados, esperando a nossa resposta',laudo:()=>'laudo juntado, esperando a nossa manifestação',replica:()=>'contestação juntada, esperando a nossa resposta',contrarrazoes:()=>'recurso da outra parte, esperando as contrarrazões',
  pagar:()=>'cobrança contra o cliente, com prazo para pagar',saneador:()=>'na fase das provas: o juiz deferiu perícia',depositar:()=>'o juiz mandou depositar um valor para o processo seguir',pericia_social:()=>'perícia social para ser feita em casa',
  vez_do_inss:()=>'esperando a outra parte cumprir',liminar_negada:()=>'pedido urgente negado, o processo segue',suspenso:()=>'suspenso',conclusos:()=>'com o juiz, para sentença',retorno:()=>'de volta da instância de cima',arquivamento:()=>'indo para o arquivo',sigilo:()=>'em sigilo, o Diário não traz o texto'
};
const DECISAO={sentenca_contra:'sentença contra o cliente',sentenca_parcial:'sentença a favor em parte',sentenca_favor:'sentença a favor',extinto:'processo extinto sem julgar o pedido',embargos:'embargos de declaração decididos',acordao_favor:'recurso da outra parte negado',acordao_contra:'nosso recurso negado',acordao:'recurso julgado',ata_favor:'julgamento: recurso da outra parte negado',ata_contra:'julgamento: nosso recurso negado',ata:'julgamento do recurso',acordo_homologado:'acordo homologado',execucao_paga:'execução encerrada por pagamento',liminar_negada:'pedido urgente negado'};

// ---- Perícia e audiência: o que a publicação manda o cliente fazer ----
const LEVAR=[['documento com foto',/documento[^.;]{0,40}(foto|identi)|documentos? pessoa/],['exames',/\bexames\b/],['laudos',/\blaudos? (e|medicos?|anteriores)|laudos,|e laudos|laudos e/],['atestados',/atestados/],['relatórios médicos',/relatorios/],['receitas',/receit(as|uario)/],['cópia do prontuário',/prontuario/],['imagens (raio-X, ressonância, tomografia)',/raio.?x|ressonancia|tomografia/],['CPF',/\bcpf\b/],['comprovante de residência',/comprovante de residencia/]];
function instrucoesDoDia(p){
  const fs=frases(p.texto),s=fs.map(plano),zona=s.filter(f=>/munid|\blevar\b|portar|portando|comparec|trazer/.test(f)).join(' ');
  const levar=zona?LEVAR.filter(([,r])=>r.test(zona)).map(([n])=>n):[];
  const t=plano(p.texto),a=/antecedencia( minima)? de (\d{1,3})( \([a-z ]+\))? minutos|(\d{1,3})( \([a-z ]+\))? minutos de antecedencia|chegar[^.]{0,40}?(\d{1,3})( \([a-z ]+\))? minutos antes/.exec(t);
  const outros=[];
  if(/apenas um \(?0?1?\)? ?\(?0?1?\)? ?acompanhante|apenas um[^.;]{0,12}acompanhante/.test(t))outros.push('Pode levar só um acompanhante.');
  if(/usar mascara|uso de mascara/.test(t))outros.push('Usar máscara.');
  return{levar,antes:a?Number(a[2]||a[4]||a[6]):null,outros};
}

// ---- Se não fizer ----
const LIXO=/sistema nao vincular|falso testemunho|supressao de instancia|multa diaria|responsabilidade civil|nao conhecimento da arguicao|serem desconsiderados|desobediencia/;
const RISCO_LEI={
  sentenca_contra:['A sentença fica definitiva e não dá mais para recorrer.'],sentenca_parcial:['O que faltou fica perdido: a sentença se torna definitiva.'],sentenca_favor:['Se a sentença tiver erro e ninguém pedir correção no prazo, ela vale como está.'],extinto:['O processo acaba sem julgar o pedido.'],embargos:['A decisão fica definitiva.'],acordao_contra:['A decisão da turma ou câmara fica definitiva.'],acordao:['A decisão da turma ou câmara fica definitiva.'],
  emenda:['O juiz indefere a petição inicial e o processo acaba.','CPC, art. 321, parágrafo único'],
  laudo:['Perde a vez de falar do laudo, e o juiz decide com o que está no processo.'],replica:['Perde a vez de responder à contestação.'],replica_laudo:['Perde a vez de falar da contestação e do laudo.'],contrarrazoes:['O recurso sobe sem a nossa resposta.'],
  saneador:['Perde a vez de mandar quesitos e indicar assistente técnico.','CPC, art. 465, § 1º'],depositar:['O que dependia do depósito pode não ser feito.'],pagar:['Vêm multa de 10% e honorários de 10%, e pode haver penhora.','CPC, art. 523, §§ 1º e 3º'],pericia_social:['Sem a visita, o laudo não sai.'],
  calculos:['O pagamento não começa.'],rpv_conferir:['O pagamento pode sair com valor, nome ou honorário errado.'],impugnacao:['A conta da outra parte pode prevalecer.'],acordo:['Sem resposta, o processo segue sem acordo.']
};
function riscos(p,v){
  const out=[],fs=frases(p.texto).map(f=>({f,s:plano(f)}));
  const poe=(texto)=>{if(!out.some(x=>x.texto===texto))out.push({texto,fonte:fonte(p)})};
  const perito=['pericia','pericia_sem_data','pericia_sem_teor','audiencia','audiencia_sem_data'].includes(v.regra);
  for(const {s} of fs){
    if(LIXO.test(s))continue;
    if(perito||/pericia|audiencia/.test(s)){
      if(/(nao comparec\w*|ausencia injustificada|falta injustificada|sem justific|atraso)/.test(s)&&/extin/.test(s))poe(/atraso/.test(s)&&!/nao comparec|ausencia/.test(s)?'Se chegar atrasado, a perícia pode não ser feita e o processo pode ser extinto.':'Se faltar sem justificar, o processo é extinto.');
    }
    if(perito)continue;
    if(/sob (expressa )?pena de/.test(s)&&!/\binss (para|devera)|intime-se o inss|ao inss/.test(s)){
      if(/sob pena de (indeferimento|extin)/.test(s))poe(/indeferimento da|indeferimento$/.test(s)||/indeferimento/.test(s)?'O juiz indefere a petição inicial e o processo acaba.':'O processo pode ser extinto.');
      else if(/sob (expressa )?pena de preclusao/.test(s))poe('Perde a vez de fazer isso neste processo.');
      else if(/sob pena de arquiv/.test(s))poe('O processo vai para o arquivo.');
      else if(/sob pena de multa/.test(s))poe('Vem multa. Veja no texto o valor.');
    }
  }
  if(!out.length&&RISCO_LEI[v.regra]){const [t,lei]=RISCO_LEI[v.regra];out.push({texto:t,lei:lei||'Regra geral'})}
  return out.slice(0,3);
}

// ---- Depois: o que o juiz já mandou, e o caminho normal pela lei ----
const FUTURO=/^(apos|com o transito|com a (juntada|apresentacao|resposta)|transitad|decorrid|juntad|apresentad|interpost|havendo|nao havendo|em havendo|em seguida|cumprid|sem impugna|oportunamente|oferecid|nada sendo|se interpost|com o cumprimento|em caso de|citacao do|intimacao da parte|com o decurso|na sequencia|por fim)/;
function mandados(p,v){
  const out=[],poe=t=>{if(out.length<5&&!out.some(x=>x.texto===t))out.push({texto:t,fonte:fonte(p)})},s=plano(p.texto);
  if(['pericia','pericia_sem_data','inicio','pericia_sem_teor'].includes(v.regra)){
    let m=/laudo[^.;]{0,60}?(?:em|prazo de|ate) (\d{1,3})(?: \([a-z ]+\))? dias/.exec(s);if(m)poe('O perito entrega o laudo em '+m[1]+' dias.');
    m=/cit(?:acao|e-se|ar)[^.]{0,10}(?:d?o )?(?:inss|reu)(.{0,520})/.exec(s);if(m){const d=/prazo de (\d{1,3})/.exec(m[1]);poe('O INSS é chamado para responder'+(d?', com '+Number(d[1])+' dias':'')+'.')}
    m=/(?:parte autora|autor)[^.;]{0,60}laudo[^.;]{0,60}?(?:prazo de|em) (\d{1,3})/.exec(s)||/laudo[^.;]{0,80}(?:vista|intim)[^.;]{0,60}(?:partes|autor)[^.;]{0,60}?(\d{1,3})(?: \([a-z ]+\))? dias/.exec(s);if(m)poe('Vocês têm '+Number(m[1])+' dias para falar sobre o laudo.');
    m=/proposta de acordo,? (?:de-se )?vista[^.;]{0,60}?(\d{1,3})/.exec(s);if(m)poe('Se vier proposta de acordo, são '+Number(m[1])+' dias para responder.');
    if(/conclus\w+( para (a )?sentenca)?/.test(s))poe('Depois o processo vai para o juiz decidir.');
  }
  if(!out.length)for(const f of frases(p.texto)){const x=cortar(f);if(FUTURO.test(plano(x))&&x.length>18&&!/assinad|datad|pje|publique-se|registre-se\b.*intime-se$/i.test(x))poe('“'+x.replace(/[;.]$/,'')+'”')}
  return out;
}
const L9099='Lei 9.099/1995',L10259='Lei 10.259/2001';
function caminho(regra,ramo,v){
  const jef=ramo==='jef'||ramo==='jec',tribunal=jef?'turma recursal':'tribunal';
  const rec=jef?['Recurso em 10 dias úteis',L9099+', arts. 12-A e 42']:['Apelação em 15 dias úteis','CPC, arts. 219 e 1.003, § 5º'];
  const emb=['Embargos, para corrigir omissão ou erro, em 5 dias',jef?L9099+', art. 49':'CPC, art. 1.023'];
  const contra=['Se alguém recorrer, a outra parte tem '+(jef?'10':'15')+' dias para responder',jef?L9099+', art. 42, § 2º':'CPC, art. 1.010, § 1º'];
  const pagar=ramo==='jef'?['Definitiva a decisão, o pagamento até 60 salários mínimos sai por RPV, em até 60 dias da entrega da requisição. Acima disso é precatório, ou renúncia ao que passar',L10259+', art. 17']
    :ramo==='federal'||ramo==='estadual'?['Definitiva a decisão contra a Fazenda, ela tem 30 dias para contestar a conta. A RPV é paga em até 2 meses','CPC, art. 535']:['Definitiva a decisão, pede-se o cumprimento','CPC, art. 513'];
  const particular=['Se não pagar em 15 dias, vêm multa de 10% e honorários de 10%','CPC, art. 523, § 1º'];
  switch(regra){
    case'pericia':case'pericia_sem_data':case'pericia_sem_teor':case'laudo':case'replica_laudo':case'replica':case'inicio':case'emenda':case'audiencia':case'audiencia_sem_data':case'instrucao':case'conclusos':case'liminar_negada':
      return[[jef?'Prova, resposta da outra parte, conciliação se houver, e sentença':'Resposta da outra parte, provas e sentença',jef?L9099+', arts. 27 a 29':'CPC, arts. 335, 350 e 477'],['Depois da sentença: '+rec[0].charAt(0).toLowerCase()+rec[0].slice(1),rec[1]]];
    case'sentenca_favor':return[contra,pagar];
    case'sentenca_parcial':case'sentenca_contra':case'extinto':case'embargos':return[emb,rec,['O recurso é julgado pela '+(jef?'turma recursal':'câmara ou turma do tribunal'),jef?L9099+', art. 41, § 1º':'CPC, art. 1.009']];
    case'contrarrazoes':return[['O processo sobe para '+(jef?'a turma recursal':'o tribunal')+' julgar o recurso',jef?L9099+', art. 41, § 1º':'CPC, art. 1.010, § 3º']];
    case'julgamento':case'ata_favor':case'ata_contra':case'ata':case'acordao_favor':case'acordao_contra':case'acordao':case'distribuicao':
      return ramo==='jef'?[emb,['Pedido de uniformização em 15 dias, só em questão de direito e com decisões divergentes',L10259+', art. 14, e Regimento da TNU, art. 12'],...(regra==='acordao_favor'||regra==='ata_favor'?[pagar]:[])]
        :ramo==='superior'?[emb]:[emb,['Recurso ao STJ ou ao STF em 15 dias, nos casos que a Constituição permite','CPC, art. 1.003, § 5º']];
    case'acordo_homologado':case'calculos':case'rpv_conferir':case'rpv_expedir':case'impugnacao':return[pagar];
    case'pagamento':return[['Conferir se falta diferença e, se não faltar, o juiz encerra a execução','CPC, art. 924, II']];
    case'retorno':return[ramo==='estadual'||ramo==='jec'?particular:pagar];
    default:return[];
  }
}

// ---- Custas ----
// Ramo da Justiça e rito. "Vara Cível e JEF Adjunto" atende os dois: ali quem manda é a classe.
function ramoDe({tribunal,classe,vara},textos=''){
  const t=String(tribunal||''),c=plano(classe||''),v=plano(vara||''),s=textos.slice(0,6000);
  if(/^(STJ|STF)$/.test(t))return'superior';
  if(/^TR[TE]/.test(t))return'outro';
  const juizado=/juizado especial|recurso inominado/.test(c)||/turma recursal|turmas recursais/.test(v)||(/juizado especial|unidade jurisdicional/.test(v)&&!/adjunto/.test(v))||(/cumprimento/.test(c)&&/\(jef\)|juizado especial|lei n?[ºo.]* ?10\.259/.test(s));
  if(/^TRF/.test(t))return juizado?'jef':'federal';
  if(/^TJ/.test(t))return juizado?'jec':'estadual';
  return'outro';
}
const GRAT=/gratuidade|justica gratuita|assistencia judiciaria/;
function gratuidadeDe(pubs,cliente){
  let pedida=null;
  for(const p of pubs)for(const f of frases(p.texto)){
    const s=plano(f);if(!GRAT.test(s))continue;
    const i=s.search(GRAT),perto=s.slice(Math.max(0,i-150),i+130);
    // Relato do que foi discutido em recurso não é decisão para este processo sem conferir.
    if(/questao em discussao|pressup|a comprovacao da insuf|interposto contra decis|alega|sustenta/.test(s))continue;
    const nega=/indefir|indeferi(d|r|ram|u)|\bneg(o|ada|ado|ou)\b|revog/.test(perto),da=/(^|[^n])\bdefir(o|iu)|\bdeferid|\bdeferiu|conced|concess|beneficiari|mantem-se|ratific|suspens\w+ em razao|sob o palio|gratuidade da justica deferida/.test(perto.replace(/indefer\w+|indefir\w+/g,''));
    if(cliente?.polo==='P'&&!/recurso|apelacao|agravo/.test(plano(p.row.classe)))return{estado:'conferir',fonte:fonte(p)};
    if(nega&&da&&!/ratific|concedeu/.test(s))return{estado:'conferir',fonte:fonte(p)};
    if(nega&&da)return{estado:'deferida',fonte:fonte(p)};
    if(nega)return{estado:'negada',fonte:fonte(p)};
    if(/declaracao de hipossuf|tendo em vista o pedido/.test(s)){pedida=pedida||{estado:'pedida',falta:true,fonte:fonte(p)};continue}
    if(da&&!/requer|pediu|postul[ao]u|questao em discussao/.test(perto))return{estado:'deferida',fonte:fonte(p)};
    pedida=pedida||{estado:'pedida',fonte:fonte(p)};
  }
  return pedida||{estado:'nao_consta'};
}
const TERMINADAS=['pagamento','execucao_paga','rpv_conferir','rpv_expedir','acordo_homologado','calculos','impugnacao'];
function custasDe({ramo,grat,regra,hoje}){
  const L=[],lei=(texto,l)=>L.push({texto,lei:l});
  const G={deferida:{texto:'Justiça gratuita: deferida.',fonte:grat.fonte},negada:{texto:'Justiça gratuita: negada. Confira se cabe recurso ou novo pedido.',fonte:grat.fonte},pedida:{texto:'Justiça gratuita: pedida'+(grat.falta?', e o juiz quer a declaração atualizada':', sem decisão nas publicações')+'.',fonte:grat.fonte},conferir:{texto:'O texto fala em justiça gratuita, mas não deixa claro se vale para o cliente. Confira.',fonte:grat.fonte},nao_consta:{texto:'Justiça gratuita: não consta nas publicações.',falta:true}}[grat.estado];
  const recurso=['sentenca_contra','sentenca_parcial','extinto','embargos'].includes(regra),livre=grat.estado==='deferida',nova=hoje>='2026-12-01';
  const semPagar=l=>lei('Com a justiça gratuita, não paga preparo.',l||'CPC, art. 98, § 1º');
  if(ramo==='jef'||ramo==='jec'){
    if(TERMINADAS.includes(regra))lei('Nenhuma: no juizado, a execução não tem custas, salvo má-fé ou recurso perdido.',L9099+', art. 55, parágrafo único');
    else if(/^(acord|ata|julgamento|distribuicao)/.test(regra)&&regra!=='acordo')lei('Quem recorre e perde paga custas e honorários de 10% a 20%.'+(livre?' Com a justiça gratuita, a cobrança fica suspensa.':''),L9099+', art. 55'+(livre?'; CPC, art. 98, § 3º':''));
    else lei(recurso?'Até a sentença, nenhuma.':'Nenhuma agora.',L9099+', art. 54'+(ramo==='jef'?'; '+L10259+', art. 1º':''));
    if(/^pericia|laudo/.test(regra)&&ramo==='jef')lei('A perícia é paga pela Justiça, não pelo cliente. Se o INSS perder, ele devolve.',L10259+', art. 12, § 1º');
    L.push(G);
    if(!TERMINADAS.includes(regra)&&!/^(acord|ata|julgamento|distribuicao)/.test(regra)){
      if(livre)semPagar();
      else{
        lei('Para recorrer tem preparo, pago em até 48 horas depois do recurso, sem novo aviso. Sem ele, o recurso não é julgado.',L9099+', arts. 42, § 1º, e 54, parágrafo único');
        if(grat.estado!=='negada')lei('A justiça gratuita pode ser pedida no próprio recurso, e aí não se paga antes da resposta.','CPC, art. 99, § 7º');
      }
      if(ramo==='jef'&&nova&&!livre)lei('Pagamento feito a partir de 01/01/2027 segue a tabela nova da Justiça Federal. Tire o valor na página do tribunal.','Lei 15.498/2026');
      if(ramo==='jec'&&!livre)lei('O valor sai na tabela do tribunal do estado.',null);
    }
    if(recurso)lei('Embargos não têm custo.','CPC, art. 1.023');
  }else if(ramo==='federal'){
    lei(livre?'Com a justiça gratuita, não paga custas.':'Tem custas na entrada e no recurso.',livre?'Lei 9.289/1996, art. 4º, II':'Lei 9.289/1996, art. 14');L.push(G);
    if(!livre&&nova)lei('Pagamento feito a partir de 01/01/2027 segue a tabela nova da Justiça Federal. Tire o valor na página do tribunal.','Lei 15.498/2026');
    if(!livre&&grat.estado!=='negada')lei('A justiça gratuita pode ser pedida a qualquer tempo, até no recurso.','CPC, art. 99, §§ 1º e 7º');
    lei('Embargos de declaração não têm custo.','CPC, art. 1.023');
  }else if(ramo==='estadual'){
    lei(livre?'Com a justiça gratuita, não paga custas.':'Tem custas, na tabela do tribunal do estado. O LEX não calcula sem a tabela oficial.',livre?'CPC, art. 98, § 1º':'CPC, art. 82');L.push(G);
    if(!livre)lei('O preparo é pago junto com o recurso. Se faltar, o juiz manda pagar em dobro.','CPC, art. 1.007, caput e § 4º');
    lei('Embargos de declaração não têm custo.','CPC, art. 1.023');
  }else if(ramo==='superior'){
    lei(livre?'Com a justiça gratuita, não paga custas.':'Tem custas próprias. O STJ passa a usar tabela nova em 01/01/2027: confira antes de pagar.',livre?'CPC, art. 98, § 1º':'Lei 15.498/2026');L.push(G);
  }else{L.push({texto:'O LEX ainda não tem a regra de custas desta Justiça. Confira no tribunal.',falta:true},G)}
  return L;
}

// ---- Montagem ----
const noNa=v=>{const p=plano(v).replace(/^\d+[ªaºo.]*\s*/,'');return/^(vara|turma|central|secretaria|unidade|relatoria|camara|coordenadoria|escrivania|secao|comarca|subsecao)/.test(p)?'na':/^(juizado|nucleo|gabinete|juizo|tribunal|foro)/.test(p)?'no':'em'};
const fonte=p=>({id:p.id,data:p.data,tipo:p.row.tipo||'Publicação'});
const GENERICAS=new Set(['ler','manifestar','sem_teor','andamento','migracao','sigilo']);
const PRAZO=new Set(['prazo','recurso']);
// pubs: [{row,item,v,tratada}] do mesmo processo. Devolve as seções já escritas, cada linha com a fonte.
function resumir({pubs=[],cliente=null,processo={},hoje,nomeBonito=x=>x}={}){
  const ps=pubs.map(p=>({...p,id:String(p.row.djen_id),data:String(p.row.data_disponibilizacao||'').slice(0,10),texto:cleanText(p.row.texto||'')})).sort((a,b)=>b.data.localeCompare(a.data)||b.id.localeCompare(a.id));
  if(!ps.length)return null;
  const ramo=ramoDe(processo,plano(ps.map(p=>p.texto.slice(0,1500)).join(' '))),nome=cliente?.nome||null,primeiro=nome&&!cliente.proprio?nome.split(' ')[0]:'o cliente';
  const outra=outraParteDe(ps,cliente,nomeBonito),objeto=objetoDe(ps),grat=gratuidadeDe(ps,cliente);
  const chefe=ps.find(p=>!GENERICAS.has(p.v.regra)&&CADA[p.v.regra]&&p.v.regra!=='distribuicao')||ps.find(p=>CADA[p.v.regra]&&p.v.regra!=='sigilo')||null,decisao=ps.find(p=>DECISAO[p.v.regra]);
  const S=[],sec=(id,titulo,linhas)=>S.push({id,titulo,linhas});
  const ultima=ultimaPublicacao(ps[0]);
  sec('ultima','Última publicação',[{texto:ultima.frase,fonte:fonte(ps[0])}]);
  // O que é
  const quem=nome||(cliente?.segredo?'Processo em segredo de justiça'+(cliente.com?', com '+cliente.com:cliente.no_diario?', parte '+cliente.no_diario:''):'Cliente a identificar'),contra=outra?(cliente?.polo==='P'?', em processo com ':' contra ')+outra.nome+(outra.mais?' e outros':''):'';
  const oq=[{texto:quem+contra+(objeto?', '+objeto.texto:'')+', '+(processo.vara?noNa(processo.vara)+' '+processo.vara:'vara não informada')+(processo.tribunal?' ('+processo.tribunal+')':'')+'.',fonte:(objeto||outra)?.fonte||fonte(ps[0])}];
  if(cliente?.segredo&&!nome)oq.push({texto:'O Diário não mostra o nome do cliente. Falta o escritório informar.',falta:true});
  if(!outra)oq.push({texto:'A outra parte não consta nas publicações.',falta:true});
  if(!objeto)oq.push({texto:'O pedido não consta nas publicações.',falta:true});
  for(const p of ps){const m=/valor da causa(?: de|:)? ?(?:R\$ ?)?(\d{1,3}(?:\.\d{3})*,\d{2})/i.exec(p.texto);if(m){oq.push({texto:'Valor da causa: R$ '+m[1]+'.',fonte:fonte(p)});break}}
  if(processo.classe)oq.push({texto:'Classe: '+processo.classe+'.',fonte:fonte(ps[0])});
  sec('o_que_e','O que é',oq);
  // Onde está
  const onde=[chefe?{texto:maiuscula(CADA[chefe.v.regra](chefe.v))+'.',fonte:fonte(chefe)}:{texto:'A fase não consta nas publicações. A última diz: '+ps[0].v.titulo.toLowerCase()+'.',fonte:fonte(ps[0]),falta:true}];
  if(chefe&&['pericia','inicio','pericia_sem_data'].includes(chefe.v.regra)&&/cit(acao|e-se)[^.]{0,10}(d?o )?(inss|reu)/.test(plano(chefe.texto))&&!ps.some(p=>/^(replica|laudo|sentenca|acord)/.test(p.v.regra)))onde.push({texto:'A outra parte ainda vai ser citada.',fonte:fonte(chefe)});
  if(decisao&&decisao!==chefe)onde.push({texto:'Última decisão: '+DECISAO[decisao.v.regra]+', publicada em '+br(decisao.data)+'.',fonte:fonte(decisao)});
  else if(!decisao)onde.push({texto:'Nenhuma sentença ou acórdão nas publicações lidas.'});
  sec('onde_esta','Onde está',onde);
  // O que fazer
  const laudoNovo=p=>/^pericia(_sem_data)?$/.test(p.v.regra)&&ps.some(l=>/laudo/.test(l.v.regra)&&(l.v.evento&&p.v.evento?l.v.evento>p.v.evento:l.data>p.data&&(!p.v.data||p.v.data<=l.data)));
  const abertas=ps.filter(p=>!p.tratada&&!['ciencia','tribunal'].includes(p.v.grupo)&&!laudoNovo(p)&&!ps.some(d=>d.data>p.data&&superada(p.v,d.v))),vistas=new Set(),fila=[];
  for(const p of abertas){if(vistas.has(p.v.regra))continue;vistas.add(p.v.regra);fila.push(p)}
  fila.sort((a,b)=>(a.v.passou-b.v.passou)||(b.v.agora-a.v.agora)||(!a.v.data-!b.v.data)||String(a.v.data||'').localeCompare(String(b.v.data||'')));
  const fazer=[],acao=[];
  for(const p of fila.slice(0,4)){
    const v=p.v,f=fonte(p);
    if((v.regra==='pericia'||v.regra==='audiencia')&&v.data&&!v.passou){
      const i=instrucoesDoDia(p),ato=v.regra==='pericia'?'da perícia':'da audiência';
      fazer.push({texto:'Avisar '+(primeiro==='o cliente'?primeiro:primeiro)+' '+ato+' em '+br(v.data)+(v.hora?', às '+v.hora:', falta a hora')+(v.local?', em '+v.local:', falta o endereço')+'.',...(v.anotado?{lei:'Anotado pelo escritório'}:{fonte:f}),data:v.data,quem:'escritório'});
      const cl=[i.antes?'chegar '+i.antes+' minutos antes':'',i.levar.length?'levar '+lista(i.levar):''].filter(Boolean);
      fazer.push(cl.length?{texto:maiuscula(primeiro)+' precisa '+cl.join(' e ')+'.'+(i.outros.length?' '+i.outros.join(' '):''),fonte:f,quem:'cliente'}:{texto:'O que levar não consta nas publicações.',falta:true});
      acao.push({p,extra:i});
      const outro=v.outras_datas.find(d=>PRAZO.has(d.tipo)&&d.data>=hoje);
      if(outro)fazer.push({texto:(/quesitos|assistente tecnico/.test(plano(p.texto))?'Mandar quesitos e indicar assistente técnico, se quiser, até ':'Cumprir o outro prazo do texto até ')+br(outro.data)+(outro.dias?' ('+outro.dias+' dias)':'')+(outro.data>v.data?'. Melhor antes da perícia':'')+'.',fonte:f,data:outro.data,quem:'advogado'});
      continue;
    }
    const prazo=v.data&&PRAZO.has(v.data_tipo),quando=!v.data?'':prazo?(v.passou?' O prazo parece ter vencido em '+br(v.data)+': confira se foi feito.':' Até '+br(v.data)+(v.dias?' ('+v.dias+' dias'+(v.pela_lei?', pela lei':'')+')':'')+'.'):v.passou?' A data era '+br(v.data)+': confira se foi feito.':' Dia '+br(v.data)+'.';
    fazer.push({texto:v.passo.replace(/\.$/,'')+'.'+quando+(v.agora?' Há prazo em horas ou ordem imediata: leia hoje.':''),fonte:f,data:v.data||null,quem:'advogado'});
    if(v.outro_passou)fazer.push({texto:'Outro prazo do mesmo texto era '+br(v.outro_passou)+': confira se foi cumprido.',fonte:f});
    if(v.outra_parte)fazer.push({texto:'O prazo parece ser da outra parte. Confira.',fonte:f});
    acao.push({p});
  }
  if(!fazer.length)fazer.push({texto:'Nada agora. '+(ps.some(p=>!p.tratada&&p.v.grupo==='tribunal')?'A vez é do juiz ou da outra parte.':'As publicações lidas já foram tratadas ou são só aviso.'),fonte:fonte(ps[0])});
  sec('o_que_fazer','O que fazer',fazer);
  // Se não fizer
  const alvo=acao[0]?.p||null,risco=[];for(const {p} of acao.slice(0,2))for(const r of riscos(p,p.v))if(!risco.some(x=>x.texto===r.texto))risco.push(r);
  sec('se_nao_fizer','Se não fizer',risco.length?risco.slice(0,4):[alvo?{texto:NAO_CONSTA+'.',falta:true}:{texto:'Nada pendente agora.'}]);
  // Depois
  const base=alvo||chefe||ps[0],mand=mandados(base,base.v),lei=caminho(chefe?.v.regra||base.v.regra,ramo,base.v).map(([texto,l])=>({texto:texto+'.',lei:l}));
  sec('depois','Depois',[...(mand.length?mand.map(x=>({...x,mandado:true})):[{texto:lei.length?'O juiz não escreveu o que vem depois. Pela lei:':'O que vem depois não consta nas publicações.',falta:true}]),...lei]);
  // Custas
  sec('custas','Custas',custasDe({ramo,grat,regra:chefe?.v.regra||base.v.regra,hoje}));
  // Aviso ao cliente, sempre rascunho
  let aviso=null;const a=[...acao,...(chefe&&!chefe.tratada?[{p:chefe}]:[])].find(x=>x.p.v.mensagem&&!(x.p.v.passou&&['pericia','audiencia'].includes(x.p.v.regra)));
  if(a&&!cliente?.proprio)aviso=rascunho(a.p.v.mensagem,{nome,processo:processo.numero,data:['pericia','audiencia'].includes(a.p.v.data_tipo)?a.p.v.data:null,hora:a.p.v.hora,local:a.p.v.local,levar:a.extra?.levar,antes:a.extra?.antes});
  const partes={partes:!!(nome&&outra),pedido:!!objeto,fase:!!chefe,depois:mand.length>0||lei.length>0,gratuidade:grat.estado!=='nao_consta'};
  const NOMES={partes:'a outra parte ou o nome do cliente',pedido:'o pedido',fase:'a fase',depois:'os próximos passos',gratuidade:'a justiça gratuita'};
  const falta=Object.keys(partes).filter(k=>!partes[k]).map(k=>NOMES[k]);
  return{ultima,titulo:'Resumo do processo',numero:processo.numero||null,cliente:nome,ramo,secoes:S,aviso,aviso_id:aviso?a.p.id:null,completo:!falta.length,partes,falta,publicacoes:ps.map(p=>({id:p.id,data:p.data,tipo:p.row.tipo||'Publicação',titulo:p.v.titulo})),nota:AVISO,feito_em:hoje};
}
const origem=l=>l.fonte?'Diário de '+br(l.fonte.data):l.lei||'';
function emTexto(r){
  return['RESUMO DO PROCESSO',r.numero||'',''].concat(r.secoes.flatMap(s=>[s.titulo+':',...s.linhas.map(l=>'- '+l.texto+(origem(l)?' ('+origem(l)+')':'')),'']),r.nota,'Feito em '+br(r.feito_em)+'.').join('\n').replace(/\n{3,}/g,'\n\n').trim();
}
module.exports={ultimaPublicacao,trechoQueDecide,resumir,emTexto,origem,frases,ramoDe,gratuidadeDe,objetoDe,instrucoesDoDia,custasDe,NAO_CONSTA,AVISO};
