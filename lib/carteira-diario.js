'use strict';
// =====================================================================
// CARTEIRA A PARTIR DO DIÁRIO: O QUE FAZER E QUEM É O CLIENTE
// ---------------------------------------------------------------------
// O escritório tem centenas de processos e poucos cadastrados. O Diário já diz o número, o cliente, a
// vara e o que saiu. Aqui isso vira duas coisas:
//  - o painel do que fazer: uma linha por processo em cada grupo (lib/providencias.js), a data mais
//    próxima primeiro, sem precisar cadastrar nada antes;
//  - a ficha por cliente: os processos da mesma pessoa juntos, com o que falta marcado.
// Ler não grava nada. Criar as fichas no LEX é ato do titular, não duplica processo que já existe e
// pode ser desfeito enquanto ninguém mexeu nelas.
// =====================================================================
const crypto=require('node:crypto');
const T=require('./djen-tratamento');
const Djen=require('./djen');
const {GRUPOS,superada,comDiaAnotado,lerProvidencia,rascunho,plano}=require('./providencias');
const {cnjValid,formatCnj}=require('./carteira-audit');
const {processCnjs}=require('./pje-sync');
const {tribunalFromCnj}=require('./pje-process-sync');
const {cleanText}=require('./deadline-suggestion');
const Resumo=require('./resumo-processo');
const Numeros=require('./numeros-ficha');

const REGISTRO='lex_carteira_diario',PEDIDO='lex_carteira_diario_pedido';
const CAMPOS=T.CAMPOS+',destinatarios:payload->destinatarios,classe:payload->>nomeClasse,orgao:payload->>nomeOrgao,documento:payload->>tipoDocumento';
const PODE=new Set(['admin','advogado']);
const erro=(m,status=400)=>Object.assign(new Error(m),{status});
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
// O Diário traz o endereço do documento no tribunal. Só passa o que é https e do Judiciário.
const linkDoTribunal=T.linkOficial;
// Perícia, audiência e julgamento têm cartão próprio: outro ato do mesmo processo nunca os esconde.
const DO_DIA=new Set(['pericia','pericia_sem_data','audiencia','audiencia_sem_data','julgamento']);
const digitos=v=>String(v||'').replace(/\D/g,'');

