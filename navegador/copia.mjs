// Monta a cópia de teste do LEX: as telas de verdade, sem servidor, com o escritório inventado de
// dados.mjs e os motores de verdade (conta de prazo, leitura de documento, auditoria antes do protocolo)
// rodando no próprio aparelho. Não tem endereço de servidor, senha, chave nem dado de cliente.
// Uso: node navegador/copia.mjs <pasta de saída>
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,existsSync} from 'node:fs';
import {join,dirname,normalize} from 'node:path';
import {fileURLToPath} from 'node:url';
const raiz=join(dirname(fileURLToPath(import.meta.url)),'..'),saida=process.argv[2]||'copia';
const ler=f=>readFileSync(join(raiz,f),'utf8');
const levar=f=>{mkdirSync(dirname(join(saida,f)),{recursive:true});copyFileSync(join(raiz,f),join(saida,f))};
mkdirSync(saida,{recursive:true});

// 1. Motores do servidor que rodam no aparelho.
const mods={},andar=f=>{if(mods[f])return;const s=ler(f);mods[f]=s;for(const [,m] of s.matchAll(/require\(['"](\.[^'"]+)['"]\)/g)){let p=normalize(join(dirname(f),m));if(!p.endsWith('.js'))p+='.js';if(existsSync(join(raiz,p)))andar(p)}};
['lib/conta-prazo.js','lib/documentos-processo.js','lib/process-intake.js','lib/task-engine.js','lib/channel-direct-reply.js','lib/office-models.js','navegador/diario-inventado.js'].forEach(andar);
mods['navegador/dados.js']=ler('navegador/dados.mjs').replace(/^import .*$/gm,'').replace(/^const require=createRequire.*$/m,'').replace(/export (const|function) (\w+)/g,(_,t,n)=>t==='function'?'exports.'+n+'='+n+';function '+n:'const '+n).replace(/$/,'\nObject.assign(exports,{dia,processos,publicacoes,TAREFA});\n');
writeFileSync(join(saida,'copia-motor.js'),'// Gerado por navegador/copia.mjs. Código do servidor do LEX, sem alteração.\nself.LEX_MODULOS={\n'+Object.entries(mods).map(([f,s])=>JSON.stringify(f)+':function(module,exports,require,process,Buffer){'+s+'\n}').join(',\n')+'\n};\n');

// 2. As telas, como estão no projeto.
let html=ler('index.html');
const arquivos=new Set();
for(const t of [html,ler('office-ui.js')])for(const [,f] of t.matchAll(/(?:src|href)="((?!https?:|data:|#|\$)[\w./-]+\.(?:js|css|png|svg|ico|webp|json))(?:\?[^"]*)?"/g))arquivos.add(f);
for(const f of arquivos)if(existsSync(join(raiz,f)))levar(f);
for(const f of ['fontes/inter-latin.woff2','fontes/libre-caslon-text-latin.woff2'])levar(f);
// O Banco Central não é consultado na cópia: o nome do índice diz que ele é inventado.
writeFileSync(join(saida,'lib/calculo-divida.js'),ler('lib/calculo-divida.js').replace(/(nome:\s*['"])/g,'$1exemplo inventado no lugar de ').replace(/(fonte:\s*['"])[^'"]*/g,'$1exemplo da cópia de teste, não é o Banco Central'));
copyFileSync(join(raiz,'navegador/copia-pagina.js'),join(saida,'copia-pagina.js'));
// A cópia não tem servidor: o endereço de verdade sai do arquivo.
html=html.replace(/https:\/\/lex-juridico\.onrender\.com/g,'https://copia-de-teste.invalid');
html=html.replace(/<title>[\s\S]*?<\/title>/,'').replace(/<head>/i,'<head>\n<meta charset="utf-8"><title>LEX, cópia de teste</title>\n<meta name="claude:search" content="Cópia de teste do LEX, sistema para escritório de advocacia, com escritório, processos e mensagens inventados. A pessoa entra, abre processo, anexa PDF, Word e foto, pede a auditoria de uma peça, calcula prazo e segue um roteiro de teste. Visual escuro ou claro, no azul do LEX.">\n<script src="copia-motor.js"></script>\n<script src="copia-pagina.js"></script>');
// O endereço do servidor também mora em lex-servidor.js (uma linha só para trocar de hospedagem).
if(existsSync(join(saida,'lex-servidor.js'))){const sv=ler('lex-servidor.js').replace(/https:\/\/[\w.-]+\.(?:onrender\.com|up\.railway\.app)/g,'https://copia-de-teste.invalid');if(/onrender\.com|railway\.app/.test(sv))throw new Error('sobrou endereço de servidor em lex-servidor.js');writeFileSync(join(saida,'lex-servidor.js'),sv);}
if(/onrender\.com|supabase\.co/.test(html))throw new Error('sobrou endereço de servidor na cópia');
writeFileSync(join(saida,'index.html'),html);
console.log('Cópia montada em '+saida+' com '+(arquivos.size+5)+' arquivos.');
