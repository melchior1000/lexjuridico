'use strict';
// Leitura de configuração que NÃO confunde "banco fora" com "não existe".
//
// _carregarConfigPersistida (bot.js) devolve o padrão quando o banco responde erro (402, 5xx,
// sem resposta): para preferências isso é aceitável, mas para a lista de contas da equipe era
// perigoso. A lista vinha vazia, ficava guardada assim na memória, e a próxima conta criada
// gravava a lista vazia + 1 por cima de todas as outras no banco.
// Aqui, erro do banco vira exceção: quem chama não grava nada até a leitura dar certo.
function createLeituraEstrita({dbReq,tabela,rowsFromResult}){
  if(typeof dbReq!=='function'||typeof rowsFromResult!=='function'||!tabela)throw new Error('leitura estrita: parâmetros obrigatórios');
  return async function carregar(chave,padrao={}){
    const t=typeof tabela==='function'?tabela():tabela;
    const rows=rowsFromResult(await dbReq('GET',t,null,{chave:'eq.'+chave,order:'atualizado_em.desc',limit:'1'}),'Ler '+chave);
    const v=rows[0]&&rows[0].valor;
    if(v===undefined||v===null||v==='')return{...padrao};
    const obj=typeof v==='string'?JSON.parse(v):v;
    return{...padrao,...(obj||{})};
  };
}
module.exports={createLeituraEstrita};
