'use strict';
// Ordens do escritório ditas do jeito da pessoa, entendidas sem IA. Devolve o que ela quer e com que
// dados; não executa nada e não escolhe processo. O que não reconhece devolve null, e a conversa segue
// para a IA (quando há crédito) ou para a lista do que funciona sem ela.
const {lerData,lerMarco}=require('./prazo-conversa');
const {tipoPelaFala,numeros,documentosDePessoa,NOME_SETOR,norm}=require('./triagem-documentos');
const {cpfValid}=require('./party-profile');
const Q=require('./qualificacao');
const SETORES=Object.entries({cadastro:/cadastros?/,recepcao:/recepcao/,iniciais:/iniciais|inicial/,processos:/processos/,prazos:/prazos?/,pecas:/pecas?|redacao/,pericia:/pericias?/,revisao:/revisao/,concluidos:/concluidos|arquivados/});
const FALA_DE_CASO=/\s+(?:alegando|sustentando|pedindo|dizendo|considerando|porque|com base|e (?:pede|peca|alega|alegue|inclui|inclua)|para (?:que|pedir|alegar|requerer)|sobre)\b[\s\S]*$/i;
const TAREFAS=[['auditoria_protocolo',/(?:audit|conf[ei]r|revis)\w*[\s\S]{0,40}(?:antes d[oe] protocol|nossa (?:peca|peticao|minuta)|(?:esta|essa) (?:peca|minuta|peticao))/],['auditoria_peca',/audit\w*[\s\S]{0,40}(?:deles|contrari|contestacao|do banco|da outra parte)/],
  ['quesitos',/quesitos/],['contestacao',/contestacao|contestar\b/],['recurso',/recurso|apelacao|agravo|embargos|contrarrazoes|\brecorr[ea]\w*|\bapel[ea]\b|\bagrav[ea]\b/],['pericia',/pericia|recalcul|calcul[ea]|parecer (?:tecnico|pericial)/],
  ['peticao',/peticao|\binicial\b|replica|impugnacao|manifestacao|alegacoes finais|\bpeca\b/],['decisao_adversa',/analis\w*[\s\S]{0,40}(?:sentenca|decisao|acordao)[\s\S]{0,40}(?:advers|desfavor|contra (?:nos|a gente|o cliente)|reform|que perdemos)/],['analise',/\banalis\w*|\banalise\b/]];
const VERBO_TAREFA=/^(?:lex[, ]+)?(?:por favor[, ]+)?(?:pode )?(?:fa(?:z|ca|zer)|elabor\w+|prepar\w+|redi[gj]\w+|mont\w+|ger[ae]\w*|escrev\w+|pe[dc]\w+|quero|preciso d\w+|analis\w+|audit\w+|recorr[ea]\w*|apel[ea]|agrav[ea]|recalcul\w+|calcul\w+|conf[ei]r[aei]\w*|contest[ea]|revis[ea]\w*)\b/;
const NOME=String.raw`[A-Za-zÀ-ÿ'][A-Za-zÀ-ÿ'.]*(?:\s+[A-Za-zÀ-ÿ'][A-Za-zÀ-ÿ'.]*){0,8}`;

