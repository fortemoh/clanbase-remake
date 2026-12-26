#!/usr/bin/env python3
"""Finds one player on several pages of the exported archive (mockups/data): the same nick, apart from the clan's tag, in
different clans. ClanBase's old member lists name a membership, not whose it was, so each of those is a page of its own.

Two pages are one player, by request, when all of this holds:
  - the nick was used under one flag only, by nobody abroad, the pages have that flag, and it has four letters or digits at least
  - at most one of them is a ClanBase account (hid): that one stays. This and the last hold for all pages of a player together
  - both their clans had another member in common, by nick and flag; if that is one person only, with a nick of the same kind
  - with a first name or an everyday word (COMMON), three such members
  - no clan had both under different nicks at the same time, or on its current list, or under different flags
Checked afterwards against ClanBase's own membership pages (scraper/check_joins.py), which name the account: of the 232 joins with
two or more accounts named, 163 were one account, 4 were wrong (split since) and 65 had another account under the same nick, mostly
from years apart: a new account, as far as can be told. Where the named account has a page here, the player went there.

tools/same_players.json has the pages to join, {page that goes: page that stays}: tools/merge_players.py does it at the end of
every export (merge_later). To take one apart again, take its line out and add the nick to APART, then export. Accounts on the
live site refer to these ids, so pairs are only added, never turned around.

  python3 tools/same_players.py LIVE        what would be joined; LIVE has [{"p": page}, ...] of the pages with something on the
                                            live site (taken back, renamed, invited, in a clan there): those stay, never two of them
  python3 tools/same_players.py LIVE --add  adds them to tools/same_players.json; then run merge_players.merge_later()
"""
import json
import sys
from collections import Counter, defaultdict
from itertools import combinations
from pathlib import Path

from same_members import DATA, NOBODY, core, decorations, letters, load

PAIRS = Path(__file__).resolve().parent / 'same_players.json'
# (nick, flag): two people after all, or one page of it is of an account with another flag. ClanBase's own membership pages say so
APART = {('trixey', 'United Kingdom'), ('haydn', 'United Kingdom'), ('smrn', 'Belgium'), ('overton', 'Portugal'),
         ('davon', 'Portugal'), ('deoreanarchy', 'Belgium'), ('fev3r', 'Israel'), ('fuck', 'Poland'), ('gigsiu', 'Poland'), ('upatyler', 'Poland')}
# First names and everyday words: with these, three shared teammates
COMMON = set('''andrzej jasper lisanne elias hubert isak simone clement kurtis jarvis berg neves guida garibaldi richo champion challenger project toad lobster hotdog
    options optical failure loverboy bitches deathrow banks housewife ambasador cutter explo'''.split())


