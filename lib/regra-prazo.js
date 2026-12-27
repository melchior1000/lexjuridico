'use strict';
// De onde o prazo do advogado conta, num lugar só, para todas as mensagens dizerem a mesma coisa.
//  - Res. CNJ 455/2022, art. 11, § 3º (red. Res. 569/2024): conta da publicação no DJEN.
//  - STJ, Tema 1180 (REsp 1.995.908/DF e 2.004.485/SP, Corte Especial, por maioria, 4/11/2026, rel. p/ acórdão
//    Min. Sebastião Reis Júnior; Informativo 910, lido na página do STJ em 27/12/2026): havendo as DUAS
//    intimações, no DJEN e no portal do tribunal, conta pela do portal (Lei 11.419/2006, art. 5º).
// O LEX lê o Diário e não lê o portal. A conta dele continua sendo a do Diário; por isso toda mensagem
// com data pede a conferência no portal, e na dúvida vale a data mais cedo.
const PORTAL='A conta é pela data do Diário. Se houve intimação também no portal do tribunal, o prazo conta por ela (STJ, Tema 1180): confira lá e, na dúvida, siga a data mais cedo.';
const REGRA='O LEX conta o prazo da publicação no DJEN (Res. CNJ 455/2022, art. 11, §3º). Se o ato saiu no DJEN e também no portal do tribunal, o STJ manda contar pelo portal (Tema 1180, Corte Especial, 04/11/2026): da abertura ou do 10º dia sem abrir (Lei 11.419/2006, art. 5º). Na dúvida, siga a data mais cedo.';
module.exports={PORTAL,REGRA};