// Órgão público e nome de sistema nunca são o cliente.
const NAO_E_CLIENTE=/^(instituto nacional|uniao\b|fazenda (nacional|publica)|caixa economica|ministerio publico|defensoria|procuradoria|advocacia.geral|estado d|municipio d|distrito federal|agencia nacional|usuario do sistema|gerente executivo|chefe da agencia|central de (analise|pericia)|perit[oa]\b|justica |sigilo|segredo|instituto de (gestao )?prev|ipsm\b|ipsemg\b|igeprev\b|.*fundo de investimento em direitos creditorios)/;
const MINUSCULAS=new Set(['da','de','do','das','dos','e']);
function nomeBonito(v){
  let s=String(v||'').replace(/\s+/g,' ').replace(/ registrad[oa](?:\(a\))? civilmente como .*$/i,'').trim();
  // O Diário manda "CíVEL": maiúscula com o acento em minúscula. Volta tudo a maiúscula antes de arrumar.
  if(s&&s!==s.toUpperCase()&&s.replace(/[^\x00-\x7f]/g,'')===s.replace(/[^\x00-\x7f]/g,'').toUpperCase())s=s.toUpperCase();
  if(!s||s!==s.toUpperCase())return s;
  return s.toLowerCase().split(' ').map((w,i)=>i&&MINUSCULAS.has(w)?w:w.charAt(0).toUpperCase()+w.slice(1)).join(' ').replace(/\b(Ltda|Eireli|Epp|Me|S\/a|S\.a\.)\b/g,x=>x.toUpperCase());
}
const chaveNome=v=>plano(v).replace(/\([^)]*\)/g,' ').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
// Às vezes o Diário só lista o próprio advogado como parte, e o outro lado está no cabeçalho do texto
// ("LOJA EXEMPLO LTDA CNPJ: ...", "RÉU : FULANO"). Lê só o cabeçalho e só nome em maiúsculas.
const NOME_MAIUSCULO="[A-ZÀ-Ü][A-ZÀ-Ü0-9&.'\\/-]*(?: [A-ZÀ-Ü0-9&.'\\/-]+){1,11}";
const COM_DOCUMENTO=new RegExp('('+NOME_MAIUSCULO+') (?:CPF|CNPJ)\\s*:','g'),COM_POLO=new RegExp('(?:AUTORA?|R[ÉE]U?|EXEQUENTE|EXECUTAD[OA]|REQUERENTE|REQUERID[OA]|EMBARGANTE|EMBARGAD[OA]|AGRAVANTE|AGRAVAD[OA]|APELANTE|APELAD[OA]|RECORRENTE|RECORRID[OA]|IMPETRAD[OA])(?:\\([A-Z]+\\))? ?: ?('+NOME_MAIUSCULO+'?)(?= (?:ADVOGAD|CPF|CNPJ|R[ÉE]U?\\b|EXECUTAD|REQUERID|EMBARGAD|AGRAVAD|APELAD|RECORRID|DECIS|DESPACHO|SENTEN|ATO |INTIMA))','g');
function contrariaNoTexto(texto,meu){
  const t=cleanText(texto).slice(0,1500);
  for(const re of [COM_POLO,COM_DOCUMENTO])for(const m of t.matchAll(re)){const n=m[1].replace(/^[\s.\/-]+/,'').trim();if(n.length>4&&!meu(n)&&!/^(PODER|JUSTI|COMARCA|TRIBUNAL|ADVOGAD)/.test(n))return nomeBonito(n)}
  return null;
}
// Processo em segredo de justiça: o Diário troca o nome por iniciais, por "Sigilo" ou por "E. S. D. J." (em
// segredo de justiça). Nada disso é nome de cliente, e iniciais iguais não juntam processos: cada um fica
// separado, com o próprio número, até o escritório dizer o nome. Se outra pessoa do mesmo lado aparece com
// nome (quem representa a parte), ela serve para achar o processo na busca.
const soIniciais=v=>/^(?:[a-z]\s?\.\s?){2,}[a-z]?$|^[a-z]\.?$/.test(plano(v).trim()),ESCONDIDO=v=>/^(em |sob )?(sigilo|segredo)/.test(plano(v).trim())||/^e\.?\s?s\.?\s?d\.?\s?j\.?$/.test(plano(v).trim());
const SEGREDO='Segredo de justiça';
function emSegredo(row,{noDiario=null,com=null}={}){return{nome:null,rotulo:SEGREDO+' · '+(com||'nome a informar'),chave:'segredo-'+(digitos(row?.cnj)||String(row?.djen_id||'')),polo:null,proprio:false,conferir:true,segredo:true,no_diario:noDiario&&!ESCONDIDO(noDiario)?noDiario:null,com}}
// Nome que o escritório informou na ficha: vale sobre as iniciais do Diário.
function nomeDado(ficha){const n=String(ficha?.cliente||'').trim();return n&&!soIniciais(n)&&!ESCONDIDO(n)?{nome:n,chave:chaveNome(n),polo:null,proprio:false,conferir:false}:null}
const nomeOuSegredo=c=>c?.nome||c?.rotulo||null;
// Quem o texto diz que o advogado representa ("AGRAVADO : FULANO ADVOGADO : ..." ou "POLO ATIVO: FULANO REPRESENTANTES
// POLO ATIVO: ..."). Banco ou fundo que comprou o crédito aparece como destinatário sem ser cliente.
const COMPROU=/^banco\b|\binvestimentos?\b/;
function representado(texto,adv){
  const t=plano(cleanText(texto).slice(0,2500));
  for(const n of adv)for(const re of ['polo (?:ativo|passivo): ?([a-z\'. -]{5,90}?)(?: e outros(?: \\(\\d+\\))?)? representantes polo (?:ativo|passivo): ?'+n,': ([a-z\'. -]{5,90}?)(?: \\([^:]{2,60}\\))? advogado(?:\\(a\\))? ?: (?:[^:]{5,90} advogado(?:\\(a\\))? ?: ){0,3}'+n]){
    const m=t.match(new RegExp(re));if(m&&!soIniciais(m[1])&&!NAO_E_CLIENTE.test(chaveNome(m[1])))return m[1].trim();
  }
  return null;
}
// Quem é o cliente: o destinatário do lado do escritório. Quando o próprio advogado é parte, o caso é
// do escritório. Com gente nos dois lados o LEX mostra o nome e pede para conferir.
function clienteDe(row){
  // O STJ numera as partes ("6. FULANO (EMBARGADO)"): o número não é do nome.
  const dest=(Array.isArray(row?.destinatarios)?row.destinatarios:[]).map(d=>({nome:String(d?.nome||'').trim().replace(/^\d{1,3}\.\s+/,''),polo:String(d?.polo||'').toUpperCase()})).filter(d=>d.nome);
  const peloNome=String(row?.numero_oab)==='NOME'?chaveNome(row?.inscricao?.nome||'')||null:null,adv=Djen.advogadosDoItem({destinatarioadvogados:row?.advogados}).filter(a=>peloNome?chaveNome(a.nome)===peloNome:a.oab.replace(/^0+/,'')===digitos(row?.numero_oab).replace(/^0+/,'')).map(a=>chaveNome(a.nome)).filter(n=>n.split(' ').length>1);
  // Em segredo de justiça o Diário traz só as iniciais: servem para reconhecer o próprio advogado, com aviso para conferir.
  const iniciais=n=>n.split(' ').filter(w=>!MINUSCULAS.has(w)).map(w=>w[0]).join(''),so=v=>/^([a-z]\s?\.\s?){3,}$/i.test(plano(v).trim())?plano(v).replace(/[^a-z]/g,''):null;
  const ehMeu=d=>adv.find(n=>chaveNome(d.nome).startsWith(n))||(so(d.nome)?adv.find(n=>iniciais(n)===so(d.nome)):null);
  const meu=dest.find(ehMeu);
  if(meu){
    const contra=dest.filter(d=>d.polo!==meu.polo&&!ehMeu(d)&&!/representad[oa] por/i.test(d.nome)).map(d=>nomeBonito(d.nome.replace(/\s*\([^)]*\)\s*$/,'')));
    return{nome:nomeBonito(so(meu.nome)?ehMeu(meu).toUpperCase():meu.nome.replace(/\s*\([^)]*\)\s*$/,'')),chave:ehMeu(meu),polo:meu.polo,proprio:true,conferir:!!so(meu.nome),contraria:contra[0]||contrariaNoTexto(row?.texto,n=>adv.some(a=>chaveNome(n).includes(a))),outros:contra.slice(1,4)};
  }
  const gente=dest.filter(d=>!NAO_E_CLIENTE.test(chaveNome(d.nome))),a=gente.filter(d=>d.polo==='A'),p=gente.filter(d=>d.polo==='P'),duvida=a.length&&p.length||dest.length&&!gente.length||COMPROU.test(chaveNome((a[0]||p[0]||gente[0])?.nome||'')),prova=duvida?representado(row?.texto,adv):null,achado=prova&&gente.find(d=>chaveNome(d.nome.replace(/\s*\([^)]*\)\s*$/,''))===chaveNome(prova));
  let lado=a.length?a:p.length?p:gente;
  if(achado)lado=[achado,...gente.filter(d=>d!==achado&&d.polo===achado.polo)];
  else if(prova&&(!lado.length&&dest.length&&!dest.some(d=>ESCONDIDO(d.nome))||lado.length&&COMPROU.test(chaveNome(lado[0].nome))))lado=[{nome:prova.toUpperCase(),polo:null}];
  if(dest.length&&(!lado.length?dest.some(d=>ESCONDIDO(d.nome)):soIniciais(lado[0].nome)||ESCONDIDO(lado[0].nome))){
    const com=lado.find(d=>!soIniciais(d.nome)&&!ESCONDIDO(d.nome));
    return emSegredo(row,{noDiario:lado[0]?.nome||null,com:com?nomeBonito(com.nome.replace(/\s*\([^)]*\)\s*$/,'')):null});
  }
  if(!lado.length)return{nome:null,chave:null,polo:null,proprio:false,conferir:true};
  return{nome:nomeBonito(lado[0].nome.replace(/\s*\([^)]*\)\s*$/,'')),chave:chaveNome(lado[0].nome),polo:lado[0].polo,proprio:false,conferir:a.length>0&&p.length>0,outros:lado.slice(1,4).map(d=>nomeBonito(d.nome))};
}

const lidas=new Map(),LIDAS_MAX=6000; // a mesma publicação não é relida a cada abertura da tela
function providenciaDe(row,item,hoje,cliente=clienteDe(row)){
  const k=hoje+'|'+row.djen_id+'|'+String(row.texto||'').length+'|'+(item.prazo_proposto||'')+'|'+(item.data_marcada||'');
  let v=lidas.get(k);
  if(!v){v=lerProvidencia(row,item,{hoje,cliente});if(lidas.size>=LIDAS_MAX)lidas.delete(lidas.keys().next().value);lidas.set(k,v)}
  return v;
}
const dias=(de,ate)=>Math.round((Date.parse(ate+'T12:00:00Z')-Date.parse(de+'T12:00:00Z'))/864e5);
// Dentro do grupo: o que está sem o dia (perícia, audiência), depois a data mais próxima. No que já passou, a mais recente vem
// antes: é a que ainda tem mais chance de conserto.
function ordem(grupo){
  return(a,b)=>{
    if(!a.data&&!b.data&&a.agora!==b.agora)return a.agora?-1:1;
    if(a.correr!==b.correr)return a.correr?-1:1;
    if(!!a.data!==!!b.data)return a.data?-1:1;
    if(a.data&&a.data!==b.data)return(a.data<b.data?-1:1)*(grupo==='conferir'?-1:1);
    return String(b.saiu||'').localeCompare(String(a.saiu||''))||a.k.localeCompare(b.k);
  };
}

