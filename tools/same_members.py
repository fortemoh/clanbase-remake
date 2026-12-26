#!/usr/bin/env python3
"""Finds people a clan lists twice in the exported archive (mockups/data): on two pages, with one nick apart from the clan's
tag and signs (6s.Princey and 6s.Princey^), under the same flag. Most come from older saved pages, which name a membership,
not whose it was. In the same clan and under the same flag, the same nick is the same person (README.md).

tools/same_members.json has the pages to join, {page that goes: page that stays}: tools/merge_players.py does it at the end
of every export (merge_later). Accounts on the live site refer to these ids, so pairs are only added, never turned around.

  python3 tools/same_members.py        what is listed twice now, and which of those are left apart
  python3 tools/same_members.py --add  adds the new ones to tools/same_members.json; then run tools/merge_players.py

A page someone has back on the live site stays (it asks mohbase.com whose are). Two people with a ClanBase account of
their own (hid) are only one when they share more than this clan, or the nick is a rare one, and never when a clan had
both under different nicks at the same time, or under different nicks and flags: friends took over each other's nicks.
A nick under two flags is one person when next to nobody else had it, by request, but never two accounts; the others are
left apart, and so are the ones in APART.
"""
import json
import re
import sys
import unicodedata
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'mockups' / 'data'
PAIRS = Path(__file__).resolve().parent / 'same_members.json'
NOBODY = {'', 'unknown', 'clanleader', 'leader', 'player', 'unnamed', 'unnamedsoldier', 'soldier', 'inactive', 'member', 'noname', 'none', 'test', 'name', 'nick',
          'empty', 'free', 'clanbase', 'merc', 'matchserver', 'server', 'hltv', 'deleted', 'new', 'newmember', 'spare', 'admin', 'bot', 'trial'}
# (clan, nick): maybe two people. A national team is all one flag, and these nicks are common; exe. is the clan's own tag
APART = {(1077652, 'wolf'), (1077652, 'flash'), (1077652, 'fallen'), (1077652, 'maxx'), (1077652, 'marty'), (1419010, 'exe'),
         (950178, 'neo'), (974914, 'dude'), (1389592, 'julien'),
         (1103488, 'kriminal'), (1487652, 'nightmare'), (809700, 'noexit'), (1417238, 'zazu'),  # one of the two is back: theirs to say
         (1176963, 'tamzhero'),  # yumiii was de steen van police in their other clan
         (808074, 'sopis')}  # Machinae took one of them off its list, Forte and Xcite have that one
# Two accounts, one nick with the same signs in it: one person
ONE = {(1015388, 'bloody'), (1122295, 'cortezz')}
# The page that stays is the one the live site's clans have settings for: {page that goes: page that stays}. The first six are back,
# or were put in the clan there, next to their old entry
BACK = {
    'pid:9700228': 'pid:5465288',  # MasterM, put in mouZe
    'pid:4088018': 'hid:2973308',  # Foober in Ugly Killing Beirs
    'pid:3485685': 'hid:2850990',  # -Daddeh- in Internat!onal Sheep^Shaggers!
    'pid:3381504': 'hid:1706454',  # ReNeGaDe in Sixth Sense^
    'pid:5362714': 'hid:2288943',  # Snipes in The pers0wnages Clan
    'pid:3934276': 'hid:2888753',  # Diamondback in The pers0wnages Clan
    'pid:9700459': 'pid:3799903',  # in Machinae Supremacy's section Cup Team
    'pid:4782094': 'pid:5216730',  # Nilsson: inCredible Gaming took the other one off its list
}


def load(p):
    return json.loads(p.read_text(encoding='utf-8'))


def letters(s):
    return ''.join(c for c in unicodedata.normalize('NFKD', s or '').lower() if c.isalnum())


def decorations(C):
    """What three or more of a clan's nicks begin or end with, and its tag."""
    begin, end = Counter(), Counter()
    for n in {r[1].strip().lower() for r in C['roster'] if r[1]}:
        for i in range(1, min(len(n), 16)):
            begin[n[:i]] += not n[i - 1].isalnum()
            end[n[-i:]] += not n[-i].isalnum()
    long_first = lambda found: sorted((x for x, c in found.items() if c >= 3 and letters(x)), key=len, reverse=True)
    return long_first(begin), long_first(end), (C.get('tag') or '').strip().lower()


def core(nick, of):
    """A nick's letters and digits, without the clan's tag: 6s.Princey^ -> princey."""
    begin, end, tag = of
    n = nick.strip().lower()
    n = next((n[len(x):] for x in begin if n.startswith(x) and len(letters(n[len(x):])) >= 2), n)
    n = next((n[:-len(x)] for x in end if n.endswith(x) and len(letters(n[:-len(x)])) >= 2), n)
    if letters(tag):
        if n.startswith(tag) and not n[len(tag):len(tag) + 1].isalnum() and len(letters(n[len(tag):])) >= 2:
            n = n[len(tag):]
        if n.endswith(tag) and not n[:-len(tag)][-1:].isalnum() and len(letters(n[:-len(tag)])) >= 2:
            n = n[:-len(tag)]
    return letters(n) or n.strip()