def find(out=DATA, live=()):
    """[(nick, flag, how many shared teammates, some of them, their pages)], {page that goes: page that stays}, and a count of what stays apart."""
    clans, pages = {}, {}
    for f in sorted((out / 'c').glob('*.json')):
        clans.update({int(cid): C for cid, C in load(f).items() if C.get('roster')})
    for f in sorted((out / 'p').glob('*.json')):
        pages.update(load(f))

    def now(pl):
        return now(pages[pl]['moved']) if 'moved' in pages.get(pl, ()) else pl
    live = {now(pl) for pl in live}
    day = lambda d: (d or '').replace('-', '')
    who, flags, mates, rows = defaultdict(lambda: defaultdict(set)), defaultdict(set), defaultdict(set), defaultdict(dict)
    for cid, C in clans.items():
        of = decorations(C)
        for r in C['roster']:
            if not r[0]:
                continue
            nick = core(r[1] or '', of)
            rows[cid][r[0]] = nick, r
            if len(nick) >= 3 and nick not in NOBODY:
                mates[cid].add((nick, r[2]))
                if r[2]:
                    flags[nick].add(r[2])
                    who[nick, r[2]][r[0]].add(cid)
    for P in pages.values():  # also who used it on their page only
        if 'moved' not in P and P['country']:
            for n in [P['nick'], *P['nicks']]:
                flags[letters(n)].add(P['country'])

    def two_people(a, b):
        for cid in {c['cid'] for c in pages[a]['clans']} & {c['cid'] for c in pages[b]['clans']}:
            if a in rows[cid] and b in rows[cid]:
                (n, x), (m, y) = rows[cid][a], rows[cid][b]
                if n != m and (x[11] and y[11] or x[2] != y[2] or day(x[6]) <= day(y[7]) and day(y[6]) <= day(x[7])):
                    return True
        return False
    found, groups, apart = [], [], Counter()
    for (nick, flag), ps in sorted(who.items()):
        if len(ps) < 2:
            continue
        if len(nick) < 4 or (nick, flag) in APART:
            apart['nick too short, or set apart'] += 1
        elif len(flags[nick]) > 1:
            apart['also under another flag'] += 1
        elif sum(pl[0] == 'h' for pl in ps) > 1:
            apart['two ClanBase accounts'] += 1
        elif any(pages[pl]['country'] not in (flag, None) for pl in ps):
            apart['under another flag on a page of theirs'] += 1
        else:
            link = defaultdict(dict)
            for a, b in combinations(sorted(ps), 2):
                both = {m for x in ps[a] for y in ps[b] if x != y for m in mates[x] & mates[y]} - {(nick, flag)}
                if both:
                    link[a][b] = link[b][a] = both
            seen = set()
            for a in sorted(link):  # who hangs together
                if a in seen:
                    continue
                group, todo = set(), [a]
                while todo:
                    b = todo.pop()
                    if b not in group:
                        group.add(b)
                        todo += link[b]
                seen |= group
                shared = Counter(m for x in group for y in link[x] if x < y for m in link[x][y])
                if len(shared) == 1 and len(flags[next(iter(shared))[0]]) > 1:
                    apart['one shared teammate, with a common nick'] += 1
                elif nick in COMMON and len(shared) < 3:
                    apart['a first name or everyday word, under three shared teammates'] += 1
                else:
                    groups.append((len(shared), nick, flag, group, [m[0] for m, _ in shared.most_common(3)]))
    # The surest first. A page can be in two groups, by two nicks: what they come to together has to hold too
    whole = {}  # page -> all pages of its player so far
    for shared, nick, flag, group, some in sorted(groups, key=lambda g: (-g[0], g[1], g[2])):
        parts = {id(x): x for x in (whole.get(pl, {pl}) for pl in group)}.values()
        together = set().union(*parts)
        if sum(pl[0] == 'h' for pl in together) > 1:
            apart['two ClanBase accounts, by another nick'] += 1
        elif len(together & live) > 1:
            apart['two pages with something on the live site'] += 1
        elif any(two_people(x, y) for a, b in combinations(parts, 2) for x in a for y in b):
            apart['in one clan under two nicks, as two people'] += 1
        else:
            for pl in together:
                whole[pl] = together
            found.append((nick, flag, shared, some, sorted(group)))
    to = {}
    for group in {id(x): x for x in whole.values()}.values():
        stays = max(group, key=lambda pl: (pl in live, pl[0] == 'h', len(pages[pl]['clans']), -int(pl[4:])))
        to.update({pl: stays for pl in group if pl != stays})
    return found, to, apart


if __name__ == '__main__':
    found, to, apart = find(live=[x['p'] for x in json.loads(Path(sys.argv[1]).read_text()) if x['p'][:4] in ('hid:', 'pid:')])
    for why, n in apart.most_common():
        print(f'left apart, {why}: {n} nicks')
    print(f'{len(set(to.values()))} players on more than one page, {len(to)} pages to join')
    if '--add' in sys.argv:
        pairs = load(PAIRS) if PAIRS.exists() else {}
        pairs.update({a: b for a, b in to.items() if a not in pairs})
        PAIRS.write_text('{\n' + ',\n'.join(f'"{a}": "{b}"' for a, b in sorted(pairs.items(), key=lambda x: (x[0][0], int(x[0][4:])))) + '\n}\n', encoding='utf-8')
