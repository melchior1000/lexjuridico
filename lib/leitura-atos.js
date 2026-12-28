'use strict';
// Triagem local. A fonte deve ser um recorte da comunicação. Nunca atribuir o polo pela OAB.
const {cleanText,semTexto}=require('./deadline-suggestion');
const regras=[
  [/\b(?:formularem?|apresentarem?) quesitos/i,'Confira a oportunidade de apresentar quesitos e indicar assistente técnico para a perícia.'],
  [/íntegra do despacho\/decisão poderá ser consultada/i,'O Diário remete à decisão no portal. Consulte os autos para saber o que foi decidido.'],
  [/\bemende-se a (?:petição )?inicial/i,'O juízo pede correção da petição inicial. Confira o que juntar.'],
  [/\b(?:apresentar contestação|contestar a ação|oferecer contestação|fornecer ao juízo cópias)/i,'Leia as exigências de defesa e documentação. Confira a parte citada.'],
  [/\b(?:pauta de julgamento|julgamento em ambiente virtual)/i,'Confira a pauta e as condições para participar do julgamento.'],
  [/remessa para ciência do despacho/i,'O Diário comunica um despacho ou decisão. Abra o ato nos autos para conhecer o conteúdo.'],
  [/intimação realizada no sistema eproc[^;]{0,145}/i,'O Diário remete ao eproc. Consulte o evento indicado nos autos.'],
  [/\b(?:negaram|negar|nego|negou|negado)\s+provimento\b/i,'O recurso foi negado. Confira o alcance da decisão no acórdão.'],
  [/\b(?:deram|dar|dou|deu)\s+parcial provimento\b/i,'O recurso foi acolhido em parte. Confira o que mudou no acórdão.'],
  [/\b(?:deram|dar|dou|deu)\s+provimento\b/i,'O recurso foi acolhido. Confira o que mudou no acórdão.'],
  [/\b(?:intimem?-se|fica[m]? intimad[oa]s?|vista|prazo)\b[^.;]{0,130}(?:responder ao recurso|contrarraz[oõ]es)/i,'Foi aberta oportunidade para responder ao recurso.'],
  [/\b(?:intimem?-se|fica[m]? intimad[oa]s?|dever[áa]o?|determino|prazo)\b[^.;]{0,110}\bemend(?:e|ar|a)\b[^.;]{0,35}inicial/i,'O juízo pede correção da petição inicial. Confira as exigências indicadas.'],
  [/\b(?:intimem?-se|ficam? intimad[oa]s?|dever[áa]o?|determino)\b[^.;]{0,100}\b(?:junt(?:e|ar)|apresent(?:e|ar)|comprov(?:e|ar))\b/i,'O juízo pede apresentação de informação, documento ou comprovante. Veja a exigência no trecho.'],
  [/\b(?:intimem?-se|ficam? intimad[oa]s?|vista|prazo)\b[^.;]{0,100}\b(?:manifest\w*|se pronuncie)\b/i,'Há pedido de manifestação. Confira o assunto e quem deve responder.'],
  [/\b(?:designo|designada|marcada)\b[^.;]{0,50}\b(?:audiência|perícia|sessão)\b/i,'Há referência a agendamento. Pode depender de marcação futura. Confira data, local e forma de participação.'],
  [/\b(?:intimem?-se|ficam? intimad[oa]s?|dê-se vista)\b/i,'Há uma intimação. Confira a determinação e o destinatário no trecho.'],
  [/publicaç[aã]o de ac[oó]rd[aã]o/i,'O Diário anuncia um acórdão. Consulte o voto e o resultado nos autos.'],
  [/\b(?:precatório|RPV|requisição de pequeno valor)\b/i,'Há menção a uma requisição de pagamento. Confira a etapa e eventual providência nos autos.']
];
function interpretar(row){
 const texto=cleanText(row.texto||'').replace(/\s+/g,' ').trim();
 const t=Date.parse(row.importado_em),dia=Number.isFinite(t)?new Date(t-10800000).toISOString().slice(0,10):null;
 const atraso=dia?Math.round((Date.parse(dia)-Date.parse(row.data_disponibilizacao))/86400000):null;
 const base={entrada:dia?row.importado_em:null,atraso:Number.isFinite(atraso)?atraso:null,fonte:'',prazo:'',destino:''};
 const marcador=texto.replace(/processo em sigilo, retire-se a marcação referente ao sigilo/gi,'');
 if(!texto||semTexto({texto:marcador})||/processo (?:sob |em )?(?:segredo de justiça|sigiloso|sigilo)|teor sigiloso|documento sigiloso|arquivos da intimação não foram publicados/i.test(marcador))
   return {...base,restrita:true,resumo:'Sigilo ou teor indisponível. O escritório deve consultar os autos e verificar o prazo.'};
 const achados=[];
 for(const [re,resumo] of regras){
   const m=re.exec(texto);if(!m)continue;
   const antes=texto.slice(Math.max(0,m.index-90),m.index);
   if(/(?:não|deixo de|requer(?:eu)?|pleiteia|postula|pediu|pugna|pretende)\b[^.;]{0,65}$/i.test(antes)||/\bnão\b/i.test(m[0]))continue;
   const inicio=Math.max(0,m.index-Math.min(80,antes.length-1-Math.max(antes.lastIndexOf('.'),antes.lastIndexOf(';'))));
   const bloco=texto.slice(inicio,inicio+460).split(/\s+Adv(?:s)?\s*[-:]/i)[0];
   const fim=bloco.slice(m.index-inicio+m[0].length).search(/[.;](?:\s|$)/);
   const fonte=bloco.slice(0,fim<0?460:m.index-inicio+m[0].length+fim+1).trim();
   if(!fonte.includes(m[0]))continue;
   achados.push({resumo,fonte});
 }
 const condicional=a=>/(?:\bse (?:interposto|houver|apresentad|for)|\bapós\b|\bcaso\b|\bdepois de\b|havendo|com o trânsito|transitad[ao] em julgado|em sendo|seja designada|apresentado o laudo|na hipótese|decorrido|transcorrido)/i.test(a.fonte);
 const foco=achados.find(a=>a.fonte.length>20)||achados[0];
 if(!foco)return {...base,resumo:'O texto não permite identificar com segurança a providência. Leia a publicação e confira os autos.'};
 const destinatario=foco.fonte.match(/(?:intimem?-se|ficam? intimad[oa]s?|vista|intimação)\s+(?:(?:aos?|às?|as?|os?|da|do)\s+)?((?:parte\s+)?(?:embargad[oa]|embargante|exequente|executad[oa]|autora?|réu|ré|requerid[oa]|requerente|recorrente|recorrid[oa]|partes|INSS))\b/i);
 const alvo=destinatario||foco.fonte.match(/(?:deverá o |cite-se o |intime-se o )(INSS)\b/i);
 const prazo=foco.fonte.match(/\b(?:prazo legal|\d{1,3}\s*(?:\([^)]{1,35}\)\s*)?(?:dias?|horas?)(?:\s+úteis)?)\b/i);
 return {...base,...foco,resumo:condicional(foco)?'A providência pode depender de outro ato. Confira a condição antes de contar prazo.':foco.resumo,destino:alvo?.[1]||'',prazo:prazo?.[0]||'',condicional:condicional(foco),outras:achados.some(a=>a.fonte!==foco.fonte)};
}
module.exports={interpretar};
