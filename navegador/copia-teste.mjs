// Percorre o roteiro da cópia de teste num Chrome de verdade, como a pessoa vai fazer no celular.
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {abrirChrome,novaPagina,servir} from './navegador.mjs';
const [pasta,fotos='fotos-copia']=process.argv.slice(2);mkdirSync(fotos,{recursive:true});
const site=await servir(pasta),chrome=await abrirChrome();let falhas=0;
const p=await novaPagina(chrome,{largura:390,altura:844,celular:true,servidor:{responder:()=>[503,{error:'a cópia tentou falar com um servidor'}]},externos:/^https:\/\/(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net)\//});
const passo=async(nome,f)=>{try{await f();console.log('PASSOU cópia | '+nome)}catch(e){falhas++;console.log('FALHOU cópia | '+nome+' | '+e.message)}const b=await p.foto();writeFileSync(join(fotos,nome.replace(/\W+/g,'-')+'.png'),Buffer.from(b,'base64'));console.log('FOTO copia-'+nome.normalize('NFD').replace(/[^\w ]/g,'').replace(/ +/g,'-')+'.png '+b)};
const inicio=async()=>{await p.js('scrollTo(0,0)');await p.tocar('.lex-dock button','Início');await p.ver('Calcular um prazo')};
await p.ir(site.url+'/index.html');
await passo('entrar',async()=>{await p.espera(800);await p.tocar('#btn-login');await p.ver('Boa',15000);await p.ate('!document.getElementById("lex-abertura")',15000,'abertura terminar');await p.ver('A IA está parada')});
await passo('roteiro',async()=>{await p.tocar('#copia-aba');await p.ver('Roteiro de teste')});
await passo('anexar e auditar',async()=>{await p.tocar('#copia-rot button','Usar petição de exemplo');await p.ver('Li replica-de-exemplo.docx',15000);await p.tocar('.lex2-says-actions button','Auditar antes do protocolo');await p.ver('Campos por preencher',15000);await p.ver('art. 1.500')});
await passo('foto sem leitura',async()=>{writeFileSync('/tmp/foto.jpg',Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==','base64'));await p.arquivo('#lex-chat-file','/tmp/foto.jpg');await p.ver('não li o que está escrito nela',15000)});
await passo('prazo',async()=>{await inicio();await p.tocar('.lex-trabalhos button','Calcular um prazo');await p.ate('document.querySelector(".lex-conta-form input[type=date]")',5000,'formulário');await p.por('.lex-conta-form input[type=date]','2026-12-18');await p.tocar('.lex-conta-form .lex-sheet-main');await p.ver('10/02/2027');await p.tocar('.lex-sheet-x')});
await passo('publicações',async()=>{await p.tocar('.lex-dock button','Publicações');await p.tocar('.lex-abas button','Por advogado');await p.ver('ANA MODELO')});
await passo('responder cliente',async()=>{await p.tocar('.lex-dock button','Conversas');await p.tocar('.lex-channel-contact','CM');await p.ate('document.querySelector(".lex-channel-compose textarea")',5000,'campo');await p.escrever('.lex-channel-compose textarea','responda exatamente: recebi os documentos.');await p.tocar('.lex-channel-compose button');await p.ver('Mensagem preparada pelo LEX');await p.tocar('.lex-command-actions button','Confirmar envio');await p.ver('não foi enviada a ninguém',9000)});
await passo('divida',async()=>{await inicio();await p.tocar('.lex-trabalhos button','Calcular uma dívida');await p.por('#divida-data-origem','2025-01-15');await p.por('#divida-principal-inicial','10.000,00');await p.tocar('#planilha-divida-modal button','Calcular');await p.ver('exemplo inventado no lugar de');await p.ver('não é o Banco Central')});
if(p.erros.length){falhas++;console.log('FALHOU cópia | sem erro na página | '+[...new Set(p.erros)].slice(0,5).join(' ;; '))}
chrome.fechar();site.fechar();process.exit(falhas?1:0);
