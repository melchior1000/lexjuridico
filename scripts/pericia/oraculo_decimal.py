#!/usr/bin/env python3
"""Oráculo independente do núcleo decimal do LEX Pericial.

Usa o módulo decimal do Python (exp/ln, precisão 120) — algoritmo diferente do motor
(raiz inteira certificada em BigInt). Gera test/fixtures/pericia-decimal-oraculo.json.
Os testes comparam o motor com estes valores em 30 casas e em centavos exatos.

Executar: python3 -I scripts/pericia/oraculo_decimal.py
"""
import json
import os
from decimal import Decimal, getcontext, ROUND_HALF_UP, ROUND_HALF_EVEN

getcontext().prec = 120
Q30 = Decimal(1).scaleb(-30)

def pot(base, p, q):
    return (base.ln() * Decimal(p) / Decimal(q)).exp()

def s30(x):
    return format(x.quantize(Q30, rounding=ROUND_HALF_EVEN), 'f')

def cents(x, mode):
    return str(int(x.quantize(Decimal(1), rounding=mode)))

taxas = ['0.0099', '0.0125', '0.015', '0.0175', '0.02', '0.035', '0.1', '0.0003', '0.000000001']
anuais = ['0.06', '0.0725', '0.12', '0.1268', '0.30', '0.8']
casos = {'equivalente': [], 'composto': [], 'simples': [], 'juros': []}

for t in taxas:
    casos['equivalente'].append({'taxa': t, 'p': 12, 'q': 1, 'resultado': s30(pot(1 + Decimal(t), 12, 1) - 1)})
for a in anuais:
    for q in (12, 252, 360, 365):
        casos['equivalente'].append({'taxa': a, 'p': 1, 'q': q, 'resultado': s30(pot(1 + Decimal(a), 1, q) - 1)})

for t in taxas[:7]:
    for dias, periodo in ((1, 30), (17, 30), (30, 30), (31, 30), (45, 30), (365, 30), (1, 360), (183, 365), (730, 365)):
        casos['composto'].append({'taxa': t, 'dias': dias, 'periodo': periodo,
                                  'resultado': s30(pot(1 + Decimal(t), dias, periodo))})
        casos['simples'].append({'taxa': t, 'dias': dias, 'periodo': periodo,
                                 'resultado': s30(1 + Decimal(t) * dias / periodo)})

bases = ['1', '99', '100000', '12345678', '987654321012', '50000000000000']
for b in bases:
    for t, dias, periodo in (('0.0125', 17, 30), ('0.0175', 365, 30), ('0.02', 1, 30), ('0.035', 731, 365)):
        f = pot(1 + Decimal(t), dias, periodo)
        casos['juros'].append({'base': b, 'taxa': t, 'dias': dias, 'periodo': periodo,
                               'HALF_UP': cents(Decimal(b) * (f - 1), ROUND_HALF_UP),
                               'HALF_EVEN': cents(Decimal(b) * (f - 1), ROUND_HALF_EVEN)})

destino = os.path.join(os.path.dirname(__file__), '..', '..', 'test', 'fixtures', 'pericia-decimal-oraculo.json')
os.makedirs(os.path.dirname(destino), exist_ok=True)
with open(destino, 'w', encoding='utf-8') as arq:
    json.dump({'gerador': 'scripts/pericia/oraculo_decimal.py', 'metodo': 'python decimal exp/ln prec 120', 'casos': casos},
              arq, ensure_ascii=False, indent=1)
print('casos:', {k: len(v) for k, v in casos.items()})
