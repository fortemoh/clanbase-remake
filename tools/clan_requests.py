#!/usr/bin/env python3
"""Clans shown under another name, or without some of their members, in the exported archive (mockups/data), by request.

tools/export_archive.py calls apply() as the last step of every export. Running it again changes nothing.
"""
import json
import re
from collections import Counter
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / 'mockups' / 'data'
# A clan's name, everywhere it is listed; its tag and what people wrote stay as they were: {clan: (name, name it becomes)}
CLAN_RENAMES = {
    164499: ('NED', 'Team Netherlands'), 322463: ('SWE', 'Team Sweden'), 231157: ('SWE', 'Team Sweden'), 679494: ('UK', 'Team United Kingdom'),
    1157078: ('UK', 'Team United Kingdom'), 1291745: ('UK', 'Team United Kingdom'), 1248261: ('UK', 'Team United Kingdom'),
    669280: ('FRA', 'Team France'), 952100: ('FRA', 'Team France'), 553089: ('BEL', 'Team Belgium'), 730338: ('BEL', 'Team Belgium'),
    378158: ('BEL', 'Team Belgium'), 322250: ('HUN', 'Team Hungary'), 558937: ('DEN', 'Team Denmark'), 759010: ('DK', 'Team Denmark'),
    62424: ('GER', 'Team Germany'), 75739: ('FIN', 'Team Finland'), 322337: ('FIN', 'Team Finland'), 550434: ('POL', 'Team Poland'),
    378159: ('POR', 'Team Portugal'), 1224052: ('POR', 'Team Portugal'), 378167: ('Portugal', 'Team Portugal'), 751886: ('at', 'Team Austria'),
    163175: ('AUT', 'Team Austria'), 1077652: ('CZE', 'Team Czech Republic'), 910518: ('EST', 'Team Estonia'), 323593: ('GRE', 'Team Greece'),
    558220: ('ISR', 'Team Israel'), 1209442: ('ISR', 'Team Israel'), 1356621: ('ISR', 'Team Israel'), 237558: ('ITA', 'Team Italy'),
    755420: ('iTA', 'Team Italy'), 761659: ('Ita', 'Team Italy'), 575814: ('NOR', 'Team Norway'), 759602: ('Romania', 'Team Romania'),
    163918: ('SLO', 'Team Slovenia'), 163162: ('ESP', 'Team Spain'), 236729: ('ESP', 'Team Spain'), 1234633: ('ESP', 'Team Spain'),
    380445: ('SP', 'Team Spain'), 751822: ('Spain', 'Team Spain'), 319866: ('SUI', 'Team Switzerland'), 759589: ('CH', 'Team Switzerland'),
    # ... and those with a full name of their own on ClanBase
    760647: ('AUT', 'Team Austria MoHAA OBJ Realism'), 952099: ('FRA', 'Team France: MoHAA Objective'), 547250: ('IS', 'Team Iceland - MoH:AA'),
    1161075: ('GER', 'Team Germany MoH:AA Default - NC X'), 1080806: ('GER', 'Team Germany MoH:AA Default'), 1093102: ('GER', 'Team Germany - MoH Realism'),
    547149: ('GER', 'Realism Team Germany'), 796963: ('GER', 'Team Germany by Go2Host.de'), 553231: ('de', 'Team Germany MoH:AA'),
    1017659: ('iL', 'Team Israel - MoH'), 910926: ('NOR', 'Team Norway Medal of Honor')}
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