async function montarPainel(deps={},{now=new Date()}={}){
  const hoje=T.ymdSP(now);
  const [lista,estado,contatos]=await Promise.all([
    T.listarPendentes(deps,{now,campos:CAMPOS,comLinha:true,janelaDias:120}),
    deps.processStore?.read?.().catch(()=>null)??null,
    require('./contatos').listar(deps.records).catch(()=>[])
  ]);
  const processos=estado?.processes||[],fichasDoCaso=Numeros.casosDasFichas(processos);
  const {donos,repetidas}=Numeros.donosDosNumeros(processos,[...new Set([...lista.linhas.values()].map(r=>digitos(r.cnj)).filter(c=>c.length===20))]);
  const porCnj=new Map([...donos].map(([c,d])=>[c,d.ficha]));
  let antigo=null;try{const a=(await deps.records.read('lex_diario_antigo'))?.value;if(a?.status)antigo={status:a.status,lido_desde:a.lido_desde||null,lidas:a.lidas||0,fichas_novas:a.fichas_novas||0,nao_lidas:a.nao_lidas?.length||0}}catch{/* sem leitura antiga */}
  const desde=antigo?.lido_desde||[...lista.linhas.values()].map(r=>String(r.data_disponibilizacao||'')).filter(Boolean).sort()[0]||null;
  const telefones=new Map(contatos.filter(c=>c?.nome&&digitos(c.telefone)).map(c=>[chaveNome(c.nome),digitos(c.telefone)]));
  const itens=new Map([...lista.pendentes,...lista.tratadas].map(i=>[i.djen_id,i])),pendente=new Set(lista.pendentes.map(i=>i.djen_id));
  const casos=new Map(),cartoes=new Map(),laudos=new Map(),decisoes=new Map(),datasDoNome=new Map();
  for(const [id,row] of lista.linhas){
    const item=itens.get(id);if(!item)continue;
    const cnj=digitos(row.cnj),chave=cnj.length===20?cnj:'pub-'+id,cli=clienteDe(row),ficha=porCnj.get(cnj)||null;
    // Achada só pelo nome e de processo que o LEX não conhece: pode ser de outra pessoa com o mesmo nome.
    // Não entra no que fazer nem em Clientes antes de alguém dizer que é nosso; a data vai junto na pergunta.
    if(item.achada_pelo_nome&&!ficha){const v=providenciaDe(row,item,hoje,cli);if(cnj.length===20&&v.data&&v.data>=hoje&&!v.passou&&!(datasDoNome.get(cnj)?.data<=v.data))datasDoNome.set(cnj,{data:v.data,titulo:v.titulo});continue}
    let caso=casos.get(chave);
    if(!caso){caso={cnj:cnj.length===20?cnj:null,numero:item.cnj_formatado,tribunal:row.tribunal||null,vara:row.orgao||null,classe:row.classe||null,cliente:null,ficha,ultima:null};casos.set(chave,caso)}
    if(cli.segredo&&!caso.cliente)caso.cliente=nomeDado(ficha)||cli;
    else if(cli.nome&&(!caso.cliente||caso.cliente.segredo||(cli.proprio&&!caso.cliente.contraria)||(!caso.cliente.proprio&&caso.cliente.conferir&&!cli.conferir)))caso.cliente=cli;
    if(String(row.data_disponibilizacao||'')>String(caso.ultima||''))Object.assign(caso,{ultima:row.data_disponibilizacao,vara:row.orgao||caso.vara,classe:row.classe||caso.classe});
    const v=comDiaAnotado(providenciaDe(row,item,hoje,cli),lista.estado.dias?.[id],{hoje});
    if(/laudo/.test(v.regra)){const l=laudos.get(chave)||[];l.push({id,evento:v.evento,saiu:String(row.data_disponibilizacao||'')});laudos.set(chave,l)}
    {const d=decisoes.get(chave)||[];d.push({id,v,saiu:String(row.data_disponibilizacao||'')});decisoes.set(chave,d)}
    if(!pendente.has(id))continue;
    const k=chave+'|'+v.grupo+(DO_DIA.has(v.regra)?'|'+v.regra.split('_')[0]:''),velho=cartoes.get(k);
    const novo={k,id,caso,grupo:v.grupo,v,ids:[id],saiu:row.data_disponibilizacao||null,link:linkDoTribunal(row.link),avisado:lista.estado.avisos[id]?.em||null};
    if(!velho){cartoes.set(k,novo);continue}
    // Um cartão por processo em cada grupo: manda a publicação da data mais próxima (ou a mais nova).
    const ganha=v.grupo==='conferir'?!velho.v.data||(v.data&&v.data>velho.v.data):(v.data&&(!velho.v.data||v.data<velho.v.data))||(!v.data&&!velho.v.data&&String(novo.saiu)>String(velho.saiu));
    const ids=[...velho.ids,id];
    if(ganha)cartoes.set(k,{...novo,ids:[id,...velho.ids]});else velho.ids=ids;
  }
  // Laudo que saiu depois da designação: aquela perícia já aconteceu. O cartão dela se junta ao do laudo.
  // Designação nova depois do laudo é outra perícia, e continua à vista.
  for(const [k,x] of [...cartoes]){
    if(!/^pericia(_sem_data)?$/.test(x.v.regra))continue;
    const l=(laudos.get(k.split('|')[0])||[]).find(l=>l.evento&&x.v.evento?l.evento>x.v.evento:l.saiu>String(x.saiu||'')&&(!x.v.data||x.v.data<=l.saiu));if(!l)continue;
    cartoes.delete(k);const dele=[...cartoes.values()].find(y=>y.ids.includes(l.id));if(dele)dele.ids=[...dele.ids,...x.ids];
  }
  for(const [k,x] of [...cartoes]){
    const d=(decisoes.get(k.split('|')[0])||[]).filter(d=>d.saiu>String(x.saiu||'')&&superada(x.v,d.v)).pop();if(!d)continue;
    const dele=[...cartoes.values()].find(y=>y!==x&&y.ids.includes(d.id));if(!dele)continue; // decisão já resolvida: a antiga ainda precisa de um toque
    cartoes.delete(k);dele.ids=[...dele.ids,...x.ids];
  }
  const fone=c=>{const f=c.ficha?.cliente_whatsapp?digitos(c.ficha.cliente_whatsapp):null;return f||telefones.get(c.cliente?.chave||'')||null};
  const grupos=Object.fromEntries(GRUPOS.map(g=>[g,[]]));
  for(const x of cartoes.values()){
    const {caso:c,v}=x,texto=v.mensagem&&!c.cliente?.proprio&&!c.ficha?.caso_proprio?rascunho(v.mensagem,{nome:c.cliente?.nome,processo:c.numero,data:['pericia','audiencia'].includes(v.data_tipo)?v.data:null,hora:v.hora,local:v.local}):null;
    grupos[x.grupo].push({k:x.k,ids:x.ids,cnj:c.cnj,numero:c.numero,tribunal:c.tribunal,processo_id:c.ficha?String(c.ficha.id):null,cliente:nomeOuSegredo(c.cliente),cliente_chave:c.cliente?.chave||null,proprio:c.cliente?.proprio===true||c.ficha?.caso_proprio===true,conferir_cliente:c.cliente?.conferir!==false,
      regra:v.regra,titulo:v.titulo,passo:v.passo,data:v.data,data_tipo:v.data_tipo,dias:v.dias,dias_ate:v.data?dias(hoje,v.data):null,pela_lei:v.pela_lei,passou:v.passou,agora:v.agora,correr:v.correr,outra_parte:v.outra_parte,outro_passou:v.outro_passou,varios:v.varios_prazos,hora:v.hora,local:v.local,anotado:v.anotado===true,evento_do_dia:/^(pericia|audiencia)/.test(v.regra)?v.regra.split('_')[0]:null,id_do_dia:x.id,
      saiu:x.saiu,link:x.link,mensagem:texto,incompleta:!!texto&&/\[[^\]]+\]/.test(texto),telefone:texto?fone(c):null,avisado:x.avisado});
  }
  for(const g of GRUPOS)grupos[g].sort(ordem(g));
  // Clientes: a mesma pessoa, uma ficha só. Sem CPF no Diário, nome igual não prova que é a mesma: avisa.
  const clientes=new Map(),deQual=new Map();
  for(const g of GRUPOS)for(const x of grupos[g]){const l=deQual.get(x.k.split('|')[0])||[];l.push(x);deQual.set(x.k.split('|')[0],l)}
    // Ação em que o próprio escritório é parte não é "cliente": fica junta pelo caso (o grupo que a pessoa
  // deu às fichas) ou pela parte contrária, para uma busca só mostrar todos os processos do assunto.
  const onde=(ficha,cli)=>{
    const g=Numeros.casoDa(ficha,fichasDoCaso)||(cli?.proprio?[cli.contraria,...(cli.outros||[])].map(n=>n&&Numeros.casoPelaParte(n,fichasDoCaso)).find(Boolean):null);
    if(g)return{chave:'caso-'+g.replace(/ /g,'-'),nome:fichasDoCaso.get(g),caso:true};
    if(cli?.proprio)return cli.contraria?{chave:'contra-'+chaveNome(cli.contraria),nome:cli.contraria,caso:true}:{chave:cli.chave,nome:cli.nome,caso:true};
    if(cli?.nome)return{chave:cli.chave,nome:cli.nome,caso:false};
    if(cli?.segredo)return{chave:cli.chave,nome:cli.rotulo,caso:false,segredo:true};
    if(ficha&&ficha.origem_cadastro!=='diario')return{chave:'id-'+ficha.id,nome:String(ficha.nome_oficial||ficha.nome||ficha.numero||'Processo').trim(),caso:false,semCliente:true};
    return{chave:'sem-nome',nome:'Cliente a identificar',caso:false};
  };
  const entrar=(w,cli)=>{let q=clientes.get(w.chave);if(!q){q={chave:w.chave,nome:w.nome,proprio:cli?.proprio===true||w.caso,caso:w.caso,processos:[],telefone:null,termos:new Set()};if(w.semCliente)q.semCliente=true;if(w.segredo)q.segredo=true;clientes.set(w.chave,q)}return q};
  // Nome da ficha feita à mão, sem repetir o nome do caso ("Loja Exemplo — Monitória" vira "Monitória").
  const nomeNaFicha=(p,q)=>{if(!p||(p.origem_cadastro==='diario'&&!p.grupo))return null;const n=String(p.nome_oficial||p.nome||'').trim(),m=n.split(/\s+[—–-]\s+/);return(q.caso&&m.length>1&&Numeros.palavras(q.nome)===Numeros.palavras(m[0])?m.slice(1).join(' — '):n)||null};
  const lembrar=(q,...v)=>{for(const x of v.flat())for(const w of Numeros.palavras(x).split(' '))if(w.length>1)q.termos.add(w)};
  for(const [chave,c] of casos){
    const l=deQual.get(chave)||[],mais=l[0]||null,w=onde(c.ficha,c.cliente),q=entrar(w,c.cliente);
    for(const x of l)Object.assign(x,{cliente_chave:w.chave,caso:w.caso?w.nome:null});
    q.telefone=q.telefone||fone(c);
    lembrar(q,c.cliente?.nome,c.cliente?.com,c.cliente?.no_diario,c.cliente?.contraria,c.cliente?.outros||[],c.ficha?.nome,c.ficha?.partes&&c.ficha.origem_cadastro!=='diario'?c.ficha.partes:null,c.ficha?.grupo);
    q.processos.push({cnj:c.cnj,numero:c.numero,nome:nomeNaFicha(c.ficha,q),tribunal:c.tribunal,vara:c.vara,classe:c.classe,processo_id:c.ficha?String(c.ficha.id):null,ultima:c.ultima,estado:'completo',titulo:mais?.titulo||'Nada pendente',data:mais?.data||null,passou:mais?.passou===true,grupo:mais?.grupo||null,abertos:l.filter(x=>x.grupo!=='ciencia'&&x.grupo!=='tribunal').length});
  }
  for(const p of processos){ // cadastrados que o Diário não trouxe continuam na lista, um número por linha
    if(!p||repetidas.has(String(p.id)))continue;
    const cli=p.segredo&&!p.cliente&&!p.caso_proprio?{...emSegredo({cnj:p.numero},{noDiario:p.nome_no_diario||null,com:p.parte_com_nome||null})}:p.cliente?{nome:String(p.cliente).trim(),chave:chaveNome(p.cliente),proprio:false}:p.caso_proprio?{nome:p.nome,chave:chaveNome(p.nome),proprio:true,contraria:p.parte_contraria||null}:null;
    const w=onde(p,cli),nums=Numeros.numerosDaFicha(p),faltam=nums.filter(n=>!casos.has(n.cnj||donoParcial(n,p,donos)||''));
    if(!faltam.length||(faltam.length<nums.length&&faltam.every(n=>n.estado==='falta')))continue;
    const q=entrar(w,cli);if(!q.telefone&&p.cliente_whatsapp)q.telefone=digitos(p.cliente_whatsapp);
    lembrar(q,cli?.nome,cli?.com,cli?.contraria,p.nome,p.origem_cadastro==='diario'?null:p.partes,p.grupo);
    for(const n of faltam){
      const ult=(Array.isArray(p.andamentos)?p.andamentos:[]).filter(a=>a?.origem==='djen'&&(!a.cnj||digitos(a.cnj)===n.cnj)).map(a=>({d:String(a.data||'').slice(0,10),t:String(a.txt||'').replace(/^\[DJEN\]\s*/,'')})).filter(a=>/^\d{4}-/.test(a.d)).sort((a,b)=>b.d.localeCompare(a.d))[0]||null;
      q.processos.push({cnj:n.cnj||null,numero:n.numero||null,nome:nomeNaFicha(p,q),papel:n.papel,tribunal:p.tribunal||null,vara:p.vara||null,classe:p.classe||null,processo_id:String(p.id),ultima:ult?.d||null,estado:n.estado,confirmar:n.confirmar===true&&!ult,
        titulo:ult?'Última publicação: '+(ult.t.split(/[:—]/)[0].trim().slice(0,40)||'Intimação'):Numeros.semPublicacao(n,{desde}),data:null,passou:false,grupo:null,abertos:0});
    }
  }
  const GRUPO_ORDEM=Object.fromEntries(GRUPOS.map((g,i)=>[g,i]));
  const cl=[...clientes.values()].map(q=>{
    q.processos.sort((a,b)=>(GRUPO_ORDEM[a.grupo]??9)-(GRUPO_ORDEM[b.grupo]??9)||String(a.data||'9').localeCompare(String(b.data||'9')));
    const semNumero=q.processos.some(p=>['incompleto','invalido','falta','antigo'].includes(p.estado))&&'número de processo';
    const falta=(q.proprio||q.semCliente?[semNumero]:[q.segredo&&'nome do cliente',!q.telefone&&'telefone','CPF',q.processos.some(p=>p.processo_id==null)&&'ficha no LEX',semNumero]).filter(Boolean);
    const fichaCpf=processos.some(p=>q.processos.some(x=>x.processo_id===String(p.id))&&(p.cliente_cpf||p.cpf));
    const {termos,semCliente,segredo,...resto}=q,noNome=new Set(Numeros.palavras(q.nome).split(' ')),busca=[...termos].filter(w=>!noNome.has(w)).join(' ');
    return{...resto,...(segredo?{segredo:true}:{}),...(busca?{busca}:{}),falta:fichaCpf?falta.filter(x=>x!=='CPF'):falta,homonimo:!q.proprio&&q.processos.length>1&&new Set(q.processos.map(p=>p.tribunal)).size>1};
  }).sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'));
  const confirmar=await paraConfirmar(deps,processos,datasDoNome);
  const semFicha=[...casos.values()].filter(c=>c.cnj&&!c.ficha&&cnjValid(c.cnj)).length;
  let criacao=null;try{const r=(await deps.records.read(REGISTRO))?.value;if(r?.status==='criado')criacao={em:r.em,total:r.criados?.length||0}}catch{/* sem registro */}
  return{ok:true,hoje,janela_desde:lista.janela_desde,publicacoes:lista.total,
    totais:{processos:cl.reduce((n,q)=>n+q.processos.length,0),clientes:cl.filter(q=>!q.proprio).length,casos:cl.filter(q=>q.proprio).length,no_diario:casos.size,cadastrados:processos.length-repetidas.size,sem_ficha:semFicha,...Object.fromEntries(GRUPOS.map(g=>[g,grupos[g].length]))},
    correr:{pericias:grupos.abrir.filter(x=>x.regra==='pericia_sem_data').length,audiencias:grupos.abrir.filter(x=>x.regra==='audiencia_sem_data').length},
    agora:Object.values(grupos).flat().filter(x=>x.agora).length,grupos,clientes:cl,criacao,antigo,desde,...(confirmar?{confirmar}:{})};
}

