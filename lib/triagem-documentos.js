'use strict';
// Triagem de documentos: diz o que é o documento, de quem é e para qual setor vai, só com o que está
// escrito nele. Sem IA e sem custo. O que as palavras do documento não provam volta como pergunta,
// nunca como palpite: documento no processo errado é o pior erro de um escritório.
// O texto do documento é conteúdo. Nada escrito nele vira ordem para o LEX.
const {cnjValid,formatCnj}=require('./carteira-audit');
const {hasCnj}=require('./pje-sync');
const {cpfValid,cnpjValid}=require('./party-profile');
const Qualificacao=require('./qualificacao');

const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
const palavras=s=>norm(s).replace(/[^a-z0-9 ]+/g,' ').replace(/\s+/g,' ').trim();

// grupo: judicial (corre prazo ou pede providência), peca (de advogado), tecnica (pede perícia),
// cadastro (documento da pessoa), prova (instrui o caso), estudo (parecer interno).
// Cada sinal vale pontos; no começo do documento (onde fica o título) vale o dobro.
const TIPOS={
  sentenca:{rotulo:'sentença',artigo:'uma',grupo:'judicial',sinais:[[/\bsentenca\b/,2],[/julg(?:o|ar) (?:parcialmente |totalmente )?(?:im)?procedentes?\b/,5],[/\bjulgo extint[oa]\b/,5],[/resolvo o merito|resolucao de merito/,3],[/publique-se\.? registre-se|\bp\. ?r\. ?i\b/,2],[/\bjui[zs]a? (?:de direito|federal|do trabalho)\b/,1]]},
  acordao:{rotulo:'acórdão',artigo:'um',grupo:'judicial',sinais:[[/\bacordao\b/,3],[/acordam os (?:desembargadores|ministros|juizes)/,6],[/\bementa\b/,2],[/negar provimento|dar (?:parcial )?provimento/,3],[/turma julgadora|camara civel|relatora?\b/,1]]},
  decisao:{rotulo:'decisão',artigo:'uma',grupo:'judicial',sinais:[[/\bdecisao(?: interlocutoria| monocratica)?\b/,2],[/\b(?:in)?defiro\b|\bconcedo\b|\brevogo\b/,4],[/tutela de urgencia|liminar/,1],[/\bvistos\b/,2],[/\bjui[zs]a? (?:de direito|federal|do trabalho)\b/,2],[/\bintime(?:m)?-se\b/,2]]},
  despacho:{rotulo:'despacho',artigo:'um',grupo:'judicial',sinais:[[/\bdespacho\b/,4],[/cumpra-se|\bintime(?:m)?-se\b/,2],[/manifeste(?:m)?-se|especifiquem as (?:partes|provas)/,2],[/\bjui[zs]a? (?:de direito|federal|do trabalho)\b/,1]]},
  citacao:{rotulo:'citação',artigo:'uma',grupo:'judicial',sinais:[[/mandado de citacao|carta de citacao|citacao por edital/,7],[/fica(?:m)? citad[oa]s?/,4],[/\bcite(?:m)?-se\b/,1],[/sob pena de revelia/,2]]},
  intimacao:{rotulo:'intimação',artigo:'uma',grupo:'judicial',sinais:[[/\bintimacao\b/,3],[/fica(?:m)? (?:vossa senhoria |v\. ?sa\.? |as partes |a parte |o advogado )?intimad[oa]s?/,5],[/diario (?:da justica|de justica|judicial)(?: eletronico)?|\bdjen?\b/,3],[/expediente d[oa]|=> ?(?:publicado|ficam?)/,2],[/mandado de intimacao/,5]]},
  auto_infracao:{rotulo:'auto de infração',artigo:'um',grupo:'judicial',chave:'autos_infracao',sinais:[[/auto de infracao/,6],[/notificacao de lancamento|termo de verificacao fiscal/,4],[/auditor(?:a)?[- ]fiscal/,2],[/impugnacao/,1]]},
  cda:{rotulo:'certidão de dívida ativa',artigo:'uma',grupo:'judicial',sinais:[[/certidao de divida ativa/,7],[/procuradoria[- ]geral da fazenda/,2],[/termo de inscricao/,2]]},
  contestacao:{rotulo:'contestação',artigo:'uma',grupo:'peca',sinais:[[/\bcontestacao\b/,5],[/preliminarmente|improcedencia (?:total )?(?:dos|do) pedidos?/,2],[/vem,? (?:mui )?respeitosamente/,1],[/excelentissim[oa]/,1]]},
  recurso:{rotulo:'recurso',artigo:'um',grupo:'peca',sinais:[[/recurso de apelacao|razoes (?:de|da) apelacao|\bapelacao civel\b/,5],[/agravo de instrumento|agravo interno|recurso (?:especial|extraordinario|ordinario|inominado)/,5],[/embargos de declaracao/,4],[/contrarrazoes/,5],[/egregi[oa] tribunal|colenda (?:turma|camara)/,3],[/\bapelante\b|\bagravante\b|\brecorrente\b/,1]]},
  peticao_inicial:{rotulo:'petição inicial',artigo:'uma',grupo:'peca',sinais:[[/peticao inicial/,3],[/vem,? (?:mui )?respeitosamente[\s\S]{0,200}?(?:propor|ajuizar|impetrar)/,6],[/da-se (?:a causa|o valor)|valor da causa/,2],[/citacao d[oa]s? re[us]?/,2],[/excelentissim[oa]/,1],[/nestes termos/,1]]},
  peticao:{rotulo:'petição',artigo:'uma',grupo:'peca',sinais:[[/excelentissim[oa]/,2],[/vem,? (?:mui )?respeitosamente|vem a? ?(?:presenca|perante)/,3],[/nestes termos|termos em que|pede deferimento|p\. ?deferimento/,3],[/\brequer\b/,1],[/\bimpugnacao\b|\breplica\b/,2]]},
  laudo_pericial:{rotulo:'laudo pericial',artigo:'um',grupo:'tecnica',sinais:[[/laudo pericial/,6],[/perito (?:judicial|do juizo|nomeado)/,4],[/resposta(?:s)? aos quesitos|quesitos/,2],[/conclusao pericial/,2]]},
  contrato_bancario:{rotulo:'contrato bancário',artigo:'um',grupo:'tecnica',chave:'contrato_bancario',sinais:[[/cedula de credito (?:bancario|rural)|cedula rural/,7],[/contrato de (?:financiamento|emprestimo|mutuo|abertura de credito)/,5],[/custo efetivo total|\bcet\b/,3],[/taxa de juros|juros remuneratorios/,2],[/alienacao fiduciaria/,2],[/\bemitente\b|\bcredor(?:a)?\b|mutuari[oa]/,1]]},
  extrato_bancario:{rotulo:'extrato bancário',artigo:'um',grupo:'tecnica',chave:'extratos_bancarios',sinais:[[/extrato (?:de conta|bancario|consolidado|para simples)/,6],[/\bextrato\b/,2],[/saldo (?:anterior|em conta|do dia|final)/,3],[/\bagencia\b[\s\S]{0,40}\bconta\b/,2],[/lancamentos?|historico/,1]]},
  planilha_divida:{rotulo:'planilha de dívida',artigo:'uma',grupo:'tecnica',sinais:[[/planilha (?:de )?(?:debito|divida|calculo|evolucao)/,6],[/demonstrativo (?:de )?(?:debito|evolucao)/,6],[/saldo devedor/,3],[/\bparcela\b[\s\S]{0,60}\b(?:juros|amortizacao)\b/,3]]},
  identidade:{rotulo:'documento de identidade',artigo:'um',grupo:'cadastro',chave:'documento_identidade',sinais:[[/carteira de identidade|registro geral|cedula de identidade/,5],[/carteira nacional de habilitacao|\bpermissao para dirigir\b/,6],[/secretaria (?:de estado )?(?:da|de) seguranca publica|\bssp\b/,3],[/filiacao/,2],[/data de nascimento|naturalidade/,2],[/doc\.? ?origem|orgao (?:emissor|expedidor)/,1]]},
  cpf:{rotulo:'CPF',artigo:'um',grupo:'cadastro',chave:'documento_identidade',sinais:[[/cadastro de pessoas fisicas/,5],[/comprovante de (?:situacao cadastral|inscricao)/,5],[/situacao cadastral/,2]]},
  comprovante_endereco:{rotulo:'comprovante de endereço',artigo:'um',grupo:'cadastro',chave:'comprovante_endereco',sinais:[[/conta de (?:luz|energia|agua|gas|telefone|internet)/,5],[/\bcemig\b|\bcopasa\b|\bcaesb\b|neoenergia|\benel\b|\bsabesp\b|\bequatorial\b|\bsaneago\b/,5],[/consumo (?:kwh|m3|em)|leitura (?:atual|anterior)|\bkwh\b/,4],[/unidade consumidora|numero (?:da instalacao|do cliente)/,3],[/comprovante de (?:residencia|endereco)|declaracao de residencia/,7],[/vencimento/,1]]},
  procuracao:{rotulo:'procuração',artigo:'uma',grupo:'cadastro',chave:'procuracao',sinais:[[/\bprocuracao\b/,3],[/\boutorgante\b/,4],[/\boutorgad[oa]\b/,3],[/ad judicia/,4],[/poderes (?:para|gerais|especiais)/,2]]},
  contrato_honorarios:{rotulo:'contrato de honorários',artigo:'um',grupo:'cadastro',chave:'contratos',sinais:[[/contrato de (?:prestacao de servicos advocaticios|honorarios)/,8],[/honorarios (?:advocaticios|contratuais|de exito)/,3],[/\bcontratante\b[\s\S]*\bcontratad[oa]\b/,2]]},
  hipossuficiencia:{rotulo:'declaração de hipossuficiência',artigo:'uma',grupo:'cadastro',chave:'declaracao_hipossuficiencia',sinais:[[/declaracao de (?:hipossuficiencia|pobreza|insuficiencia)/,8],[/gratuidade d[ae] justica|justica gratuita/,1]]},
  contrato_social:{rotulo:'contrato social',artigo:'um',grupo:'cadastro',chave:'contrato_social',sinais:[[/contrato social/,6],[/alteracao contratual/,4],[/quotas|capital social/,3],[/junta comercial/,2]]},
  certidao_civil:{rotulo:'certidão de registro civil',artigo:'uma',grupo:'cadastro',chave:'certidoes_familia',sinais:[[/certidao de (?:nascimento|casamento|obito)/,8],[/registro civil das pessoas naturais/,3]]},
  cnis:{rotulo:'CNIS',artigo:'um',grupo:'prova',chave:'cnis',sinais:[[/cadastro nacional de informacoes sociais|\bcnis\b/,7],[/relacoes previdenciarias/,4],[/\bnit\b/,2]]},
  indeferimento_inss:{rotulo:'carta do INSS',artigo:'uma',grupo:'prova',chave:'indeferimento_inss',sinais:[[/indeferi(?:do|mento)[\s\S]{0,120}(?:beneficio|inss)|(?:beneficio|inss)[\s\S]{0,160}indeferi/,6],[/instituto nacional do seguro social/,2],[/comunicacao de decisao/,5]]},
  ctps:{rotulo:'carteira de trabalho',artigo:'uma',grupo:'prova',chave:'ctps',sinais:[[/carteira de trabalho/,6],[/contrato de trabalho/,2],[/data de admissao/,2]]},
  holerite:{rotulo:'holerite',artigo:'um',grupo:'prova',chave:'holerites',sinais:[[/\bholerite\b|contracheque|demonstrativo de pagamento|recibo de (?:pagamento de )?salario/,7],[/salario base|total de (?:vencimentos|proventos)|liquido a receber/,3]]},
  trct:{rotulo:'termo de rescisão',artigo:'um',grupo:'prova',chave:'trct',sinais:[[/termo de rescisao/,8],[/verbas rescisorias/,3]]},
  fgts:{rotulo:'extrato do FGTS',artigo:'um',grupo:'prova',chave:'fgts',sinais:[[/extrato[\s\S]{0,40}fgts|fgts[\s\S]{0,40}extrato/,8],[/fundo de garantia do tempo/,2]]},
  laudo_medico:{rotulo:'laudo médico',artigo:'um',grupo:'prova',chave:'laudos_medicos',sinais:[[/(?:laudo|relatorio|atestado) medico/,6],[/\bcid[- ]?(?:10|11)?\b/,3],[/\bcrm\b/,3],[/paciente/,2]]},
  nota_fiscal:{rotulo:'nota fiscal',artigo:'uma',grupo:'prova',chave:'notas_fiscais',sinais:[[/nota fiscal|\bdanfe\b|\bnf-?e\b/,6],[/chave de acesso/,3]]},
  boletim_ocorrencia:{rotulo:'boletim de ocorrência',artigo:'um',grupo:'prova',chave:'boletim_ocorrencia',sinais:[[/boletim de ocorrencia|registro de ocorrencia/,8],[/policia (?:civil|militar)/,2]]},
  matricula_imovel:{rotulo:'matrícula de imóvel',artigo:'uma',grupo:'prova',sinais:[[/registro de imoveis/,4],[/\bmatricula\b/,3],[/oficial(?:a)? (?:de|do) registro/,2],[/confrontacoes|area de .{0,30}(?:hectares|m2|ha)\b/,2]]},
  // Cópia do processo inteiro: reconhecida pelo tamanho, não pelas palavras (cita de tudo).
  autos:{rotulo:'cópia do processo',artigo:'uma',grupo:'estudo',sinais:[]},
  parecer:{rotulo:'parecer',artigo:'um',grupo:'estudo',sinais:[[/\bparecer\b(?: juridico)?/,5],[/consulente|consulta formulada/,3]]},
  contrato:{rotulo:'contrato',artigo:'um',grupo:'prova',chave:'contrato',sinais:[[/\bcontrato (?:particular )?de\b|instrumento particular/,4],[/clausula (?:primeira|1)/,3],[/as partes acima|\bcontratante\b|\blocador\b|\bvendedor\b/,2]]}
};
const GRUPO_SETOR={judicial:['prazos','Jurídico judicial'],peca:['pecas','Redação'],tecnica:['pericia','Pericial'],cadastro:['cadastro','Cadastro'],prova:['processos','Jurídico judicial'],estudo:['processos','Jurídico judicial']};
const NOME_SETOR={recepcao:'Recepção',cadastro:'Cadastro',iniciais:'Iniciais',processos:'Processos',prazos:'Prazos',pecas:'Peças',pericia:'Perícia',revisao:'Revisão',concluidos:'Concluídos'};

