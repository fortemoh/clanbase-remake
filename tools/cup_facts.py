#!/usr/bin/env python3
"""What ClanBase's Hall of Fame and cup statistics say, in the exported archive (mockups/data):

- every cup's page gets `top`: the first three of its first league [place, clan id, name, country], from the Hall of Fame, else
  from the awards on clans' pages; and `scorers`: the ten best players [nick, player page, country, clan id, clan, per map, total, maps];
- a clan in the Hall of Fame without that award on its page gets it;
- every ladder's page gets `ones`: who was number one from when to when, and how it ended
  [from, until, clan id, name, country, how, clan id and name of who beat them, match];
- every cup with saved news gets `news`, how many items, and n/<cup>.json: [day, headline, author, player page, country, match, line].

tools/export_archive.py calls add() as the last step of every export, with scraper/build_cup_facts.py's and
build_numberones.py's files. Running it again changes nothing.
"""
import json
import os
import re
import shutil
import sqlite3
from datetime import date
from pathlib import Path

ICONS = {1: 'smallcup.gif', 2: 'smallcup_silver.gif', 3: 'smallcup_bronze.gif'}
PLACES = {1: '1st', 2: '2nd', 3: '3rd'}


def load(p):
    return json.loads(p.read_text(encoding='utf-8'))


def save(p, data):
    p.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