def twice(clans):
    """(clan id, clan, nick, its rows on the member list) of nicks listed more than once."""
    for cid, C in clans.items():
        if not C.get('roster'):
            continue
        of, rows = decorations(C), defaultdict(list)
        for r in C['roster']:
            if r[0]:
                rows[core(r[1] or '', of)].append(r)
        for nick, rs in rows.items():
            if len({r[0] for r in rs}) > 1 and nick not in NOBODY:
                yield int(cid), C, nick, rs


def find(out=DATA, back=()):
    """({page that goes: page that stays}, what is left apart [(clan id, clan, nick, rows)])"""
    pages, clans = {}, {}
    for f in sorted((out / 'p').glob('*.json')):
        pages.update(load(f))
    for f in sorted((out / 'c').glob('*.json')):
        clans.update(load(f))

    def now(pl):
        return now(pages[pl]['moved']) if 'moved' in pages.get(pl, ()) else pl
    has = {pl: P for pl, P in pages.items() if 'moved' not in P}
    back = {now(pl): who for pl, who in back}
    called = defaultdict(set)  # nick -> who used it
    for pl, P in has.items():
        for n in [P['nick'], *P['nicks'], *(c['nick'] for c in P['clans'])]:
            called[letters(n)].add(pl)
    leads, seen, apart = {}, defaultdict(str), []  # page -> another page of the same person; when each was last on such a list

    def first(pl):
        return first(leads[pl]) if pl in leads else pl

    def join(a, b):
        a, b = first(a), first(b)
        if a == b:
            return
        if a in back and b in back and back[a] != back[b]:
            sys.exit(f'{a} and {b} are two people on the live site')
        # stays: a page someone has back, then an account's own page, then who was in most clans, then who was seen last
        rank = lambda pl: (pl in back or pl in BACK.values(), pl[0] == 'h', len(has[pl]['clans']), seen[pl], -int(pl[4:]))
        a, b = sorted((a, b), key=rank)
        leads[a] = b

    def two_people(a, b):
        """A clan had both under different nicks, on the same day or with different flags."""
        for cid in {c['cid'] for c in has[a]['clans']} & {c['cid'] for c in has[b]['clans']}:
            C = clans.get(str(cid)) or {}
            row = {now(r[0]): r for r in C.get('roster') or [] if r[0]}
            if a not in row or b not in row:
                continue
            (x, y), of = (row[a], row[b]), decorations(C)
            nicks = sorted((core(x[1], of), core(y[1], of)), key=len)
            day = lambda d: (d or '').replace('-', '')
            if nicks[0] not in nicks[1] and (x[2] != y[2] or day(x[6]) <= day(y[7]) and day(y[6]) <= day(x[7])):
                return True
        return False
    for cid, C, nick, rows in twice(clans):
        flags = defaultdict(dict)
        for r in rows:
            pl = now(r[0])
            flags[r[2]][pl] = r
            seen[pl] = max(seen[pl], r[7] or '')
        one = True
        for land, ps in flags.items():
            own = [pl for pl in ps if pl[0] == 'h']
            share = own and set.intersection(*({c['cid'] for c in has[pl]['clans']} for pl in own))
            rare = sum(has[pl]['country'] == land for pl in called[nick]) <= 3
            if len(ps) > 1 and ((cid, nick) in APART or any(two_people(a, b) for a in own for b in own if a < b)
                                or len(own) > 1 and not (len(share) > 1 or rare or (cid, nick) in ONE)):
                one = False
                continue
            for pl in list(ps)[1:]:
                join(pl, list(ps)[0])
        if one and len(flags) > 1:  # people changed their flag for fun: with a nick next to nobody else had, it's one person, by request
            both = [pl for ps in flags.values() for pl in ps]
            one = (len(nick) > 3 and len(called[nick] - set(both)) < 2 and (cid, nick) not in APART and sum(pl[0] == 'h' for pl in both) < 2
                   and not any(two_people(a, b) for a in both for b in both if a < b))
            if one:
                for pl in both[1:]:
                    join(pl, both[0])
        if not one:
            apart.append((cid, C, nick, rows))
    for a, b in BACK.items():
        if now(a) != now(b):
            join(now(a), now(b))
    return {pl: first(pl) for pl in leads}, apart


if __name__ == '__main__':
    with urllib.request.urlopen(urllib.request.Request('https://mohbase.com/api/clans', headers={'User-Agent': 'Mozilla/5.0'})) as answer:
        theirs = [x[:2] for x in json.load(answer)['back']]
    found, apart = find(back=theirs)
    for cid, C, nick, rows in apart:
        print(f"left apart in {C['name']} ({cid}):", ', '.join(f'{r[1]} ({r[2]}, {(r[7] or "")[:4]}, {r[0]})' for r in rows))
    print(f'{len(found)} pages to join, {len(apart)} nicks left apart')
    if '--add' in sys.argv:
        pairs = load(PAIRS) if PAIRS.exists() else {}
        pairs.update({a: b for a, b in found.items() if a not in pairs})
        PAIRS.write_text('{\n' + ',\n'.join(f'"{a}": "{b}"' for a, b in sorted(pairs.items(), key=lambda x: (x[0][0], int(x[0][4:])))) + '\n}\n', encoding='utf-8')
