'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const core=fs.readFileSync(path.join(__dirname,'..','lex2-interface-core.js'),'utf8');const loader=fs.readFileSync(path.join(__dirname,'..','office-ui.js'),'utf8');
test('Início tem pedido ao LEX e os três trabalhos, e não dashboard de cartões ou KPI',()=>{assert.match(core,/lex-pedir/);assert.match(core,/lex-trabalhos/);assert.doesNotMatch(core,/assuntos precisam de você|lex-kpis|Setores do Escritório|Olá, Dr\./)});
test('mantém cinco destinos móveis congelados',()=>{const w={};require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname,'..','lex-icones.js'),'utf8'),{window:w});assert.equal((w.lexDock('home').match(/<button/g)||[]).length,5);assert.match(core,/lexDock\(/)});
test('dado legado não é tratado como verdade jurídica',()=>{assert.match(core,/ainda não foi conferido no tribunal/);assert.match(core,/Nome, partes e prazo desses cadastros podem estar errados/);assert.match(core,/não confere partes e andamentos no tribunal/);assert.doesNotMatch(core,/Prazo cadastrado vencido/)});
test('núcleo novo carrega depois da interface e dossiê existentes',()=>{const dossier=loader.indexOf('office-dossier-ui.js');const corePos=loader.indexOf('lex2-interface-core.js');assert.ok(dossier>=0&&corePos>dossier)});
