'use strict';
// Cofre do LEX: guarda no banco só o que está cifrado (AES-256-GCM). A chave nasce de um segredo que só existe no
// servidor: quem tiver só uma cópia do banco não abre nada. Cada dado é amarrado ao dono dele (sigla).
const crypto=require('node:crypto');
function chaveDoCofre(env=process.env){
  const base=String(env.LEX_COFRE_KEY||env.SUPABASE_KEY||'');
  return base.length>=16?Buffer.from(crypto.hkdfSync('sha256',base,'lex-cofre-v1','acesso-tribunal',32)):null;
}
const rotulo=sigla=>Buffer.from('lex|acesso-tribunal|v1|'+sigla,'utf8');
function cifrar(chave,sigla,dado){
  const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',chave,iv);c.setAAD(rotulo(sigla));
  const corpo=Buffer.concat([c.update(JSON.stringify(dado),'utf8'),c.final()]);
  return{v:1,iv:iv.toString('base64'),marca:c.getAuthTag().toString('base64'),dado:corpo.toString('base64')};
}
function decifrar(chave,sigla,x){
  const d=crypto.createDecipheriv('aes-256-gcm',chave,Buffer.from(String(x?.iv||''),'base64'),{authTagLength:16});
  d.setAAD(rotulo(sigla));d.setAuthTag(Buffer.from(String(x?.marca||''),'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(String(x?.dado||''),'base64')),d.final()]).toString('utf8'));
}
module.exports={chaveDoCofre,cifrar,decifrar};
