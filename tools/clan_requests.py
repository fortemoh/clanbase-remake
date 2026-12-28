#!/usr/bin/env python3
"""Clans shown under another name, or without some of their members, in the exported archive (mockups/data), by request.

tools/export_archive.py calls apply() as the last step of every export. Running it again changes nothing.
"""
import json
import re
from collections import Counter
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / 'mockups' / 'data'
PINS = Path(__file__).resolve().parent.parent / 'data' / 'extra' / 'pins-2026-12-25.json'  # as in export_archive.py
# A clan's name, everywhere it is listed; its tag and what people wrote stay as they were: {clan: (name, name it becomes)}
CLAN_RENAMES = {
    164499: ('NED', 'Team Netherlands'), 322463: ('SWE', 'Team Sweden'), 679494: ('UK', 'Team United Kingdom'),
    669280: ('FRA', 'Team France'), 553089: ('BEL', 'Team Belgium'), 322250: ('HUN', 'Team Hungary'),
    558937: ('DEN', 'Team Denmark'), 62424: ('GER', 'Team Germany'), 75739: ('FIN', 'Team Finland'),
    550434: ('POL', 'Team Poland'), 378159: ('POR', 'Team Portugal'), 1077652: ('CZE', 'Team Czech Republic'),
    1356621: ('ISR', 'Team Israel'), 237558: ('ITA', 'Team Italy'), 575814: ('NOR', 'Team Norway'),
    163918: ('SLO', 'Team Slovenia'), 163162: ('ESP', 'Team Spain'), 760647: ('AUT', 'Team Austria'),
    547250: ('IS', 'Team Iceland - MoH:AA'), 236967: ('National Team Hellas', 'Team Greece'), 608783: ('Team Switzerland | MOH:AA SH', 'Team Switzerland')}
# National teams of every game on ClanBase: members who were in no other clan here never played Medal of Honor (the saved
# list says which game each of them played). They are off the list, and their pages, with nothing else on them, go.
ONLY_MOH_PLAYERS = {164499}
# ... and members who were in Medal of Honor clans, but played another game (or none) for the national team: off its list
# and out of their own clan history. Not chaotic9: Quake Live's captain, and in the Medal of Honor line-up as frostyle.
LEFT_OUT = {164499: [f'hid:{h}' for h in (
    2138554, 2564844,  # Undertaker, Modz`: managers
    2704921, 2745379, 2359900, 2085351, 883708, 2416265, 2761998, 1512741, 3086484, 2103738, 2937561, 3353001, 2922974,
    2868691, 2862125, 938692, 2894564, 2475213, 2660962, 1950102, 3086536, 2443793, 312527, 2845476, 2298731, 1949144,
    2821968, 2683967, 1600549, 2903466, 2222330, 2968513, 2677527)]}

# The other national teams: the members they have here, those of Medal of Honor sections, cup line-ups and clans. Most had several
# accounts, merged in export_archive.py. "also": a second page of someone listed, which keeps the team in its history.
# "leaders": those of the account that stayed, not every captain of the others.
# {clan: {team, leaders: [player], also: [player], members: {player: [nick, country, section]}}}
NATIONAL_TEAMS = Path(__file__).resolve().parent / 'national_teams.json'

# A clan's record on a ladder, where ClanBase reset it but not the rating: the last one saved before that.
# {(clan, ladder): (won, lost, drawn)}
RECORDS = {(258319, 560): (10, 5, 1)}  # Instant Defeat, as Late Night Fraggers on 7 Feb 2003; then 1735 points with 0-1-0
NOT_NAMES = {669280: 'Dead'}  # a merged account's tag, once it had stopped; no former name of the team


def load(p):
    return json.loads(p.read_text(encoding='utf-8'))


def dump(p, data):
    p.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


