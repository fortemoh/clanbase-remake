#!/usr/bin/env python3
"""Everyone whose page names a clan is on that clan's page, in the exported archive (mockups/data), by request.

Some clans show their members as on one page, or as set by hand; people known from their other saved pages were
only findable by their own page. They go to the end of the clan's list as members from earlier pages (the last
field 0), which the clan page folds up under "Earlier members". The list itself stays as it is; only members on a list
without flags (one from a clan's log) get the flag of their page.

tools/export_archive.py calls add() as the last step of every export, after the players are merged, and names who
stays off a list by request. Running it again changes nothing.
"""
import json
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / 'mockups' / 'data'
PINS = Path(__file__).resolve().parent.parent / 'data' / 'extra' / 'pins-2026-12-25.json'  # as in export_archive.py


def load(p):
    return json.loads(p.read_text(encoding='utf-8'))


def nick_key(n):
    return (n or '').strip().lower()


def missing(out, left_off):
    """[(clan's file, clan id, player, page, membership)] of memberships whose clan doesn't list the player, nor anyone with
    that nick. left_off(clan id, player, nick): stays off that clan's list by request."""
    clans = {f: load(f) for f in (out / 'c').glob('*.json')}
    where = {int(cid): (f, C) for f, shard in clans.items() for cid, C in shard.items() if 'roster' in C}
    listed = {cid: ({r[0] for r in C['roster']}, {nick_key(r[1]) for r in C['roster']}) for cid, (f, C) in where.items()}
    found = []
    for f in sorted((out / 'p').glob('*.json')):
        for player, page in load(f).items():
            for m in page.get('clans') or []:
                players, nicks = listed.get(m['cid'], ((), ()))
                if m['cid'] in where and player not in players and nick_key(m['nick']) not in nicks and not left_off(m['cid'], player, m['nick']):
                    found.append((where[m['cid']][0], m['cid'], player, page, m))
    return clans, found


def add(out=DATA, left_off=lambda cid, player, nick: False):
    clans, found = missing(out, left_off)
    done, n = set(), 0
    before = load(PINS).get('players', {}) if PINS.exists() else {}
    # who was seen last comes first; of two people with one nick, only that one, or the one the site had already
    for f, cid, player, page, m in sorted(found, key=lambda x: (x[1], x[2] in before, x[4]['last'] or '', x[2]), reverse=True):
        if {(cid, player), (cid, nick_key(m['nick']))} & done:
            continue
        done |= {(cid, player), (cid, nick_key(m['nick']))}
        clans[f][str(cid)]['roster'].append([player, m['nick'], page['country'], m['squad'], 0, 'member', m['first'], m['last'], None, None, 0, 0])
        n += 1
    changed = {x[0] for x in found}
    flags = {pl: page.get('country') for f in (out / 'p').glob('*.json') for pl, page in load(f).items()}
    for f, shard in clans.items():
        for C in shard.values():
            for r in C.get('roster') or []:
                if not r[2] and flags.get(r[0]):
                    r[2] = flags[r[0]]
                    changed.add(f)
    for f in changed:
        f.write_text(json.dumps(clans[f], ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    if n:
        print(f'{n} earlier members added to {len({x[1] for x in found})} clans')
    return n


if __name__ == '__main__':
    clans, found = missing(DATA, lambda cid, player, nick: False)
    print(f'{len(found)} memberships on no list of their clan:', *(f"{player} {m['nick']} in {m['clan']} ({cid})" for _, cid, player, _, m in found), sep='\n  ')