# Team Sweden: the member lists of its two accounts (2008, and 2013 for every game on ClanBase) as one: the players of their
# Medal of Honor sections and those named here, everyone once. Whoever else was on them goes from the clan's history, as above.
# {clan: ([section, in this order: the names it had], {member: the section they are in, or None})}
ONE_LIST = {322463: (
    [('Medal of Honor : Default', ('Medal Of Honor:AA Default',)), ('Medal of Honor : Realism', ('Medal Of Honor : Realism', 'Medal Of Honor:AA Realism')),
     ('Medal of Honor : Spearhead', ('Spearhead', 'Spearhead RO')), ('Honorary', ()), ('Retired', ())],
    {**{f'hid:{h}': 'Medal of Honor : Default' for h in (2761200, 2051202, 2515100)},  # punG-, zoorz, SmacK-: there in 2013
     **{f'hid:{h}': 'Medal of Honor : Spearhead' for h in (2414702, 3097818,  # WishMasteR, nemesis: there in 2013
                                                           2783983, 2756801)},  # TriZoX, Extreme: in its Spearhead cup line-ups
     **{f'hid:{h}': 'Honorary' for h in (3084528, 2449599, 2145575)},  # keokje, Ryu, shin: honorary, and long in Medal of Honor clans
     **{f'hid:{h}': None for h in (3217562, 3278923, 2778537)}})}  # aquiles, 100kgPUNG, Spooze: in no game's section, Medal of Honor players

# Five more national teams: only the members listed in this file stay, those of Medal of Honor sections, cup line-ups and clans.
# {clan: {player: nick}}
NATIONAL_TEAMS = Path(__file__).resolve().parent / 'national_teams.json'
SECTIONS = {(679494, 'hid:2988236'): 'MoH:AA'}  # revoltz: in its Medal of Honor cup line-up, listed under Call of Duty 2

# A clan's record on a ladder, where ClanBase reset it but not the rating: the last one saved before that.
# {(clan, ladder): (won, lost, drawn)}
RECORDS = {(258319, 560): (10, 5, 1)}  # Instant Defeat, as Late Night Fraggers on 7 Feb 2003; then 1735 points with 0-1-0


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
                    if cid in renames and renames[cid][1] in C.get('names', []):  # it isn't a former name as well
                        C['names'].remove(renames[cid][1])
                        done[cid] += 1
            for r in data if f.name == 'search-clans.json' else []:  # [clan, name, tag, country, matches, former names]
                if r[0] in renames and r[5:]:
                    left = ' | '.join(x for x in r[5].split(' | ') if x != renames[r[0]][1])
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


def one_list(out, cid, sections, players):
    f = out / 'c' / f'{cid % 500}.json'
    clans = load(f)
    was = json.dumps(clans[str(cid)]['roster'])
    now = {old: name for name, others in sections for old in (name, *others)}
    order = [name for name, _ in sections]
    rows = []
    for r in clans[str(cid)]['roster']:
        if r[0] in players or r[3] in now and not (r[3] == 'Honorary' and r[0] not in players):
            r[3], r[8], r[11] = players[r[0]] if r[0] in players else now[r[3]], None, 1
            rows.append(r)
    rows.sort(key=lambda r: order.index(r[3]) if r[3] else len(order))
    if json.dumps(rows) != was:
        clans[str(cid)]['roster'] = rows
        dump(f, clans)
    off_list(out, cid, {r[0] for r in rows})


def keep_only(out, cid, listed):
    f = out / 'c' / f'{cid % 500}.json'
    clans = load(f)
    was = json.dumps(clans[str(cid)]['roster'])
    rows = [r for r in clans[str(cid)]['roster'] if r[0] in listed]
    main = {r[3]: r[8] for r in rows}
    for r in rows:
        if (cid, r[0]) in SECTIONS:
            r[3] = SECTIONS[cid, r[0]]
            r[8] = main.get(r[3])
        if r[3] in ('unassigned]', '- not specified'):  # in no section
            r[3] = r[8] = None
    if json.dumps(rows) != was:
        clans[str(cid)]['roster'] = rows
        dump(f, clans)
    off_list(out, cid, listed)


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


def apply(out=DATA):
    rename(out, CLAN_RENAMES)
    for cid in ONLY_MOH_PLAYERS:
        only_moh_players(out, cid)
    for cid, (sections, players) in ONE_LIST.items():
        one_list(out, cid, sections, players)
    for cid, players in load(NATIONAL_TEAMS).items():
        keep_only(out, int(cid), players)
    for cid, players in LEFT_OUT.items():
        leave_out(out, cid, players)
    for (cid, lid), record in RECORDS.items():
        set_record(out, cid, lid, record)


if __name__ == '__main__':
    apply()
