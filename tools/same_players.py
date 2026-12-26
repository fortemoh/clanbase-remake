#!/usr/bin/env python3
"""Finds one player on several pages of the exported archive (mockups/data): the same nick, apart from the clan's tag, in
different clans. ClanBase's old member lists name a membership, not whose it was, so each of those is a page of its own.

Two pages are one player, by request, when they have the same nick under the same flag, and one of these holds:
  - their clans had two other members in common, by nick and flag, or one with a rare nick; with an everyday word or a first name,
    also at most two years apart, or four such members
  - the nick is a rare one, and it was used at most two years apart
  - the nick was used at most eight months apart, and either nobody had it under another flag, or it is no everyday word and was
    seen under three flags at most
A rare nick has five letters or digits at least, was used under one flag only, and is no word, first name or famous figure (an English
dictionary and tools/common_nicks.txt). And always, for all pages of a player together:
  - at most one of them is a ClanBase account (hid): that one stays. Nor does ClanBase name another account for a loose page (OWNERS)
  - no clan had two of them under different nicks at the same time, or on its current list, or under different flags
How sure that is: of the nicks with two pages, many more have them under one flag than chance gives, going by those with two flags. With
a rare nick 3 in 100 are chance within eight months, 7 within two years, 12 to 16 after that. A shared member makes no difference there.

The first rule, of 25 December 2026, asked for a rare nick and a shared member both. Its joins were checked against ClanBase's own
membership pages (scraper/check_joins.py), which name the account: of the 232 joins with two or more accounts named, 163 were one account, 4 were wrong (split since) and 65 had another account under the same nick, mostly
from years apart: a new account, as far as can be told. Where the named account has a page here, the player went there.

tools/same_players.json has the pages to join, {page that goes: page that stays}: tools/merge_players.py does it at the end of
every export (merge_later). To take one apart again, take its line out and add the nick to APART, then export. Accounts on the
live site refer to these ids, so pairs are only added, never turned around.

  python3 tools/same_players.py LIVE [OWNERS]        what would be joined; LIVE has [{"p": page}, ...] of the pages with something on the
                                            live site (taken back, renamed, invited, in a clan there): those stay, never two of them.
                                            OWNERS is the scraper's work/more/owners-all.json: {membership: [account, ...]}
  python3 tools/same_players.py LIVE [OWNERS] --add  adds them to tools/same_players.json; then run merge_players.merge_later()
  --surest  only those with teammates in common. On 26 December 2026 those were joined; the user has yet to approve the others
"""
import json
import sys
from collections import Counter, defaultdict
from datetime import date
from itertools import combinations
from pathlib import Path

from same_members import DATA, NOBODY, core, decorations, letters, load

PAIRS = Path(__file__).resolve().parent / 'same_players.json'
# (nick, flag): two people after all, or one page of it is of an account with another flag. ClanBase's own membership pages say so
APART = {('trixey', 'United Kingdom'), ('haydn', 'United Kingdom'), ('smrn', 'Belgium'), ('overton', 'Portugal'),
         ('davon', 'Portugal'), ('deoreanarchy', 'Belgium'), ('fev3r', 'Israel'), ('fuck', 'Poland'), ('gigsiu', 'Poland'), ('upatyler', 'Poland')}
HERE = Path(__file__).resolve().parent
YEARS, MONTHS = 730, 240  # days between two pages with a rare nick, and with another one


def common():
    """Everyday words, first names and famous figures: nicks two people come up with by themselves."""
    words = (HERE / 'common_nicks.txt').read_text(encoding='utf-8').split()
    for f in ('american-english', 'british-english'):  # Debian's wamerican and wbritish
        words += (Path('/usr/share/dict') / f).read_text(encoding='utf-8').split()
    return {letters(w) for w in words}


REASONS = 'teammates', 'rare nick', 'same time'  # the surest first