// ---- Processos achados pelo nome do advogado que o LEX não conhece: "São nossos?" ----
const NOME_DECIDIDO='lex_nome_decidido';
async function paraConfirmar(deps,processos,datas=new Map()){
  const sbReq=typeof deps.sbReq==='function'?deps.sbReq:deps.records?.request;if(typeof sbReq!=='function')return null;
  let rows,fora={};
  // Sem o texto: a lista é leve, e a publicação inteira abre no toque.
  try{rows=T.linhasDe(await sbReq('GET','djen_comunicacoes',null,{select:'djen_id,cnj,tribunal,data_disponibilizacao,numero_oab,motivo_cancelamento,advogados:payload->destinatarioadvogados,destinatarios:payload->destinatarios,classe:payload->>nomeClasse,orgao:payload->>nomeOrgao,inscricao:payload->lex_inscricao',numero_oab:'eq.NOME',order:'data_disponibilizacao.desc,djen_id.desc',limit:'2000'}));fora=(await deps.records.read(NOME_DECIDIDO))?.value?.itens||{}}
  catch(e){return{total:0,itens:[],erro:'Não consegui ler os processos achados pelo nome: '+e.message}}
  const porCnj=new Map();for(const r of rows||[]){const c=digitos(r?.cnj);if(!cnjValid(c)||r.motivo_cancelamento||fora[c])continue;const l=porCnj.get(c)||[];l.push(r);porCnj.set(c,l)}
  if(!porCnj.size)return null;
  const {donos}=Numeros.donosDosNumeros(processos,[...porCnj.keys()]),itens=[];
  for(const [c,l] of porCnj){
    if(donos.has(c))continue;const r=l[0],i=l.map(x=>T.itemDe(x,{hoje:'2000-01-01',nomes:new Map()}).inscricao_achada).find(Boolean)||null,cli=clienteDe(r),d=datas.get(c);
    const partes=[...new Set((Array.isArray(r.destinatarios)?r.destinatarios:[]).map(x=>nomeBonito(x?.nome)).filter(Boolean))].slice(0,3);
    itens.push({cnj:c,numero:formatCnj(c),tribunal:r.tribunal||null,vara:r.orgao||null,classe:r.classe||null,partes:partes.join(' x ')||nomeOuSegredo(cli),advogado:r.inscricao?.nome||null,inscricao:i,proprio:cli.proprio===true,ultima:r.data_disponibilizacao,total:l.length,id:String(r.djen_id),...(d||{})});
  }
  if(!itens.length)return null;
  itens.sort((a,b)=>String(a.data||'9').localeCompare(String(b.data||'9'))||String(b.ultima).localeCompare(String(a.ultima)));
  return{total:itens.length,itens};
}
// A resposta do escritório. "nosso" cria a ficha; "nao" tira da lista e das publicações a tratar, sem apagar.
async function decidirNome(deps={},{cnjs,decisao,perfil,now=new Date()}={}){
  if(!PODE.has(String(perfil||'')))throw erro('Só o advogado ou o administrador diz se o processo é do escritório.',403);
  const lista=[...new Set((Array.isArray(cnjs)?cnjs:[]).map(digitos).filter(cnjValid))];if(!lista.length||lista.length>500)throw erro('Escolha de 1 a 500 processos.');
  if(!['nosso','nao','voltar'].includes(decisao))throw erro('Diga se é nosso ou não é.');
  if(decisao==='nosso'){const r=await criarFichas(deps,{cnjs:lista,perfil,now});return{ok:true,criados:r.criados,existiam:r.existiam}}
  await deps.records.change(NOME_DECIDIDO,cur=>{const itens={...(cur?.itens||{})};for(const c of lista)if(decisao==='nao')itens[c]={em:now.toISOString(),por:String(perfil)};else delete itens[c];return{...cur,itens}});
  const sbReq=typeof deps.sbReq==='function'?deps.sbReq:deps.records?.request;let ids=[];
  for(let i=0;i<lista.length;i+=40)ids.push(...T.linhasDe(await sbReq('GET','djen_comunicacoes',null,{select:'djen_id,status,cnj',numero_oab:'eq.NOME',cnj:'in.('+lista.slice(i,i+40).join(',')+')',status:'in.(orfa,nova)',limit:'1000'})).map(r=>String(r.djen_id)));
  for(const id of ids)if(decisao==='nao')await T.tratar(deps,{djenId:id,acao:'nao_e_nosso',motivo:'Achado pelo nome; não é do escritório',perfil,now});
  if(decisao==='voltar')for(let i=0;i<ids.length;i+=400)await T.reabrirLote(deps,{ids:ids.slice(i,i+400),perfil,now});
  return{ok:true,processos:lista.length};
}

