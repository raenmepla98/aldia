"""Convierte la base de datos de la app de iPhone (SwiftData, default.store) al JSON que importa AlDía web.

Uso: python3 scripts/ios-to-aldia.py ruta/default.store salida.json
"""
import json
import sqlite3
import sys

APPLE_EPOCH = 978307200  # 2001-01-01 en segundos Unix

# Símbolos SF del iPhone → íconos de la web.
ICONS = {
    'house.fill': 'home', 'cart.fill': 'shopping-cart', 'bolt.fill': 'zap', 'car.fill': 'car',
    'fork.knife': 'utensils', 'cross.case.fill': 'heart-pulse', 'film.fill': 'clapperboard',
    'bag.fill': 'shopping-bag', 'book.fill': 'book-open', 'person.2.fill': 'users', 'laptopcomputer': 'laptop',
    'creditcard.fill': 'credit-card', 'ellipsis.circle.fill': 'circle-ellipsis', 'banknote.fill': 'banknote',
    'arrow.down.circle.fill': 'arrow-down-circle', 'tag.fill': 'tag',
    'person.crop.circle.badge.checkmark': 'user-check', 'plus.circle.fill': 'plus-circle',
}


def ms(v):
    return int(round((v + APPLE_EPOCH) * 1000)) if v is not None else None


def ref(prefix, pk):
    return f'ios-{prefix}-{pk}' if pk is not None else None


def main(src, out):
    db = sqlite3.connect(src)
    db.row_factory = sqlite3.Row
    rows = lambda q: db.execute(q).fetchall()

    accounts = [{
        'id': ref('a', r['Z_PK']), 'name': r['ZNAME'] or '', 'bank': r['ZBANK'] or '', 'type': r['ZTYPERAW'],
        'lastDigits': r['ZLASTDIGITS'] or '', 'initialBalance': r['ZINITIALBALANCE'] or 0,
        'gmfMode': r['ZGMFMODERAW'] or 'never', 'gmfExemptLimit': r['ZGMFEXEMPTLIMIT'] or 0,
        'creditLimit': r['ZCREDITLIMIT'] or 0, 'createdAt': ms(r['ZCREATEDAT']),
    } for r in rows('select * from ZACCOUNT')]

    categories = [{
        'id': ref('c', r['Z_PK']), 'name': r['ZNAME'], 'icon': ICONS.get(r['ZICON'], 'tag'),
        'kind': r['ZKINDRAW'], 'sortOrder': r['ZSORTORDER'] or 0,
    } for r in rows('select * from ZCATEGORY')]

    commitments = [{
        'id': ref('k', r['Z_PK']), 'name': r['ZNAME'] or '', 'kind': r['ZKINDRAW'], 'person': r['ZPERSON'] or '',
        'amount': r['ZAMOUNT'] or 0, 'totalInstallments': r['ZTOTALINSTALLMENTS'] or 0,
        'totalAmount': r['ZTOTALAMOUNT'] or 0, 'dueDay': r['ZDUEDAY'] or 0, 'startDate': ms(r['ZSTARTDATE']),
        'isActive': bool(r['ZISACTIVE']), 'notes': r['ZNOTES'] or '', 'accountId': ref('a', r['ZACCOUNT']),
        'categoryId': ref('c', r['ZCATEGORY']), 'creditAccountId': ref('a', r['ZCREDITACCOUNT']),
        'reimbursedBy': r['ZREIMBURSEDBY'] or '', 'pairId': r['ZPAIRID'] or '',
    } for r in rows('select * from ZCOMMITMENT')]

    allocs = {}
    for r in rows('select * from ZALLOCATION where ZMOVEMENT is not null and ZCOMMITMENT is not null'):
        allocs.setdefault(r['ZMOVEMENT'], []).append({'commitmentId': ref('k', r['ZCOMMITMENT']), 'amount': r['ZAMOUNT'] or 0})

    movements = []
    for r in rows('select * from ZMOVEMENT'):
        a = allocs.get(r['Z_PK'], [])
        # Registros antiguos: vínculo directo al compromiso, sin reparto.
        if not a and r['ZCOMMITMENT'] is not None:
            a = [{'commitmentId': ref('k', r['ZCOMMITMENT']), 'amount': r['ZAMOUNT'] or 0}]
        movements.append({
            'id': ref('m', r['Z_PK']), 'date': ms(r['ZDATE']), 'amount': r['ZAMOUNT'] or 0, 'gmf': r['ZGMF'] or 0,
            'kind': r['ZKINDRAW'], 'note': r['ZNOTE'] or '', 'merchant': r['ZMERCHANT'] or '',
            'source': r['ZSOURCERAW'] or 'manual', 'rawText': r['ZRAWTEXT'] or '', 'needsReview': bool(r['ZNEEDSREVIEW']),
            'createdAt': ms(r['ZCREATEDAT']) or ms(r['ZDATE']), 'paidBy': r['ZPAIDBY'] or '',
            'financedCommitmentId': ref('k', r['ZFINANCEDCOMMITMENT']), 'accountId': ref('a', r['ZACCOUNT']),
            'destinationAccountId': ref('a', r['ZDESTINATIONACCOUNT']), 'categoryId': ref('c', r['ZCATEGORY']),
            'allocations': a,
        })

    data = {'format': 'aldia-v1', 'accounts': accounts, 'categories': categories,
            'movements': movements, 'commitments': commitments}
    with open(out, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    print(f"{len(accounts)} cuentas, {len(categories)} categorías, {len(commitments)} compromisos, "
          f"{len(movements)} movimientos, {sum(len(m['allocations']) for m in movements)} pagos vinculados → {out}")


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