def find(out=DATA, live=(), owners=None, reasons=REASONS):
    """[(why, nick, flag, how many shared teammates, pages)], {page that goes: page that stays}, and a count of what stays apart."""
    clans, pages = {}, {}
    for f in sorted((out / 'c').glob('*.json')):
        clans.update({int(cid): C for cid, C in load(f).items() if C.get('roster')})
    for f in sorted((out / 'p').glob('*.json')):
        pages.update(load(f))

    def now(pl):
        return now(pages[pl]['moved']) if 'moved' in pages.get(pl, ()) else pl
    live = {now(pl) for pl in live}
    here = {pl: P for pl, P in pages.items() if 'moved' not in P}
    who, flags, mates, rows, tags = defaultdict(lambda: defaultdict(set)), defaultdict(set), defaultdict(set), defaultdict(dict), {}
    for cid, C in clans.items():
        tags[cid] = decorations(C)
        for r in C['roster']:
            nick = core(r[1] or '', tags[cid])
            if r[0] in here:
                rows[cid][r[0]] = nick, r
                if len(nick) >= 3 and nick not in NOBODY:
                    mates[cid].add((nick, r[2]))
                    if r[2]:
                        flags[nick].add(r[2])
                        who[nick, r[2]][r[0]].add(cid)
    for pl, P in here.items():  # also what they were called in a clan without a member list, and on their page only
        if P['country']:
            for c in P['clans']:
                nick = core(c.get('nick') or P['nick'], tags.get(c['cid'], ([], [], '')))
                if len(nick) >= 3 and nick not in NOBODY:
                    flags[nick].add(P['country'])
                    who[nick, P['country']][pl].add(c['cid'])
            for nick in map(letters, [P['nick'], *P['nicks']]):
                if len(nick) >= 3 and nick not in NOBODY:
                    flags[nick].add(P['country'])
                    who[nick, P['country']][pl]
    words = common()

    def rare(nick):
        return len(nick) >= 5 and nick not in words and len(flags[nick]) == 1

    def two_people(a, b):
        day = lambda d: (d or '').replace('-', '')
        for cid in {c['cid'] for c in pages[a]['clans']} & {c['cid'] for c in pages[b]['clans']}:
            if a in rows[cid] and b in rows[cid]:
                (n, x), (m, y) = rows[cid][a], rows[cid][b]
                if x[11] and y[11] or n != m and (x[2] != y[2] or day(x[6]) <= day(y[7]) and day(y[6]) <= day(x[7])):
                    return True
        return False

    def seen(pl, cids):  # when they had the nick; anywhere, if that isn't known
        days = lambda some: [date.fromisoformat((c[k] + '-01-01')[:10]).toordinal() for c in pages[pl]['clans'] if some is None or c['cid'] in some for k in ('first', 'last') if c.get(k)]
        d = days(cids) or days(None)
        return (min(d), max(d)) if d else None

    def why(nick, flag, a, x, b, y):  # why pages a and b, with this nick in clans x and y, are one player: (reason, shared teammates)
        both = {m for i in x for j in y if i != j for m in mates[i] & mates[j] if m[0] != nick}
        A, B = seen(a, x), seen(b, y)
        gap = max(A[0], B[0]) - min(A[1], B[1]) if A and B else 9999
        if (len(both) >= 2 or len(nick) >= 4 and any(rare(m[0]) for m in both)) and (nick not in words or gap <= YEARS or len(both) >= 4):
            return ('teammates', len(both)) if 'teammates' in reasons else None
        if len(nick) < 5 or {pages[a]['country'], pages[b]['country']} != {flag}:
            return None
        if 'rare nick' in reasons and rare(nick) and gap <= YEARS:
            return 'rare nick', len(both)
        if 'same time' in reasons and gap <= MONTHS and (len(flags[nick]) == 1 or nick not in words and len(flags[nick]) <= 3):
            return 'same time', len(both)
        return None
    groups, apart = [], Counter()
    for (nick, flag), ps in sorted(who.items()):
        if len(ps) < 2 or (nick, flag) in APART or len(ps) > 60:
            continue
        link = defaultdict(dict)
        for a, b in combinations(sorted(ps), 2):
            because = why(nick, flag, a, ps[a], b, ps[b])
            if because:
                link[a][b] = link[b][a] = because
        if not link:
            apart['nothing but the nick and flag'] += 1
        done = set()
        for a in sorted(link):  # who hangs together
            if a in done:
                continue
            group, todo = set(), [a]
            while todo:
                b = todo.pop()
                if b not in group:
                    group.add(b)
                    todo += link[b]
            done |= group
            because = Counter(link[x][y][0] for x in group for y in link[x] if x < y)
            groups.append((next(r for r in reversed(REASONS) if because[r]), nick, flag, max(link[x][y][1] for x in group for y in link[x]), group))
    # The surest first. A page can be in two groups, by two nicks: what they come to together has to hold too
    whole, found = {}, []  # page -> all pages of its player so far
    account = lambda pl: int(pl[4:]) if pl[0] == 'h' else (owners or {}).get(pl[4:], [None])[0]
    for reason, nick, flag, shared, group in sorted(groups, key=lambda g: (REASONS.index(g[0]), -g[3], g[1], g[2])):
        parts = list({id(x): x for x in (whole.get(pl, {pl}) for pl in group)}.values())
        if len(parts) < 2:
            continue
        together = set().union(*parts)
        if len({account(pl) for pl in together} - {None}) > 1:
            apart['two ClanBase accounts'] += 1
        elif len(together & live) > 1:
            apart['two pages with something on the live site'] += 1
        elif any(two_people(x, y) for a, b in combinations(parts, 2) for x in a for y in b):
            apart['in one clan as two people'] += 1
        else:
            for pl in together:
                whole[pl] = together
            found.append((reason, nick, flag, shared, sorted(group)))
    to = {}
    for group in {id(x): x for x in whole.values()}.values():
        stays = max(group, key=lambda pl: (pl in live, pl[0] == 'h', len(pages[pl]['clans']), -int(pl[4:])))
        to.update({pl: stays for pl in group if pl != stays})
    return found, to, apart


if __name__ == '__main__':
    args = [json.loads(Path(x).read_text()) for x in sys.argv[1:] if x[:2] != '--']
    found, to, apart = find(live=[x['p'] for x in args[0] if x['p'][:4] in ('hid:', 'pid:')], owners=args[1] if len(args) > 1 else None,
                            reasons=REASONS[:1] if '--surest' in sys.argv else REASONS)
    for why, n in apart.most_common():
        print(f'left apart, {why}: {n} nicks')
    print(f'{len(set(to.values()))} players on more than one page, {len(to)} pages to join;', ', '.join(f'{n} by {r}' for r, n in Counter(x[0] for x in found).most_common()))
    if '--add' in sys.argv:
        pairs = load(PAIRS) if PAIRS.exists() else {}
        pairs.update({a: b for a, b in to.items() if a not in pairs})
        PAIRS.write_text('{\n' + ',\n'.join(f'"{a}": "{b}"' for a, b in sorted(pairs.items(), key=lambda x: (x[0][0], int(x[0][4:])))) + '\n}\n', encoding='utf-8')