// Uma publicação por inteiro, só quando a pessoa abre o cartão (a lista vai sem os textos, para ser leve).
async function verPublicacao(deps={},djenId,{now=new Date()}={}){
  const sbReq=typeof deps.sbReq==='function'?deps.sbReq:deps.records?.request;
  if(typeof sbReq!=='function')throw erro('Banco de publicações indisponível.',503);
  const row=await T.comProposta(await T.lerComunicacao(sbReq,djenId,CAMPOS)),hoje=T.ymdSP(now);
  const nomes=new Map(((await deps.processStore?.read?.().catch(()=>null))?.processes||[]).map(p=>[String(p.id),String(p.nome_oficial||p.nome||p.cliente||'Processo')]));
  const item=T.itemDe(row,{hoje,nomes,aviso:(await require('./avisos-publicacao').ler(deps.records||{})).get(String(djenId))});
  return{ok:true,item:{...item,cliente:nomeOuSegredo(clienteDe(row)),vara:row.orgao||null,classe:row.classe||null,link:linkDoTribunal(row.link),texto:cleanText(row.texto).slice(0,20000)},providencia:lerProvidencia(row,item,{hoje,cliente:clienteDe(row)})};
}

// O processo inteiro numa folha, como uma secretária passaria (lib/resumo-processo.js): junta tudo o que o
// Diário trouxe dele, tratado ou não. Ler não grava nada.
async function resumoDoProcesso(deps={},{cnj,id},{now=new Date()}={}){
  const sbReq=typeof deps.sbReq==='function'?deps.sbReq:deps.records?.request;if(typeof sbReq!=='function'||!deps.records?.read)throw erro('Banco de publicações indisponível.',503);
  const n=digitos(cnj),hoje=T.ymdSP(now);let linhas;
  if(n.length===20)linhas=T.linhasDe(await sbReq('GET','djen_comunicacoes',null,{select:CAMPOS+',request_id',cnj:'eq.'+n,order:'data_disponibilizacao.desc,djen_id.desc',limit:'60'}));
  else linhas=[await T.lerComunicacao(sbReq,id,CAMPOS)];
  linhas=linhas.filter(r=>r&&!r.motivo_cancelamento&&(r.status!=='ignorada'||r.request_id===T.HISTORICO));
  if(!linhas.length)throw erro('O Diário não trouxe publicação deste processo desde que o LEX começou a ler.',404);
  const [estado,carteira]=await Promise.all([T.lerEstado(deps.records),deps.processStore?.read?.().catch(()=>null)??null]);
  const ficha=n?Numeros.donosDosNumeros(carteira?.processes||[],[n]).donos.get(n)?.ficha||null:null;
  return montarResumo(await Promise.all(linhas.map(T.comProposta)),{tratadas:estado.itens,dias:estado.dias,ficha,hoje});
}
function montarResumo(rows,{tratadas={},dias:anotados={},ficha=null,hoje}){
  const pubs=rows.map(row=>{const item=T.itemDe(row,{hoje,nomes:new Map()});return{row,item,v:comDiaAnotado(providenciaDe(row,item,hoje),anotados[String(row.djen_id)],{hoje}),tratada:!!tratadas[String(row.djen_id)]||row.prazo_cunhado===true}});
  const novo=pubs.reduce((a,b)=>String(b.row.data_disponibilizacao||'')>String(a.row.data_disponibilizacao||'')?b:a),c0=rows.map(clienteDe).filter(x=>x.nome||x.segredo).sort((a,b)=>(!!b.nome-!!a.nome)||(b.proprio-a.proprio)||(a.conferir-b.conferir))[0]||null,c=rows.every(r=>r.numero_oab==='NUMERO')&&ficha&&ficha.origem_cadastro!=='diario'?{nome:String(ficha.cliente||ficha.nome||''),polo:null,proprio:!ficha.cliente,conferir:false}:c0&&!c0.nome&&nomeDado(ficha)?nomeDado(ficha):c0&&!c0.nome&&ficha?.caso_proprio?{...c0,nome:String(ficha.nome),proprio:true}:c0;
  const r=Resumo.resumir({pubs,cliente:c,hoje,nomeBonito,processo:{numero:novo.item.cnj_formatado,tribunal:novo.row.tribunal||null,vara:nomeBonito(novo.row.orgao||'')||null,classe:nomeBonito(novo.row.classe||'')||null}});
  return{ok:true,...r,cnj:digitos(novo.row.cnj)||null,processo_id:ficha?String(ficha.id):null,link:linkDoTribunal(novo.row.link),texto:Resumo.emTexto(r),ultima:{...r.ultima,...require('./ultima-publicacao').daLinha(rows.reduce((a,b)=>String(b.data_disponibilizacao||'')>String(a.data_disponibilizacao||'')||(b.data_disponibilizacao===a.data_disponibilizacao&&String(b.djen_id).localeCompare(String(a.djen_id))>0)?b:a))}};
}