function cadastrar(txt){
  const t=norm(txt);
  if(!/^(?:lex[, ]+)?(?:por favor[, ]+)?(?:cadastr[ae]\w*|nov[oa] cliente|abr[aei]\w* (?:um |uma |o |a )?(?:caso|ficha|cadastro|pasta)|cri[ae]\w* (?:um |uma |o |a )?(?:caso|ficha|cadastro|cliente|pasta))\b/.test(t))return null;
  if(numeros(txt).validos.length||/^\S+ (?:o )?processo\b/.test(t)||/\boab\b/.test(t))return null;
  const corpo=String(txt).replace(/\s+(?:pra|para)\s+mim\b/i,'').replace(/^(\s*(?:lex[, ]+)?\S+)\s+a[íi](?=\s)/i,'$1').replace(/^\s*(?:lex[, ]+)?(?:por favor[, ]+)?/i,'').replace(/^(?:cadastr\S*|nov[oa] cliente|abr\S*|cri\S*)\s*[:,-]?\s*/i,'')
    .replace(/^(?:(?:um|uma|o|a)\s+)?(?:caso|ficha|cadastro|pasta|cliente)\b(?:\s+nov[oa])?\s*[:,-]?\s*/i,'').replace(/^(?:para|pra|pro|d[aeo]|do cliente|da cliente)\s+/i,'').replace(/^(?:(?:o|a)\s+)?(?:cliente|sr\.?|sra\.?|senhor|senhora|dona|empresa)\s+/i,'').replace(/^(?:o|a)\s+/i,'');
  const m=corpo.match(new RegExp('^('+NOME+')'));
  let nome=m?m[1]:'';nome=nome.split(/\s+(?=(?:contra|cpf|cnpj|telefone|celular|whats\w*|caso|ação|acao|que|quer|com|no|na|para|sobre|é|e o|e a)\b)/i)[0].replace(/[.,;]+$/,'').trim();
  const adv=corpo.match(/\bcontra\s+(?:o|a|os|as)?\s*([^,;.\n]{3,80}?)(?=\s*(?:,|;|\.|\n|$|\bcpf\b|\btelefone\b|\bcaso\b))/i);
  const doc=documentosDePessoa(corpo),solto=corpo.match(/(?<!\d)\d{11}(?!\d)/),tel=corpo.match(/(?:tel\w*|cel\w*|whats\w*|fone)\D{0,12}((?:\+?55\s*)?\(?\d{2}\)?[\s-]*9?\d{4}[\s-]?\d{4})/i);
  const cpfEscrito=corpo.match(/cpf\D{0,6}([\d.\-]{11,14})/i);
  return{acao:'cadastrar',nome,cpf:doc.cpfs[0]||(cpfEscrito?cpfEscrito[1]:null)||(solto&&cpfValid(solto[0])?solto[0]:null),cnpj:doc.cnpjs[0]||null,telefone:tel?tel[1].trim():null,adverso:adv?adv[1].trim():null,descricao:String(txt).trim(),direta:true};
}
// "faz a procuração da Maria", "prepara a declaração de hipossuficiência do João", "faz os dois documentos da Rita".
const DOC_PROCURACAO=/\bprocurac(?:ao|oes)\b/,DOC_DECLARACAO=/\bhipossuficiencia\b|\bdeclaracao de (?:pobreza|insuficiencia)\b|\bdeclaracao(?= d[aeo] (?!imposto|inss|ir\b|renda)|$)/;
function documentoCliente(cru,t){
  if(!/^(?:lex[, ]+)?(?:por favor[, ]+)?(?:pode |me )?(?:fa(?:z|ca|zer)|prepar\w+|elabor\w+|mont\w+|ger[ae]\w*|emit[ae]\w*|redi[gj]\w+|preench\w+|cri[ae]\w*|preciso d\w+|quero que (?:faca|prepare))\b/.test(t))return null;
  const cedo=t.slice(0,110),tipos=[];
  if(DOC_PROCURACAO.test(cedo))tipos.push('procuracao');if(DOC_DECLARACAO.test(cedo))tipos.push('hipossuficiencia');
  if(!tipos.length&&/\bos dois(?: documentos| papeis)?\b|\bdocumentos (?:do cliente|para assinar)\b/.test(cedo))tipos.push('procuracao','hipossuficiencia');
  if(!tipos.length||/\b(?:analise|contestacao|recurso|peticao|inicial|quesitos)\b/.test(cedo.split(/procurac|declarac/)[0]))return null;
  const fala=cru.replace(/^[\s\S]*?(?=procura|declara|os dois|documentos)/i,'').replace(/procura[çc](?:[ãa]o|[õo]es)|declara[çc][ãa]o|hipossufici[êe]ncia|pobreza|insufici[êe]ncia|ad judicia|justi[çc]a gratuita|os dois|documentos|pap[ée]is|para assinar|econ[ôo]mica/gi,' ');
  return{acao:'documento_cliente',tipos,fala,direta:true};
}
// "Maria das Dores: casada, lavradora, RG MG-1.234.567 SSP/MG" e "estado civil da Maria é casada".
const CAMPO_FALA=[['estado_civil',/^estado civil/],['profissao',/^profissao/],['nacionalidade',/^nacionalidade/],['rg',/^(?:rg|identidade)/],['cep',/^cep/],['data_nascimento',/^(?:data de )?nascimento/],['representante',/^representante/]];
function dadosDoCliente(cru,t){
  const m=cru.match(/^(?:corri(?:ja|ge|gir)\s+|muda\s+|troca\s+|atualiza\s+)?(?:o\s+|a\s+)?(estado civil|profiss[ãa]o|nacionalidade|rg|identidade|cep|(?:data de )?nascimento|representante)\s+d[aeo]\s+(.+?)\s*(?:\s(?:é|eh|para)\s|=|:)\s*(.+)$/i);
  if(m){const campo=CAMPO_FALA.find(([,rx])=>rx.test(t.replace(/^(?:corri\w+|muda|troca|atualiza) /,'').replace(/^(?:o|a) /,'')))[0],v=Q.valorDe(campo,m[3]);return{acao:'cadastro_dados',fala:m[2],dados:v||{},nao:v?[]:[m[3]],direta:true}}
  const l=cru.match(/^(?:dados d[aeo]\s+)?([A-Za-zÀ-ÿ'][A-Za-zÀ-ÿ' .]{2,80}?)\s*:\s*([\s\S]+)$/);
  if(l&&!/^(?:andamento|status|corri|tarefa|aviso|obs)/.test(t)){const r=Q.daFala(l[2]);if(Object.keys(r.dados).length)return{acao:'cadastro_dados',fala:l[1],...r,direta:true}}
  return null;
}
function interpretar(txt,{now=new Date()}={}){
  const cru=String(txt||'').trim(),t=norm(cru).replace(/[!?.]+$/,'');
  if(!t||t.length>1500)return null;
  const fala=cru.replace(FALA_DE_CASO,'');
  let m;
  if(/^\/?(?:fila|documentos)$/.test(t)||/\b(?:que tem|como (?:esta|anda)|ver|mostra\w*) (?:n?a )?fila\b/.test(t)||/(?:quais|que) (?:documentos|arquivos) (?:chegaram|entraram)|o que chegou/.test(t))return{acao:'fila',direta:true};
  if(/^(?:cancel|limp|esvazi)\w* (?:a )?fila/.test(t))return{acao:'cancelar_fila',direta:true};
  if((m=t.match(/(?:(?:quais|que|lista\w*|mostra\w*)[\s\S]{0,20}(?:casos?|clientes?|processos?)|^quem)[\s\S]{0,16}\b(?:n[oa]s?|em|d[oa]) (?:setor (?:de |da |do )?)?([a-z]+)$/))){const s=SETORES.find(([,rx])=>new RegExp('^(?:'+rx.source+')$').test(m[1]));if(s)return{acao:'casos_do_setor',setor:s[0],direta:true}}
  // "aprovo o acordo" não aprova minuta: só vale sozinho, com o código ou falando da peça.
  if(/^aprov(?:o|a|ad[oa]|ar)(?:$| (?:a |o |as |os )?(?:minuta|peca|peticao|contestacao|recurso|apelacao|agravo|laudo|pericia|quesitos|analise|replica|inicial)\b| [a-f0-9]{8}$)/.test(t))return{acao:'aprovar',vaga:/^aprov\w+$/.test(t),id:(t.match(/\b[a-f0-9]{8}\b/)||[])[0]||null,fala,direta:true};
  if((m=cru.match(/^(?:corri(?:ja|ge|gir)|muda|mude|troca|troque|atualiza|atualize)\s+(?:o\s+|a\s+)?(cpf|telefone|celular|whatsapp|e-?mail|endere[çc]o)\s+d[aeo]\s+(.+?)\s+para\s+(.+)$/i)))return{acao:'cadastro_dado',campo:norm(m[1]).replace('-',''),fala:m[2],valor:m[3].trim().replace(/[.]$/,''),direta:true};
  if((/:|\b(?:minuta|pe[çc]a|peti[çc][ãa]o|contesta[çc][ãa]o|recurso|laudo)\b/i.test(cru)||/^\S+$/.test(cru))&&(m=cru.match(/^(?:corri(?:ja|ge|gir)|refa(?:z|ça|zer)|ajust\w+|devolv\w+)\b(?:\s+(?:a|o))?(?:\s+(?:minuta|peça|peca|petição|peticao|contestação|contestacao|recurso|laudo))?(?:\s+(?:do|da|de)\s+[^:]{2,80}(?=:))?\s*[:,-]?\s*([\s\S]*)$/i)))return{acao:'corrigir',motivo:m[1].trim(),fala:cru.split(':')[0],direta:true};
  if((m=t.match(/^(?:revisar|abrir|abre|ver|mostra\w*|manda\w*)(?: de novo)?(?: a)?(?: minuta| tarefa)? ([a-f0-9]{8})$/)))return{acao:'minuta',id:m[1],direta:true};
  if(/^(?:me )?(?:manda\w*|mostra\w*|abre|quero ver|cade|ver) (?:de novo )?(?:a |as )?minutas?\b/.test(t))return{acao:'minuta',id:null,fala,direta:true};
  const c=cadastrar(cru);if(c)return c;
  // Quem assina a procuração: dito pelo escritório, vale para todas.
  if((m=cru.match(/^(?:o\s+)?advogad[oa](?:\s+(?:respons[áa]vel|do escrit[óo]rio|das? procura\S+))?\s*(?::|\sé\s)\s*(.+)$/i)))return{acao:'advogado_dado',texto:m[1].trim(),direta:true};
  if((m=cru.match(/^(?:o\s+)?endere[çc]o\s+do\s+escrit[óo]rio\s*(?::|\sé\s)?\s*(.+)$/i)))return{acao:'advogado_dado',endereco:m[1].trim(),direta:true};
  const dc=documentoCliente(cru,t);if(dc)return dc;
  if((m=cru.match(/^(?:o\s+)?caso\s+d[aeo]\s+(.{3,80}?)\s*(?:\sé\s(?:de\s|sobre\s)?|:)\s*(.{4,1500})$/i))&&!/^(?:urgente|ativo|recursal|aguardando|ganho|perdido|arquivado)$/i.test(m[2].trim()))return{acao:'cadastro_caso',fala:m[1],texto:m[2].trim(),direta:true};
  const dd=dadosDoCliente(cru,t);if(dd)return dd;
  if((m=cru.match(/^andamento\s+(.+?):\s*([\s\S]+)$/i)))return{acao:'andamento',fala:m[1],texto:m[2].trim(),direta:true};
  if((m=cru.match(/^status\s+(.+?)\s+(urgente|ativo|recursal|aguardando|ganho|perdido|arquivado|em_prep)\s*$/i)))return{acao:'status',fala:m[1],valor:m[2].toUpperCase(),direta:true};
  if((m=t.match(/^(arquiv\w+|encerr\w+|conclu\w+|finaliz\w+) (?:o |a )?(?:caso|processo|pasta)?/))&&!/mensagem|conversa|contato|documento|anexo/.test(t)&&/^(?:arquiv(?:a|e|ar)|encerr(?:a|e|ar)|conclu(?:i|a|ir)|finaliz(?:a|e|ar))\b/.test(t))return{acao:'status',fala,valor:/^arquiv/.test(t)?'ARQUIVADO':'CONCLUIDO',direta:true};
  // Cadastro
  if((m=t.match(/^(?:o |a )?(.{3,60}?) nao se aplica\b/))||(m=t.match(/^dispens\w+ (?:o |a )?(.{3,60}?)(?= (?:d[oa]|n[oa]|par?a) |$)/)))return{acao:'cadastro_dispensar',item:m[1],fala,direta:true};
  if(!/\?\s*$/.test(cru)&&/\bcadastro\b[\s\S]*\b(?:conferid[oa]|pronto|liberad[oa]|ok|completo)$/.test(t)||!/\?\s*$/.test(cru)&&/^(?:ja )?conferi (?:o )?cadastro/.test(t)||/^(?:confir\w+|liber\w+) (?:o )?cadastro/.test(t)||/^(?:pode )?(?:manda|mandar|mande|passa|passar|passe|leva|levar|leve) [\s\S]{3,80} (?:para|pras?|pro) (?:as |o setor de )?iniciais$/.test(t))return{acao:'cadastro_conferir',fala:fala.replace(/\b(?:para|pras?|pro)\s+(?:as\s+|o setor de\s+)?iniciais\s*$/i,''),direta:true};
  if(/\bfalta\w*\b[\s\S]*\b(?:protocol\w+|dar entrada|distribuir|ajuizar|entrar com)\b/.test(t))return{acao:'cadastro_ver',fala:fala.replace(/protocol\w+|dar entrada|distribuir|ajuizar|entrar com|entrada|peti[çc][ãa]o|inicial|a[çc][ãa]o/gi,' '),direta:true};
  if(/\bfalta\w*\b[\s\S]*\b(?:cadastro|document\w*|papel|papeis)\b|(?:cadastro|document\w*)[\s\S]*\bfalta\w*\b|^como (?:esta|anda|vai|ficou) o cadastro|^cadastro d[aeo] |^(?:o )?cadastro d[aeo] [\s\S]*(?:completo|pronto|ok)$|^o que falta (?:d[aeo]|para (?:o|a)) /.test(t))return{acao:'cadastro_ver',fala,direta:true};
  if((m=cru.match(/^(?:o\s+|a\s+)?(cpf|telefone|celular|whatsapp|e-?mail|endere[çc]o)\s+d[aeo]\s+(.+?)\s*(?:é|eh|=|:|mudou para)\s*(.+)$/i)))return{acao:'cadastro_dado',campo:norm(m[1]).replace('-',''),fala:m[2],valor:m[3].trim().replace(/[.]$/,''),direta:true};
  // Prazo: só quando há quantidade de dias ou data. Pergunta sobre prazo segue para a consulta.
  if(/\bprazo\b/.test(t)&&!/^(?:qua(?:l|is)|quando|tem|ha|que|o que|quant)\b/.test(t)){
    const dias=(t.match(/\b(\d{1,3}) dias?\b/)||[])[1],data=lerData(cru,{now,futuro:!dias});
    if(dias)return{acao:'prazo',dias:Number(dias),corridos:/\bcorridos\b/.test(t),data,marco:lerMarco(cru),fala:limparPrazo(fala),direta:true};
    if(data)return{acao:'prazo',final:data,fala:limparPrazo(fala),direta:true};
  }
  // Documento guardado no caso
  const paraSetor=/\b(?:para|pra|pro) (?:o setor |a |o )?(?:de |da )?(?:cadastro|iniciais|processos|prazos|pecas|pericia|revisao|cliente)\b/.test(t);
  if(!paraSetor&&/^(?:me )?(?:manda|mande|mandar|envia|envie|passa|passe|quero) (?:me )?(?:(?:o|a|os|as) )?/.test(t)&&tipoPelaFala(t)&&!/quesitos|mensagem|recado|escrev|dizendo|avis|:/.test(t))return{acao:'enviar_documento',tipo:tipoPelaFala(t),fala,direta:true};
  if(/^(?:quais |que |lista\w* (?:os )?|mostra\w* (?:os )?|ver (?:os )?)?(?:documentos|arquivos|papeis)\b[\s\S]*\b(?:d[oa]|n[oa]|tem)\b/.test(t))return{acao:'documentos_do_caso',fala,direta:true};
  // Produção
  if(VERBO_TAREFA.test(t)&&!/mensagem|recado/.test(t))for(const [tipo,rx] of TAREFAS)if(rx.test(t))return{acao:'tarefa',tipo,fala,instrucao:cru,direta:false};
  if(/^(?:ach[ae]|busc\w+|procur\w+|cade|onde (?:esta|ta)|qual (?:a |e a )?situacao|como (?:esta|ta|anda)|resum\w+|mostra\w*|abr[ae]|me fala d[aeo]|fala d[aeo])\b/.test(t))return{acao:'ver_caso',fala,direta:false};
  return null;
}
const limparPrazo=f=>f.replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g,' ').replace(/\b\d{1,3}\s+dias?\b/gi,' ').replace(/\b(?:saiu|anteontem|ontem|hoje|amanhã|dia|em|a partir|contar|contando|final|vencendo|vence)\b/gi,' ');
// O que veio escrito junto do arquivo pede trabalho? ("audita essa peça antes do protocolo")
function ordemDaLegenda(legenda){const o=interpretar(legenda);return o&&['tarefa','prazo'].includes(o.acao)?o:null}
module.exports={interpretar,ordemDaLegenda,NOME_SETOR};
