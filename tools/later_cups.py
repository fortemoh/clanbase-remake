#!/usr/bin/env python3
"""Cups played after ClanBase and ScrimBase, by request: on the pages of the clans that won them, and of who played, in the
exported archive (mockups/data).

To add one: a line in CUPS. A clan without a page goes in NEW too, with an id of its own (9001001 and up; ScrimBase's
clans have 9000002 and up). Accounts on the live site refer to these ids, so never change or reuse one.

A clan's other members keep what they have: a player's page only shows what a clan won years later if they were still in
it (archive.js), so who played the cup and was in the clan on ClanBase goes in PLAYED. Members who were put in the clan on
the live site need nothing here.

tools/export_archive.py calls add() as the last step of every export. Running it again changes nothing.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'mockups' / 'data'
KNIGHTS, FORTE, QUINAS, FOURKINGS = 1771341, 9000001, 9001001, 1750854
# (cup, year, [first, second, third]). Use None for unrecorded higher places.
CUPS = [
    ('MoHAA Spring Cup 2025 - Default', '2025', [KNIGHTS, FORTE]),  # Spring 2025, by iNc0 and bm; a league of seven, as the next one
    ('MoHAA Cup 2025 - Objective Realism', '2025', [KNIGHTS, QUINAS]),
    ('MoHAA MGL Fall 2021 - Default', '2021', [FORTE]),
    ('MoHAA MGL Spring 2021 - Default', '2021', [None, FORTE]),
    ('MoHAA MGL Spring 2021 - Realism', '2021', [None, FORTE]),
    ('MoHAA Summer Cup 2020 - Default', '2020', [FORTE]),
    ('EuroCup XVI - CS:Source', '2008', [FOURKINGS]),
]
NEW = {  # clan -> name, country, games, year, members: [player's page, nick there, country]
    QUINAS: ('Quinas', 'Portugal', ['aa'], '2025', [
        ('hid:2705987', 'rage^', 'Portugal'), ('hid:2723185', 'nash', 'Portugal'),
        ('hid:2497318', 'striker', 'Portugal'), ('hid:2735754', 'snizzle', 'Portugal')]),
}
ROSTER_EXTRA = {  # clan -> [(nick, country, first, last)] for players without a MoHAA archive page
    FOURKINGS: [
        ('jeNuwiN', 'United Kingdom', '2007', '2008'),
        ('madSpunK', 'United Kingdom', '2007', '2008'),
        ('mh', 'United Kingdom', '2007', '2008'),
        ('monkE', 'United Kingdom', '2007', '2008'),
        ('ShaQ', 'United Kingdom', '2007', '2008'),
        ('ZaG', 'United Kingdom', '2007', '2008'),
        ('NicholaisoN', 'United Kingdom', '2007', '2008'),
    ],
}
PLAYED = {KNIGHTS: ('2025', ['hid:2612606', 'hid:3047641'])}  # iNc0 and bm. Juwel and LKD (l1k1dE ') are in it on the live site
PLACES = [('smallcup.gif', '1st'), ('smallcup_silver.gif', '2nd'), ('smallcup_bronze.gif', '3rd')]


def load(p):
    return json.loads(p.read_text(encoding='utf-8'))


def save(p, data):
    p.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


def add(out=DATA):
    from export_archive import cup_badge  # (it calls this)
    files = {}

    def shard(kind, n):
        p = out / kind / f'{n}.json'
        if p not in files:
            files[p] = load(p) if p.exists() else {}
        return files[p]

    def clan(cid):
        C = shard('c', cid % 500)[str(cid)]
        return clan(C['merged_into']) if 'merged_into' in C else (cid, C)

    def player(pl):
        P = shard('p', int(pl[4:]) % 200)[pl]
        return player(P['moved']) if 'moved' in P else (pl, P)

    # --- clans without a page
    clans, players = load(out / 'search-clans.json'), load(out / 'search-players.json')
    fresh = []
    for cid, (name, country, games, year, members) in NEW.items():
        there = shard('c', cid % 500)
        if str(cid) in there:
            continue
        fresh.append(name)
        there[str(cid)] = {
            'name': name, 'games': games, 'tag': None, 'country': country, 'irc': None, 'home': None, 'founded': None, 'modified': None,
            'profile': True, 'names': [], 'awards': [], 'ladders': [], 'roster': [], 'cup': None, 'matches': [], 'src': None, 'archived': None}
        for pl, nick, land in members:
            pl, P = player(pl)
            there[str(cid)]['roster'].append([pl, nick, land, None, 0, 'member', year, year, None, None, 0, 1])
            P['clans'].append({'cid': cid, 'clan': name, 'nick': nick, 'squad': None, 'cup': None, 'first': year, 'last': year})
            if set(games) - set(P['games']):
                sys.exit(f"{nick} ({pl}) wasn't known to play this game: count them in the index too")
            next(r for r in players if r[0] == pl)[3] = len(P['clans'])
        clans.append([cid, name, None, country, 0])
        for g in games:
            p = out / {'aa': 'index.json', 'sh': 'index-sh.json'}[g]
            files.setdefault(p, load(p))['totals']['clans'] += 1

    # --- the cups, and who was still in the clan then
    won = {}
    for name, year, places in CUPS:
        for cid, (gif, place) in zip(places, PLACES):
            if not cid:
                continue
            cid, C = clan(cid)
            if not any(a[2] == name for a in C['awards']):
                C['awards'].append([gif, 'Premier', name, None, year, place])
                won[cid] = C
    for cid, (year, who) in PLAYED.items():
        cid, C = clan(cid)
        for pl in who:
            pl, P = player(pl)
            for r in C['roster']:
                if r[0] == pl:
                    r[7] = max(r[7] or '', year)
            for m in P['clans']:
                if m['cid'] == cid:
                    m['last'] = max(m['last'] or '', year)
    for cid, extras in ROSTER_EXTRA.items():
        cid, C = clan(cid)
        have = {(r[0], (r[1] or '').lower()) for r in C['roster']}
        for nick, land, first, last in extras:
            if (None, nick.lower()) not in have:
                C['roster'].append([None, nick, land, None, 0, 'member', first, last, None, None, 0, 1])
                have.add((None, nick.lower()))

    # --- the clan's icon and its words, everywhere they are kept
    icons = load(out / 'cups.json')
    for cid, C in won.items():
        C['cup'] = cup_badge(C['awards'])
        icons[str(cid)] = [C['cup']['icon'], C['cup']['title']]
        for lid in {row[0] for row in C['ladders']}:
            p = out / 'l' / f'{lid}.json'
            if p not in files:
                files[p] = load(p)
            for r in files[p].get('all') or []:
                if r[1] == cid:
                    r[14], r[15] = icons[str(cid)]
        for r in C['roster']:
            for m in player(r[0])[1]['clans'] if r[0] else []:
                if m['cid'] == cid:
                    m['cup'] = C['cup']
    for p, data in files.items():
        save(p, data)
    save(out / 'cups.json', dict(sorted(icons.items(), key=lambda x: int(x[0]))))
    save(out / 'search-clans.json', sorted(clans, key=lambda r: -r[4]))
    save(out / 'search-players.json', sorted(players, key=lambda r: (-r[3], (r[1] or '').lower())))
    print(f"Later cups: {len(won)} clans have new ones" + (f", with a page for {', '.join(fresh)}" if fresh else ''))


if __name__ == '__main__':
    add(Path(sys.argv[1]) if len(sys.argv) > 1 else DATA)