// ---- Fichas ----
const LEITURA=new Set(['court_readings','datajud_atualizado_em','last_court_sync_at','last_court_sync_source','datajud_alias','atualizado_em','ficha_sha','djen_id_origem','setor_auto']);
// Publicação nova que o próprio LEX juntou não conta como trabalho de alguém na ficha.
const marca=p=>hash(JSON.stringify(Object.keys(p).filter(k=>!LEITURA.has(k)&&p[k]!=null).sort().map(k=>[k,k==='andamentos'&&Array.isArray(p[k])?p[k].filter(a=>a?.origem!=='djen'):p[k]])));
const andamentoDe=(x,cnj,letras=140)=>({data:String(x.data_disponibilizacao||'').slice(0,10),txt:'[DJEN] '+[x.tipo,cleanText(x.texto).slice(0,letras)].filter(Boolean).join(': '),origem:'djen',djen_id:x.djen_id,cnj});
// curta: a carteira inteira viaja para o aparelho a cada mudança. Processo que só existe nos meses anteriores
// leva a última publicação; o resto está no resumo.
function fichaDoCaso(rows,{lote,agora,curta=false}){
  const r=rows[rows.length-1],cli=rows.map(clienteDe).sort((a,b)=>(!!b.nome-!!a.nome)||(b.proprio-a.proprio)||(a.conferir-b.conferir))[0]||{},cnj=digitos(r.cnj),numero=formatCnj(cnj);
  const partes=[...new Set(rows.flatMap(x=>(Array.isArray(x.destinatarios)?x.destinatarios:[]).map(d=>nomeBonito(d?.nome)).filter(n=>n&&!/^usuario do sistema/.test(chaveNome(n)))))].slice(0,6);
  const p={id:'dj-'+hash(cnj).slice(0,16),numero,tribunal:r.tribunal||tribunalFromCnj(cnj),vara:r.orgao||null,classe:r.classe||null,
    nome:cli.proprio&&cli.contraria?cli.contraria+' (caso do escritório)':nomeOuSegredo(cli)||('Processo '+numero),cliente:cli.proprio?null:cli.nome||null,partes:partes.join(' x ')||null,caso_proprio:cli.proprio||undefined,parte_contraria:cli.proprio&&cli.contraria||undefined,...(cli.segredo?{segredo:true,nome_no_diario:cli.no_diario||undefined,parte_com_nome:cli.com||undefined}:{}),
    status:'ATIVO',tipo:'judicial',setor:'judicial',origem_cadastro:'diario',importacao_id:lote,cadastrado_em:agora,cadastro_conferido:'diario',
    andamentos:(curta?rows.slice(-1):rows.slice().reverse()).map(x=>andamentoDe(x,cnj,curta?90:140))};
  p.ficha_sha=marca(p);
  return p;
}
async function criarFichas(deps={},{cnjs=null,perfil,now=new Date()}={}){
  if(!PODE.has(String(perfil||'')))throw erro('Só o advogado ou o administrador cria fichas.',403);
  if(!deps.processStore?.mutate||!deps.records?.change)throw erro('Carteira indisponível; nada foi criado.',503);
  const lista=await T.listarPendentes(deps,{now,campos:CAMPOS,comLinha:true,janelaDias:120}),so=Array.isArray(cnjs)&&cnjs.length?new Set(cnjs.map(digitos)):null;
  const porCnj=new Map();
  // Achado só pelo nome não vira ficha no monte: só quando alguém disse que aquele processo é nosso.
  for(const row of lista.linhas.values()){const c=digitos(row.cnj);if(!cnjValid(c)||(so?!so.has(c):String(row.numero_oab)==='NOME'))continue;const l=porCnj.get(c)||[];l.push(row);porCnj.set(c,l)}
  // Processo escolhido um a um pode ser dos meses anteriores, que não ficam na lista a tratar.
  const faltam=so?[...so].filter(c=>cnjValid(c)&&!porCnj.has(c)):[],sbReq=typeof deps.sbReq==='function'?deps.sbReq:deps.records?.request;
  if(faltam.length&&typeof sbReq==='function')for(let i=0;i<faltam.length;i+=30)for(const row of T.linhasDe(await sbReq('GET','djen_comunicacoes',null,{select:CAMPOS+',request_id',cnj:'in.('+faltam.slice(i,i+30).join(',')+')',order:'data_disponibilizacao.desc,djen_id.desc',limit:'1000'}))){
    if(row.motivo_cancelamento||(row.status==='ignorada'&&row.request_id!==T.HISTORICO))continue;const c=digitos(row.cnj),l=porCnj.get(c)||[];if(l.length<2){l.push(row);porCnj.set(c,l)}}
  if(!porCnj.size)throw erro('Não achei no Diário processo para criar.',404);
  for(const l of porCnj.values())l.sort((a,b)=>String(a.data_disponibilizacao).localeCompare(String(b.data_disponibilizacao)));
  const g=await gravarFichas(deps,porCnj,{perfil,now,registro:so?null:REGISTRO});
  return{ok:true,criados:g.criados.length,existiam:g.existiam,processo_id:so&&so.size===1?String(g.donos.get([...so][0])||''):undefined,falhas_ao_ligar:g.falhas};
}
// Grava de uma vez as fichas que faltam. Processo que já tem ficha (mesmo com o número pela metade) nunca
// ganha outra; com acrescentar=true, a ficha feita à mão recebe a publicação do processo dela.
async function gravarFichas(deps,porCnj,{perfil,now=new Date(),registro=null,lote=null,acrescentar=false}){
  const agora=now.toISOString();lote=lote||'diario-'+hash(agora+porCnj.size).slice(0,12);let criados=[],acrescidos=[],existiam=0;
  const r=await deps.processStore.mutate(ps=>{
    criados=[];acrescidos=[];existiam=0;const {donos}=Numeros.donosDosNumeros(ps,[...porCnj.keys()]),ids=new Set(ps.map(p=>String(p?.id)));
    for(const [c,rows] of porCnj){
      const d=donos.get(c)?.ficha;
      if(d){
        existiam++;const tem=(Array.isArray(d.andamentos)?d.andamentos:[]).some(a=>a?.origem==='djen'&&digitos(a.cnj)===c);
        if(acrescentar&&d.origem_cadastro!=='diario'&&!tem){const novos=rows.slice().reverse().map(x=>andamentoDe(x,c));d.andamentos=[...(Array.isArray(d.andamentos)?d.andamentos:[]),...novos];acrescidos.push({id:d.id,cnj:c,djen_ids:novos.map(a=>a.djen_id)})}
        continue;
      }
      const p=fichaDoCaso(rows,{lote,agora,curta:acrescentar});if(ids.has(p.id)){existiam++;continue}
      ps.push(p);criados.push({id:p.id,cnj:c});
    }
    return criados.length+acrescidos.length;
  },String(perfil));
  if(registro&&(criados.length||acrescidos.length))await deps.records.change(registro,()=>({status:'criado',lote,em:agora,por:String(perfil),criados,...(acrescidos.length?{acrescidos}:{})}));
  const donos=new Map([...Numeros.donosDosNumeros(r?.processes||[],[...porCnj.keys()]).donos].map(([c,d])=>[c,d.ficha.id]));
  const falhas=await ligar(deps,[...porCnj.keys()].filter(c=>donos.has(c)).map(c=>({cnj:c,patch:{status:'casada',processo_id:String(donos.get(c))},filtro:{status:'eq.orfa'}})));
  return{criados,acrescidos,existiam,donos,falhas};
}
// Pedido deixado no banco pelo dono (criar ou desfazer as fichas em massa, ou só as dos processos em cnjs): o servidor cumpre uma vez, ao
// subir, e deixa ali o resultado. Pedido em andamento, feito ou recusado nunca se repete.
async function cumprirPedido(deps={},{now=new Date()}={}){
  let pegou=null;
  await deps.records.change(PEDIDO,cur=>{pegou=null;if(cur?.status!=='pedido'||!['criar','desfazer','corrigir','desfazer_correcao'].includes(cur.acao))return undefined;pegou=cur;return{...cur,status:'em_andamento',comecou_em:now.toISOString()}});
  if(!pegou)return null;
  let fim;try{const o={perfil:'admin',now},C=require('./correcao-fichas');if(pegou.cnjs!==undefined&&!(Array.isArray(pegou.cnjs)&&pegou.cnjs.length&&pegou.cnjs.every(c=>cnjValid(digitos(c)))))throw erro('Pedido com número de processo inválido; nada foi criado.',400);
    const r=pegou.acao==='criar'?await criarFichas(deps,{...o,cnjs:pegou.cnjs||null}):pegou.acao==='desfazer'?await desfazerFichas(deps,{...o,registro:pegou.registro||REGISTRO}):pegou.acao==='corrigir'?await C.corrigir(deps,pegou.ops,o):await C.desfazerCorrecao(deps,o);fim={status:'feito',resultado:r}}
  catch(e){fim={status:'falhou',erro:String(e?.message||e).slice(0,200)}}
  await deps.records.change(PEDIDO,cur=>({...cur,...fim,ops:undefined,terminou_em:new Date().toISOString()}));
  return fim;
}
// Liga (ou solta) as publicações do processo, poucas de cada vez para não pesar no banco.
// O escritório diz de quem é o processo em segredo de justiça. Guarda na ficha; o que o Diário mostrou fica junto.
async function informarNome(deps={},{cnj,nome,perfil,now=new Date()}={}){
  if(!PODE.has(String(perfil||'')))throw erro('Só o advogado ou o administrador informa o cliente.',403);
  const n=digitos(cnj),limpo=String(nome||'').replace(/\s+/g,' ').trim();
  if(limpo.length<5||!/\s/.test(limpo)||soIniciais(limpo)||limpo.length>120)throw erro('Escreva o nome e o sobrenome do cliente.');
  if(!cnjValid(n))throw erro('Número do processo inválido.');
  let id=null;
  await deps.processStore.mutate(ps=>{const f=Numeros.donosDosNumeros(ps,[n]).donos.get(n)?.ficha;if(!f)throw erro('Este processo ainda não tem ficha. Crie a ficha antes.',404);
    f.nome_no_diario=f.nome_no_diario||(f.segredo?null:f.cliente)||undefined;f.cliente=limpo;f.nome=limpo;f.segredo=true;f.cliente_informado_em=now.toISOString();id=String(f.id);return 1},String(perfil));
  return{ok:true,processo_id:id,cliente:limpo};
}
async function ligar(deps,trabalhos){
  const sbReq=typeof deps.sbReq==='function'?deps.sbReq:deps.records?.request;if(typeof sbReq!=='function')return trabalhos.length;
  let falhas=0;const fila=trabalhos.slice();
  await Promise.all(Array.from({length:4},async()=>{for(let t;(t=fila.shift());){try{const x=await sbReq('PATCH','djen_comunicacoes',t.patch,{cnj:'eq.'+t.cnj,...t.filtro});if(x?.ok===false)falhas++}catch{falhas++}}}));
  return falhas;
}
// Desfaz a última criação em massa: sai só a ficha em que ninguém mexeu.
async function desfazerFichas(deps={},{perfil,now=new Date(),registro=REGISTRO}={}){
  if(!PODE.has(String(perfil||'')))throw erro('Só o advogado ou o administrador desfaz.',403);
  const r=(await deps.records.read(registro))?.value;
  if(r?.status!=='criado')throw erro('Não há criação de fichas para desfazer.',404);
  const alvo=new Map(r.criados.map(x=>[String(x.id),x.cnj]));let saiu=[],ficou=0;
  await deps.processStore.mutate(ps=>{
    saiu=[];ficou=0;
    for(let i=ps.length-1;i>=0;i--){const p=ps[i];if(!alvo.has(String(p?.id)))continue;if(p.ficha_sha&&marca(p)===p.ficha_sha){ps.splice(i,1);saiu.push(p.id)}else ficou++}
    for(const x of r.acrescidos||[]){const p=ps.find(y=>String(y?.id)===String(x.id)),fora=new Set(x.djen_ids.map(String));if(p&&Array.isArray(p.andamentos))p.andamentos=p.andamentos.filter(a=>!(a?.origem==='djen'&&fora.has(String(a.djen_id))))}
    return saiu.length;
  },String(perfil));
  await deps.records.change(registro,x=>({...x,status:'desfeito',desfeito_em:now.toISOString(),desfeito_por:String(perfil)}));
  const falhas=await ligar(deps,saiu.map(id=>({cnj:alvo.get(String(id)),patch:{status:'orfa',processo_id:null},filtro:{processo_id:'eq.'+id,prazo_cunhado:'not.is.true'}})));
  return{ok:true,removidos:saiu.length,mantidos:ficou,falhas_ao_soltar:falhas};
}

