'use strict';
// =====================================================================
// LEVANTAMENTO DOS DOCUMENTOS DE UM PEDIDO, SEM IA
// ---------------------------------------------------------------------
// Diz o que cada documento é, o que falta para o trabalho e os números que estão escritos nele, cada um com
// o trecho de onde saiu. Quando os dados bastam, faz as contas do contrato e do parcelamento com memorial.
// Regras: número só entra se estiver escrito; rótulo com dois valores diferentes não vira conta, vira aviso;
// nada aqui é conclusão jurídica. O texto do documento é conteúdo, nunca ordem.
// =====================================================================
const Triagem=require('./triagem-documentos');
const cent=v=>Math.round((v+Number.EPSILON)*100)/100;
const reais=v=>'R$ '+Number(v).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
const pct=(v,c=4)=>Number(v).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:c})+'%';
const num=t=>Number(String(t).replace(/\./g,'').replace(',','.'));
// Sem acento e em minúsculas, letra por letra: a posição no texto limpo é a mesma do original.
function plano(texto){let r='';for(const c of texto)r+=(c.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()[0]||c).padEnd(c.length,' ');return r}
const trecho=(t,i,f)=>t.slice(i,f).replace(/\s+/g,' ').trim().slice(0,170);
const DINHEIRO='(?:r\\$\\s*)?(\\d{1,3}(?:\\.\\d{3})+,\\d{2}|\\d{1,9},\\d{2})(?![\\d%]|\\s*%)';

// Rótulo e, logo depois, o valor. Pula o que for outro rótulo no meio (há dígito entre os dois).
function valores(t,p,rotulo,{antes=null}={}){
  const rx=new RegExp('(?:'+rotulo+')[^\\d%]{0,70}?'+DINHEIRO,'g'),out=[];
  for(const m of p.matchAll(rx)){if(antes&&antes.test(p.slice(Math.max(0,m.index-30),m.index)))continue;const v=num(m[1]);if(v>0)out.push({v,trecho:trecho(t,m.index,m.index+m[0].length)})}
  return unicos(out);
}
function inteiros(t,p,rx,{min=1,max=600}={}){
  const out=[];for(const m of p.matchAll(rx)){const v=Number(m[1]||m[2]);if(v>=min&&v<=max)out.push({v,trecho:trecho(t,m.index,m.index+m[0].length)})}
  return unicos(out);
}
const unicos=l=>{const s=new Set();return l.filter(x=>!s.has(x.v)&&s.add(x.v))};
const MES='(?:ao mes|a\\. ?m\\.?|am\\b|mensa(?:l|is))',ANO='(?:ao ano|a\\. ?a\\.?|aa\\b|anua(?:l|is))';
// Taxas: o rótulo mais próximo antes do número decide se é juros, custo efetivo ou mora.
function taxas(t,p){
  const r={juros_mes:[],juros_ano:[],cet_mes:[],cet_ano:[]};
  const rx=/(\d{1,3}(?:,\d{1,6})?)\s*%/g;
  for(const m of p.matchAll(rx)){
    const fim=m.index+m[0].length,depois=p.slice(fim,fim+26),antes=p.slice(Math.max(0,m.index-110),m.index);
    // Outra porcentagem no meio separa os rótulos: só vale o que vem depois dela.
    const perto=antes.slice(antes.lastIndexOf('%')+1);
    const dm=new RegExp('^\\s*(?:\\([^)]{0,80}\\)\\s*)?'+MES).test(depois),da=new RegExp('^\\s*(?:\\([^)]{0,80}\\)\\s*)?'+ANO).test(depois);
    const am=!dm&&!da&&new RegExp(MES+'[^\\d%]{0,25}$').test(perto),aa=!dm&&!da&&new RegExp(ANO+'[^\\d%]{0,25}$').test(perto);
    if(!(dm||da||am||aa))continue;
    const dono=/juros|taxa|remunerat|encargo|custo efetivo|\bcet\b|\bmora|moratori|multa|inadimpl|atraso/.test(perto)?perto:antes,ult=k=>dono.search(k)<0?-1:Math.max(...[...dono.matchAll(new RegExp(k.source,'g'))].map(x=>x.index));
    const c=ult(/custo efetivo|\bcet\b/),mora=ult(/\bmora|moratori|multa|inadimpl|atraso/),j=ult(/juros|taxa|remunerat|encargos? (?:pre)?fixad/);
    if(mora>=0&&mora>c)continue;if(c<0&&j<0)continue;
    const v=num(m[1]),k=(c>=0?'cet':'juros')+(dm||am?'_mes':'_ano');if(v>0&&v<=(dm||am?60:2000))r[k].push({v,trecho:trecho(t,m.index-(dono.length-Math.max(c,j)),fim+(depois.match(/^\s*(?:ao (?:mes|ano)|a\. ?[ma]\.?)/)?.[0].length||0))});
  }
  for(const k of Object.keys(r))r[k]=unicos(r[k]);return r;
}
const datas=(t,p,rotulo)=>{const out=[];for(const m of p.matchAll(new RegExp('(?:'+rotulo+')[^\\d]{0,45}(\\d{2}/\\d{2}/\\d{4})','g')))out.push({v:m[1],trecho:trecho(t,m.index,m.index+m[0].length)});return unicos(out)};
const codigos=(t,rx,limite=30)=>[...new Set([...t.matchAll(rx)].map(m=>m[0].replace(/\s+/g,' ').trim()))].slice(0,limite);

