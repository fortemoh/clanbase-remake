#!/usr/bin/env python3
"""Clans shown under another name, or without some of their members, in the exported archive (mockups/data), by request.

tools/export_archive.py calls apply() as the last step of every export. Running it again changes nothing.
"""
import json
import re
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / 'mockups' / 'data'
# A clan's name, everywhere it is listed; its tag and what people wrote stay as they were: {clan: (name, name it becomes)}
CLAN_RENAMES = {164499: ('NED', 'Team Netherlands')}
# National teams of every game on ClanBase: members who were in no other clan here never played Medal of Honor (the saved
# list says which game each of them played). They are off the list, and their pages, with nothing else on them, go.
ONLY_MOH_PLAYERS = {164499}


def load(p):
    return json.loads(p.read_text(encoding='utf-8'))


def dump(p, data):
    p.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


def rename(out, cid, old, new):
    def walk(x):
        n = 0
        if isinstance(x, dict):
            for a, b in (('cid', 'clan'), ('c1', 'n1'), ('c2', 'n2')):
                if x.get(a) == cid and x.get(b) == old and 'players' not in x:  # not a line-up: that has the tag
                    x[b] = new
                    n += 1
            return n + sum(map(walk, x.values()))
        if isinstance(x, list):
            for i in range(len(x) - 1):  # rows of matches, rankings and the search: the clan's id, then its name
                if type(x[i]) is int and x[i] == cid and x[i + 1] == old:
                    x[i + 1] = new
                    n += 1
            return n + sum(map(walk, x))
        return 0
    n = 0
    for d in ('.', 'c', 'p', 'm', 'l', 'lm'):
        for f in (out / d).glob('*.json'):
            text = f.read_text(encoding='utf-8')
            if not re.search(rf'(?<!\d){cid}(?!\d)', text):
                continue
            data = json.loads(text)
            k = walk(data)
            if d == 'c' and str(cid) in data and data[str(cid)].get('name') == old:
                data[str(cid)]['name'] = new
                k += 1
            if k:
                dump(f, data)
                n += k
    if n:
        print(f'{old} ({cid}) is {new}: {n} places')


def only_moh_players(out, cid):
    pages = {f: load(f) for f in (out / 'p').glob('*.json')}
    gone = {pl: page for shard in pages.values() for pl, page in shard.items()
            if page.get('clans') and all(c['cid'] == cid for c in page['clans'])}
    if not gone:
        return
    for f, shard in pages.items():
        left = {pl: page for pl, page in shard.items() if pl not in gone and page.get('moved') not in gone}
        if len(left) != len(shard):
            dump(f, left)
    f = out / 'c' / f'{cid % 500}.json'
    clans = load(f)
    clans[str(cid)]['roster'] = [r for r in clans[str(cid)]['roster'] if r[0] not in gone]
    dump(f, clans)
    f = out / 'search-players.json'
    dump(f, [r for r in load(f) if r[0] not in gone])
    for g, name in (('aa', 'index.json'), ('sh', 'index-sh.json')):
        if (out / name).exists():
            idx = load(out / name)
            idx['totals']['players'] -= sum(g in (page.get('games') or []) for page in gone.values())
            dump(out / name, idx)
    print(f'{len(gone)} members of {cid} who played other games only are off its list')


def apply(out=DATA):
    for cid, (old, new) in CLAN_RENAMES.items():
        rename(out, cid, old, new)
    for cid in ONLY_MOH_PLAYERS:
        only_moh_players(out, cid)


if __name__ == '__main__':
    apply()