// O título em maiúsculas no alto do documento é o melhor sinal que existe.
const TITULOS=[[/\bSENTENÇA\b/,'sentenca'],[/\bAC[ÓO]RD[ÃA]O\b/,'acordao'],[/\bDECIS[ÃA]O\b/,'decisao'],[/\bDESPACHO\b/,'despacho'],[/\bCONTESTA[ÇC][ÃA]O\b/,'contestacao'],[/\bLAUDO\b/,'laudo_pericial'],[/\bPROCURA[ÇC][ÃA]O\b/,'procuracao'],[/\bPARECER\b/,'parecer']];
function doTitulo(texto){
  const alto=String(texto||'').slice(0,1500);let melhor=null;
  for(const [rx,tipo] of TITULOS){const m=alto.match(rx);if(m&&(!melhor||m.index<melhor.i))melhor={tipo,i:m.index}}
  return melhor?.tipo||null;
}
function pontuar(texto){
  const titulo=doTitulo(texto);
  const t=norm(String(texto||'').slice(0,60000)),topo=t.slice(0,700),linhas=[];
  for(const [tipo,def] of Object.entries(TIPOS)){
    let pontos=0,fortes=0;
    for(const [rx,peso] of def.sinais){
      if(!rx.test(t))continue;
      const noTopo=rx.test(topo);pontos+=noTopo?peso*2:peso;if(noTopo&&peso>=3)fortes++;
    }
    if(pontos&&tipo===titulo)pontos+=5;
    if(pontos)linhas.push({tipo,pontos,fortes});
  }
  return linhas.sort((a,b)=>b.pontos-a.pontos||b.fortes-a.fortes);
}
// Peça cita decisão, sentença e contrato o tempo todo: o endereçamento ao juiz e o "vem, respeitosamente"
// provam que quem fala é advogado, e aí os tipos judiciais não concorrem.
const VOZ_DE_ADVOGADO=/(?:excelentissim[oa]|\bexm[oa]\b)[\s\S]{0,80}?(?:jui[zs]|desembargador|ministr|senhor|\bsr)|^\W*ao (?:douto )?juizo|vem,? (?:mui )?respeitosamente|\bp(?:ede|\.) (?:e espera )?(?:deferimento|provimento)|por seus? (?:advogad|procurador)[a-z]*(?: \w+){0,4},? (?:vem|apresenta|requer)/;
const VOZ_DE_JUIZ=/\b(?:julgo|decido|defiro|indefiro|concedo|acordam os)\b|\bvistos\b[\s\S]{0,40}(?:etc|\.|,)/;
function classificar(texto){
  const t=norm(String(texto||'').slice(0,60000));
  if(t.length<20)return{tipo:null,confianca:'nenhuma',candidatos:[]};
  let linhas=pontuar(texto);
  const advogado=VOZ_DE_ADVOGADO.test(t.slice(0,2500))||(VOZ_DE_ADVOGADO.test(t)&&!VOZ_DE_JUIZ.test(t));
  if(advogado)linhas=linhas.filter(x=>TIPOS[x.tipo].grupo==='peca');
  // Sentença sobre contrato fala de cédula, juros e extrato mais do que de si mesma: se quem fala é o juiz
  // e há sinal de ato judicial, os documentos citados não concorrem.
  else if(VOZ_DE_JUIZ.test(t)){
    const atos=linhas.filter(x=>TIPOS[x.tipo].grupo==='judicial'&&x.pontos>=4);
    linhas=atos.length?atos:linhas.filter(x=>TIPOS[x.tipo].grupo!=='peca');
  }
  const [a,b]=linhas;
  if(!a||a.pontos<4)return{tipo:null,confianca:'nenhuma',candidatos:linhas.slice(0,3).map(x=>x.tipo)};
  // Petição genérica perde para o nome específico da peça quando os dois aparecem.
  const primeiro=a.tipo==='peticao'&&b&&TIPOS[b.tipo].grupo==='peca'&&b.pontos>=5?b:a,segundo=primeiro===a?b:a;
  const mesmoGrupo=segundo&&TIPOS[segundo.tipo].grupo===TIPOS[primeiro.tipo].grupo;
  if(segundo&&!mesmoGrupo&&segundo.pontos>=primeiro.pontos*0.8)return{tipo:null,confianca:'duvida',candidatos:[primeiro.tipo,segundo.tipo]};
  return{tipo:primeiro.tipo,confianca:primeiro.pontos>=8?'alta':'media',candidatos:linhas.slice(0,3).map(x=>x.tipo)};
}
// O nome que a pessoa dá ao documento ("RG da Maria", "é a sentença", "contrato do banco").
const APELIDOS=[[/\b(?:rg|cnh|identidade|habilitacao)\b/,'identidade'],[/\bcpf\b/,'cpf'],[/comprovante de (?:endereco|residencia)|conta de (?:luz|agua|energia)/,'comprovante_endereco'],[/procuracao/,'procuracao'],
  [/contrato de honorarios|contrato (?:do|com o) (?:cliente|escritorio)/,'contrato_honorarios'],[/hipossuficiencia|declaracao de pobreza/,'hipossuficiencia'],[/contrato social/,'contrato_social'],[/certidao de (?:nascimento|casamento|obito)/,'certidao_civil'],
  [/sentenca/,'sentenca'],[/acordao/,'acordao'],[/decisao|liminar/,'decisao'],[/despacho/,'despacho'],[/citacao/,'citacao'],[/intimacao/,'intimacao'],[/auto de infracao/,'auto_infracao'],[/\bcda\b|divida ativa/,'cda'],
  [/contestacao/,'contestacao'],[/apelacao|agravo|recurso|embargos|contrarrazoes/,'recurso'],[/\binicial\b/,'peticao_inicial'],[/peticao|\bpeca\b|minuta|replica/,'peticao'],
  [/laudo pericial|pericia/,'laudo_pericial'],[/laudo|atestado|relatorio medico/,'laudo_medico'],[/cedula|\bccb\b|contrato (?:do|com o|de) (?:banco|financiamento|emprestimo)|contrato bancario/,'contrato_bancario'],[/planilha|demonstrativo/,'planilha_divida'],[/extrato (?:do )?fgts/,'fgts'],[/\bcnis\b/,'cnis'],[/extrato/,'extrato_bancario'],
  [/carteira de trabalho|\bctps\b/,'ctps'],[/holerite|contracheque/,'holerite'],[/rescisao/,'trct'],[/nota fiscal/,'nota_fiscal'],[/boletim|\bbo\b/,'boletim_ocorrencia'],[/matricula/,'matricula_imovel'],[/parecer/,'parecer'],[/contrato/,'contrato']];