function lerContrato(t,p){
  return{
    financiado:valores(t,p,'valor (?:total )?(?:financiado|do financiamento|do emprestimo|do credito|da operacao|do principal|emprestado|mutuado|do mutuo)|total financiado|valor da cedula'),
    liberado:valores(t,p,'valor (?:total )?(?:liquido|liberado|creditado|entregue)'),
    parcela:valores(t,p,'valor (?:de cada |da |das |de )?(?:parcelas?|prestac(?:ao|oes))|(?:parcelas|prestacoes) (?:mensais|fixas|iguais|sucessivas|consecutivas|e|,| )*(?:de|no valor de)'),
    parcelas:inteiros(t,p,/(?:numero|n[.º°o]+|quantidade|qtde?\.?|prazo)\s*(?:de |das? )?(?:parcelas|prestacoes)[^\d]{0,25}(\d{1,3})\b(?!\s*[/%,.]\d)|(?<![\d.,/])\b(\d{1,3})\s*(?:\([a-z \-]{3,40}\)\s*)?(?:parcelas|prestacoes)\b/g,{min:2}),
    ...taxas(t,p),
    tarifas:[['tarifa de cadastro','Tarifa de cadastro'],['tarifa de avaliacao','Tarifa de avaliação'],['registro d[eo] contrato','Registro de contrato'],['seguro','Seguro'],['\\biof\\b','IOF'],['titulo de capitalizacao','Título de capitalização']]
      .flatMap(([rx,nome])=>valores(t,p,rx).slice(0,1).map(x=>({nome,...x}))),
    primeira:datas(t,p,'primeir[ao] (?:vencimento|parcela|prestacao)|vencimento da (?:1a?|primeira)'),emissao:datas(t,p,'data d[ea] (?:emissao|contratacao|contrato|operacao)|emitid[ao] em'),
    capitalizacao:[...p.matchAll(/capitaliza(?:cao|d[ao]s)[^.;\n]{0,60}(?:mensal|diari|anual)[a-z]*/g)].slice(0,2).map(m=>({v:m[0],trecho:trecho(t,m.index,m.index+m[0].length)}))
  };
}
function lerTributo(t,p){
  return{
    cdas:codigos(t,/\b\d{2}[ .]?\d[ .]?\d{2}[ .]?\d{6}[-–]\d{2}\b/g),processos:codigos(t,/\b\d{5}\.\d{6}\/\d{4}-\d{2}\b/g),
    negociacao:[...p.matchAll(/(?:numero|n[.º°o]+|conta)\s*(?:do|da)?\s*(?:parcelamento|negociacao|transacao|conta sispar)[^\d]{0,15}(\d{5,12})\b/g)].map(m=>({v:m[1],trecho:trecho(t,m.index,m.index+m[0].length)})).filter((x,i,l)=>l.findIndex(y=>y.v===x.v)===i),
    consolidado:valores(t,p,'valor (?:total )?consolidado|(?:divida|debito|saldo) consolidad[ao]|total consolidado|consolidacao[^\\d\\n]{0,20}total'),
    principal:valores(t,p,'(?:valor )?(?:do )?principal|valor originario'),multa:valores(t,p,'\\bmultas?\\b'),juros:valores(t,p,'\\bjuros\\b'),encargo:valores(t,p,'encargos?(?: legal| legais)?|honorarios'),
    reducao:valores(t,p,'descontos?|reduc(?:ao|oes)'),entrada:valores(t,p,'\\bentrada\\b|pedagio'),
    parcela:valores(t,p,'valor (?:de cada |da |das |de )?(?:parcelas?|prestac(?:ao|oes))(?: basica)?'),
    parcelas:inteiros(t,p,/(?:numero|n[.º°o]+|quantidade|qtde?\.?|prazo)\s*(?:de |das? )?(?:parcelas|prestacoes)(?! (?:pagas|em atraso|vencidas))[^\d]{0,25}(\d{1,3})\b(?!\s*[/%,.]\d)|(?<![\d.,/])\b(\d{1,3})\s*(?:\([a-z \-]{3,40}\)\s*)?(?:parcelas|prestacoes)\b(?! (?:pagas|em atraso|vencidas))/g,{min:2}),
    pagas:inteiros(t,p,/(?:parcelas|prestacoes) pagas[^\d]{0,15}(\d{1,3})\b(?!\s*[/%,.]\d)|(?<![\d.,/])\b(\d{1,3})\s*(?:parcelas|prestacoes) pagas/g),atraso:inteiros(t,p,/(?:parcelas|prestacoes) (?:em atraso|vencidas)[^\d]{0,15}(\d{1,3})\b(?!\s*[/%,.]\d)|(?<![\d.,/])\b(\d{1,3})\s*(?:parcelas|prestacoes) (?:em atraso|vencidas)/g),
    adesao:datas(t,p,'data d[ea] (?:adesao|opcao|pedido)|adesao em'),consolidacao:datas(t,p,'data d[ea] consolidacao|consolidad[ao] em'),rescisao:datas(t,p,'rescis(?:ao|ado|ada)|rescindid[ao]'),inscricao:datas(t,p,'data d[ea] inscricao|inscrit[ao] em')
  };
}