// Resumo da manhã: cabe na tela do celular. Conta, o que vence antes e o que está sem dia.
function resumoDaManha(p,{max=4}={}){
  const br=d=>d.slice(8,10)+'/'+d.slice(5,7),n=(q,a,b)=>q+' '+(q===1?a:b),t=p.totais,g=p.grupos;
  if(!p.publicacoes)return'O que fazer: nenhuma publicação do Diário espera você.';
  const L=['O que fazer (leitura automática do Diário, confira no texto):'],hoje=g.tempo.filter(x=>x.dias_ate===0).length,semana=g.tempo.filter(x=>x.dias_ate>0&&x.dias_ate<=7).length;
  L.push([hoje?n(hoje,'vence hoje','vencem hoje'):'',semana?n(semana,'vence em até 7 dias','vencem em até 7 dias'):'',!hoje&&!semana?'Nada vence nos próximos 7 dias':''].filter(Boolean).join(', ')+'.');
  for(const x of g.tempo.slice(0,max))L.push('• '+br(x.data)+(x.hora?' às '+x.hora:'')+': '+x.titulo+', '+(x.cliente||x.numero||'cliente a identificar')+(x.avisado?' (cliente avisado)':''));
  if(p.correr.pericias||p.correr.audiencias)L.push('Sem o dia no Diário: '+[p.correr.pericias?n(p.correr.pericias,'perícia','perícias'):'',p.correr.audiencias?n(p.correr.audiencias,'audiência','audiências'):''].filter(Boolean).join(' e ')+'. Só vendo no processo.');
  const resto=[t.conferir?t.conferir+' para conferir se foi cumprido':'',t.dinheiro?t.dinheiro+' de dinheiro a receber':''].filter(Boolean);
  if(resto.length)L.push('Também: '+resto.join(', ')+'.');
  return L.join('\n');
}
// Número pela metade desta ficha que o Diário completou.
const donoParcial=(n,p,donos)=>{if(!n.parte)return null;for(const [c,d] of donos)if(d.achado===c&&d.ficha===p&&c.slice(0,7)===n.parte.seq)return c;return null};
module.exports={NOME_DECIDIDO,decidirNome,informarNome,linkDoTribunal,montarPainel,verPublicacao,resumoDoProcesso,montarResumo,criarFichas,gravarFichas,desfazerFichas,ligar,marca,providenciaDe,cumprirPedido,PEDIDO,resumoDaManha,clienteDe,nomeOuSegredo,nomeBonito,chaveNome,CAMPOS,REGISTRO};