def add(out, dataset):
    from export_archive import cup_badge, nickname  # (it calls this)
    facts = load(dataset / 'cup-facts.json') if (dataset / 'cup-facts.json').exists() else {}
    ones = load(dataset / 'number-ones.json') if (dataset / 'number-ones.json').exists() else {}
    shards = {f: load(f) for f in (out / 'c').glob('*.json')}
    clans = {int(c): (f, C) for f, d in shards.items() for c, C in d.items()}
    pages = {f: load(f) for f in (out / 'l').glob('*.json')}
    people = {}

    def clan(cid):
        """The page a clan's id leads to: (id, page), or (None, None)."""
        if cid not in clans:
            return None, None
        C = clans[cid][1]
        return clan(C['merged_into']) if 'merged_into' in C else (cid, C)

    def named(cid, name):
        c, C = clan(cid)
        return [c, C['name'] or name, C.get('country')] if C else [None, name, None]

    def player(pid, nick):
        """The page of a membership, if it has one."""
        pl = members.get(pid)
        if pl is None:
            return None, None
        if pl not in people:
            shard = out / 'p' / f'{int(pl[4:]) % 200}.json'
            people.update({k: v for k, v in load(shard).items()})
        P = people.get(pl)
        while P and 'moved' in P:
            pl = P['moved']
            if pl not in people:
                people.update(load(out / 'p' / f'{int(pl[4:]) % 200}.json'))
            P = people.get(pl)
        return (pl, P['country']) if P else (None, None)

    db = sqlite3.connect(f"file:{os.environ.get('CB_DB') or dataset / 'clanbase-mohaa.sqlite'}?mode=ro", uri=True)
    members = dict(db.execute('select pid, player_id from members'))

    # --- the Hall of Fame's awards that no saved page of the clan had
    won = {}
    for lid, x in facts.items():
        if not (out / 'l' / f'{lid}.json').exists():
            continue
        for place, cid, name, _ in x.get('top', []):
            cid, C = clan(cid)
            if place > 3 or not C:
                continue
            mine = [a for a in C['awards'] if a[3] == int(lid) and a[1] == 'Premier']
            if not mine:
                C['awards'].append([ICONS[place], 'Premier', x['name'], int(lid), x['season'][-4:] if x.get('season') else '', PLACES[place]])
                C['awards'].sort(key=lambda a: a[4] or '')
                won[cid] = C

    # --- the first three on every cup's page
    awarded = {}
    for cid, (f, C) in clans.items():
        for a in C.get('awards') or []:
            if a[3] and a[1] == 'Premier' and a[5] in PLACES.values() and (a[0] or '').startswith('smallcup'):
                awarded.setdefault(a[3], []).append([int(a[5][0]), cid, C['name'], C.get('country')])
    tops = scored = 0
    for f, L in pages.items():
        if L.get('kind') != 'cup':
            continue
        x = facts.get(f.stem, {})
        top = [[p, *named(c, n)[:2], named(c, n)[2] or land] for p, c, n, land in x.get('top', []) if p <= 3] or sorted(awarded.get(L['id'], []), key=lambda r: r[0])
        top = [r for i, r in enumerate(top) if r[:2] not in [t[:2] for t in top[:i]] or r[1] is None]  # two of a clan's accounts
        L.pop('top', None), L.pop('scorers', None)
        if top:
            L['top'] = top
            tops += 1
        if x.get('scorers'):
            rows = []
            for nick, pid, cid, tag, per, total, maps, _ in x['scorers']['rows']:
                pl, land = player(pid, nick)
                c, C = clan(cid)
                rows.append([nickname(pl, re.sub(r'\s*\(wa\)$', '', nick)), pl, land, c, C['name'] if C else tag, per, total, maps])
            L['scorers'] = {'what': x['scorers']['what'], 'rows': rows}
            scored += 1

    # --- the number ones of every ladder
    listed = 0
    merged = {int(f.stem): L['merged_into'] for f, L in pages.items() if 'merged_into' in L}
    rows = {}
    for lid, x in ones.items():
        into = merged.get(int(lid), int(lid))
        size = '' if into == int(lid) or not any(k in merged and merged[k] == into for k in merged) else '3on3'
        # the news has those before and after the Hall of Fame's time; also for over a week only, or for how long isn't known
        first, last = min((r['from'] for r in x['hof']), default='9'), max((r['until'] or r['from'] for r in x['hof']), default='')
        news = [{'from': d, 'until': till, 'cid': cid, 'name': name, 'how': None, 'by': None, 'wid': None} for d, cid, name, till in x['news']
                if (d < first or d > last) and (not till or (date.fromisoformat(till) - date.fromisoformat(d)).days > 7)]
        for r in news:
            if r['from'] < first and (r['until'] or '') > first:
                r['until'] = None  # someone was number one in between
        for r in x['hof'] + news:
            c, name, land = named(r['cid'], r['name']) if r['cid'] else (None, r['name'], None)
            by = named(r['by'], '')[:2] if r['by'] else [None, None]
            rows.setdefault(into, []).append([r['from'], r['until'], c, name, land, r['how'], *by, r['wid'], size])
    day = lambda r, i: date.fromisoformat(r[i]).toordinal() if r[i] else None
    joined = 0
    for into, own in rows.items():  # one reign told twice: copies of the Hall of Fame and the news can be a day apart
        once = []
        for r in sorted(own, key=lambda r: (r[0], not r[5])):
            was = next((x for x in reversed(once) if x[9] == r[9]), None)  # the one before, on the same size
            same = was and (was[2] or was[3]) == (r[2] or r[3])
            if same and (day(r, 0) - day(was, 0) <= 3 or day(was, 1) and not (was[5] and r[5]) and day(r, 0) - day(was, 1) <= 3):
                was[1] = max(filter(None, (was[1], r[1])), default=None)
                was[5:9] = was[5:9] if was[5] else r[5:9]
                joined += 1
                continue
            once.append(r)
        for i, r in enumerate(once):  # an end from the news that is later than the next number one: not known after all
            if r[1] and not r[5] and any(x[9] == r[9] and day(x, 0) + 3 < day(r, 1) for x in once[i + 1:]):
                r[1] = None
        rows[into] = once
    for f, L in pages.items():
        L.pop('ones', None)
        if rows.get(L.get('id')):
            two = {r[9] for r in rows[L['id']]} if any(m == L['id'] for m in merged.values()) else set()
            L['ones'] = [[*r[:9], *([r[9] or '2on2'] if two else [])] for r in sorted(rows[L['id']], key=lambda r: r[0], reverse=True)]
            listed += 1

    # --- the cups' news: headline, day and author; for a final also a line about it in new words (tools/cup_news.json, by news id).
    # Each cup has a file of its own, read when someone opens its News
    news = load(dataset / 'cup-news.json') if (dataset / 'cup-news.json').exists() else {}
    lines = load(Path(__file__).resolve().parent / 'cup_news.json')
    reports = load(dataset / 'cup-reports.json') if (dataset / 'cup-reports.json').exists() else {}
    match_of = {x['report']['nid']: int(w) for w, x in reports.items() if x.get('report')}
    shutil.rmtree(out / 'n', ignore_errors=True)
    told = 0
    for f, L in pages.items():
        L.pop('news', None)
        items = news.get(f.stem) if L.get('kind') == 'cup' else None
        if not items:
            continue
        rows = []
        for x in items:
            pl, land = player(x['pid'], x['nick']) if x['pid'] else (None, None)
            wid = match_of.get(x['nid'])
            rows.append([x['date'], x['title'], nickname(pl, x['nick']) if x['nick'] else None, pl, land,
                         wid if wid and (out / 'm').exists() and str(wid) in load(out / 'm' / f'{wid % 1000}.json') else None, lines.get(str(x['nid']))])
        (out / 'n').mkdir(exist_ok=True)
        save(out / 'n' / f'{f.stem}.json', rows)
        L['news'] = len(rows)
        told += len(rows)

    # --- the icon of a clan with a new award, everywhere it is kept
    icons = load(out / 'cups.json')
    for cid, C in won.items():
        C['cup'] = cup_badge(C['awards'])
        icons[str(cid)] = [C['cup']['icon'], C['cup']['title']]
        for L in pages.values():
            for r in L.get('all') or []:
                if r[1] == cid:
                    r[14], r[15] = icons[str(cid)]
    if won:
        for f in (out / 'p').glob('*.json'):
            d = load(f)
            hit = [m for P in d.values() for m in P.get('clans') or [] if m['cid'] in won]
            for m in hit:
                m['cup'] = won[m['cid']]['cup']
            if hit:
                save(f, d)
        save(out / 'cups.json', dict(sorted(icons.items(), key=lambda x: int(x[0]))))
        for f in {clans[c][0] for c in won}:
            save(f, shards[f])
    for f, L in pages.items():
        save(f, L)
    print(f'Hall of Fame: {tops} cups with their first three ({len(won)} clans have a new award), {scored} with scorers, {listed} ladders with their number ones ({joined} told twice), {told} news headlines')