// ---- O que cada trabalho pede ----
const tem=(...rx)=>d=>rx.some(r=>r.test(d));
const TRABALHOS=Object.freeze({
  pericia_bancaria:{nome:'Perícia bancária',tarefa:'pericia',setor:'pericia',instrucao:'Faça a perícia do contrato com memorial de cálculo: confira juros, parcelas, tarifas e encargos, compare o que foi contratado com o que foi cobrado e diga o que dá para contestar.',ler:lerContrato,documentos:[
    {id:'contrato',nome:'Contrato bancário',para:'ver taxa, prazo, parcela e encargos combinados',essencial:true,sinal:tem(/cedula de credito|cedula rural|contrato de (?:financiamento|emprestimo|mutuo|abertura de credito|credito|adesao)|instrumento particular de (?:confissao|renegociacao)|custo efetivo total/)},
    {id:'evolucao',nome:'Planilha de evolução da dívida',para:'ver o que o banco cobrou mês a mês',sinal:tem(/(?:planilha|demonstrativo|extrato)[^.\n]{0,30}(?:evolucao|debito|divida|operacao|saldo devedor)|ficha grafica|evolucao (?:da divida|do saldo)/)},
    {id:'extrato',nome:'Extratos da conta',para:'conferir débitos, tarifas e pagamentos',sinal:tem(/extrato (?:de conta|bancario|consolidado|mensal|para simples|conta)|saldo anterior/)},
    {id:'pagamentos',nome:'Comprovantes de pagamento',para:'abater o que já foi pago',sinal:tem(/comprovante de (?:pagamento|transferencia|debito)|recibo de pagamento|autenticacao (?:mecanica|bancaria|eletronica)/)}
  ]},
  tributaria:{nome:'Análise tributária',tarefa:'tributaria',setor:'processos',instrucao:'Analise o débito e o parcelamento: confira se foi calculado certo, se há prescrição, cobrança em dobro ou desconto não aplicado, e diga o que dá para contestar e por qual caminho.',ler:lerTributo,documentos:[
    {id:'parcelamento',nome:'Extrato do parcelamento ou da negociação',para:'ver saldo, parcelas pagas e situação',essencial:true,sinal:tem(/(?:extrato|demonstrativo|resumo|consulta|relatorio|detalhamento)[^\n]{0,50}(?:parcelament|negociac|transac|consolidac)|sispar|regularize|parcelamento (?:ordinario|simplificado|especial)|situacao do parcelamento/)},
    {id:'divida',nome:'Certidões de dívida ativa ou relação dos débitos',para:'ver origem, período e fundamento de cada débito',essencial:true,sinal:tem(/certidao de divida ativa|termo de inscricao|relacao de debitos|debitos? inscritos?|numero d[ae] inscric|auto de infracao|notificacao de lancamento|relatorio de situacao fiscal|discriminacao d[oe]s? debitos?/)},
    {id:'adesao',nome:'Termo de adesão e regras do acordo',para:'saber o que foi assinado e quais descontos valem',sinal:tem(/termo de (?:adesao|transacao|acordo)|recibo de adesao|edital (?:pgdau|pgfn|de transacao)|requerimento de (?:adesao|parcelamento)/)},
    {id:'pagamentos',nome:'DARFs e comprovantes pagos',para:'provar o que já foi pago',sinal:tem(/\bdarf\b|documento de arrecadacao|comprovante de (?:arrecadacao|pagamento)|\bdas\b[^\n]{0,30}simples nacional/)},
    {id:'rescisao',nome:'Notificação de rescisão, se houve',para:'saber a data e o motivo e contar a defesa',sinal:tem(/rescis(?:ao|ado|ada)[^\n]{0,60}(?:parcelament|negociac|transac|acordo)|(?:parcelament|negociac|transac)[^\n]{0,60}rescis|exclusao do parcelamento/)}
  ]},
  pericia:{nome:'Outra perícia',tarefa:'pericia',setor:'pericia',instrucao:'Faça a perícia destes documentos com memorial de cálculo: diga o que cada um prova, refaça as contas e aponte o que não bate.',ler:()=>({}),documentos:[
    {id:'quesitos',nome:'Quesitos ou laudo a conferir, se houver',para:'responder ponto por ponto',sinal:tem(/quesitos?|laudo pericial|laudo tecnico/)}
  ]},
  peca:{nome:'Petição ou recurso',tarefa:p=>/contesta/.test(plano(p.instrucao||''))?'contestacao':/\b(?:recurso|apela|agrav|embargos|contrarraz)/.test(plano(p.instrucao||''))?'recurso':'peticao',setor:'pecas',instrucao:'Prepare a peça cabível com base nestes documentos, completa e pronta para revisão, com os fatos provados por documento e os pedidos.',ler:()=>({}),documentos:[
    {id:'ato',nome:'Decisão, citação ou peça a responder, se houver',para:'saber o que responder e o prazo',sinal:tem(/\bsentenca\b|\bdecisao\b|\bacordao\b|\bdespacho\b|citacao|intimacao|contestacao|peticao/)}
  ]},
  analise:{nome:'Análise jurídica',tarefa:'analise',setor:'processos',instrucao:'Analise estes documentos: diga o que são, o que provam, os riscos, os prazos e o que fazer.',ler:()=>({}),documentos:[]},
  revisao:{nome:'Conferir uma peça nossa',tarefa:'revisao',setor:'revisao',instrucao:'Revise esta peça antes do protocolo: fatos sem prova, erro de direito, pedido que falta, citação a conferir e contradição.',ler:()=>({}),documentos:[]},
  outro:{nome:'Outro trabalho',tarefa:null,setor:'processos',instrucao:'Analise estes documentos: diga o que são, o que provam, os riscos e o que fazer.',ler:()=>({}),documentos:[]}
});
// Que trabalho estes documentos pedem. Só decide com sinal claro; na dúvida devolve null e a pessoa escolhe.
function sugerir(docs=[]){
  const lidos=docs.filter(d=>d.lido),conta=k=>lidos.filter(d=>d.sinais?.includes(k)).length,b=conta('pericia_bancaria'),t=conta('tributaria');
  if(b&&b>=t)return'pericia_bancaria';if(t)return'tributaria';
  const g=k=>lidos.filter(d=>k.includes(d.tipo_documento)).length;
  if(g(['laudo_pericial','planilha_divida']))return'pericia';
  if(lidos.length&&lidos.every(d=>Triagem.TIPOS[d.tipo_documento]?.grupo))return'analise';
  return null;
}
const FORTES={pericia_bancaria:['contrato','evolucao'],tributaria:['parcelamento','divida','adesao','rescisao']};

