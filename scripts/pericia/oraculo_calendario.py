#!/usr/bin/env python3
"""Oráculo do calendário bancário: lista de feriados ANBIMA (2000–2035, apenas dias de semana).

Fonte: arquivo ANBIMA.json distribuído pelo pacote bizdays (MIT,
https://github.com/wilsonfreitas/python-bizdays). Gera test/fixtures/pericia-calendario-anbima.json.

Executar: python3 -I scripts/pericia/oraculo_calendario.py CAMINHO/bizdays/data/ANBIMA.json
"""
import datetime
import json
import os
import sys

origem = json.load(open(sys.argv[1], encoding='utf-8'))
feriados = sorted(
    d for d in origem['holidays']
    if '2000-01-01' <= d <= '2035-12-31' and datetime.date.fromisoformat(d).weekday() < 5
)
destino = os.path.join(os.path.dirname(__file__), '..', '..', 'test', 'fixtures', 'pericia-calendario-anbima.json')
with open(destino, 'w', encoding='utf-8') as arq:
    json.dump({'fonte': 'ANBIMA via bizdays 2.0.0 (MIT) — data/ANBIMA.json', 'intervalo': ['2000-01-01', '2035-12-31'],
               'feriadosEmDiasDeSemana': feriados}, arq, ensure_ascii=False, indent=0)
print('feriados em dias de semana:', len(feriados))
