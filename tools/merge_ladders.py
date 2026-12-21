#!/usr/bin/env python3
"""Merge ladders in the exported archive (mockups/data), by request: Allied Assault's 3on3 ladders into
the 2on2 ones, one Default and one Realism.

tools/export_archive.py calls merge() at the end of every export; run on its own, it does the same to
the files as they are. Merging twice changes nothing.

As with merged clans: a clan in both ladders has the higher of its two ratings and its combined record.
Saved rankings stay as ClanBase showed them, each marked 2on2 or 3on3, and so does every match. The old
ladder ids lead to the merged one.
"""
import json
import sys
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / 'mockups' / 'data'
# ladder kept -> (name, its own size, ladder merged into it, that one's size)
LADDER_MERGES = {588: ('MoHAA Objective Default 2on2 & 3on3', '2on2', 2249, '3on3'),
                 898: ('MoHAA Objective Realism 2on2 & 3on3', '2on2', 2248, '3on3')}
SIZE = '2vs2 - 3vs3'


def load(p):
    return json.loads(p.read_text(encoding='utf-8'))


def dump(p, data):
    p.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


def low(*v):
    return min((x for x in v if x is not None), default=None)


def high(*v):
    return max((x for x in v if x is not None), default=None)


def add(a, b):
    return a if b is None else b if a is None else a + b


def ranked(rows):
    """An "All clans" list with the rating each row ranks by: ClanBase hid the rating of the clan on rank 1,
    which counts as just above the next one."""
    out, below = [], 0
    for r in reversed(rows):
        below = r[5] if r[5] is not None else below + 0.5
        out.append((below, r))
    return out[::-1]


def merge_all(a, b):
    """Two "All clans" lists: [rank, cid, name, tag, country, rating, w, l, d, streak, act30, nr1, group,
    rounds, cup icon, cup title, last saved]."""
    rows = {}
    for key, r in ranked(a) + ranked(b):
        cid = r[1]
        if cid not in rows:
            rows[cid] = (key, list(r))
            continue
        key0, r0 = rows[cid]
        best, new = (r0, r) if key0 >= key else (r, r0)
        later = r0 if (r0[16] or '') >= (r[16] or '') else r
        m = list(best)
        m[0] = None
        for i in (6, 7, 8):
            m[i] = add(r0[i], r[i])
        m[9], m[10], m[16] = later[9], later[10], later[16]
        for i in (3, 14, 15):
            m[i] = best[i] or new[i]
        rows[cid] = (max(key0, key), m)
    return [r for _, r in sorted(rows.values(), key=lambda x: -x[0])]


def days(record):
    return int((record or '0').split()[0]) if (record or '0').split()[0].isdigit() else 0


def merge_ladder(out, keep, name, size, other, osize):
    """The ladder's own file and its matches by year; the merged one's file then only points here."""
    A, B = load(out / 'l' / f'{keep}.json'), load(out / 'l' / f'{other}.json')
    tag = lambda rows, s: [r + [s] for r in rows]  # every match says which size it was played in
    newest = lambda rows: sorted(rows, key=lambda m: (m[1] or '', m[0]), reverse=True)
    best = A if days(A['record']) >= days(B['record']) else B
    L = dict(A, name=name, size=SIZE, record=best['record'], holder=best['holder'],
             clans=None, active=None,  # ClanBase counted them per ladder
             started=min((A['started'], B['started']), key=lambda s: (s or '9999').split()[-1]),
             first=low(A['first'], B['first']), last=high(A['last'], B['last']))
    nicks = {s['nick'].lower() for s in A['sups']}
    L['sups'] = A['sups'] + [s for s in B['sups'] if s['nick'].lower() not in nicks]
    for k in ('settings', 'chapters', 'map_pools'):
        L[k] = A[k] or B[k]
    L['map_pool'] = A['map_pool'] + [m for m in B['map_pool'] if m not in A['map_pool']]
    maps = {}
    for m, n in A['top_maps'] + B['top_maps']:
        maps[m] = maps.get(m, 0) + n
    L['top_maps'] = [[m, n] for m, n in sorted(maps.items(), key=lambda x: -x[1])]
    L['match_total'] = A['match_total'] + B['match_total']
    L['match_years'] = {y: A['match_years'].get(y, 0) + B['match_years'].get(y, 0)
                        for y in sorted({**A['match_years'], **B['match_years']})}
    L['recent'] = newest(tag(A['recent'], size) + tag(B['recent'], osize))[:50]
    L['snaps'] = sorted([dict(s, size=size) for s in A['snaps']] + [dict(s, size=osize) for s in B['snaps']], key=lambda s: s['t'])
    L['all'] = merge_all(A['all'], B['all'])
    for y in [*L['match_years'], 'undated']:
        mine, theirs = (out / 'lm' / f'{lid}-{y}.json' for lid in (keep, other))
        rows = (tag(load(mine), size) if mine.exists() else []) + (tag(load(theirs), osize) if theirs.exists() else [])
        if rows:
            dump(mine, newest(rows))
        theirs.unlink(missing_ok=True)
    dump(out / 'l' / f'{keep}.json', L)
    dump(out / 'l' / f'{other}.json', {'merged_into': keep, 'name': name})
    return L