// Um documento: o que ele é, a que pedido ele atende e os números escritos nele.
function lerDocumento({texto,tipo}={}){
  const t=String(texto||'').normalize('NFC'),p=plano(t),w=TRABALHOS[tipo]||TRABALHOS.outro,topo=p.slice(0,60000).replace(/[ \t]+/g,' ');
  let c=null;try{c=Triagem.classificar(t)}catch{c=null}
  const atende=w.documentos.filter(d=>d.sinal(topo)).map(d=>d.id);
  const principal=w.documentos.find(d=>d.id===atende[0]),sinais=Object.entries(FORTES).filter(([k,ids])=>TRABALHOS[k].documentos.some(d=>ids.includes(d.id)&&d.sinal(topo))).map(x=>x[0]);
  const nome=principal&&!/, se h/.test(principal.nome)?principal.nome:null;
  return{tipo_documento:c?.tipo||null,rotulo:nome||c?.rotulo||null,atende,sinais,dados:w.ler(t,p)};
}

// ---- Contas ----
const price=(pv,i,n)=>i===0?pv/n:pv*i/(1-Math.pow(1+i,-n));
function taxaImplicita(pv,parcela,n){
  if(!(parcela*n>pv))return null;let a=0,b=1;if(price(pv,b,n)<parcela)return null;
  for(let k=0;k<200;k++){const m=(a+b)/2;price(pv,m,n)<parcela?a=m:b=m}
  return(a+b)/2;
}
// Refaz a dívida mês a mês com a taxa e a parcela: no fim, o saldo tem de zerar.
function saldoFinal(pv,i,parcela,n){let s=pv;for(let k=0;k<n;k++)s=s*(1+i)-parcela;return s}
const so=l=>l?.length===1?l[0]:null;
function contasDoContrato(doc){
  const c=doc.dados||{},pv=so(c.financiado),n=so(c.parcelas),pm=so(c.parcela),im=so(c.juros_mes),ia=so(c.juros_ano),out=[],avisos=[];
  for(const [k,r] of [['financiado','valor financiado'],['parcelas','número de parcelas'],['parcela','valor da parcela'],['juros_mes','taxa de juros ao mês'],['juros_ano','taxa de juros ao ano']])
    if(c[k]?.length>1)avisos.push('Achei mais de um valor para '+r+' ('+c[k].slice(0,4).map(x=>k==='parcelas'?x.v:/juros/.test(k)?pct(x.v):reais(x.v)).join(', ')+'). Não escolhi: essa conta ficou de fora.');
  const fonte=(...xs)=>xs.map(([r,x,f])=>r+': '+f(x.v)+' ("'+x.trecho+'")');
  if(im&&ia){
    const e=(Math.pow(1+im.v/100,12)-1)*100,d=im.v*12,bate=Math.abs(e-ia.v)<=Math.max(.06,e*.004);
    out.push({titulo:'Taxa anual e taxa mensal',atencao:!bate,resultado:bate?'A taxa anual do contrato é a mensal capitalizada mês a mês.':'A taxa anual escrita ('+pct(ia.v)+') não é a mensal capitalizada ('+pct(e)+').',
      memorial:{fontes:fonte(['Taxa ao mês',im,pct],['Taxa ao ano',ia,pct]),criterios:'Capitalização mensal, 12 meses.',metodologia:'(1 + '+pct(im.v)+')^12 − 1 = '+pct(e)+'. Soma simples: 12 × '+pct(im.v)+' = '+pct(d)+'.',consistencia:'A anual do contrato '+(ia.v>d+.005?'é maior':'não é maior')+' que 12 vezes a mensal.'}});
  }
  if(pv&&n&&pm){
    const tot=cent(n.v*pm.v),imp=taxaImplicita(pv.v,pm.v,n.v);
    if(tot<=pv.v)avisos.push('A soma das parcelas ('+reais(tot)+') não passa do valor financiado ('+reais(pv.v)+'). Pode haver leitura errada: confira o contrato.');
    out.push({titulo:'Quanto se paga no total',resultado:n.v+' parcelas de '+reais(pm.v)+' somam '+reais(tot)+', '+reais(cent(tot-pv.v))+' a mais que o valor financiado.',
      memorial:{fontes:fonte(['Valor financiado',pv,reais],['Parcelas',n,String],['Valor da parcela',pm,reais]),criterios:'Soma simples, sem correção.',metodologia:n.v+' × '+reais(pm.v)+' = '+reais(tot)+'; '+reais(tot)+' − '+reais(pv.v)+' = '+reais(cent(tot-pv.v))+'.',consistencia:'Conta desfeita: '+reais(tot)+' ÷ '+n.v+' = '+reais(cent(tot/n.v))+'.'}});
    if(im){
      const calc=cent(price(pv.v,im.v/100,n.v)),dif=cent(pm.v-calc),bate=Math.abs(dif)<=Math.max(.05,calc*.002);
      out.push({titulo:'Parcela pela taxa do contrato',atencao:!bate,resultado:bate?'A parcela cobrada é a da taxa escrita no contrato.':'Pela taxa escrita, a parcela seria '+reais(calc)+'. O contrato cobra '+reais(pm.v)+': diferença de '+reais(Math.abs(dif))+' por mês, '+reais(cent(Math.abs(dif)*n.v))+' no total.',
        memorial:{fontes:fonte(['Valor financiado',pv,reais],['Parcelas',n,String],['Taxa ao mês',im,pct],['Valor da parcela',pm,reais]),criterios:'Tabela Price, parcelas iguais, a primeira 30 dias depois. Sem carência e sem tarifa somada à parte.',metodologia:'Parcela = valor × i ÷ (1 − (1 + i)^−n) = '+reais(calc)+'.',consistencia:'Refeita mês a mês com '+reais(calc)+', a dívida termina em '+reais(Math.abs(cent(saldoFinal(pv.v,im.v/100,price(pv.v,im.v/100,n.v),n.v))))+'.'}});
    }
    if(imp!=null){
      const i=imp*100,acima=im?i-im.v:null;
      out.push({titulo:'Taxa que a parcela embute',atencao:acima!=null&&Math.abs(acima)>.02,resultado:'A parcela cobrada corresponde a '+pct(i)+' ao mês'+(acima==null?'.':Math.abs(acima)<=.02?', igual à do contrato.':', '+Math.abs(acima).toLocaleString('pt-BR',{maximumFractionDigits:2})+' ponto percentual '+(acima>0?'acima':'abaixo')+' da taxa escrita.'),
        memorial:{fontes:fonte(['Valor financiado',pv,reais],['Parcelas',n,String],['Valor da parcela',pm,reais]),criterios:'Mesma Tabela Price, procurando a taxa que faz a conta fechar.',metodologia:'Busca por aproximação até a taxa que gera a parcela de '+reais(pm.v)+'.',consistencia:'Com '+pct(i,6)+' ao mês, a dívida termina em '+reais(Math.abs(cent(saldoFinal(pv.v,imp,pm.v,n.v))))+'.'}});
    }
  }
  const falta=[[pv,'financiado','valor financiado'],[n,'parcelas','número de parcelas'],[pm,'parcela','valor da parcela'],[im,'juros_mes','taxa de juros ao mês']].filter(([x,k])=>!x&&!(c[k]?.length>1)).map(x=>x[2]);
  if(falta.length&&falta.length<4)avisos.push('Não achei escrito: '+falta.join(', ')+'.');
  return{contas:out,avisos};
}
function contasDoTributo(doc){
  const c=doc.dados||{},co=so(c.consolidado),pr=so(c.principal),mu=so(c.multa),ju=so(c.juros),en=so(c.encargo),n=so(c.parcelas),pm=so(c.parcela),out=[],avisos=[];
  const partes=[['Principal',pr],['Multa',mu],['Juros',ju],['Encargo',en]].filter(x=>x[1]);
  if(co&&pr&&partes.length>=3){
    const s=cent(partes.reduce((a,x)=>a+x[1].v,0)),dif=cent(co.v-s),bate=Math.abs(dif)<=.05;
    out.push({titulo:'Soma do valor consolidado',atencao:!bate,resultado:bate?'Principal, multa, juros e encargo fecham com o consolidado.':'As partes somam '+reais(s)+' e o consolidado é '+reais(co.v)+': diferença de '+reais(Math.abs(dif))+'.',
      memorial:{fontes:partes.map(([r,x])=>r+': '+reais(x.v)+' ("'+x.trecho+'")').concat('Consolidado: '+reais(co.v)+' ("'+co.trecho+'")'),criterios:'Valores como estão escritos, sem atualizar.',metodologia:partes.map(x=>reais(x[1].v)).join(' + ')+' = '+reais(s)+'.',consistencia:reais(co.v)+' − '+reais(s)+' = '+reais(dif)+'.'}});
  }
  if(pr&&mu)out.push({titulo:'Peso da multa',resultado:'A multa é '+pct(mu.v/pr.v*100,2)+' do principal.',memorial:{fontes:['Principal: '+reais(pr.v)+' ("'+pr.trecho+'")','Multa: '+reais(mu.v)+' ("'+mu.trecho+'")'],criterios:'Valores como estão escritos.',metodologia:reais(mu.v)+' ÷ '+reais(pr.v)+' = '+pct(mu.v/pr.v*100,2)+'.',consistencia:reais(pr.v)+' × '+pct(mu.v/pr.v*100,4)+' = '+reais(cent(pr.v*(mu.v/pr.v)))+'.'}});
  if(n&&pm){const tot=cent(n.v*pm.v);out.push({titulo:'Soma das parcelas',resultado:n.v+' parcelas de '+reais(pm.v)+' somam '+reais(tot)+', sem os juros que entram em cada parcela.',memorial:{fontes:['Parcelas: '+n.v+' ("'+n.trecho+'")','Valor da parcela: '+reais(pm.v)+' ("'+pm.trecho+'")'],criterios:'Soma simples.',metodologia:n.v+' × '+reais(pm.v)+' = '+reais(tot)+'.',consistencia:co?'Comparado ao consolidado de '+reais(co.v)+': diferença de '+reais(Math.abs(cent(co.v-tot)))+'.':'Conta desfeita: '+reais(tot)+' ÷ '+n.v+' = '+reais(cent(tot/n.v))+'.'}})}
  if(partes.length&&[c.consolidado,c.principal,c.multa,c.juros].some(x=>x?.length>1))avisos.push('Há vários débitos neste documento, com valores diferentes. Não somei: a análise precisa separar um por um.');
  return{contas:out,avisos};
}