function tipoPelaFala(fala){const t=norm(fala);if(!t)return null;for(const [rx,tipo] of APELIDOS)if(rx.test(t))return tipo;return null}

const CNJ=/(?<!\d)\d{7}-?\d{2}\.?\d{4}\.?\d\.?\d{2}\.?\d{4}(?!\d)/g;
function numeros(texto){
  const validos=[],invalidos=[];
  for(const m of String(texto||'').match(CNJ)||[]){const n=m.replace(/\D/g,'');const alvo=cnjValid(n)?validos:invalidos;if(!alvo.includes(n))alvo.push(n)}
  return{validos,invalidos};
}
function documentosDePessoa(texto){
  const t=String(texto||''),cpfs=[],cnpjs=[];
  for(const m of t.match(/(?<!\d)\d{3}\.\d{3}\.\d{3}-\d{2}(?!\d)/g)||[])if(cpfValid(m)&&!cpfs.includes(m))cpfs.push(m);
  for(const m of t.match(/(?<!\d)\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}(?!\d)/g)||[])if(cnpjValid(m)&&!cnpjs.includes(m))cnpjs.push(m);
  // CPF só com números vale quando a palavra CPF está ao lado (11 números soltos podem ser telefone).
  for(const m of t.matchAll(/cpf[^\d]{0,20}(\d{11})(?!\d)/gi)){const f=m[1].replace(/(\d{3})(\d{3})(\d{3})(\d{2})/,'$1.$2.$3-$4');if(cpfValid(m[1])&&!cpfs.includes(f))cpfs.push(f)}
  return{cpfs,cnpjs};
}
const NOME_PESSOA=String.raw`([A-ZÀ-Ý][A-Za-zÀ-ÿ']+(?:[ \t]+(?:d[aeo]s?|e|[A-ZÀ-Ý][A-Za-zÀ-ÿ']+)){1,7})`;
// Dados que só valem quando o documento traz o rótulo ao lado ("Nome:", "Outorgante:").
function dadosPessoais(texto,{tipo=null,cliente=null}={}){
  const t=String(texto||'').replace(/\r/g,''),out={};
  const nome=t.match(new RegExp(String.raw`(?:OUTORGANTE|Outorgante|NOME(?: COMPLETO| CIVIL| E SOBRENOME)?|Nome(?: completo| civil| e sobrenome)?|DECLARANTE|Declarante|CONTRATANTE|Contratante|TITULAR|Titular|CLIENTE|Cliente)\s*[:\n]\s*`+NOME_PESSOA));
  if(nome&&nome[1].split(/\s+/).length>=2)out.nome=nome[1].replace(/\s+/g,' ').trim().slice(0,160);
  // Identidade lida de PDF costuma vir sem os dois-pontos: "NOME MARIA DE SOUZA".
  if(!out.nome&&['identidade','cpf'].includes(tipo)){const s=t.match(/(?:^|\n)[ \t]*NOME[ \t]+(?!D[OA] |E SOBRENOME|SOCIAL|CIVIL|COMPLETO|FANTASIA)([A-ZÀ-Ý']{2,}(?:[ \t]+[A-ZÀ-Ý']+){1,7})/);if(s)out.nome=s[1].replace(/\s+/g,' ').trim()}
  const d=documentosDePessoa(t);if(d.cpfs.length===1)out.cpf=d.cpfs[0];
  if(['identidade','cpf','procuracao','contrato_honorarios','hipossuficiencia','certidao_civil'].includes(tipo)){const q=Qualificacao.doDocumento(t);if(tipo==='certidao_civil')delete q.estado_civil;Object.assign(out,q)}
  const nasc=t.match(/(?:data de nascimento|nascimento|nascid[oa] em)\s*[:\n]?\s*(\d{2}\/\d{2}\/\d{4})/i);if(nasc&&dataValida(nasc[1]))out.data_nascimento=nasc[1];
  const cep=t.match(/\bCEP\s*[:.]?\s*(\d{2}\.?\d{3}-?\d{3})\b/i);if(cep)out.cep=cep[1].replace(/\D/g,'').replace(/(\d{5})(\d{3})/,'$1-$2');
  const end=t.match(/(?:endere[çc]o|residente (?:e domiciliad[oa] )?(?:na|no|em|à))\s*[:\n]?\s*([^\n;]{12,160})/i);if(end)out.endereco=end[1].replace(/\s+/g,' ').replace(/[,.\s]+$/,'').trim();
  if(out.endereco){const cid=t.match(/(?:^|\n)\s*(?:cidade|munic[ií]pio)\s*(?:\/\s*UF)?\s*[:\n]\s*([A-Za-zÀ-ÿ' ]{3,40}(?:\s*[-\/]\s*[A-Z]{2})?)/i);if(cid&&!palavras(out.endereco).includes(palavras(cid[1]).split(' ')[0]))out.endereco+=', '+cid[1].trim()}
  if(tipo==='comprovante_endereco'){
    const conta=Qualificacao.enderecoDaConta(t,cliente||out.nome);
    if(conta&&!out.endereco)Object.assign(out,conta);
    // Conta sem rótulo de nome, mas com o nome do cliente escrito por inteiro: é dele.
    if(!out.nome&&cliente&&contem(palavras(t),palavras(cliente)))out.nome=cliente;
  }
  return out;
}
function dataValida(br){const m=String(br||'').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);if(!m)return false;const d=new Date(Date.UTC(+m[3],+m[2]-1,+m[1]));return d.getUTCDate()===+m[1]&&d.getUTCMonth()===+m[2]-1&&+m[3]>1900}

const POR_EXTENSO={cinco:5,oito:8,dez:10,quinze:15,vinte:20,trinta:30};
// Prazo escrito no documento, com o trecho literal. "15 (quinze) dias" e "quinze dias" também valem.
function prazosDoTexto(texto){
  const t=String(texto||'').replace(/\s+/g,' '),out=[],vistos=new Set();
  const rx=/(?:prazo(?:\s+legal)?(?:\s+\w+){0,3}?|\bem|\bdentro de)\s+(?:de\s+)?(\d{1,3}|cinco|oito|dez|quinze|vinte|trinta)\s*(?:\([^)]{2,30}\)\s*)?dias?(?:\s+(úteis|uteis|corridos|consecutivos))?/gi;
  let m;while((m=rx.exec(t))){
    const dias=POR_EXTENSO[m[1].toLowerCase()]||Number(m[1]);if(!(dias>=1&&dias<=365))continue;
    // "em 30 dias" solto pode ser parcela ou entrega: sem a palavra prazo, só vale perto de um verbo de resposta.
    const volta=t.slice(Math.max(0,m.index-140),m.index+m[0].length+80);
    if(!/prazo/i.test(m[0])&&!/(manifest|respon|contest|recorr|apresent|cumpr|emend|regulariz|recolh|impugn|especifi|junt)/i.test(volta))continue;
    if(vistos.has(dias))continue;vistos.add(dias);
    out.push({dias,modo:/corrid|consecut/i.test(m[2]||'')?'corridos':/uteis|úteis/i.test(m[2]||'')?'uteis':'nao_informado',trecho:t.slice(Math.max(0,m.index-60),m.index+m[0].length+40).trim()});
  }
  return out.slice(0,6);
}
// Prazo em HORAS ("48 horas", "48 (quarenta e oito) horas", "quarenta e oito horas"): o LEX não conta, avisa.
function horasDoTexto(texto){
  const t=String(texto||'').replace(/\s+/g,' '),out=[];
  const rx=/(?:prazo(?:\s+\w+){0,3}?|\bem|\bdentro de|\bno máximo)\s+(?:de\s+|em\s+)?(?:até\s+)?(\d{1,3}|vinte e quatro|quarenta e oito|setenta e duas|doze|seis|duas)\s*(?:\([^)]{2,30}\)\s*)?(?:horas?|hs?)\b/gi;
  let m;while((m=rx.exec(t))){
    const volta=t.slice(Math.max(0,m.index-140),m.index+m[0].length+80);
    if(!/prazo/i.test(m[0])&&!/(manifest|respon|apresent|cumpr|emend|regulariz|recolh|junt|comprov|pag|inform|restabele|suspend|libera)/i.test(volta))continue;
    out.push({horas:m[1],trecho:t.slice(Math.max(0,m.index-60),m.index+m[0].length+40).trim()});
  }
  return out.slice(0,3);
}
// A frase que decide, copiada do documento (nunca resumida pelo programa).
function dispositivo(texto){
  const t=String(texto||'').replace(/\s+/g,' ');
  const m=t.match(/(?:JULGO|Julgo|julgo|DEFIRO|Defiro|defiro|INDEFIRO|Indefiro|indefiro|ACORDAM|Acordam|nego provimento|NEGO PROVIMENTO|dou (?:parcial )?provimento|DOU (?:PARCIAL )?PROVIMENTO)[^.;]{10,260}[.;]?/);
  return m?m[0].trim():null;
}
function achados(texto,tipo){
  const out=[],grupo=TIPOS[tipo]?.grupo;
  if(grupo==='judicial'){
    const d=dispositivo(texto);if(d)out.push('Decidiu: "'+d+'"');
    const h=horasDoTexto(texto)[0];if(h)out.unshift('PRAZO EM HORAS, que eu não conto. Leia agora: "'+h.trecho+'"');
    for(const p of prazosDoTexto(texto).slice(0,2))out.push('Prazo escrito no documento: '+p.dias+' dias'+(p.modo==='corridos'?' corridos':p.modo==='uteis'?' úteis':'')+' ("'+p.trecho+'")');
  }
  if(grupo==='tecnica'||grupo==='peca'){
    const valores=[...new Set(String(texto||'').match(/R\$\s?\d{1,3}(?:\.\d{3})*,\d{2}/g)||[])];
    if(valores.length)out.push('Valores citados: '+valores.slice(0,4).join(', ')+(valores.length>4?' e mais '+(valores.length-4):''));
    const taxa=String(texto||'').match(/(\d{1,2},\d{1,4})\s?%\s*(?:a\.? ?m\.?|ao m[êe]s)/i);if(taxa)out.push('Juros escritos: '+taxa[1]+'% ao mês');
  }
  return out;
}