def rename(out, renames):
    done = Counter()

    def new_name(cid, name):
        old, new = renames.get(cid, (None, None)) if type(cid) is int else (None, None)
        if new and name == old:
            done[cid] += 1
            return new

    def walk(x):
        if isinstance(x, dict):
            for a, b in (('cid', 'clan'), ('c1', 'n1'), ('c2', 'n2')):
                if 'players' not in x and (new := new_name(x.get(a), x.get(b))):  # not a line-up: that has the tag
                    x[b] = new
            for v in x.values():
                walk(v)
        elif isinstance(x, list):
            for i in range(len(x) - 1):  # rows of matches, rankings and the search: the clan's id, then its name
                if new := new_name(x[i], x[i + 1]):
                    x[i + 1] = new
            for v in x:
                walk(v)
    ids = re.compile(rf'(?<!\d)(?:{"|".join(map(str, renames))})(?!\d)')
    for d in ('.', 'c', 'p', 'm', 'l', 'lm'):
        for f in (out / d).glob('*.json'):
            text = f.read_text(encoding='utf-8')
            if not ids.search(text):
                continue
            data, before = json.loads(text), done.total()
            walk(data)
            if d == 'c':
                for cid in map(int, data):
                    C = data[str(cid)]
                    if new := new_name(cid, C.get('name')):
                        C['name'] = new
                    for name in {renames[cid][1], NOT_NAMES.get(cid)} & set(C.get('names', [])) if cid in renames else ():
                        C['names'].remove(name)  # the new name isn't a former one as well
                        done[cid] += 1
            for r in data if f.name == 'search-clans.json' else []:  # [clan, name, tag, country, matches, former names]
                if r[0] in renames and r[5:]:
                    left = ' | '.join(x for x in r[5].split(' | ') if x not in (renames[r[0]][1], NOT_NAMES.get(r[0])))
                    if left != r[5]:
                        r[5:] = [left] if left else []
                        done[r[0]] += 1
            if done.total() != before:
                dump(f, data)
    for cid, n in done.items():
        print(f'{renames[cid][0]} ({cid}) is {renames[cid][1]}: {n} places')


def only_moh_players(out, cid, listed=()):
    pages = {f: load(f) for f in (out / 'p').glob('*.json')}
    gone = {pl: page for shard in pages.values() for pl, page in shard.items()
            if pl not in listed and page.get('clans') and all(c['cid'] == cid for c in page['clans'])}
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


def leave_out(out, cid, players):
    games_of = {int(c): C.get('games') or [] for f in (out / 'c').glob('*.json') for c, C in load(f).items()}
    left, more = {}, {'aa': 0, 'sh': 0}
    for pl in players:
        f = out / 'p' / f'{int(pl.split(":")[1]) % 200}.json'
        shard = load(f)
        P = shard.get(pl) or {}
        if not any(c['cid'] == cid for c in P.get('clans') or []):
            continue
        P['clans'] = [c for c in P['clans'] if c['cid'] != cid]
        games = [g for g in ('aa', 'sh') if any(g in games_of.get(c['cid'], []) for c in P['clans'])]
        for g in set(P['games']) - set(games):
            more[g] -= 1
        P['games'] = [g for g in P['games'] if g in games]
        left[pl] = len(P['clans'])
        dump(f, shard)
    if not left:
        return
    f = out / 'c' / f'{cid % 500}.json'
    clans = load(f)
    clans[str(cid)]['roster'] = [r for r in clans[str(cid)]['roster'] if r[0] not in left]
    dump(f, clans)
    rows = load(out / 'search-players.json')
    for r in rows:
        r[3] = left.get(r[0], r[3])
    rows.sort(key=lambda x: (-x[3], (x[1] or '').lower()))
    dump(out / 'search-players.json', rows)
    for g, name in (('aa', 'index.json'), ('sh', 'index-sh.json')):
        if more[g] and (out / name).exists():
            idx = load(out / name)
            idx['totals']['players'] += more[g]
            dump(out / name, idx)
    print(f'{len(left)} members of {cid} left out')


def member_list(out, cid, members, also, leaders):
    pages = {f: load(f) for f in (out / 'p').glob('*.json')}
    moved = {pl: page['moved'] for shard in pages.values() for pl, page in shard.items() if page.get('moved')}  # joined with another page since
    f = out / 'c' / f'{cid % 500}.json'
    clans = load(f)
    was = json.dumps(clans[str(cid)]['roster'])
    now = {r[0]: r for r in clans[str(cid)]['roster']}
    held = load(PINS).get('teams', {}).get(str(cid), {}) if PINS.exists() else {}  # nick and flag there on 25 Dec 2026: later pages don't change them
    rows = {}
    for pl, (nick, country, section) in members.items():
        pl = moved.get(pl, pl)
        r = now.get(pl) or [pl, nick, country, section, 0, 'member', None, None, None, None, 0, 1]
        r[3], r[4], r[8], r[11] = section, int(pl in {moved.get(x, x) for x in leaders}), None, 1
        r[1:3] = held.get(pl) or r[1:3]
        rows.setdefault(pl, r)
    clans[str(cid)]['roster'] = list(rows.values())
    if json.dumps(clans[str(cid)]['roster']) != was:
        dump(f, clans)
    off_list(out, cid, {*rows, *(moved.get(pl, pl) for pl in also)})


