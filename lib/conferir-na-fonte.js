'use strict';
// CONFERÊNCIA DA CITAÇÃO NA FONTE DO TRIBUNAL (sem IA).
// Para cada súmula, tema e julgado da peça: existe? tribunal, órgão, relator e data batem? O trecho entre
// aspas é igual ao texto oficial? Só há três respostas:
//   confere         tudo o que a peça afirma e a fonte traz é igual;
//   difere          a fonte foi lida e mostra outra coisa (mostra as duas);
//   nao_confirmado  a fonte não respondeu, não tem esse julgado ou não traz esse trecho. Nunca vira palpite.
const {extrairCitacoes}=require('./citation-audit');
const {slugDoOrgao,ORGAOS,norm}=require('./stj-dados-abertos');
const CLASSES_STF=new Set(['RE','ARE','ADI','ADPF','ADC','AI']);
const ASPAS=/“([^”]{25,4000})”|"([^"]{25,4000})"|«([^»]{25,4000})»/g;
const TIPOS=new Set(['julgado','sumula','tema']);
const digitos=s=>String(s||'').replace(/\D/g,'');
const br=d=>String(d||'').replace(/^(\d{4})-(\d{2})-(\d{2}).*$/,'$3/$2/$1');
const MESES=['janeiro','fevereiro','marco','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const DATA=String.raw`(\d{1,2})(?:[\/.-](\d{1,2})[\/.-]|\s*(?:º|°)?\s+de\s+([A-Za-zçÇ]+)\s+de\s+)(\d{4}|\d{2})\b`;
function lerData(m,i=1){
  if(!m)return null;
  const mes=m[i+1]?Number(m[i+1]):MESES.indexOf(norm(m[i+2]))+1,ano=m[i+3].length===2?'20'+m[i+3]:m[i+3];
  return mes>=1&&mes<=12?ano+'-'+String(mes).padStart(2,'0')+'-'+m[i].padStart(2,'0'):null;
}
const MAIUSC=String.raw`[A-ZÀ-Ý][A-Za-zÀ-ÿ'.]*`;
const NOME=String.raw`(`+MAIUSC+String.raw`(?:\s+(?:(?:de|da|do|dos|das|e)\s+)?`+MAIUSC+String.raw`){1,6})`;
const RX_RELATOR=new RegExp(String.raw`\b(?:[Rr]el(?:ator(?:a|ia)?)?|REL(?:ATOR(?:A)?)?)\b\.?\s*(\(?(?:p\/|para)\s*(?:o\s+)?[Aa]c[óo]rd[ãa]o\)?)?\s*:?\s*(?:d[oa]\s+)?(?:[Mm]in(?:istr[oa])?|MIN(?:ISTR[OA])?)?\b\.?\s*`+NOME);
const semCauda=n=>String(n).replace(/\s+(?:DJe?N?|TURMA|SEÇÃO|SECAO|JULGADO|CORTE)\b.*$/i,'').replace(/[.\s]+$/,'');
const RX_ORGAO=/\b(?:Corte Especial|CORTE ESPECIAL|(?:[1-6]\s*[ªa]|Primeira|Segunda|Terceira|Quarta|Quinta|Sexta|PRIMEIRA|SEGUNDA|TERCEIRA|QUARTA|QUINTA|SEXTA)\s+(?:Turma|TURMA|Seção|SEÇÃO))/;
const orgaoDe=z=>{const o=(z.match(RX_ORGAO)||[])[0];return o&&slugDoOrgao(o)?ORGAOS[slugDoOrgao(o)]:null};
// Ponto que termina a frase, e não abreviatura ("Rel. Min.", "j. 15.09"), nem ponto entre dados da própria referência.
const FIM_FRASE=/(?<!\b(?:[Rr]el|[Mm]in|[Dd]es|[Jj]|[Nn]|[Aa]rts?|[Pp]|[Ff]ls?|DJ|Dr|Dra))[.;]\s+(?!(?:Rel|REL|Min|MIN|Des|[Jj]ulgad|[Jj]\.|DJ|Publicad|Primeira|Segunda|Terceira|Quarta|Quinta|Sexta|Corte|[1-6]\s*ª|STJ|STF)\b)/;
// O que a peça afirma sobre a citação: dentro do mesmo parêntese, ou na mesma frase, logo depois dela.
// Nunca atravessa outra citação: dado do vizinho acusaria erro que não existe.
function alegado(texto,c,anteriorFim,proxima){
  const{ini,fim,tipo}=c,abre=texto.lastIndexOf('(',ini),dentro=abre>=0&&ini-abre<600&&!texto.slice(abre,ini).includes(')');
  let zona,antes='';
  if(dentro){
    let f=texto.length,n=0;for(let i=abre;i<Math.min(texto.length,abre+2000);i++){if(texto[i]==='(')n++;else if(texto[i]===')'&&--n===0){f=i;break}}
    zona=texto.slice(Math.max(abre,anteriorFim,texto.lastIndexOf(';',ini)),ini)+' ¦ '+texto.slice(fim,Math.min(f,proxima)).split(';')[0];
  }else{
    let depois=texto.slice(fim,Math.min(fim+400,proxima));
    const linha=depois.indexOf('\n\n');if(linha>=0)depois=depois.slice(0,linha);
    const corte=depois.search(FIM_FRASE);if(corte>=0)depois=depois.slice(0,corte+1);
    const aberto=depois.lastIndexOf('(');if(aberto>=0&&!depois.slice(aberto).includes(')'))depois=depois.slice(0,aberto);
    zona=depois;
    if(tipo==='julgado'){antes=texto.slice(Math.max(anteriorFim,ini-120),ini);const p=antes.search(/[.;:]\s[^.;:]*$/);if(p>=0)antes=antes.slice(p+1)}
  }
  zona=zona.replace(ASPAS,' ');
  const rel=zona.match(RX_RELATOR);
  return{relator:rel?semCauda(rel[2]):null,para_acordao:!!rel?.[1],orgao:orgaoDe(zona),orgao_busca:orgaoDe(antes),
    data_julgamento:lerData(zona.match(new RegExp(String.raw`(?:julgad[oa]s?(?:\s+em)?|julgamento(?:\s+em)?|\bj\.)\s*:?\s*(?:em\s+)?`+DATA,'i'))),
    data_publicacao:lerData(zona.match(new RegExp(String.raw`(?:DJe?N?|publicad[oa])\s*(?:de|em|:)?\s*`+DATA,'i'))),
    corte:/\bSTJ\b|Superior Tribunal de Justi[çc]a/.test(antes+zona)?'STJ':/\bSTF\b|Supremo Tribunal/.test(antes+zona)?'STF':null};
}
const palavras=s=>norm(s).replace(/(\d)[.](?=\d)/g,'$1').replace(/[^a-z0-9]+/g,' ').trim().split(' ').filter(Boolean);
const originais=s=>(String(s||'').replace(/(\d)[.](?=\d)/g,'$1').normalize('NFC').match(/[A-Za-zÀ-ÿ0-9]+/g)||[]);
// Diferença entre o trecho da peça e o pedaço mais parecido do texto oficial, palavra por palavra.
function compararTrecho(trecho,oficial){
  const oq=originais(trecho),os=originais(oficial),q=oq.map(norm),s=os.map(norm);
  if(q.length<4||!s.length)return{igual:false,semelhanca:0,faltam:[],sobram:[]};
  if((' '+s.join(' ')+' ').includes(' '+q.join(' ')+' '))return{igual:true,semelhanca:1,faltam:[],sobram:[]};
  if(q.length>400||s.length>12000)return{igual:false,semelhanca:0,faltam:[],sobram:[],longo:true};
  const W=s.length+1,d=new Uint16Array((q.length+1)*W);
  for(let i=1;i<=q.length;i++){d[i*W]=i;for(let j=1;j<W;j++)d[i*W+j]=Math.min(d[(i-1)*W+j-1]+(q[i-1]===s[j-1]?0:1),d[(i-1)*W+j]+1,d[i*W+j-1]+1)}
  let j=0;for(let k=1;k<W;k++)if(d[q.length*W+k]<d[q.length*W+j])j=k;
  const custo=d[q.length*W+j],faltam=[],sobram=[];
  for(let i=q.length;i>0;){const v=d[i*W+j];
    if(j>0&&v===d[(i-1)*W+j-1]+(q[i-1]===s[j-1]?0:1)){if(q[i-1]!==s[j-1]){faltam.unshift(os[j-1]);sobram.unshift(oq[i-1])}i--;j--}
    else if(v===d[(i-1)*W+j]+1){sobram.unshift(oq[i-1]);i--}else{faltam.unshift(os[j-1]);j--}}
  return{igual:false,semelhanca:1-custo/q.length,faltam,sobram};
}
// "[...]" e "(...)" cortam o trecho: cada pedaço é comparado separado.
function conferirTranscricao(trecho,oficial){
  const pedacos=String(trecho).split(/\[?\(?(?:\.{3,}|…)\)?\]?/).filter(p=>palavras(p).length>=4);
  const r=pedacos.map(p=>({p,...compararTrecho(p,oficial)}));
  if(!r.length)return{situacao:'curto'};
  if(r.every(x=>x.igual))return{situacao:'igual'};
  const pior=r.filter(x=>!x.igual).sort((a,b)=>b.semelhanca-a.semelhanca)[0];
  return pior.semelhanca>=0.6?{situacao:'alterado',faltam:pior.faltam,sobram:pior.sobram}:{situacao:'nao_achado'};
}
function transcricoes(texto,citas){
  const aspas=[...texto.matchAll(ASPAS)].map(m=>({ini:m.index,fim:m.index+m[0].length,texto:m[1]||m[2]||m[3]})).filter(a=>palavras(a.texto).length>=5),pares=[];
  aspas.forEach((a,i)=>citas.forEach((c,k)=>{
    if(c.ini>=a.ini&&c.fim<=a.fim)return;
    const antes=a.fim<=c.ini,vao=antes?[a.fim,c.ini]:[c.fim,a.ini],dist=vao[1]-vao[0];
    if(dist<0||dist>320||citas.some((o,z)=>z!==k&&o.ini>=vao[0]&&o.fim<=vao[1]))return;
    pares.push({i,k,dist});
  }));
  const usadas=new Set(),de=new Map();
  for(const p of pares.sort((a,b)=>a.dist-b.dist)){if(usadas.has(p.i)||de.has(p.k))continue;usadas.add(p.i);de.set(p.k,aspas[p.i].texto)}
  return de;
}
// Cada citação da peça com o que ela afirma e o que transcreve.
function alegacoes(texto){
  const t=String(texto||''),bruto=[];
  for(const c of extrairCitacoes(t).filter(c=>TIPOS.has(c.tipo))){const ini=t.indexOf(c.trecho);if(ini>=0)bruto.push({...c,ini,fim:ini+c.trecho.length})}
  bruto.sort((a,b)=>a.ini-b.ini);
  const de=transcricoes(t,bruto);
  return bruto.map((c,i)=>{const depois=(bruto.slice(i+1).find(o=>o.ini>=c.fim)||{ini:t.length}).ini,antes=Math.max(0,...bruto.slice(0,i).filter(o=>o.fim<=c.ini).map(o=>o.fim));return{tipo:c.tipo,chave:c.chave,trecho:c.trecho,diz:alegado(t,c,antes,depois),transcreve:de.get(i)||null}});
}
const PARTICULAS=new Set(['de','da','do','dos','das','e','min','ministro','ministra']);
const nomes=s=>palavras(s).filter(p=>!PARTICULAS.has(p));
function mesmoNome(a,b){const x=nomes(a),y=nomes(b),[c,l]=x.length<=y.length?[x,y]:[y,x];return c.length>0&&c.every(p=>l.includes(p))}
const nomeProprio=s=>String(s||'').toLowerCase().replace(/(^|\s)(?!(?:de|da|do|dos|das|e)\s)(\S)/g,(m,a,b)=>a+b.toUpperCase());
const base=cl=>String(cl||'').trim().split(/\s+/).pop().toUpperCase().replace('.','');

function lavrou(nome,decisao){
  const p=nomes(nome),t=palavras(decisao),alvo=p.at(-1);if(!p.length||!t.length)return false;
  for(let i=0;i<t.length;i++){
    if(!/^lavr/.test(t[i])&&!(t[i]==='acordao'&&/^(para|p|o)$/.test(t[i-1]||'')&&t.slice(Math.max(0,i-4),i).some(x=>/^relator/.test(x))))continue;
    const perto=t.slice(Math.max(0,i-14),i+15);if(perto.includes(alvo)&&p.every(x=>perto.includes(x)))return true;
  }
  return false;
}
function comparar(diz,fonte,{relatorIncerto=false}={}){
  const iguais=[],diferencas=[],sem=[];
  const campo=(nome,naPeca,naFonte,ok,mostra=x=>x)=>{if(!naPeca)return;if(!naFonte){sem.push(nome);return}ok?iguais.push(nome):diferencas.push({campo:nome,na_peca:mostra(naPeca),na_fonte:mostra(naFonte)})};
  if(diz.relator){
    if(fonte.relator&&mesmoNome(diz.relator,fonte.relator))iguais.push('relator');
    // Relator para o acórdão: a base traz um nome só, e a decisão diz quem lavrou. Quem só votou com o relator não conta.
    else if(lavrou(diz.relator,fonte.decisao))iguais.push('relator');
    else if(!fonte.relator||relatorIncerto)sem.push('relator');
    else diferencas.push({campo:'relator',na_peca:diz.relator,na_fonte:nomeProprio(fonte.relator)});
  }
  campo('órgão julgador',diz.orgao,fonte.orgao,diz.orgao===fonte.orgao);
  campo('data do julgamento',diz.data_julgamento,fonte.data_julgamento,diz.data_julgamento===fonte.data_julgamento,br);
  // Disponibilização e publicação caem em dias vizinhos: até três dias não é erro.
  campo('data da publicação',diz.data_publicacao,fonte.data_publicacao,Math.abs(Date.parse(diz.data_publicacao)-Date.parse(fonte.data_publicacao))<=3*864e5,br);
  return{iguais,diferencas,sem};
}
function fechar(c,comp,oficial,fonte,obs=[]){
  let transcricao=null;
  if(c.transcreve){
    transcricao=conferirTranscricao(c.transcreve,oficial||'');
    if(transcricao.situacao==='igual')comp.iguais.push('trecho entre aspas');
    else if(transcricao.situacao==='alterado')comp.diferencas.push({campo:'trecho entre aspas',na_peca:transcricao.sobram.length?'tem a mais: '+transcricao.sobram.slice(0,12).join(' '):'sem palavra a mais',na_fonte:transcricao.faltam.length?'o texto oficial traz: '+transcricao.faltam.slice(0,12).join(' '):'sem essa parte'});
    else comp.sem.push('trecho entre aspas');
  }
  const resultado=comp.diferencas.length?'difere':comp.sem.includes('trecho entre aspas')||comp.sem.includes('relator')?'nao_confirmado':'confere';
  const motivo=resultado==='nao_confirmado'?'Existe na fonte oficial'+(comp.iguais.length?' (bate: '+comp.iguais.join(', ')+')':'')+', mas não confirmei: '+comp.sem.join(', ')+(comp.sem.includes('trecho entre aspas')?'. O trecho não está no texto oficial que a base traz; pode ser do voto':'')+'.':null;
  return{chave:c.chave,tipo:c.tipo,resultado,bate:['existe',...comp.iguais],diferencas:comp.diferencas,sem_conferir:comp.sem,motivo,observacoes:obs,fonte,transcreveu:!!c.transcreve};
}
const naoConfirmado=(c,motivo,codigo)=>({chave:c.chave,tipo:c.tipo,resultado:'nao_confirmado',codigo,bate:[],diferencas:[],sem_conferir:[],motivo,observacoes:[],fonte:null,transcreveu:!!c.transcreve});

// O texto transcrito existe, mas é de outra súmula ou de outro tema: número trocado na peça.
function acharDono(c,oficial,outros,comp){
  if(!c.transcreve||['igual','alterado'].includes(conferirTranscricao(c.transcreve,oficial).situacao))return;
  const alvo=' '+palavras(c.transcreve).join(' ')+' ',dono=outros.find(o=>o.texto&&(' '+palavras(o.texto).join(' ')+' ').includes(alvo));
  if(dono)comp.diferencas.push({campo:'número',na_peca:c.chave,na_fonte:'esse texto é o da '.replace('da ',dono.nome.startsWith('Tema')?'do ':'da ')+dono.nome});
}

// A lista do tribunal pode estar atrasada: só acuso número que não existe quando passa muito do último.
const MARGEM=100;
async function conferirSumula(c,stj){
  const m=c.chave.match(/^Súmula (Vinculante )?(\d+)(?: ([A-Z]+))?$/)||[],corte=m[1]?'STF':m[3]||c.diz.corte;
  if(m[1]||corte==='STF')return naoConfirmado(c,'O STF não oferece base aberta que o LEX consiga ler. Confira em portal.stf.jus.br.','stf');
  if(corte&&corte!=='STJ')return naoConfirmado(c,'O LEX ainda não lê as súmulas do '+corte+'.','sem_base');
  const mapa=await stj.sumulas(),s=mapa.get(m[2]);
  if(!corte){
    if(!(s&&c.transcreve&&conferirTranscricao(c.transcreve,s.texto).situacao==='igual'))return naoConfirmado(c,'A peça não diz o tribunal. Escreva STJ ou STF: há súmula '+m[2]+' em mais de um.','sem_tribunal');
  }
  const ultimo=Math.max(...[...mapa.keys()].map(Number));
  if(!s)return Number(m[2])>ultimo+MARGEM?{...naoConfirmado(c,null),resultado:'difere',diferencas:[{campo:'número',na_peca:'Súmula '+m[2]+' do STJ',na_fonte:'a última súmula na lista oficial é a '+ultimo}]}:naoConfirmado(c,'Não achei a Súmula '+m[2]+' na lista oficial do STJ, que vai até a '+ultimo+'.','nao_achado');
  const comp=comparar(c.diz,s);
  acharDono(c,s.texto,[...mapa.values()].map(x=>({nome:'Súmula '+x.numero+' do STJ',texto:x.texto})),comp);
  if(s.cancelada)comp.diferencas.push({campo:'situação',na_peca:'citada como válida',na_fonte:'súmula cancelada pelo STJ'});
  return fechar(c,comp,s.texto,{nome:'STJ, verbetes das súmulas',url:s.url,texto_oficial:s.texto});
}
async function conferirTema(c,stj){
  const[,n,sufixo]=c.chave.match(/^Tema (\d+)(?: ([A-Z]+))?$/)||[],corte=sufixo||c.diz.corte;
  if(corte==='STF')return naoConfirmado(c,'O STF não oferece base aberta que o LEX consiga ler. Confira em portal.stf.jus.br.','stf');
  if(corte&&corte!=='STJ')return naoConfirmado(c,'O LEX ainda não lê os temas do '+corte+'.','sem_base');
  const mapa=await stj.temas(),t=mapa.get(String(Number(n)));
  if(!corte&&!(t&&c.transcreve&&conferirTranscricao(c.transcreve,t.tese).situacao==='igual'))return naoConfirmado(c,'A peça não diz o tribunal. Escreva STJ ou STF: os dois têm Tema '+n+'.','sem_tribunal');
  const ultimo=Math.max(...[...mapa.keys()].map(Number));
  if(!t)return Number(n)>ultimo+MARGEM?{...naoConfirmado(c,null),resultado:'difere',diferencas:[{campo:'número',na_peca:'Tema '+n+' do STJ',na_fonte:'o último tema na lista oficial é o '+ultimo}]}:naoConfirmado(c,'Não achei o Tema '+n+' na lista oficial do STJ, que vai até o '+ultimo+'.','nao_achado');
  const principal=t.processos.find(p=>p.principal)||t.processos[0]||{},comp=comparar(c.diz,{orgao:t.orgao,relator:principal.relator,data_julgamento:t.data_julgamento,data_publicacao:t.data_publicacao},{relatorIncerto:true}),obs=[];
  acharDono(c,t.tese,[...mapa.values()].map(x=>({nome:'Tema '+x.numero+' do STJ',texto:x.tese})),comp);
  if(/cancelad/i.test(t.situacao||''))comp.diferencas.push({campo:'situação',na_peca:'citado como válido',na_fonte:'tema cancelado'});
  else if(!t.tese)obs.push('Tema sem tese firmada. Situação no STJ: '+(t.situacao||'não informada')+'.');
  else if(!/tr[âa]nsito/i.test(t.situacao||''))obs.push('Situação no STJ: '+t.situacao+'.');
  return fechar(c,comp,t.tese,{nome:'STJ, repetitivos',url:t.url,texto_oficial:t.tese||t.questao},obs);
}
async function conferirJulgado(c,stj){
  if(/^TJMG/.test(c.chave))return naoConfirmado(c,'O TJMG não oferece base aberta que o LEX consiga ler. Confira em www.tjmg.jus.br.','sem_base');
  const cl=c.chave.replace(/\s\d+(?:\/[A-Z]{2})?$/,''),n=digitos(c.chave.replace(/\/[A-Z]{2}$/,'')),uf=(c.chave.match(/\/([A-Z]{2})$/)||[])[1]||null,b=base(cl);
  if(CLASSES_STF.has(b)||c.diz.corte==='STF')return naoConfirmado(c,'O STF não oferece base aberta que o LEX consiga ler. Confira em portal.stf.jus.br.','stf');
  let rep=null,falhou=null;
  try{for(const t of (await stj.temas()).values()){const p=t.processos.find(p=>p.numero===n&&base(p.classe)===b);if(p){rep={t,p};break}}}catch(e){falhou=e}
  const orgao=c.diz.orgao||rep?.t.orgao||c.diz.orgao_busca,data=c.diz.data_julgamento||c.diz.data_publicacao||rep?.p.data_julgamento||rep?.t.data_julgamento;
  let achou={situacao:'sem_dados',consultados:[]};
  try{
    achou=await stj.acharAcordao({numero:n,orgao,data});
    // Peça com órgão ou data trocada: num repetitivo, a própria lista oficial diz onde procurar.
    if(achou.situacao!=='achado'&&rep){const o=rep.t.orgao,d=rep.p.data_julgamento||rep.t.data_julgamento;if(o&&d&&(o!==orgao||d!==data))achou=await stj.acharAcordao({numero:n,orgao:o,data:d})}
  }catch(e){falhou=e}
  const ehOutro=a=>base(a.classe)!==b&&!(c.diz.data_julgamento===a.data_julgamento&&c.diz.relator&&mesmoNome(c.diz.relator,a.relator));
  const candidatos=(achou.acordaos||[]).filter(a=>!ehOutro(a)).map(a=>({a,comp:comparar(c.diz,a)})).sort((x,y)=>x.comp.diferencas.length-y.comp.diferencas.length||y.comp.iguais.length-x.comp.iguais.length);
  const ufErrada=rep&&uf&&rep.p.uf&&rep.p.uf!==uf?{campo:'estado de origem',na_peca:uf,na_fonte:rep.p.uf}:null;
  const obs=rep?['Julgado pelo rito dos repetitivos: Tema '+rep.t.numero+' do STJ.']:[];
  if(candidatos.length){
    const{a,comp}=candidatos[0];if(ufErrada)comp.diferencas.push(ufErrada);
    if(base(a.classe)!==b)comp.diferencas.push({campo:'classe',na_peca:cl,na_fonte:a.classe});
    return fechar(c,comp,[a.ementa,a.tese,a.decisao,a.complemento,a.notas,rep?.t.tese].filter(Boolean).join('\n'),{nome:'STJ, espelhos de acórdãos',url:a.url,registro:a.registro,texto_oficial:(rep?.t.tese||a.ementa).slice(0,1200)},obs);
  }
  if(rep){
    const comp=comparar(c.diz,{orgao:rep.t.orgao,relator:rep.p.relator,data_julgamento:rep.p.data_julgamento||rep.t.data_julgamento,data_publicacao:rep.p.data_publicacao||rep.t.data_publicacao},{relatorIncerto:true});
    if(ufErrada)comp.diferencas.push(ufErrada);
    return fechar(c,comp,rep.t.tese,{nome:'STJ, repetitivos',url:rep.t.url,registro:rep.p.registro,texto_oficial:rep.t.tese},obs);
  }
  if(falhou)return naoConfirmado(c,falhou.message+' Tente de novo mais tarde.','fora_do_ar');
  if(achou.situacao==='sem_dados')return naoConfirmado(c,'A peça não traz '+[!orgao&&'o órgão julgador',!data&&'a data'].filter(Boolean).join(' nem ')+': sem isso o LEX não consegue localizar na base do STJ.','sem_dados');
  if(achou.situacao==='antes_da_base')return naoConfirmado(c,'É anterior a maio de 2022, e a base aberta do STJ começa ali.','antes_da_base');
  if(achou.situacao==='sem_arquivo')return naoConfirmado(c,'O STJ ainda não publicou o arquivo desse mês.','sem_arquivo');
  return naoConfirmado(c,'NÃO ESTÁ onde deveria: procurei nos acórdãos da '+orgao+' ('+achou.consultados.map(m=>m.split('-').reverse().join('/')).join(', ')+'). Pode ser decisão de um ministro só, órgão ou data errada, ou número que não existe.','nao_achado');
}
const FEITOS={sumula:conferirSumula,tema:conferirTema,julgado:conferirJulgado};
async function conferirNaFonte(texto,{stj,agora=Date.now,limiteMs=120000,maximo=40}={}){
  const lista=alegacoes(texto),inicio=agora(),itens=[];
  for(const[i,c]of lista.entries()){
    if(i>=maximo){itens.push(naoConfirmado(c,'A peça tem citações demais para uma conferência só.','limite'));continue}
    if(agora()-inicio>limiteMs){itens.push(naoConfirmado(c,'O tempo da consulta acabou antes desta. Mande conferir de novo.','tempo'));continue}
    try{itens.push(await FEITOS[c.tipo](c,stj))}catch(e){itens.push(naoConfirmado(c,(e.code?e.message:'Falha ao ler a fonte.')+' Tente de novo mais tarde.','fora_do_ar'))}
  }
  stj.liberar?.();
  const de=r=>itens.filter(i=>i.resultado===r).length;
  return{itens,total:itens.length,confere:de('confere'),difere:de('difere'),nao_confirmado:de('nao_confirmado'),consultado_em:new Date(agora()).toISOString()};
}
function textoDaFonte(r){
  if(!r.total)return'A peça não cita súmula, tema nem julgado.';
  const linha=i=>i.resultado==='confere'?'✓ '+i.chave+': confere ('+i.bate.join(', ')+').'+(i.observacoes.length?' '+i.observacoes.join(' '):'')+(i.transcreveu?'':' A peça não transcreve trecho entre aspas; o sentido do uso é com o advogado.')
    :i.resultado==='difere'?'⚠ '+i.chave+': DIFERE. '+i.diferencas.map(d=>d.campo+': na peça, '+d.na_peca+'; na fonte, '+d.na_fonte).join('. ')+'.':'○ '+i.chave+': não consegui confirmar. '+i.motivo;
  const ordem={difere:0,nao_confirmado:1,confere:2};
  return[...r.itens].sort((a,b)=>ordem[a.resultado]-ordem[b.resultado]).map(i=>linha(i)+(i.fonte&&i.transcreveu&&i.resultado!=='confere'&&i.fonte.texto_oficial?' Texto oficial: “'+i.fonte.texto_oficial.slice(0,500)+'”':'')+(i.fonte?' Fonte: '+i.fonte.nome+' '+i.fonte.url:'')).join('\n');
}
const resumoDaFonte=r=>[r.confere+(r.confere===1?' confere':' conferem'),r.difere+(r.difere===1?' difere':' diferem'),r.nao_confirmado+' sem confirmar'].join(', ');
module.exports={conferirNaFonte,alegacoes,conferirTranscricao,compararTrecho,textoDaFonte,resumoDaFonte,mesmoNome};
