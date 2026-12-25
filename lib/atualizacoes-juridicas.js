'use strict';
// O que mudou no direito e os agentes precisam saber em toda tarefa, com fonte e data da conferência.
// Só entra aqui o que foi lido na fonte. Ao acrescentar, traga fonte e data; ao mudar a lei, corrija.
const CONFERIDO_EM='25/12/2026';
const ATUALIZACOES=Object.freeze([
 {texto:'Correção e juros civis: sem índice combinado, a correção é pelo IPCA; sem juros combinados, vale a taxa legal (Selic menos IPCA, nunca abaixo de zero). Efeitos 60 dias depois da publicação de 01/07/2024.',fonte:'Lei 14.905/2024, arts. 389 e 406 do Código Civil (planalto.gov.br)'},
 {texto:'Antes da Lei 14.905/2024, o art. 406 do Código Civil já apontava para a Selic nas dívidas civis, e ela não se soma a outro índice de correção.',fonte:'STJ, Tema 1.368, REsp 2.199.164, Corte Especial, Min. Ricardo Villas Bôas Cueva, 15/10/2025 (lido em notícia do Migalhas; confirmar no STJ antes de citar)'},
 {texto:'Tributo federal em atraso: multa de mora de 0,33% ao dia até 20%; juros pela Selic somada mês a mês, do mês seguinte ao vencimento até o anterior ao pagamento, mais 1% no mês do pagamento.',fonte:'Lei 9.430/96, arts. 5º, § 3º, e 61 (planalto.gov.br)'},
 {texto:'Recesso: de 20 de dezembro a 20 de janeiro não se contam prazos processuais. O prazo recomeça ou começa no primeiro dia útil depois de 20 de janeiro.',fonte:'CPC, art. 220; CLT, art. 775-A'}
]);
function dataBrasilia(agora=new Date()){return new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',weekday:'long',day:'2-digit',month:'2-digit',year:'numeric'}).format(agora)}
function contextoAtual(agora=new Date()){
  return ['HOJE: '+dataBrasilia(agora)+' (horario de Brasilia). Use esta data; nunca suponha outra.',
   'MUDANCAS QUE VALEM HOJE (conferidas em '+CONFERIDO_EM+'). Se o seu conhecimento disser outra coisa, siga estas e aponte a divergencia:',
   ...ATUALIZACOES.map(a=>'- '+a.texto+' Fonte: '+a.fonte+'.'),
   'Norma ou julgado mais novo que nao esteja nas fontes desta tarefa: diga que nao foi conferido.'].join('\n');
}
module.exports={ATUALIZACOES,CONFERIDO_EM,contextoAtual,dataBrasilia};