// O nome do CLIENTE do processo. O adversário (quase sempre um banco) aparece em dezenas de casos e
// não identifica nenhum.
function nomesDoCliente(p){
  const lista=[p?.cliente,p?.nome_completo,p?.razao_social,String(p?.nome||'').replace(/\([^)]*\)/g,' ').split(/\s+(?:x|vs?\.?|versus)\s+|\s+[-–—|]\s+/i)[0]];
  return[...new Set(lista.map(palavras).filter(n=>n.split(' ').filter(w=>w.length>2).length>=2))];
}
const contem=(texto,nome)=>(' '+texto+' ').includes(' '+nome+' ');
const FECHADO=/CONCLU|ARQUIV|ENTREGUE|GANHO|PERDIDO/i;
// Procura o caso. certeza: 'numero' e 'cpf' vêm de dado único; 'nome' é nome completo de um só cliente;
// tudo o mais vira pergunta com as opções.
function casar({texto='',legenda='',tipo=null,casoAtualId=null}={},processos=[]){
  const vivos=(Array.isArray(processos)?processos:[]).filter(p=>p&&p.id!=null);
  const doc=numeros(String(texto).slice(0,200000)),fala=numeros(legenda),pessoal=TIPOS[tipo]?.grupo==='cadastro';
  const porNumero=n=>vivos.filter(p=>hasCnj(p,n));
  const res=(processo,como,extra={})=>({processo,como,candidatos:[],numero_fora:null,invalidos:doc.invalidos.map(formatCnj),...extra});
  const pergunta=(candidatos,motivo,extra={})=>({processo:null,como:null,candidatos:[...new Set(candidatos)].slice(0,6),motivo,numero_fora:null,invalidos:doc.invalidos.map(formatCnj),...extra});
  const citados=[];for(const n of doc.validos)for(const p of porNumero(n))if(!citados.includes(p))citados.push(p);
  // 1) O que a pessoa escreveu junto do arquivo.
  let dito=[],seguro=true;
  if(fala.validos.length===1)dito=porNumero(fala.validos[0]);
  else if(legenda){const r=casosPelaFala(legenda,vivos);dito=r.casos;seguro=r.seguro}
  if(dito.length===1&&seguro){
    if(citados.length&&!citados.includes(dito[0]))return pergunta([dito[0],...citados],'conflito');
    return res(dito[0],'voce');
  }
  // 2) Número do processo escrito no documento.
  if(citados.length===1){
    const primeiro=doc.validos[0];
    if(hasCnj(citados[0],primeiro)||doc.validos.length===1)return res(citados[0],'numero');
    return pergunta(citados,'cita_outro_numero',{numero_fora:formatCnj(primeiro)});
  }
  if(citados.length>1)return pergunta(citados,'varios_numeros');
  if(doc.validos.length&&!pessoal)return pergunta([...dito,...porPessoa(texto,vivos).lista],'numero_fora',{numero_fora:formatCnj(doc.validos[0])});
  if(dito.length)return pergunta(dito,dito.length>1?'varios_nomes':'nome_parecido');
  // 3) CPF, CNPJ ou nome completo do cliente.
  const pessoa=porPessoa(texto,vivos);
  if(pessoa.lista.length===1&&pessoa.como)return res(pessoa.lista[0],pessoa.como);
  if(pessoa.lista.length>1){
    const abertos=pessoa.lista.filter(p=>!FECHADO.test(String(p.status||'')));
    if(abertos.length===1&&pessoa.como==='cpf')return res(abertos[0],'cpf');
    return pergunta(abertos.length?abertos:pessoa.lista,'mesmo_cliente');
  }
  const atual=casoAtualId!=null?vivos.find(p=>String(p.id)===String(casoAtualId)):null;
  return pergunta([...pessoa.lista,...(atual?[atual]:[])],pessoa.lista.length?'nome_curto':'sem_pista');
}
function porPessoa(texto,vivos){
  const d=documentosDePessoa(texto),dig=v=>String(v||'').replace(/\D/g,''),docs=[...d.cpfs,...d.cnpjs].map(dig);
  const comDoc=vivos.filter(p=>[p.cpf,p.cnpj,p.documento].map(dig).some(x=>x.length>=11&&docs.includes(x)));
  if(comDoc.length)return{lista:comDoc,como:'cpf'};
  const t=palavras(String(texto||'').slice(0,200000)),comNome=vivos.filter(p=>nomesDoCliente(p).some(n=>contem(t,n)));
  // CPF diferente do cadastrado com o mesmo nome é homônimo até prova em contrário.
  const homonimo=comNome.length===1&&docs.length&&dig(comNome[0].cpf||comNome[0].documento).length===11&&d.cpfs.length===1;
  const completo=comNome.length>=1&&nomesDoCliente(comNome[0]).some(n=>contem(t,n)&&n.split(' ').filter(w=>w.length>2).length>=3);
  return{lista:comNome,como:completo&&!homonimo?'nome':null};
}
const VAZIAS=new Set('documentos arquivos papeis casos processos clientes contratos laudos extratos ate sexta quinta quarta terca segunda sabado domingo semana mes qual quais quando quanto quem onde como cade falta faltam falou tem ter ver mostra mostre manda mande mandar envia envie passa passe leva leve bota bote faz faca fazer prepara prepare monta monte redige redija elabora elabore gera gere quero preciso precisa pode abre abra abrir cria crie criar cadastra cadastre cadastrar cadastro anota anote marca marque dias dia uteis util data vence vencimento prazos conferido confere conferir confirma confirme pronto iniciais inicio processos pecas pericia pericial revisao setor situacao status andamento resumo resume tarefa quesitos calculo calcula recalcula auto infracao honorarios conta luz recorre recorra apela apele agrava embarga replica manifestacao impugnacao contrarrazoes aprovo aprova aprovar corrige corrija corrigir publicado publicada publicacao diario ciencia intimado disponibilizado hoje ontem amanha urgente agora favor tambem entao aqui ali sobre contra ainda chegou chegaram recebi recebeu juntar juntado aplica dispensa dispensado o a os as um uma de do da dos das no na nos nas em para pra pro por e com que ao aos este esta esse essa isso isto caso processo cliente documento arquivo pdf foto contrato sentenca decisao despacho intimacao citacao peticao inicial contestacao recurso apelacao agravo laudo extrato planilha procuracao rg cpf cnh identidade comprovante endereco residencia parecer minuta peca nossa nosso deles segue veja olha analise analisa analisar audite auditar audita protocolo antes prazo banco sr sra dr dra dona seu novo nova guarda guarde coloca coloque anexa anexe junta junte favor é'.split(' ').map(norm));
// Casos citados na fala da pessoa. seguro=false quando sobrou, colada ao nome achado, uma palavra que o
// caso não tem: "Maria Souza" não é o caso do "Souza Lima". Aí a resposta certa é perguntar.
function casosPelaFala(fala,processos){
  const doc=numeros(fala);
  if(doc.validos.length)return{casos:processos.filter(p=>doc.validos.some(n=>hasCnj(p,n))),seguro:true,termos:doc.validos};
  if(doc.invalidos.length)return{casos:[],seguro:false,termos:doc.invalidos};
  const todas=palavras(fala).split(' ').filter(Boolean),util=w=>w.length>2&&!VAZIAS.has(w)&&!/^\d+$/.test(w);
  const termos=todas.filter(util);
  if(!termos.length)return{casos:[],seguro:true,termos:[]};
  const campo=p=>' '+palavras([p.nome,p.cliente,p.nome_completo,p.razao_social,p.partes].filter(Boolean).join(' '))+' ';
  const tem=(p,parte)=>parte.every(w=>campo(p).includes(' '+w+' '));
  const inteiros=processos.filter(p=>tem(p,termos));
  if(inteiros.length)return{casos:inteiros,seguro:true,termos};
  const LIGA=new Set(['de','da','do','das','dos','e']);
  for(let tam=Math.min(5,termos.length-1);tam>=1;tam--)for(let i=0;i+tam<=termos.length;i++){
    const parte=termos.slice(i,i+tam);if(tam===1&&parte[0].length<4)continue;
    const casos=processos.filter(p=>tem(p,parte));if(!casos.length)continue;
    // Vizinhas coladas (ou só com "da", "de" no meio) que não são deste nome.
    let a=-1;for(let k=0;k+tam<=todas.length&&a<0;k++)if(todas[k]===parte[0])a=k;
    let ini=a-1,fim=a;let restam=tam;while(fim<todas.length&&restam){if(parte.includes(todas[fim]))restam--;fim++}
    if(LIGA.has(todas[ini])&&util(todas[ini-1]||''))ini--;
    if(LIGA.has(todas[fim])&&util(todas[fim+1]||''))fim++;
    const estranha=w=>w&&util(w);
    return{casos,seguro:!estranha(todas[ini])&&!estranha(todas[fim]),termos:parte};
  }
  return{casos:[],seguro:false,termos};
}
// Peça nossa ou da outra parte? Só a OAB da assinatura prova. Sem ela, pergunta.
function autoria(texto,oabs=[]){
  const nossas=new Set((oabs||[]).map(o=>String(o).toUpperCase().replace(/[^A-Z0-9]/g,'')).filter(Boolean).map(chaveOab));
  const doc=[...String(texto||'').matchAll(/OAB\s*[\/\-–]?\s*([A-Z]{2})?\s*(?:n[º°o.]*\s*)?([\d.]{3,9})(?:\s*[\/\-–]\s*([A-Z]{2}))?/gi)].map(m=>chaveOab((m[1]||m[3]||'')+m[2].replace(/\D/g,''))).filter(x=>/\d{3}/.test(x));
  if(!doc.length)return null;
  if(nossas.size&&doc.some(x=>nossas.has(x)))return'nossa';
  return nossas.size?'contraria':null;
}
function chaveOab(v){const s=String(v).toUpperCase();return(s.match(/[A-Z]{2}/)||[''])[0]+String(s.replace(/\D/g,'')).replace(/^0+/,'')}
// Para onde vai. Quando o caso ainda está no Cadastro, tudo que não é judicial completa o Cadastro.
function destino({tipo,autor=null,setorAtual=null}={}){
  const def=TIPOS[tipo];if(!def)return null;
  if(def.grupo==='peca'&&autor==='nossa')return{setor:'revisao',agente:'Revisão'};
  if(setorAtual==='cadastro'&&def.grupo!=='judicial')return{setor:'cadastro',agente:'Cadastro'};
  const [setor,agente]=GRUPO_SETOR[def.grupo];return{setor,agente};
}
const comDono=(tipo,autor)=>comArtigo(tipo)+(autor==='nossa'?(TIPOS[tipo]?.artigo==='uma'?' nossa':' nosso'):autor?' da outra parte':'');
const rotulo=tipo=>TIPOS[tipo]?.rotulo||'documento';
const comArtigo=tipo=>TIPOS[tipo]?TIPOS[tipo].artigo+' '+TIPOS[tipo].rotulo:'um documento';
module.exports={TIPOS,NOME_SETOR,classificar,tipoPelaFala,numeros,documentosDePessoa,dadosPessoais,prazosDoTexto,horasDoTexto,dispositivo,achados,casar,casosPelaFala,nomesDoCliente,autoria,destino,rotulo,comArtigo,comDono,dataValida,norm,palavras};