def off_list(out, cid, listed):
    """Whoever isn't on the clan's list has it off their page too; with nothing else on it, the page goes."""
    only_moh_players(out, cid, listed)
    leave_out(out, cid, sorted(pl for f in (out / 'p').glob('*.json') for pl, page in load(f).items()
                               if pl not in listed and any(c['cid'] == cid for c in page.get('clans') or [])))


def set_record(out, cid, lid, record):
    """In the ladder's list of all clans and on the clan's page; the saved rankings stay as they were."""
    f = out / 'l' / f'{lid}.json'
    ladder = load(f)
    for r in ladder['all']:  # [rank, clan, name, tag, country, rating, won, lost, drawn, ...]
        if r[1] == cid:
            r[6:9] = record
    dump(f, ladder)
    f = out / 'c' / f'{cid % 500}.json'
    clans = load(f)
    for r in clans[str(cid)]['ladders']:  # [ladder, name, rank, best rank, rating, won, lost, drawn, ...]
        if r[0] == lid:
            r[5:8] = record
    dump(f, clans)


def mark_leaders(out):
    """On a player's page, the clans they led: whoever is a leader on the clan's list as it is now."""
    led = {(r[0], int(cid)) for f in (out / 'c').glob('*.json') for cid, C in load(f).items() for r in C.get('roster') or [] if r[4] and r[0]}
    for f in (out / 'p').glob('*.json'):
        shard, changed = load(f), False
        for pl, page in shard.items():
            for c in page.get('clans') or []:
                if ((pl, c['cid']) in led) != ('leader' in c):
                    changed = True
                    c.pop('leader', None) or c.update(leader=1)
        if changed:
            dump(f, shard)


def names_only(out):
    """Clans' logs, matches and posts by players whose page is gone (who only played other games, in a national team) say who
    it was, without a link to a page that isn't there."""
    pages = {pl for f in (out / 'p').glob('*.json') for pl in load(f)}
    link = re.compile(r'<a href="archive-player\?id=((?:hid|pid):\d+)">(.*?)</a>')
    ident = re.compile(r'(?:hid|pid):\d+')
    names = 0

    def cut(x):
        nonlocal names
        if isinstance(x, list):
            return [cut(v) for v in x]
        if isinstance(x, dict):
            return {k: cut(v) for k, v in x.items()}
        if not isinstance(x, str):
            return x
        if ident.fullmatch(x) and x not in pages:
            names += 1
            return None

        def name(m):
            nonlocal names
            if m.group(1) in pages:
                return m.group(0)
            names += 1
            return m.group(2)
        return link.sub(name, x) if 'archive-player?id=' in x else x
    for d in ('log', 'm', 'forum', 'x', 'n'):
        for f in (out / d).glob('*.json'):
            if set(ident.findall(f.read_text(encoding='utf-8'))) - pages:
                dump(f, cut(load(f)))
    if names:
        print(f'{names} names of players without a page have no link')


def apply(out=DATA):
    rename(out, CLAN_RENAMES)
    for cid in ONLY_MOH_PLAYERS:
        only_moh_players(out, cid)
        if stays := (load(PINS).get('lists', {}).get(str(cid)) if PINS.exists() else None):  # nobody new: older clan pages made more of them pass
            f, page_only = out / 'c' / f'{cid % 500}.json', load(PINS).get('page_only', {}).get(str(cid), [])  # the clan is on their page, they aren't on its list
            clans = load(f)
            clans[str(cid)]['roster'] = [r for r in clans[str(cid)]['roster'] if r[0] not in page_only]
            dump(f, clans)
            leave_out(out, cid, [r[0] for r in clans[str(cid)]['roster'] if r[0] and r[0] not in stays])
    for cid, team in load(NATIONAL_TEAMS).items():
        member_list(out, int(cid), team['members'], team['also'], team['leaders'])
    for cid, players in LEFT_OUT.items():
        leave_out(out, cid, players)
    for (cid, lid), record in RECORDS.items():
        set_record(out, cid, lid, record)
    mark_leaders(out)
    names_only(out)


if __name__ == '__main__':
    apply()
