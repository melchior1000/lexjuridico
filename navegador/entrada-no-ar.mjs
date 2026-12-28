// Entrada do LEX que está no ar, num Chrome de verdade, com e-mail e senha inventados: tem que chegar ao
// servidor e voltar a recusa. "Não foi possível conectar" é defeito. Não usa conta nem senha de ninguém.
import {abrirChrome,novaPagina} from './navegador.mjs';
const chrome=await abrirChrome();let falhas=0;
for(const [nome,o] of [['celular',{largura:390,altura:844,celular:true}],['computador',{largura:1280,altura:800}]]){
  const p=await novaPagina(chrome,{...o,externos:/./});
  try{
    await p.ir('https://lexjuridico.vercel.app/');await new Promise(r=>setTimeout(r,4000));
    console.log(nome,'versão na tela:',await p.js('window.lexVersao&&lexVersao.minha'),'| endereço:',await p.js('location.href'));
    const ping=await p.js('fetch("https://lex-juridico.onrender.com/api/ping").then(r=>r.status+" "+r.type,e=>"falhou: "+e.message)');console.log(nome,'servidor chamado da tela:',ping);
    await p.escrever('#login-email','teste@exemplo.invalid');await p.escrever('#login-senha','senha-inventada-de-teste');await p.tocar('#btn-login');
    await p.ate('/incorret|inv[áa]lid|conectar|demorou/i.test(document.getElementById("login-erro").innerText)',55000,'resposta da entrada');
    const t=await p.js('document.getElementById("login-erro").innerText');const ok=/incorret|inv[áa]lid/i.test(t);if(!ok)falhas++;
    console.log(ok?'PASSOU':'FALHOU',nome,'| o LEX respondeu:',t);
  }catch(e){falhas++;console.log('FALHOU',nome,e.message)}
  console.log(nome,'erros na página:',p.erros.slice(0,5));
}
chrome.fechar();process.exit(falhas?1:0);