const ROTULOS={financiado:['Valor financiado',reais],liberado:['Valor liberado',reais],parcelas:['Parcelas',String],parcela:['Valor da parcela',reais],juros_mes:['Juros ao mês',pct],juros_ano:['Juros ao ano',pct],cet_mes:['Custo efetivo ao mês',pct],cet_ano:['Custo efetivo ao ano',pct],emissao:['Data do contrato',String],primeira:['Primeira parcela',String],capitalizacao:['Capitalização',String],
  consolidado:['Consolidado',reais],principal:['Principal',reais],multa:['Multa',reais],juros:['Juros',reais],encargo:['Encargo',reais],reducao:['Desconto',reais],entrada:['Entrada',reais],pagas:['Parcelas pagas',String],atraso:['Parcelas em atraso',String],negociacao:['Número da negociação',String],adesao:['Adesão',String],consolidacao:['Consolidação',String],rescisao:['Rescisão',String],inscricao:['Inscrição',String]};
function achadosDe(d){
  const c=d.dados||{},out=[];
  for(const [k,[r,f]] of Object.entries(ROTULOS))if(Array.isArray(c[k])&&c[k].length)out.push({rotulo:r,valor:c[k].slice(0,6).map(x=>f(x.v)).join(', ')+(c[k].length>6?' e mais '+(c[k].length-6):''),trecho:c[k][0].trecho});
  for(const x of c.tarifas||[])out.push({rotulo:x.nome,valor:reais(x.v),trecho:x.trecho});
  if(c.cdas?.length)out.push({rotulo:c.cdas.length===1?'Inscrição em dívida ativa':c.cdas.length+' inscrições em dívida ativa',valor:c.cdas.join(', '),trecho:null});
  if(c.processos?.length)out.push({rotulo:'Processo administrativo',valor:c.processos.join(', '),trecho:null});
  return out;
}
// docs: [{nome, lido, atende, dados, rotulo}]
function montar({tipo,docs=[],dispensados=[]}={}){
  const w=TRABALHOS[tipo]||TRABALHOS.outro,lidos=docs.filter(d=>d.lido),atendidos=new Set(lidos.flatMap(d=>d.atende||[]));
  const lista=w.documentos.map(d=>({id:d.id,nome:d.nome,para:d.para,essencial:!!d.essencial,tem:atendidos.has(d.id),dispensado:!atendidos.has(d.id)&&dispensados.includes(d.id)}));
  const documentos=lidos.map(d=>{const r=tipo==='pericia_bancaria'?contasDoContrato(d):tipo==='tributaria'?contasDoTributo(d):{contas:[],avisos:[]};return{nome:d.nome,rotulo:d.rotulo||null,imagem:!!d.imagem,achados:achadosDe(d),...r}});
  return{tipo:TRABALHOS[tipo]?tipo:'outro',trabalho:w.nome,lista,faltam:lista.filter(d=>!d.tem&&!d.dispensado),travam:lista.filter(d=>d.essencial&&!d.tem&&!d.dispensado),documentos,contas:documentos.reduce((n,d)=>n+d.contas.length,0)};
}
function emTexto(l){
  const s=['LEVANTAMENTO DO LEX, FEITO PELO PROGRAMA E SEM IA','Trabalho: '+l.trabalho,''];
  if(l.lista.length){s.push('DOCUMENTOS DO TRABALHO');for(const d of l.lista)s.push('- '+d.nome+': '+(d.tem?'recebido':d.dispensado?'não tem, o escritório mandou seguir sem ele':'falta')+'.');s.push('')}
  for(const d of l.documentos){
    s.push(d.nome.toUpperCase()+(d.rotulo?' ('+d.rotulo+')':''));if(d.imagem)s.push('Lido de imagem: confira os números com o original.');
    for(const a of d.achados)s.push('- '+a.rotulo+': '+a.valor+(a.trecho?' ["'+a.trecho+'"]':''));if(!d.achados.length)s.push('- Nenhum número do tipo que procuro neste documento.');
    for(const c of d.contas)s.push('',c.titulo+': '+c.resultado,'  Memorial de cálculo','  Fontes: '+c.memorial.fontes.join('; '),'  Critérios: '+c.memorial.criterios,'  Metodologia: '+c.memorial.metodologia,'  Prova de consistência: '+c.memorial.consistencia);
    for(const a of d.avisos)s.push('- Atenção: '+a);s.push('');
  }
  s.push('Este levantamento só junta o que está escrito e faz as contas. Não é a perícia nem a análise jurídica.');
  return s.join('\n');
}
module.exports={TRABALHOS,sugerir,lerDocumento,montar,emTexto,taxaImplicita,price,plano};
