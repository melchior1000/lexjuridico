'use strict';
// Encerrar o acesso de um perfil compartilhado (ex.: secretaria).
//
// Antes, "Revogar acesso" na tela mandava o perfil alvo, mas o servidor ignorava e revogava a
// sessão de QUEM CLICOU; a tela mostrava "senha temporária: undefined" e a secretária seguia
// entrando. Trocar a senha também não derrubava quem já estava dentro.
// Aqui: todo token do perfil sem conta individual emitido antes do corte deixa de valer.
// O corte fica na memória; num reinício os tokens antigos já caem pela idade (AUTH_IDLE_MS)
// e a senha trocada impede um novo login.
function createRevogacaoPorPerfil({now=()=>Date.now()}={}){
  const corte=new Map();
  return{
    revogarPerfil(perfil){const t=now();corte.set(String(perfil),t);return t},
    // true = token barrado (perfil revogado depois que o token foi emitido).
    barrado(perfil,ts,conta){
      if(conta)return false; // conta individual tem a própria conferência (equipeLex.ativo)
      const c=corte.get(String(perfil));
      return c!==undefined&&Number(ts)<=c;
    },
    corte(perfil){return corte.get(String(perfil))??null}
  };
}
module.exports={createRevogacaoPorPerfil};