def merge_standing(a, b, name):
    """A clan's own row: [lid, ladder, best rank, last rank, rating, w, l, d, times saved, first, last, ...]."""
    later = a if (a[10] or '') >= (b[10] or '') else b
    return [a[0], name, low(a[2], b[2]), later[3], high(a[4], b[4]), add(a[5], b[5]), add(a[6], b[6]), add(a[7], b[7]),
            add(a[8], b[8]), low(a[9], b[9]), high(a[10], b[10]), *later[11:]]


def merge(out=DATA):
    into = {other: (keep, name, osize) for keep, (name, _, other, osize) in LADDER_MERGES.items()}
    sizes = {**{keep: x[1] for keep, x in LADDER_MERGES.items()}, **{o: v[2] for o, v in into.items()}}
    if any('merged_into' in load(out / 'l' / f'{o}.json') for o in into):
        print('ladders are merged already')
        return
    merged = {keep: merge_ladder(out, keep, *x) for keep, x in LADDER_MERGES.items()}

    rating = {keep: {r[1]: r[5] for r in L['all']} for keep, L in merged.items()}
    for f in (out / 'c').glob('*.json'):  # clans: their standings, matches and awards
        shard, changed = load(f), False
        for cid, C in shard.items():
            rows = {}
            for s in C.get('ladders') or []:
                keep, name = (into[s[0]][:2] if s[0] in into else (s[0], LADDER_MERGES[s[0]][0] if s[0] in LADDER_MERGES else s[1]))
                s2 = [keep, name, *s[2:]]
                if keep in rows and keep in LADDER_MERGES:
                    s2 = merge_standing(rows[keep], s2, name)
                    s2[4] = rating[keep].get(int(cid), s2[4])  # as in the ranking: "—" where ClanBase hid the higher one
                rows[keep] = s2
                changed |= s2 != s
            if changed and rows:
                C['ladders'] = list(rows.values())
            for m in C.get('matches') or []:
                if m[2] in sizes:
                    m[:] = (m + [None] * 12)[:11] + [sizes[m[2]]]  # 10: a ladder without a page, 11: the size
                    m[2] = into[m[2]][0] if m[2] in into else m[2]
                    changed = True
            for a in C.get('awards') or []:
                if a[3] in into:
                    a[3], changed = into[a[3]][0], True
        if changed:
            dump(f, shard)

    for f in (out / 'm').glob('*.json'):  # match pages
        shard, changed = load(f), False
        for M in shard.values():
            if M.get('lid') in sizes:
                M['size'] = sizes[M['lid']]
                M['lid'] = into[M['lid']][0] if M['lid'] in into else M['lid']
                M['lname'], changed = LADDER_MERGES[M['lid']][0], True
        if changed:
            dump(f, shard)

    names = load(out / 'ladders.json')  # lid -> [name, kind, game]
    for keep, (name, _, other, _) in LADDER_MERGES.items():
        names[str(keep)][0] = names[str(other)][0] = name
    dump(out / 'ladders.json', names)

    idx = load(out / 'index.json')
    rows = {l['id']: l for l in idx['ladders']}
    for keep, (name, _, other, _) in LADDER_MERGES.items():
        a, b = rows[keep], rows[other]
        a.update(name=name, size=SIZE, matches=merged[keep]['match_total'], snaps=len(merged[keep]['snaps']), clans=None,
                 **{'from': low(a['from'], b['from']), 'to': high(a['to'], b['to'])})
    idx['ladders'] = [l for l in idx['ladders'] if l['id'] not in into]
    idx['totals']['ladders'] -= len(into)
    dump(out / 'index.json', idx)
    for keep, L in merged.items():
        print(f"{L['name']}: {len(L['all'])} ranked clans, {L['match_total']} matches, {len(L['snaps'])} saved rankings")


if __name__ == '__main__':
    merge(Path(sys.argv[1]) if len(sys.argv) > 1 else DATA)
