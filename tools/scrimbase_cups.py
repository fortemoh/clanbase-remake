#!/usr/bin/env python3
"""ScrimBase's four Medal of Honor cups of 2020 (the Quarantine Cup and the Summer Cup, each in Default and Realism) in the
exported archive (mockups/data), by request: a page for each with its first three, group standings and matches, and those
matches on the clans' pages.

tools/scrimbase_cups.json has the results, from the cups' public brackets. The cups are 9100001 and up, their matches 50100001
and up; pages on the live site refer to them, so never change or reuse one. A match's day is the one its result was entered on.
A team without a page here is only named. Forte's page stays as it was, by request (tools/scrimbase.py): its matches are on
the cups' pages and its opponents'.

tools/export_archive.py calls add() as its last step. It does nothing to an archive that has the cups already.
"""
import json
import sys
from collections import Counter
from pathlib import Path

from scrimbase import CLANS, MATCHES, RECENT, Shards, load, save

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'mockups' / 'data'
SOURCE = ROOT / 'tools' / 'scrimbase_cups.json'
LEFT = {9000001}  # Forte
FIRST_THREE = {'smallcup.gif': 1, 'smallcup_silver.gif': 2, 'smallcup_bronze.gif': 3}


def add(out=DATA, source=SOURCE):
    names = load(out / 'ladders.json')
    cups = load(source)
    if str(cups[0]['lid']) in names:
        return 0
    clans, pages = Shards(out / 'c', CLANS), Shards(out / 'm', MATCHES)
    icons, index = load(out / 'cups.json'), load(out / 'index.json')
    touched, played, total = {}, Counter(), 0

    def clan(cid, named, own_name=False):
        """[id, name] as on the site; a clan's second team keeps the name it had in the cup."""
        if not cid:
            return None, named, None
        now, C = clans.get(cid, 'merged_into')
        return int(now), named if own_name else C['name'], C

    for cup in cups:
        lid, name, rows = cup['lid'], cup['name'], []
        names[str(lid)] = [name, 'cup', 'aa']
        for m in cup['matches']:
            two = [clan(*x) for x in zip(m['c'], m['n'], m['own_name'])]
            (c1, n1, _), (c2, n2, _) = two
            s = m['s'] if any(m['s']) else [None, None]  # 0-0: only who won was entered
            result = f"clan{m['won'] + 1}" + (' (noshow)' if m['forfeit'] and s[0] is None else '')
            how = 'By forfeit' if m['forfeit'] else 'In overtime' if s[0] is not None and s[0] == s[1] else None
            rows.append([m['id'], m['day'], c1, n1, c2, n2, *s, result, '', 1])
            pages.of(m['id'])[str(m['id'])] = {
                'lid': lid, 'lname': name, 'game': 'aa', 'date': m['day'], 'date_raw': None, 'c1': c1, 'n1': n1, 'c2': c2, 'n2': n2, 's1': s[0], 's2': s[1],
                'result': result, 'p1': None, 'p2': None, 'maps': '', 'media': [],
                'detail': {'time': None, 'size': None, 'rules': {'Stage': m['stage'], **({'Won': how} if how else {})}, 'text': None}, 'src': None}
            for i, (cid, _, C) in enumerate(two):
                if C and cid not in LEFT:
                    C['matches'].append([m['id'], m['day'], lid, two[1 - i][0], two[1 - i][1], s[i], s[1 - i], 'w' if m['won'] == i else 'l', '', None])
                    touched[cid] = C
                    played[cid] += 1
        rows.sort(key=lambda r: (r[1], r[0]), reverse=True)
        total += len(rows)

        # --- the groups, and the cup on its clans' pages
        day = max((m['day'] for m in cup['matches'] if m['stage'].startswith('Group')), default=None)
        standing, table = {}, []
        for group, teams in cup['groups'].items():
            for rank, (cid, named, own_name, won, lost, rounds, against) in enumerate(teams, 1):
                cid, label, C = clan(cid, named, own_name)
                table.append([rank, cid, label, C and C['tag'], C and C['country'], None, won, lost, 0, None, None, None, group, f'{rounds}–{against}',
                              *(icons.get(str(cid)) or [None, None])])
                if cid and (cid not in standing or rank < standing[cid][0]):
                    standing[cid] = rank, won, lost
        for cid in {c for r in rows for c in (r[2], r[4]) if c and c not in LEFT}:
            rank, won, lost = standing.get(cid, (None, None, None))
            touched[cid]['ladders'].append([lid, name, rank, rank, None, won, lost, 0 if rank else None, int(bool(rank)), day if rank else None, day if rank else None, None])

        # --- the first three: from the final and the match for third place, or the last one out before the final
        by = {m['stage'].removeprefix('1st division, ').lower(): m for m in cup['matches'] if not m['stage'].startswith('2nd')}
        final = by.get('final') or by['grand final']
        third = by.get('third place')
        if third:
            bronze = third['won']
        else:
            third = max((m for k, m in by.items() if k.startswith('losers')), key=lambda m: int(m['stage'].split()[-1]))
            bronze = 1 - third['won']
        top = []
        for n, (m, i) in enumerate(((final, final['won']), (final, 1 - final['won']), (third, bronze)), 1):
            cid, label, C = clan(m['c'][i], m['n'][i], m['own_name'][i])
            top.append([n, cid, label, C and C['country']])
        for cid, C in touched.items():
            for a in C['awards']:
                if a[2] == name:  # the award ScrimBase gave leads to the cup
                    a[3] = lid
                    if a[1] == 'Premier' and a[0] in FIRST_THREE and [FIRST_THREE[a[0]], cid] not in [r[:2] for r in top]:
                        sys.exit(f"{name}: {C['name']} has the award for place {FIRST_THREE[a[0]]}, the bracket says {top}")

        save(out / 'lm' / f'{lid}-2020.json', rows)
        save(out / 'l' / f'{lid}.json', {
            'id': lid, 'name': name, 'game': 'aa', 'kind': 'cup', 'region': 'Europe', 'series': 'ScrimBase cup', 'type': cup['type'], 'mode': cup['mode'], 'size': cup['size'],
            'platform': None, 'started': None, 'irc': None, 'record': None, 'holder': None, 'clans': None, 'active': None, 'first': None, 'last': None, 'sups': [], 'map_pool': cup.get('maps', []),
            'settings': [], 'chapters': {}, 'map_pools': [], 'top_maps': [], 'match_years': {'2020': len(rows)}, 'match_total': len(rows), 'recent': rows[:RECENT],
            'snaps': [{'t': f'{day}T00:00:00Z', 'src': None, 'rows': table, 'hyb': None}] if table else [], 'src': None, 'all': [], 'top': top,
            **({} if table else {'knockout': 1})})
        index['ladders'].append({'id': lid, 'name': name, 'game': 'aa', 'kind': 'cup', 'region': 'Europe', 'series': 'ScrimBase cup', 'size': cup['size'], 'from': '2020', 'to': '2020',
                                 'matches': len(rows), 'snaps': int(bool(table)), 'clans': None, 'type': cup['type'], 'mode': cup['mode'], 'year': '2020'})

    # --- the overview and the search
    for C in touched.values():
        C['matches'].sort(key=lambda r: r[1] or '', reverse=True)
    index['totals']['cups'] += len(cups)
    index['totals']['matches'] += total
    index['totals']['match_pages'] += total
    index['years']['2020'] = index['years'].get('2020', 0) + total
    for r in index['top_clans']:
        r[4] += played[r[0]]
    index['top_clans'].sort(key=lambda r: -r[4])
    found = load(out / 'search-clans.json')
    for r in found:
        r[4] += played[r[0]]
    save(out / 'search-clans.json', sorted(found, key=lambda r: -r[4]))
    save(out / 'index.json', index)
    save(out / 'ladders.json', names)
    clans.write()
    pages.write()
    print(f'ScrimBase cups: {len(cups)} with {total} matches, on the pages of {len(touched)} clans')
    return total


if __name__ == '__main__':
    add(Path(sys.argv[1]) if len(sys.argv) > 1 else DATA)
