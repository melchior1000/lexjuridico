'use strict';
// "Oi, está aí?" não precisa de IA. Reconhece só a mensagem que é cumprimento do começo ao fim:
// "oi, faz a contestação do João" continua sendo ordem.
const limpo=t=>String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9/\s]+/g,' ').replace(/\s+/g,' ').trim();
const ABRE='oi+e*|ola+|opa+|e ai|alo+|hey|bom dia|boa tarde|boa noite|(?:so )?testando|(?:(?:vamos|vou|vim|quero|so|e so|isso e|e|um|fazer|fazendo) )*(?:testar|teste|testes)|funciona(?:ndo)?|(?:voce |vc |ce )?(?:esta|ta|tai) (?:ai|por ai|funcionando|online|no ar|ligado|acordado|me (?:ouvindo|escutando|lendo))|(?:voce |vc )?(?:me )?(?:ouve|escuta|recebeu?)(?: minha mensagem)?|cade (?:voce|vc)|fala(?: comigo| ai)?|conversa comigo|me (?:responde|atende)(?: ai)?|tem alguem ai|quem e (?:voce|vc)';
const SEGUE='tudo (?:bem|bom|joia)|td bem|como (?:vai|esta)(?: voce| vc)?|com (?:voce|vc)|lex|amigo|meu amigo|pessoal|hoje|e|mesmo';
const INTEIRO=new RegExp('^(?:(?:'+ABRE+'|'+SEGUE+')(?: |$))+$'),COMECO=new RegExp('(?:^| )(?:'+ABRE+')(?: |$)');
const GRATO=/^(?:muito )?(?:obrigad[oa]|brigad[oa]|valeu|vlw|grat[oa])(?: (?:lex|mesmo|demais|viu|amigo|pela ajuda))*$/;
function tipoDeCumprimento(texto){
  const t=limpo(texto);
  if(!t||t.length>90)return null;
  if(/^\/start(?: \S*)?$/.test(t))return'oi';
  if(GRATO.test(t))return'obrigado';
  if(!INTEIRO.test(t+' ')&&!INTEIRO.test(t)||!(COMECO.test(t)||/^tudo (?:bem|bom)/.test(t)&&/\?/.test(String(texto))||t==='lex'))return null;
  return/quem e (?:voce|vc)/.test(t)?'quem':/bom dia/.test(t)?'bom dia':/boa tarde/.test(t)?'boa tarde':/boa noite/.test(t)?'boa noite':'oi';
}
function resposta(tipo,{nome='',assistente='LEX'}={}){
  const n=String(nome||'').trim(),com=s=>s+(n?', '+n:'')+'.';
  if(tipo==='obrigado')return com('De nada')+' Se precisar, é só escrever.';
  const abre=com({'bom dia':'Bom dia','boa tarde':'Boa tarde','boa noite':'Boa noite'}[tipo]||'Oi');
  return abre+(tipo==='quem'?' Sou o '+assistente+', o assistente do escritório, e':' Estou aqui e')+' estou recebendo as suas mensagens. Mande um documento ou escreva o que precisa, por exemplo "prazos da semana".';
}
module.exports={tipoDeCumprimento,resposta};
