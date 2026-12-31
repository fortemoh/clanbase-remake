#!/usr/bin/env python3
"""Export the scraped ClanBase MOHAA dataset into small JSON files for the archive pages.

Reads  data/clanbase-mohaa/clanbase-mohaa.sqlite  (built by scraper/build.py)
Writes mockups/data/  (served next to the pages; the pages fetch only what they show)

    index.json            totals, matches per year, every ladder and cup
    l/<lid>.json          one ladder or cup: info, rules, ranking snapshots, latest matches
    lm/<lid>-<year>.json  a ladder's matches for one year
    c/<cid % 500>.json    clans, sharded: profile, standings, roster, matches
    m/<wid % 1000>.json   matches, sharded
    p/<n % 200>.json      players, sharded by person or membership id
    search-clans.json     [cid, name, tag, country, matches, other names?] for the search page
    search-players.json   [player id, nick, country, clans]
    cups.json             {cid: [GIF, tooltip]}: the award GIF shown next to a clan's name, on every page

Left out on purpose: game-server addresses (match pages, and IPs clans typed into the maps,
homepage or IRC fields), and anything the scraper already skipped (real names, e-mail,
IM numbers, clan notes).
"""
import html as html_lib
import json
import os
import re
import shutil
import sqlite3
import sys
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

from add_players import add as add_players
from solo_accounts import hide as hide_solo
from scrimbase import add as add_scrimbase, forte_first
from scrimbase_cups import add as add_scrimbase_cups
from scrimbase_comments import add as add_scrimbase_comments
from later_cups import add as add_later_cups
from cup_facts import add as add_cup_facts
from clan_requests import apply as apply_clan_requests
from earlier_members import add as add_earlier_members
from merge_ladders import merge as merge_ladders
from merge_players import merge as merge_players, merge_later, now

ROOT = Path(__file__).resolve().parent.parent
DB = Path(os.environ.get('CB_DB') or ROOT / 'data' / 'clanbase-mohaa' / 'clanbase-mohaa.sqlite')  # CB_DB: a trial build
DATASET = ROOT / 'data' / 'clanbase-mohaa'  # forum, cup reports and logs, also when CB_DB names a trial build
OUT = ROOT / 'mockups' / 'data'

CLAN_SHARDS, MATCH_SHARDS, PLAYER_SHARDS, TEXT_SHARDS = 500, 1000, 200, 250
# forte comes from ScrimBase (scraper/import_forte.py), which ran MOHAA ladders after ClanBase;
# it gets an id far above ClanBase's own clan ids (the highest is about 2.7 million)
FORTE = ROOT / 'data' / 'extra' / 'forte.json'
# ... whose ladders are shown as the ClanBase ladders of the same kind: (ladder id, award title)
SCRIM_LADDERS = {'Objective': (560, 'Objective (Europe) ladder'), 'Objective Realism': (595, 'Objective Realism (Europe) ladder'),
                 'Objective 2s & 3s': (588, 'Objective 2on2 (Europe) ladder'),
                 'Objective Realism 2s & 3s': (898, 'Objective Realism 2on2 (Europe) ladder')}
FORTE_CID = 9000001
RECENT = 50
JUNK_NAMES = {'Non-Existent Domain', 'www.clanbase.com', 'clanbase.ggl.com'}
# Clans shown under an earlier name the team asked for, instead of the last one saved
# Players shown under one nick everywhere, whatever nick they used in a clan
PLAYER_NICKS = {'hid:2647486': 'pstN',  # also PositioN, kwakboii, FlaasH
                'hid:2400337': 'Sco)2pioN',
                'hid:2181583': 'Synergy'}  # kO's svrN; the clan log shows that membership also named Synergy
# ... whose other nicks are not searchable either (some read like a real name)
HIDE_OLD_NICKS = {'hid:2400337'}
# Players whose page goes by another of their nicks, by request; clans still list them as they were there
PAGE_NICKS = {'hid:2612606': 'Inco^',  # was (-o-) Ectoplasma #094, only used in (-o-) Pokemon
              'hid:2729922': 'MoffenMoller',  # was piet friet; also mrcl
              'pid:3403420': 'T|2aiNee',  # as on his other pages; t|2aiNee in Team KnockOut | Area51
              'pid:3975080': 'V@rj0'}  # .machinae.V@rj0 in Machinae Supremacy (2005), V@rj0 in Vaasa's Shiftys Ambushers (2003)
NAME_OVERRIDES = {428502: 'Team KnockOut | Area51', 808074: 'Machinae Supremacy', 503584: 'Sixth Sense^',
                  301285: 'GODLIKE!',  # saved as '_______] .: GODLIKE! :. [_______'
                  336562: "Vaasa's Shiftys Ambushers",
                  279079: 'Style',  # as its pages had it (an older list gave its tag, S), by request  # by request: as it was in 2003, with its Finnish players, before it became aeNergy
                  # As they were called here before the pages of North America's clans gave them another of their names
                  281699: '78th', 804311: 'fcger:', 976601: '#In$ømn¡a™', 1111016: 'DEUTSCH', 1338778: 'vR!', 1421821: 'amatörgaming'}


def tidy_names(names, name, tag):
    """A clan's former names as shown: text read in the wrong encoding put right ('â„¢' -> '™'), and without bits of
    decoration ('?', '(>)', a lone letter), the clan's own name or tag written another way, and cut-off copies of a
    name that is there in full."""
    def fix(n):
        cut = n.endswith('...') and re.search('[ÂÃâ]', n)  # cut off in the middle of a letter: that letter goes
        try:
            return n[:-3].encode('cp1252').decode('utf-8', 'ignore') + '...' if cut else n.encode('cp1252').decode('utf-8')
        except UnicodeError:
            return n
    key = lambda n: re.sub(r'[\W_]+', '', n or '').lower()
    out, seen = [], {key(name), key(tag)}
    for n in (fix(n).strip() for n in names):
        if len(key(n)) >= 2 and key(n) not in seen:
            out.append(n)
            seen.add(key(n))
    return [n for n in out if not (n.endswith('...') and any(m != n and key(m).startswith(key(n)) for m in out + [name]))]
# Accounts merged into one clan by request (the same clan under several ClanBase accounts): their
# matches, standings, awards and names show on the target's page, links go there, and the old ids
# open it. Ratings stay as recorded per account and match; a match between merged accounts is dropped.
MERGES = {492803: 503584, 655114: 503584, 984805: 503584,  # Sixth Sense^
          269745: 404889,  # #|R->| Reloaded: the 2003 clan into the later one
          # MyGspot Gaming: the clan ClanBase killed on 9 Oct 2006 (400341), and the later accounts, into the one
          # that carried on that day (inCredible Gaming, 1561766, once also MyGspot, stays apart from MyGspot)
          400341: 1236971, 1706742: 1236971, 1953342: 1236971, 2167329: 1236971,
          642965: 754091, 353604: 754091,  # The pers0wnages Clan : EU and the Portuguese account into The pers0wnages Clan
          1023118: 1207493, 245828: 1207493,  # Insomnia's two older accounts into the one with a member list
          1556699: 1561766,  # inCredible (2009) into inCredible Gaming
          868117: 1561766, 1138807: 1561766,  # eU Gaming (2005-2006) and European Unit (2006-2008) into inCredible Gaming, all led by pstN, by request
          873877: 428502,  # Who Dares Wins, which started the day kO hibernated (Mar 2005), into Team KnockOut | Area51
          806868: 537427,  # SCRiNiUM (Dec 2004 to Apr 2005) into luRkisar!
          1196820: 1530886, 1399548: 1530886,  # Sexy Generation Gaming's 2007 and 2008 accounts into the one with the cups
          1266075: 151004,  # Stormtroopers Of Death's 2006-2007 account (later essence gaming) into the first one
          # Accounts of one clan with the same name and members in common, by request: into the one with most matches
          80055: 898393,  # Agony+Realm
          192471: 1248035,  # No Name Clan
          1777562: 349361,  # mindcontrollers (2009)
          1737826: 495920,  # #LethaL.MoH (2009-2010)
          671458: 495920,  # #LethaL.MoH's 9 Feb 2004 to 12 Dec 2005 account, into the one with the cups, by request
          387506: 1598958, 2699397: 1598958,  # apathy effect (2003-2008, and its 2on2 account of 2013) into æ flatliners, once Apathy Effect too, by request
          1470989: 1380922,  # nevermind
          1224517: 727871,  # .naughtyGirls Clan
          1537719: 1513629,  # mindcontrollers™
          2138637: 1053189,  # prjkt uk (2012)
          1312072: 1591042,  # • Watch The Kill •
          2089789: 1594983, 1383485: 1594983,  # the fanatic's clan
          2095974: 2139745,  # TripniX
          1400299: 226918,  # Comandos (2007)
          1704761: 1299221,  # last )2enaissance's 2009 account ("2", last )2enaissance - phoenix) into the one with the cup, by request
          1487544: 322463,  # Team Sweden's 2008-2013 account, for every game on ClanBase, into the Medal of Honor one (tools/clan_requests.py)
          # A country's national teams, by request: one page each, with the members in tools/national_teams.json
          1161075: 62424, 796963: 62424, 1080644: 62424, 899843: 62424, 1080806: 62424,  # Team Germany
          1093102: 62424, 547149: 62424, 909489: 62424, 754835: 62424, 553231: 62424,
          236729: 163162, 751822: 163162, 380445: 163162, 1234633: 163162,  # Team Spain
          558220: 1356621, 547141: 1356621, 1209442: 1356621, 1017659: 1356621, 612181: 1356621,  # Team Israel
          1157078: 679494, 1291745: 679494, 1248261: 679494,  # Team United Kingdom
          952100: 669280, 952099: 669280, 952104: 669280, 430467: 669280,  # Team France
          759010: 558937, 606773: 558937,  # Team Denmark
          730338: 553089, 378158: 553089,  # Team Belgium
          910926: 575814, 910927: 575814,  # Team Norway
          755420: 237558, 761659: 237558,  # Team Italy
          751886: 760647, 163175: 760647,  # Team Austria
          1224052: 378159, 378167: 378159,  # Team Portugal
          756133: 608783, 759589: 608783, 319866: 608783,  # Team Switzerland
          231157: 322463,  # Team Sweden
          910518: 1485285,  # Team Estonia
          759602: 1084513,  # Team Romania
          276686: 163918,  # Team Slovenia
          322337: 75739,  # Team Finland
          323593: 236967,  # Team Greece
          304224: 164475,  # FOH (Apr 2003 on, once Forces Of Honor) into FORCES OF HONOR (until Jan 2003), by request
          1147540: 1437091,  # Blackened (2006) into Blackened (2007-2009), both led by Princey^, by request
          1520462: 1131930, 1690083: 1131930,  # #UnforGiven (2008-2009) and #UnforGiven Multigaming (2009-2012) into the one of 2006-2007, by request
          884050: 1546782,  # Old Skool (2005-2006), killed by ClanBase on 9 Oct 2006 with MyGspot's, into Old Skool (2008-2010), by request
          1237635: 1546782,  # Old Skool (2006-2008, last called "dead"), started the day the first one was killed, into the same, by request
          # Clans that carried on under a second account when the first one stopped, by request: into the one with most matches
          362273: 1010894,  # fight club:united kingdom (2003-2005) into fcuk: (2005-2006), which is run on the live site
          1219260: 434107,  # 3xF (2006-2011) into 3xFclan (2004-2006)
          1180622: 1621546,  # The Fighting Spirit (2007-2008) into The Fighting Spirit ™ (2008-2009)
          562434: 1156929,  # Werewolves Oƒ Apocalypse (2004-2006) into the one of 2006-2009
          1487362: 1186022,  # Team ReturnzEr0 eSports (2008) into Team ReturnzEr0 (2006-2008)
          1525162: 1281717,  # Esq > Gaming (2008) into the one of 2007-2008
          266025: 348931,  # Veni Vidi Vici (2003-2004) into the one of 2004-2006
          823796: 985227,  # Leaders Of The Death Row (2005) into the one of 2005-2006
          1462232: 1225364,  # UfC (late 2007) into the one of 2007
          284459: 326400,  # iO (May 2003) into the one of 2003-2004
          873959: 727871,  # .naughtyGirls > 2004 / 2006 (2005-2006) into .naughtyGirls > Clan, by request
          1186708: 727871,  # nG (2006), once .naughtyGirls > Sponsored by euro-gamer.net, into the same
          1693242: 727871,  # Revolution (2008-2009), once The naughtyGirls Clan, into the same
          1585345: 238681,  # The stRuKts MaChiNe (2008-2009) into The stRuKts, by request
          761228: 238681,  # stRuKts (2004-2005), The stRuKts : Development area, into the same
          2145936: 238681,  # stRuKts (2012), The stRuKts 2012 OwN3R$, into the same
          1512488: 394772,  # Xcite (2008-2010) into Soul Reapers (2004-2006), once Xcite and called that again on the site, by request
          1438836: 394772,  # Xcite (2007), into the same
          1184340: 394772,  # BANGED!!! (2006), once X Xciteuk, into the same
          1521315: 631365, 811962: 631365,  # moveQuickly.nl - Reloaded (2008-2009) and mQ! (2006) into -move Quickly!-, by request
          932114: 786938}  # |Klompen En Tulpen Schieters| (2008-2020) into Klompen En Tulpen Schieters (786938, gold cup), by request


WA = re.compile(r'\s*\(wa\)', re.I)  # ClanBase's "(wa)" after a nick is left off


def nickname(player_id, nick=None):
    """The nick a player is shown under: a fixed one (PLAYER_NICKS) or the given one, without "(wa)"."""
    n = PLAYER_NICKS.get(player_id, nick)
    if isinstance(n, str) and IP.search(n):  # a clan's game server, listed among its members
        n = IP.sub('', n).strip() or 'Game server'
    if isinstance(n, str):  # an e-mail address as a nick: the part before the @
        n = re.sub(r'^([\w.+-]+)@(?:hotmail|gmail|yahoo|msn|live|gmx|web|aol|mail|freemail|interia|onet|wp|o2|sapo|libero|wanadoo|telenet|skynet|planet|home|chello)\.[a-z.]{2,6}$', r'\1', n, flags=re.I)
    return WA.sub('', n).strip() or n if isinstance(n, str) else n


def canon(cid):
    return MERGES.get(cid, cid)


# A merged clan's rating in a ladder is the highest of its accounts' last saved ratings there, with
# the accounts' records combined. Where none of them was ever saved with a rating, it is replayed as if
# all its matches had been played as one clan: from ClanBase's starting rating, match by match in date
# order, with Elo on ClanBase's scale (K=100: about +-50 between equal clans). Each opponent counts at
# their saved rating nearest the match (within 90 days), or at the lowest rating of that ladder's nearest
# saved ranking (clans outside the top 40 were rated at or below it).
ELO_START, ELO_K, ELO_NEAR_DAYS = 1000, 100, 90


def replay_merged(target, accounts, by_clan, rankings, ladders):
    """{lid: {'rating', 'w', 'l', 'd', 'last'}} and {wid: points} for a merged clan."""
    import bisect
    def ts(d):
        return datetime.fromisoformat(d[:10] if len(d) > 7 else f'{d}-15').timestamp()  # a cup's schedule names only the week
    rated, floor = defaultdict(list), defaultdict(list)
    for lid, snaps in rankings.items():
        for t, rows in snaps.items():
            vals = [x['rating'] for x in rows if x['rating'] is not None]
            for x in rows:
                if x['rating'] is not None:
                    rated[(lid, x['cid'])].append((ts(t), x['rating']))
            if vals:
                floor[lid].append((ts(t), min(vals)))
    for a in list(rated.values()) + list(floor.values()):
        a.sort()

    def nearest(a, t, days=None):
        i = bisect.bisect_left(a, (t,))
        best = min((a[j] for j in (i - 1, i) if 0 <= j < len(a)), key=lambda v: abs(v[0] - t), default=None)
        return best[1] if best and (days is None or abs(best[0] - t) <= days * 86400) else None

    out, pts = {}, {}
    seen = set()
    games = sorted((m for a in accounts for m in by_clan.get(a, [])
                    if m['date'] and m['lid'] in ladders and ladders[m['lid']][0]['kind'] == 'ladder'),
                   key=lambda m: (m['date'], m['wid']))
    for m in games:
        if m['wid'] in seen or canon(m['clan1_cid']) == canon(m['clan2_cid']):
            continue
        seen.add(m['wid'])
        mine = canon(m['clan1_cid']) == target
        side, opp = (m['clan1_cid'], m['clan2_cid']) if mine else (m['clan2_cid'], m['clan1_cid'])
        r = result_for(m, side)
        if not r:
            continue
        lid, t = m['lid'], ts(m['date'])
        st = out.setdefault(lid, {'rating': float(ELO_START), 'w': 0, 'l': 0, 'd': 0, 'last': None})
        opp_r = nearest(rated.get((lid, opp), []), t, ELO_NEAR_DAYS) or nearest(floor.get(lid, []), t) or ELO_START
        expected = 1 / (1 + 10 ** ((opp_r - st['rating']) / 400))
        change = ELO_K * ({'w': 1, 'd': 0.5, 'l': 0}[r] - expected)
        st['rating'] += change
        st[r] += 1
        st['last'] = m['date'][:10]
        pts[m['wid']] = round(change)
    for st in out.values():
        st['rating'] = round(st['rating'])
    return out, pts


# Clans put into hibernation by request: left out of the ladders' All clans rankings
HIBERNATED = {566980}  # Belgian Skilled Veterans
# ... and clans hibernating in one ladder only: ladder -> clans
HIBERNATED_IN = {560: {303097, 339939, 604039},  # Objective Default
                 595: {1404591, 1514078, 787333, 1019608, 7936, 1002715, 959737, 1171732}}  # Objective Realism
# Clans shown as they were on an earlier saved page (scraper/clan_state.py): name, details, members
PLAYERS = ROOT / 'data' / 'extra' / 'players.json'  # nick and country of the players on the site before the Spearhead crawl
CLAN_NAMES = ROOT / 'data' / 'extra' / 'clan-names.json'
PINS = ROOT / 'data' / 'extra' / 'pins-2026-12-25.json'  # what every clan (name, tag, flag) and player (nick, flag) was called on the site before
# the rankings and clan pages of other dates came in (scraper/plan_more.py)
CLAN_FLAGS = ROOT / 'data' / 'extra' / 'clan-countries.json'  # clans whose saved page has an older flag than their last ranking
ROSTERS = ROOT / 'data' / 'extra' / 'rosters.json'  # member lists set before the Spearhead crawl: kept as they were
CLAN_STATES = ROOT / 'data' / 'extra' / 'clan-states.json'
SECTIONS = ROOT / 'data' / 'extra' / 'sections.json'  # who was in which section, for the lists put together again without them
# ... and members of a combined state (clan_state.py --all) that are the same person as another entry
SAME_PERSON = {428502: {'karma (wa)', "Syn'gy"}}  # Synergy's earlier memberships in kO; shown once, as Synergy
# ... and members left off a clan's list by request
# ... and clan leaders set by request: the only member shown in bold
# (by player id, or by nick for a member without a player page)
LEADERS = {1236971: 'hid:2103378',  # MyGspot Gaming: bassie
           428502: 'Ma$ta J',  # Team KnockOut | Area51
           385834: 'pid:3604629'}  # Internat!onal Sheep^Shaggers!: $toney^, by request
# ... and members brought back from an account's older saved pages (scraper/extra_members.py), shown in one list
ADDED_PLAYERS = ROOT / 'tools' / 'added_players.json'
EXTRA_MEMBERS = ROOT / 'data' / 'extra' / 'extra-members.json'
EXTRA_ONE_LIST = {1236971}  # MyGspot Gaming: shown as one list; elsewhere they join the clan's playing squad
EXTRA_MEMBER_PLAYERS = {'RelaX': 'hid:1956380',  # same Dutch player, also in phased.nl (the clan's earlier name)
                        'Supervision': 'hid:1759743'}  # same Dutch player, also in Gspot ß&ß
def machinae_nick(player_id, nick):
    """Machinae Supremacy's members by the nick in their <...>: ".machinae.hK <Zahn>" -> ".machinae.Zahn"."""
    if player_id == 'hid:2647486':
        return '.machinae.pstN'
    m = re.match(r'^(\.machinae\.)[^<]*<\s*([^>]+?)\s*>\s*$', nick or '')
    return m.group(1) + m.group(2) if m else (nick or '').rstrip('> ').strip() or nick


# ... and members' nicks shown another way in one clan, by request
CLAN_NICKS = {808074: machinae_nick,
              2143422: lambda player_id, nick: 'Gr1m-' if player_id == 'hid:2206564' else nick}  # EXITUS: Gr1m- was listed as DRG


def day_of(ts):
    return f'{ts[:4]}-{ts[4:6]}-{ts[6:8]}'


def shown_nick(player_id, nick):
    """A player's own nick: as nickname(), and a Machinae-style nick as in that clan's list."""
    n = PAGE_NICKS.get(player_id) or nickname(player_id, nick)
    return machinae_nick(None, n) if isinstance(n, str) and n.startswith('.machinae.') else n
# ... and players taken out of a clan by request: off its member list and out of their own clan history
LEFT_OUT_MEMBERS = {(1682407, 'hid:2647486')}  # pstN in Team Gold . Sports
# ... and players' countries set by request, wherever they are listed (some clans' own pages gave joke flags)
PLAYER_COUNTRIES = {pl: 'Belgium' for pl in ('hid:2206564', 'pid:5460912', 'pid:5708977', 'pid:4321402')}  # Gr1m-
PLAYER_COUNTRIES['hid:3014732'] = 'Spain'  # SnideR, listed as Dutch in his 2008 clans
PLAYER_COUNTRIES['pid:2375950'] = 'United Kingdom'  # T|2aiNee, listed as Albanian in 4seasons (2005)
PLAYER_COUNTRIES['hid:2298041'] = 'France'  # S3B <3, listed under Tibet in Paragon (2008)
PLAYER_COUNTRIES.update({pl: 'Netherlands' for pl in ('hid:1011719', 'pid:2373202', 'pid:2710853', 'pid:9000159')})  # TiTaN, also listed as South African
PLAYER_COUNTRIES.update({'hid:2033314': 'Finland', 'pid:5114074': 'Finland',  # spurgu, once listed as Dutch
                         'hid:2937806': 'United Kingdom', 'pid:5807117': 'United Kingdom',  # Sir HaGi.uK^, once listed as Faroese
                         **{pl: 'Germany' for pl in ('hid:2104143', 'pid:3914935', 'pid:4963306', 'pid:2926297', 'pid:2998751')}})  # Sleepy (Russian on their own ClanBase page)
# ... and clans' tags set by request
CLAN_TAGS = {279079: '|S|'}  # Style: as in its notes ("|S|Style clan server"), by request
# ... and clans' countries set by request
CLAN_COUNTRIES = {428502: 'United Kingdom',  # Team KnockOut | Area51 (ClanBase: Europe)
                  336562: 'Finland',  # Vaasa's Shiftys Ambushers (later Dutch, as aeNergy)
                  1750854: 'United Kingdom'}  # teQ, tommeh's (ClanBase: no country saved)
# ... and ladder ratings set by request: (clan, ladder) -> rating
# ... and matches taken off the site by request (the overview's totals still count them)
REMOVED_MATCHES = {10158953}  # kO's 11-17 loss to mouZe in Objective Default, 29 June 2010
# ... and matches left off one clan's own page from a day on, by request: they stay on the other clan's page and the ladder's
OWN_MATCHES_BEFORE = {336562: '2007-01-01'}  # Vaasa's Shiftys Ambushers: not those of aeNergy (2007-2008), which it became; its log neither
# ... with the record without them: (clan, ladder) -> W, L, D. The 99 points kO lost there go back onto its own account's last
# rating (1.248 -> 1.347); merged with Who Dares Wins, the clan had the higher account's, 1.782 (see RATING_FIXES).
RECORD_FIXES = {(428502, 560): (157, 21, 14)}
# Allied Assault ranking pages the Spearhead crawl happened to save as well: not used, so its rankings stay as they were
SKIPPED_SNAPSHOTS = {(lid, t) for t, lids in {'2012-11-18T12:57:02Z': (560,), '2012-11-18T12:51:43Z': (588,), '2012-11-18T12:54:40Z': (898,),
                                              '2012-11-18T12:53:07Z': (2248,), '2012-11-18T12:49:06Z': (2249,)}.items() for lid in lids}
RATING_FIXES = {(161074, 560): 1718,  # 27th Rifle Regiment: its best saved rating (December 2005, rank 3), not its last (1.053)
                (808074, 560): 1585,  # Machinae Supremacy: the points lost in its last four Objective Default losses given back
                (428502, 560): 1800,  # Team KnockOut | Area51: raised by request to rank 2, just above MyGspot Gaming (1.799)
                (164475, 560): 1117,  # FORCES OF HONOR: as its page had it (Oct 2002) before FOH was merged into it, not its last (1.026)
                (434107, 1426): 1261,  # 3xFclan: as 3xF's page had it (Apr 2007) before it was merged in
                (1276714, 560): 1611,  # Team seQuence: number 1 on ScrimBase, which hid its rating; just below number 2 there (Forte, 1.612), by request
                (1561766, 559): 1070,  # inCredible Gaming: as European Unit's page had it before it was merged in
                # Merged clans that were 1st when last saved, where ClanBase hid the rating: one point more than number 2 had,
                # not an older saved rating of theirs, by request
                (238681, 1100): 1671,  # The stRuKts, April 2008
                (1207493, 598): 1552,  # Insomnia, July 2003
                (1248035, 626): 1898,  # No Name Clan, October 2007
                (503584, 691): 1213, (503584, 1592): 1186}  # Sixth Sense^, February 2005
# ... and clans ranked by the best rating any of their accounts ever had in a ladder, not the last one, by request
BEST_RATINGS = {754091}  # The pers0wnages Clan
HIDE_MEMBERS = {428502: {'zhawkingz', 'Nush', 'admin', 'ko.Syminnow', 'ko.Tong Po', 'Nevermind'}}
# ... and clans that list only the members of the page they are shown as, by request: nobody from their other years under Earlier members
PAGE_MEMBERS_ONLY = {336562}  # Vaasa's Shiftys Ambushers: its 2003 Finnish players, not aeNergy's (2007-2008)
# ... and clan tags taken off members' nicks by request (member list and player clan history)
TAG_STRIP = {428502: re.compile(r'^ko\.\s*|\s*\.ko$', re.I)}


def strip_tag(cid, nick):
    rx = TAG_STRIP.get(canon(cid))
    return rx.sub('', nick) if rx and nick else nick


def dump(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


IP = re.compile(r'\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b')


def maps_text(m):
    """Clans sometimes typed the game server's address into the maps field: drop it."""
    return re.sub(r'\s*/\s*$', '', IP.sub('', m or '')).strip(' ,/')


def no_ip(v):
    return None if v and (IP.search(v) or re.search(r'netcabo\.pt/~?0\d{9}', v)) else v  # nor a site under its owner's phone number


def irc_of(v):
    """A clan's IRC channel, without anything else typed there: a messenger address, an ICQ number, a server's address."""
    v = re.sub(r'\s*\b(?:msn|icq|xfire|skype|e-?mail)\b.*', '', no_ip(v) or '', flags=re.I | re.S).strip()
    return None if not v or re.fullmatch(r'#?\d{6,}', v) else v


def squad_of(v):
    """A squad's name without a game server's address: 'MoH:SH [Public server 1.2.3.4:12203]' -> 'MoH:SH'.
    Two clans called their members' squad "Suspended members (The following players are ...)": left out, as nobody is shown as suspended."""
    if v and re.match(r'\W*suspended members \(', v, re.I):
        return None
    v = re.sub(r'\s*-?\s*\b[\w.+-]+@[\w-]+\.(?:com|net|org|info|de|nl|be|fr|uk|eu)\b', '', v) or None if v else v  # nor a team's e-mail address
    return re.sub(r'\s*[\[(]?\s*(?:public )?(?:server |ip:? ?)?\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\s*[\])]?', '', v, flags=re.I).strip() or None if v and IP.search(v) else v


def player_shard(player_id):
    return int(player_id.split(':')[1]) % PLAYER_SHARDS


def wayback(sources, sid):
    s = sources.get(sid)
    return s['url'] if s else None


# The games share one dataset (many clans played more than one of them); every ladder and cup has its game.
# Only Allied Assault and Spearhead are kept; Breakthrough is left out.
GAME_KEYS = {'MoH: Allied Assault': 'aa', 'MoH: Spearhead': 'sh', 'MoH: Breakthrough': 'bt'}
GAME_TAGS = {'aa': 'MoHAA', 'sh': 'MoH:SH'}
GAME_NAMES = {k: name for name, k in GAME_KEYS.items()}


def game_of(extra):
    return GAME_KEYS.get(extra.get('game'), 'aa')


def ladder_name(row, extra):
    """Some captures gave the browser's error title instead of the ladder's name."""
    name, short = row['name'] or '', extra.get('short_name')
    if row['lid'] in LADDER_NAMES:
        return LADDER_NAMES[row['lid']]
    if game_of(extra) != 'aa':  # 'MoHAA: SH Objective' and 'SH Objective' -> 'MoH:SH Objective'
        name = re.sub(r'^(?:MoH(?:AA)?: ?)?SH ', 'MoH:SH ', name, flags=re.I)
    year = (row['first_capture'] or '')[:4]
    if name in JUNK_NAMES:
        intro = ((extra.get('rules') or {}).get('chapters') or {}).get('Introduction') or ['']
        m = re.search(r'apply to (MoH:?AA [^,]+?) but', intro[0])
        return m.group(1).replace('MoH:AA', 'MoHAA') if m else f'{GAME_TAGS.get(game_of(extra))} ladder #{row["lid"]}'
    if name.startswith('None - '):
        return f'{short or name[7:]} ({year})' if year else (short or name[7:])
    return name


MAP_ALIASES = [
    (r'^(the )?(bridge|brigde|brige|brdge|bridg|bridhe|birdge|breidge|brdige)$', 'The Bridge'),
    (r'^(the )?hunt$', 'The Hunt'),
    (r'^v2( rocket( facil(ity)?)?| base| facility)?$', 'V2 Rocket Facility'),
    (r'^(st\.? ?renan)$', 'St. Renan'),
    (r'^omaha( beach)?$', 'Omaha Beach'),
    (r'^crossroads?$', 'Crossroads'),
    (r'^v2 ?shelter$', 'V2 Shelter'),
    (r'^(vsuk-)?abbey$', 'VSUK Abbey'),
    (r'^remagen$', 'Remagen'),
    (r'^stalingrad$', 'Stalingrad'),
]


# Cups by edition and year. ClanBase created its cups in batches (EuroCup and OpenCup each spring and fall), so a cup
# without saved matches has the year of the batch its id belongs to; matches, where saved, give the year directly.
CUP_EDITIONS = {
    1695: 'EuroCup X 2004', 1696: 'EuroCup X 2004',
    1944: 'EuroCup XI 2005', 1995: 'EuroCup XI 2005',
    2369: 'EuroCup XII 2005',
    2569: 'EuroCup XIII 2006', 2583: 'EuroCup XIII 2006',
    2838: 'EuroCup XIV 2006', 2839: 'EuroCup XIV 2006',
    2988: 'EuroCup XV 2007', 2989: 'EuroCup XV 2007',
    5213: 'EuroCup XVI 2007', 5214: 'EuroCup XVI 2007',
    6603: 'EuroCup XVII 2008',
    7693: 'EuroCup XVIII 2008',
    8708: 'EuroCup XIX 2009',
    9676: 'EuroCup XX 2009',
    10437: 'EuroCup XXI 2010',
    12891: 'EuroCup XXVI 2012',
    669: 'OpenCup Fall 2002',
    1286: 'OpenCup Spring 2004',
    1663: 'OpenCup Fall 2004', 1664: 'OpenCup Fall 2004', 1665: 'OpenCup Fall 2004', 1666: 'OpenCup Fall 2004',
    1909: 'OpenCup Spring 2005', 1930: 'OpenCup Spring 2005', 1931: 'OpenCup Spring 2005',
    2297: 'OpenCup Fall 2005', 2298: 'OpenCup Fall 2005', 2299: 'OpenCup Fall 2005', 2300: 'OpenCup Fall 2005',
    2507: 'OpenCup Spring 2006', 2508: 'OpenCup Spring 2006', 2509: 'OpenCup Spring 2006', 2510: 'OpenCup Spring 2006',
    2700: 'OpenCup Fall 2006', 2701: 'OpenCup Fall 2006', 2702: 'OpenCup Fall 2006', 2703: 'OpenCup Fall 2006',
    2918: 'OpenCup Spring 2007', 2919: 'OpenCup Spring 2007', 2920: 'OpenCup Spring 2007', 2921: 'OpenCup Spring 2007',
    5185: 'OpenCup Fall 2007', 5186: 'OpenCup Fall 2007', 5187: 'OpenCup Fall 2007', 5188: 'OpenCup Fall 2007',
    6562: 'OpenCup Spring 2008', 6563: 'OpenCup Spring 2008', 6564: 'OpenCup Spring 2008', 6565: 'OpenCup Spring 2008',
    7694: 'OpenCup Fall 2008', 7695: 'OpenCup Fall 2008', 7696: 'OpenCup Fall 2008',
    8709: 'OpenCup Spring 2009', 8710: 'OpenCup Spring 2009',
    9677: 'OpenCup Fall 2009', 9678: 'OpenCup Fall 2009', 9679: 'OpenCup Fall 2009', 9680: 'OpenCup Fall 2009',
    10438: 'OpenCup Spring 2010', 10439: 'OpenCup Spring 2010', 10440: 'OpenCup Spring 2010',
    11236: 'OpenCup Fall 2010', 11237: 'OpenCup Fall 2010',
    11843: 'OpenCup Spring 2011', 11844: 'OpenCup Spring 2011',
    12277: 'OpenCup Fall 2011', 12278: 'OpenCup Fall 2011', 12279: 'OpenCup Fall 2011',
    12634: 'OpenCup Spring 2012', 12635: 'OpenCup Spring 2012', 12636: 'OpenCup Spring 2012',
    12892: 'OpenCup Fall 2012', 12893: 'OpenCup Fall 2012', 12894: 'OpenCup Fall 2012',
    1728: 'NationsCup VII 2004', 1729: 'NationsCup VII 2004',
    2056: 'NationsCup VIII 2005', 2057: 'NationsCup VIII 2005',
    2258: 'NationsCup IX 2005', 2259: 'NationsCup IX 2005',
    2814: 'NationsCup X 2006', 2815: 'NationsCup X 2006',
    5939: 'NationsCup XI 2007', 5940: 'NationsCup XI 2007',
    8333: 'NationsCup XII 2009',
    10216: 'NationsCup XIII 2010',
    12524: 'NationsCup XV 2012',
    2165: 'SummerCup 2005', 2166: 'SummerCup 2005',
    7253: 'SummerCup 2008', 7254: 'SummerCup 2008',
    9380: 'SummerCup 2009',
    10967: 'SummerCup 2010',
    12135: 'SummerCup 2011',
    12809: 'SummerCup 2012', 12810: 'SummerCup 2012',
    9858: 'Seasonal Ladder Final 2009',
    # The first ones, in no saved menu but in ClanBase's Hall of Fame, by its season (scraper/build_cup_facts.py). It numbered the
    # NationsCups from V on; III and IV are the two before that, one each spring and fall like the others
    680: 'EuroCup VI 2002', 842: 'EuroCup VII 2003', 1083: 'EuroCup VIII 2003', 1089: 'EuroCup VIII 2003',
    1357: 'EuroCup IX 2004', 1360: 'EuroCup IX 2004',
    812: 'OpenCup Spring 2003', 813: 'OpenCup Spring 2003', 814: 'OpenCup Spring 2003',
    1029: 'OpenCup Fall 2003', 1030: 'OpenCup Fall 2003', 1031: 'OpenCup Fall 2003',
    1328: 'OpenCup Spring 2004', 1334: 'OpenCup Spring 2004',
    1464: 'NationsCup VI 2004',  # Spearhead's, whose matches were on the site as those of a nameless ladder
    711: 'NationsCup III 2002', 876: 'NationsCup IV 2003', 1116: 'NationsCup V 2003', 1140: 'NationsCup V 2003',
    1405: 'NationsCup VI 2004', 1406: 'NationsCup VI 2004',
    1002: 'SummerCup 2003', 1525: 'SummerCup 2004', 1535: 'SummerCup 2004',
    # Spearhead's, made in the same batches
    1290: 'OpenCup Spring 2004', 1291: 'OpenCup Spring 2004', 1533: 'SummerCup 2004',
    1700: 'EuroCup X 2004', 1982: 'EuroCup XI 2005', 2370: 'EuroCup XII 2005',
    1623: 'OpenCup Fall 2004', 1641: 'OpenCup Fall 2004',
    1903: 'OpenCup Spring 2005', 1904: 'OpenCup Spring 2005', 1925: 'OpenCup Spring 2005',
    2322: 'OpenCup Fall 2005', 2323: 'OpenCup Fall 2005', 2324: 'OpenCup Fall 2005', 2325: 'OpenCup Fall 2005',
    2526: 'OpenCup Spring 2006', 2527: 'OpenCup Spring 2006', 2528: 'OpenCup Spring 2006', 2529: 'OpenCup Spring 2006',
    2708: 'OpenCup Fall 2006', 2709: 'OpenCup Fall 2006', 2710: 'OpenCup Fall 2006',
    2942: 'OpenCup Spring 2007', 2943: 'OpenCup Spring 2007', 2944: 'OpenCup Spring 2007',
    5160: 'OpenCup Fall 2007', 5161: 'OpenCup Fall 2007', 5162: 'OpenCup Fall 2007',
    6544: 'OpenCup Spring 2008', 6545: 'OpenCup Spring 2008',
    7629: 'OpenCup Fall 2008', 7630: 'OpenCup Fall 2008',
    8713: 'OpenCup Spring 2009', 8714: 'OpenCup Spring 2009', 8715: 'OpenCup Spring 2009',
    9693: 'OpenCup Fall 2009', 9694: 'OpenCup Fall 2009', 9695: 'OpenCup Fall 2009',
    10458: 'OpenCup Spring 2010', 10459: 'OpenCup Spring 2010',
    11250: 'OpenCup Fall 2010', 11251: 'OpenCup Fall 2010',
    11856: 'OpenCup Spring 2011', 12293: 'OpenCup Fall 2011',
    1738: 'NationsCup VII 2004', 2064: 'NationsCup VIII 2005', 2271: 'NationsCup IX 2005', 2808: 'NationsCup X 2006',
    5941: 'NationsCup XI 2007', 8334: 'NationsCup XII 2009', 10217: 'NationsCup XIII 2010',
    2163: 'SummerCup 2005', 7275: 'SummerCup 2008', 9383: 'SummerCup 2009', 9384: 'SummerCup 2009',
}
CUP_MODES = {'Default': 'Objective Default', 'Realism': 'Objective Realism', 'TDM': 'TDM Default', 'TDM Realism': 'TDM Realism'}


def cup_name(row, extra):
    """A cup's name as '<edition> <year> - <mode>': 'EuroCup XVI 2007 - Objective Realism'."""
    raw = f"{extra.get('short_name') or ''} {row['name'] or ''}"
    mode = cup_kind(row, extra)[1]
    label = CUP_MODES.get(mode) or next((n for k, n in (('nvision', 'nVision'), ('ckr', 'CKR 2.15')) if re.search(k, raw, re.I)), 'CTF')
    if re.search(r'\bRO\b|rifle', raw, re.I):
        label += ' Rifle Only'
    size = re.search(r'\b(\d)on\d\b', raw)
    edition = CUP_EDITIONS.get(row['lid'])
    if not edition:  # created after Fall 2012; ClanBase saved nothing but their name
        edition = f'Cup 2013 #{row["lid"]}' if row['lid'] > 12894 else None
    return f"{edition} - {label}{f' {size.group(1)}on{size.group(1)}' if size else ''}" if edition else ladder_name(row, extra)


def cup_year(row):
    m = re.search(r'\b(20\d\d)$', CUP_EDITIONS.get(row['lid'], ''))
    return m.group(1) if m else ('2013' if row['lid'] > 12894 else None)


def cup_kind(row, extra):
    """A cup's type (EuroCup, OpenCup, NationsCup, SummerCup or Other) and mode (Default, Realism, TDM...)."""
    series, name = row['cup_series'] or '', row['name'] or ''
    short = (extra.get('short_name') or '') + ' ' + name
    if re.search(r'euro', series + ' ' + name, re.I) or re.search(r'\bEC\b', short):
        kind = 'EuroCup'
    elif re.search(r'nation', series + ' ' + name, re.I):
        kind = 'NationsCup'
    elif re.search(r'summer', series + ' ' + name, re.I):
        kind = 'SummerCup'
    elif (re.search(r'open', series + ' ' + name, re.I) or re.search(r'\bOC\b', short)
          or re.match(r'(?:Spring|Fall) \d{4}$', series) or re.search(r'\bCup (?:Spring|Fall) \d{4}$', name)):
        kind = 'OpenCup'  # ClanBase's Spring and Fall cups were its OpenCups
    else:
        kind = 'Other'
    real = re.search(r'real|\brea\b|\bOR\b|MoHSH Obj RO', short, re.I)  # awards call Spearhead's "Obj RO" cups "Obj Real RO"
    if re.search(r'tdm|team ?death', short, re.I):
        mode = 'TDM Realism' if real else 'TDM'
    elif re.search(r'\bctf\b|nvision|\bckr\b', short, re.I):
        mode = 'Other'
    else:
        mode = 'Realism' if real else 'Default'
    return kind, mode


def cup_badge(awards):
    """A clan's best cup with all its cups in the tooltip: gold, silver, bronze, then lower-league wins; None without a cup."""
    order = ['smallcup.gif', 'smallcup_silver.gif', 'smallcup_bronze.gif', 'cup2.gif', 'cup3.gif', 'cup4.gif']
    place = ['Winner', 'Second place', 'Third place', 'Winner second league', 'Winner third league', 'Winner fourth league']
    cups = sorted((order.index(a[0]), i) for i, a in enumerate(awards) if a[0] in order)
    if not cups:
        return None
    league = lambda k, a: f' {a[1].lower()} league' if k in (1, 2) and a[1] != 'Premier' else ''  # "Second place second league ..."
    return {'icon': order[cups[0][0]], 'title': '\n'.join(f'{place[k]}{league(k, awards[i])} {awards[i][2]}' for k, i in cups)}


def one_quote(html):
    """A comment with only the last thing it quotes, not everything that one quoted in turn."""
    out, depth = [], 0
    for part in re.split(r'(</?blockquote>)', html):
        depth += {'<blockquote>': 1, '</blockquote>': -1}.get(part, 0)
        if part in ('<blockquote>', '</blockquote>'):
            if depth == (1 if part == '<blockquote>' else 0):
                out.append(part)
        elif depth < 2:
            out.append(part)
    html = ''.join(out)
    # quotes in quotes were often plain text: "a wrote:<br>b wrote:<br>text": the words of whoever is quoted come last
    html = re.sub(r'(<blockquote>[^<]{1,60} wrote:<br>)(?:(?:(?!</blockquote>).)*?[^<>]{1,60} wrote:<br>)+(?:(?!</blockquote>).)*?<br>\s*<br>', r'\1', html, flags=re.S)
    return re.sub(r'(?:<br>\s*)+(?=</blockquote>)|(?<=</blockquote>)(?:\s*<br>)+', '', html)


def unquote(body, parent):
    """A forum reply without the quote it opens with, when that is most of the post right above it."""
    m = re.match(r'\s*<blockquote>(.*?) wrote:(?:<br>)?((?:(?!<blockquote>).)*?)</blockquote>', body, re.S)
    if not m or not parent:
        return body
    plain = lambda h: re.sub(r'\W+', '', html_lib.unescape(re.sub(r'<blockquote>.*?</blockquote>|<[^>]+>', ' ', h, flags=re.S))).lower()
    quoted, said = plain(m.group(2)), plain(parent['html'])
    return body[m.end():] if quoted and quoted in said and len(quoted) >= .6 * len(said) and plain(body[m.end():]) else body


def norm_map(m):
    m = m.strip().lower()
    for pat, name in MAP_ALIASES:
        if re.match(pat, m):
            return name
    return None


def top_maps(map_counts):
    total = Counter()
    for m, n in (map_counts or {}).items():
        name = norm_map(m)
        if name:
            total[name] += n
    return total.most_common(8)


def when(t):
    return datetime.fromisoformat(t.replace('Z', '+00:00')).timestamp()


def pair_snapshots(by_t):
    """Group a ladder's ranking captures into snapshots.

    The main ranking page (tab "active") makes a snapshot. A page-2 capture (ranks 41+)
    joins the main page saved within 7 days of it; a hibernation list joins the nearest
    ranking within 60 days (one list per snapshot, the closest wins). Captures with
    no partner become snapshots of their own.
    """
    main, page2, hyb = {}, {}, {}
    for t, rows in by_t.items():
        for x in rows:
            (hyb if x['tab'] == 'hibernating' else main if x['tab'] == 'active' else page2).setdefault(t, []).append(x)
    out = {t: {'t': t, 'rows': list(xs), 'hyb': None} for t, xs in main.items()}

    def nearest(t, pool, days):
        best = min(pool, key=lambda m: abs(when(m) - when(t)), default=None)
        return best if best is not None and abs(when(best) - when(t)) <= days * 86400 else None

    for t, xs in sorted(page2.items()):
        m = nearest(t, list(main), 7)
        if m:
            seen = {x['cid'] for x in out[m]['rows']}
            out[m]['rows'] += [x for x in xs if x['cid'] not in seen]
        else:
            out[t] = {'t': t, 'rows': list(xs), 'hyb': None}
    ranked = list(out)  # main pages and page-2 pages that had no main page near them
    claims = sorted(((abs(when(m) - when(t)), t, m) for t in hyb for m in [nearest(t, ranked, 60)] if m), key=lambda c: c[0])
    placed = set()
    for _, t, m in claims:
        if out[m]['hyb'] is None:
            out[m]['hyb'] = {'t': t, 'rows': hyb[t]}
            placed.add(t)
    for t in hyb:
        if t not in placed:
            out[t] = {'t': t, 'rows': [], 'hyb': {'t': t, 'rows': hyb[t]}}
    for snap in out.values():
        snap['rows'].sort(key=lambda x: (x['rank'] is None, x['rank'] or 0))
        if snap['hyb']:
            snap['hyb']['rows'].sort(key=lambda x: -(x['rating'] or 0))
    return [out[t] for t in sorted(out)]


# The ladders the site first left out (shown_first()), now shown after the others by request:
LEFT_OUT_LADDERS = re.compile(r'1on1|Roundbased|Deathmatch( Realism)? 2on2|Capture the Flag', re.I)
# ... #1275 (name never saved), Objective Rapid, the sniper-only, rifle-only and custom-map ladders, and TDM Default/Realism
LEFT_OUT_LADDER_IDS = {1275, 2276, 2216, 2278, 1550, 9308, 9309, 12583,
                       9550}  # Spearhead's 4on4 seasonal ladder: closed without clans or matches
# ... and Spearhead's of the same kinds
LEFT_OUT_SH = re.compile(r'\bRO\b|Rifle|Sniper|Custom Maps|Rapid', re.I)
# North America's Spearhead ladders, by request: the only ones outside Europe the site first showed
NORTH_AMERICA = {1071, 1481}
LADDER_NAMES = {1426: 'MoH:SH Objective Realism 2on2',  # "2v2-5v5" only at the very end
                972: 'MoH:SH Objective Realism SDR',  # "Objective SDR Realism", last listed as just "Objective SDR"
                1109: 'MoHAA Objective 2on2',  # "MoHAA 2on2 Objective"
                1162: 'MoHAA Deathmatch Realism 2on2',  # "MoHAA Realism Deathmatch 2on2"
                1005: 'MoHAA Deathmatch',  # "MoHAA Italian Deathmatch": Italy's
                1274: 'MoHAA Objective Realism 3on3',  # "MoH:AA 3on3 Obj Realism"
                839: 'MoHAA Objective Realism',  # Benelux's, as its pages had it ("MoHAA Obj Realism Benelux" in 2003)
                1275: 'MoHAA Capture the Flag Realism'}  # as its pages had it  # saved only in clans' match lists (national teams, 2004), without a name
# The ladders the site first left out (every region's but Europe's, and the kinds above) are shown too, by request,
# after the others: those with saved rankings or matches. Their regions as the site writes them:
REGION_NAMES = {'N.America': 'North America', 'Skandinavia': 'Scandinavia'}


def default_name(name):
    """A ladder that isn't a realism one is a default one: 'MoHAA Objective 2on2' -> 'MoHAA Objective Default 2on2'."""
    if re.search(r'Real', name):
        return name
    return re.sub(r'^((?:MoH:?AA|MoH:SH) (?:Objective|Obj\.?|Deathmatch|TDM))\b', r'\1 Default', name)


def more_name(name, region):
    """A ladder the site first left out: ClanBase's short forms written out, and its region, if not Europe's, after it."""
    name = re.sub(r'\bObj\.?(?= |$)', 'Objective', name)
    name = re.sub(r'\bReal(?= |$)', 'Realism', name)
    name = re.sub(r'\bRO\b', 'Rifle Only', name)
    name = re.sub(r'\b(\d)x(\d)\b', r'\1on\2', name)
    return f'{name} {region}' if region and region != 'Europe' else name


def covered(r, e):
    """Every AA/SH ladder (the ones shown_first() leaves out come after the others), and the international cups ClanBase
    ran itself (EuroCup, OpenCup, NationsCup, SummerCup); hosted cups are left out. A few 2013 cups have no series
    name; those with a hosted-style short name ("MoH 5on5") are treated as hosted."""
    if game_of(e) not in GAME_TAGS:
        return False
    if r['kind'] == 'ladder':
        return True
    return shown_first(r, e)


def shown_first(r, e):
    """The site first kept the Europe ladders, two of North America's (NORTH_AMERICA) and the international cups ClanBase ran itself
    (EuroCup, OpenCup, NationsCup, SummerCup); national ladders and hosted cups are left out,
    and so are the 1on1, roundbased, 2on2 deathmatch and capture-the-flag ladders, and #1275,
    whose name was never saved. A few 2013 cups have no series name; those with a hosted-style
    short name ("MoH 5on5") are treated as hosted."""
    if game_of(e) not in GAME_TAGS:
        return False
    if r['lid'] in NORTH_AMERICA or r['lid'] in OWN_CUPS:
        return True
    if r['kind'] == 'ladder':
        return (r['region'] == 'Europe' and not LEFT_OUT_LADDERS.search(r['name'] or '') and r['lid'] not in LEFT_OUT_LADDER_IDS
                and not (game_of(e) != 'aa' and LEFT_OUT_SH.search(r['name'] or '')))
    short = e.get('short_name') or ''
    return not hosted_cup(r, e) and r['region'] in (None, 'International') and not re.search(r'\bNA\b', short)  # North America's


OWN_CUPS = {1328,  # in ClanBase's menu with the hosted cups, but in its Hall of Fame, which has only its own
            1464}  # its page says Europe, not International


def hosted_cup(r, e):
    if r['lid'] in OWN_CUPS:
        return False
    short = e.get('short_name') or ''
    return ((r['cup_series'] or '').lower().startswith('hosted') or '(hosted)' in (r['name'] or '').lower()
            or (r['cup_series'] is None and re.match(r'^(MoH|SH)\s', short) is not None))


# A title for Medal of Honor, where the competition has no page here (as backend/extract.mjs tells them)
MOH_TITLE, OTHER_GAMES = re.compile(r'MoH|Medal of Honor|\bObj|Deathmatch|\bTDM (Default|Realism)', re.I), re.compile(r'\b(UT|Q[234]|QL|CoD|CS|SoF|BF|DoD|HL)', re.I)


def award_key(text):
    """An award's or competition's name as they are matched: lower case, ClanBase's short forms written out
    ('Obj Real Sniper Only' and 'Objective Realism Sniper Only' are one ladder)."""
    t = re.sub(r'\s+', ' ', (text or '').lower()).strip().replace(' )', ')')
    t = re.sub(r'\bobj\b\.?', 'objective', t)
    t = re.sub(r'\breal\b', 'realism', t)
    return re.sub(r'\bro\b', 'rifle only', t)


AWARD_REGIONS = {'._e': 'Europe', '._b': 'Benelux', '.uk': 'United Kingdom', '.pl': 'Poland', '.pt': 'Portugal'}  # as the first titles had them
def ordinal(n):
    n = int(n)
    return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def award_place(title):
    """'Third place second league MoHAA ...' -> '3rd', 'Nr 7 Objective (._e) ladder' -> '7th'; None if the title doesn't say."""
    m = AWARD.match(title or '')
    if not m:
        return None
    place, _, nr, _ = m.groups()
    return ordinal(nr) if nr else {'Winner': '1st', 'Second': '2nd', 'Third': '3rd', 'Fourth': '4th'}[place.split()[0]]


AWARD = re.compile(r'^(?:(Winner|(?:Second|Third|Fourth) place)(?: (second|third|fourth) league)?|Nr (\d+)) (.+)$')
LEAGUES = {'second': 2, 'third': 3, 'fourth': 4}


def award_parts(title):
    """'Winner second league MoHAA Obj Real OpenCup Fall 2007' -> ('cup2.gif', 'Second', 'MoHAA Obj Real OpenCup Fall 2007').

    The icons are the ones ClanBase's awards page used: smallcup (winner), smallcup_silver/_bronze
    (second/third place), cupN (winner of the Nth league), ladderN (Nr N in a ladder)."""
    m = AWARD.match(title or '')
    if not m:
        return None, 'Premier', title
    place, league, nr, name = m.groups()
    winner = place == 'Winner'
    if re.match(r'(?:MoHAA: SH|SH|Spearhead) ', name):  # "SH Objective Realism (._e) ladder", as first titled
        name = re.sub(r'^(?:MoHAA: SH|SH|Spearhead) ', 'MoH:SH ', name)
    name = re.sub(r'\((\._e|\._b|\.uk|\.pl|\.pt)\) ladder$', lambda m: f'({AWARD_REGIONS[m.group(1)]}) ladder', name)
    if winner:
        return (f'cup{LEAGUES[league]}.gif' if league else 'smallcup.gif'), (league or 'premier').capitalize(), name
    if place:
        return {'Second': 'smallcup_silver.gif', 'Third': 'smallcup_bronze.gif'}.get(place.split()[0]), (league or 'premier').capitalize(), name
    return (f'ladder{nr}.gif' if nr in ('1', '2', '3') else None), 'Premier', name


def result_for(m, cid):
    r = (m['result'] or '').split(' ')[0]
    if r == 'draw':
        return 'd'
    if r in ('clan1', 'clan2'):
        won = (r == 'clan1') == (m['clan1_cid'] == cid)
        return 'w' if won else 'l'
    return ''


def clan_icons(out):
    """Every clan's award GIF in one small file, so any page can show it next to the clan's name (partials.js)."""
    icons, pages = {}, {p: json.loads(p.read_text()) for p in sorted((out / 'c').glob('*.json'))}
    clans = {int(cid): (p, c) for p, d in pages.items() for cid, c in d.items() if 'merged_into' not in c}
    for cid, (_, c) in clans.items():
        if c.get('cup'):
            icons[cid] = [c['cup']['icon'], c['cup']['title']]
    for path in sorted((out / 'l').glob('*.json')):  # a few have it in a saved ranking only: from the newest one
        L = json.loads(path.read_text())
        for rows in [L.get('all') or []] + [x['rows'] for sn in reversed(L.get('snaps') or []) for x in (sn, sn.get('hyb')) if x]:
            for r in rows:
                if r[14:15] and r[14] and r[1] in clans:
                    icons.setdefault(r[1], [r[14], r[15] or ''])
    changed = set()
    for cid, icon in icons.items():
        nr = re.findall(r'^Nr ([123]) ', icon[1], re.M)
        if nr and (icon[0].startswith('ladder') or icon[1].startswith('Nr ')):  # the saved GIF can be for an award that is left out here
            icon[0] = f'ladder{min(nr)}.gif'
        cup, (p, c) = {'icon': icon[0], 'title': icon[1]}, clans[cid]
        if c.get('cup') != cup:
            c['cup'] = cup
            changed.add(p)
    for p in changed:
        dump(p, pages[p])
    dump(out / 'cups.json', dict(sorted(icons.items())))


def old_sections(out):
    """The member lists put together again (from a log, an older page or several pages) have their sections back
    (scraper/old_sections.py). Sections come in ClanBase's order; who was in none is under Members."""
    for cid, S in (json.loads(SECTIONS.read_text()) if SECTIONS.exists() else {}).items():
        path = out / 'c' / f'{int(cid) % CLAN_SHARDS}.json'
        page = json.loads(path.read_text())
        if 'merged_into' in page[cid]:  # its members are on the other clan's list, which has its own sections
            continue
        roster, of = page[cid]['roster'], {}
        for who, section in S['of'].items():  # a page joined with another one since (tools/merge_players.py) goes by that one
            of.setdefault(who if who.startswith('nick:') else now(out, who), section)
        of.update({who: S['of'][who] for who in of if who in S['of']})
        missing = set(of)
        for row in roster:
            who = row[0] or f'nick:{row[1]}'
            row[3], row[8] = of.get(who), None
            missing.discard(who)
        own = {row[3] for row in roster if row[11]}
        for row in roster:  # the clan page shows the sections of those on the list itself
            row[11] = int(bool(row[11] or row[3] and row[3] not in own))
        roster.sort(key=lambda row: S['order'].index(row[3]) if row[3] else len(S['order']))
        dump(path, page)
        if missing:
            print(f'  sections of {cid}: not on its list any more: {sorted(missing)}')


def main():
    if not DB.exists():
        sys.exit(f'missing {DB}: run scraper/build.py first')
    db = sqlite3.connect(DB)
    db.row_factory = sqlite3.Row
    q = lambda sql, *a: db.execute(sql, a).fetchall()
    known_players = json.loads(PLAYERS.read_text()) if PLAYERS.exists() else {}
    pins = json.loads(PINS.read_text()) if PINS.exists() else {'clans': {}, 'players': {}}
    for k, v in pins['players'].items():
        known_players.setdefault(k, v)

    def player_rows():
        for r in q('select * from players'):
            if r['player_id'] not in player_ids:
                continue
            nick, country = known_players.get(r['player_id'], (r['nick'], r['country']))
            yield {**dict(r), 'nick': nick, 'country': country or r['country']}

    # Built next to the live folder and swapped in at the end, so the pages keep working during an export
    # (and keep the previous data if it fails)
    global OUT
    live, OUT = OUT, OUT.with_name('.data-new')
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)

    sources = {r['id']: {'t': r['timestamp'], 'url': r['url']} for r in q('select * from sources')}

    forte = json.loads(FORTE.read_text()) if FORTE.exists() else None
    forte_standing = {SCRIM_LADDERS[st['ladder']][0]: st for st in (forte or {}).get('standings', []) if st['ladder'] in SCRIM_LADDERS}
    place = {'First': 1, 'Second': 2, 'Third': 3}
    forte_wins = [a for a in (forte or {}).get('achievements', []) if a['title'] == 'Winner']
    forte_awards = [(place[a['title'].split()[0]], a) for a in (forte or {}).get('achievements', []) if a['title'].split()[0] in place]
    forte_tip = [f"Winner {a['competition']}" for a in forte_wins] or \
                [f"Nr {n} {SCRIM_LADDERS[a['competition']][1]}" for n, a in forte_awards if a['competition'] in SCRIM_LADDERS]
    # a cup win shows the gold cup, as on ClanBase; otherwise its best ladder placing
    forte_cup = (('smallcup.gif' if forte_wins else f'ladder{min(n for n, _ in forte_awards)}.gif'), '\n'.join(forte_tip)) \
        if forte_tip else (None, None)

    # --- clans: names first, every other table refers to them
    clan_rows = {r['cid']: r for r in q('select * from clans')}
    flags = {int(k): v for k, v in json.loads(CLAN_FLAGS.read_text()).items()} if CLAN_FLAGS.exists() else {}
    for cid, country in {**flags, **CLAN_COUNTRIES}.items():
        clan_rows[cid] = {**dict(clan_rows[cid]), 'country': country}
    for k, (_, tag, country) in pins['clans'].items():
        if int(k) in clan_rows and int(k) not in {**flags, **CLAN_COUNTRIES}:
            r = clan_rows[int(k)]
            clan_rows[int(k)] = {**dict(r), 'tag': tag or r['tag'], 'country': country or r['country']}
    for cid, tag in CLAN_TAGS.items():
        clan_rows[cid] = {**dict(clan_rows[cid]), 'tag': tag}
    clan_extra = {cid: json.loads(r['extra'] or '{}') for cid, r in clan_rows.items()}

    # A few captures were error pages whose title the scraper took as the clan name:
    # use the name other clans' match lists gave that clan most often instead.
    listed = defaultdict(Counter)
    for r in q('select clan1_cid, clan1_name, clan2_cid, clan2_name from matches'):
        for cid, name in ((r[0], r[1]), (r[2], r[3])):
            if name and name not in JUNK_NAMES:
                listed[cid][name] += 1
    fixed = dict(NAME_OVERRIDES)
    # Allied Assault clans keep the names they had before the Spearhead crawl, which also saved older pages of theirs
    for k, name in (json.loads(CLAN_NAMES.read_text()) if CLAN_NAMES.exists() else {}).items():
        fixed.setdefault(int(k), name)
    for k, (name, *_) in pins['clans'].items():
        fixed.setdefault(int(k), name)
    # clans restored to their newest saved page with members (scraper/restore_clans.py) show that page's name
    for k, st in (json.loads(CLAN_STATES.read_text()) if CLAN_STATES.exists() else {}).items():
        if st.get('use_name') and st.get('name') and int(k) not in fixed:
            fixed[int(k)] = st['name'].strip()
    for cid, r in clan_rows.items():
        if cid in fixed:
            continue
        if r['name'] in JUNK_NAMES:
            fixed[cid] = listed[cid].most_common(1)[0][0] if listed[cid] else (r['tag'] or f'Clan #{cid}')
    for cid, r in clan_rows.items():  # rankings and match lists cut long names off ("Parachute Infantry Regimen..."): the full one, if a page has it
        name = fixed.get(cid) or r['name'] or ''
        if name.endswith('...') and cid not in NAME_OVERRIDES:
            full = {n.strip() for n in [*clan_extra[cid].get('names_seen', []), r['name'] or '', *listed[cid]]
                    if n.startswith(name[:-3].rstrip()) and not n.strip().endswith('..')}
            full.discard(name[:-3].rstrip())
            if len(name) >= 15 and (pins['clans'].get(str(cid)) or [None])[0] in full:
                fixed[cid] = pins['clans'][str(cid)][0]
            elif len(full) == 1 and len(name) >= 15:
                fixed[cid] = full.pop()

    def clan_label(cid, fallback=None):
        if cid in MERGES:  # a merged account shows as the clan it was merged into, everywhere
            return clan_label(MERGES[cid])
        if cid in fixed:
            return fixed[cid]
        if fallback in JUNK_NAMES:
            fallback = None
        r = clan_rows.get(cid)
        if r is not None:
            return r['name'] or fallback or r['tag'] or f'Clan #{cid}'
        return fallback or f'Clan #{cid}'

    # --- ladders
    ladders = {}
    with_data = {x[0] for x in q('select distinct lid from matches')} | {x[0] for x in q('select distinct lid from rankings')}
    for r in q('select * from ladders'):
        e = json.loads(r['extra'] or '{}')
        if r['lid'] == 1291:  # Spearhead's OpenCup Spring 2004, saved only in clans' match lists
            r = {**dict(r), 'kind': 'cup', 'name': 'MoH:SH Obj Real Cup Spring 2004', 'region': 'International'}
        ladders[r['lid']] = (r, e, ladder_name(r, e))
    more = {lid for lid, (r, e, _) in ladders.items() if r['kind'] == 'ladder' and not shown_first(r, e)}  # shown after the others
    dropped = {lid: v for lid, v in ladders.items() if not covered(v[0], v[1]) or (lid in more and lid not in with_data)}
    ladders = {lid: (r, e, name) for lid, (r, e, name) in ladders.items() if lid not in dropped}
    raw_name = {lid: v[2] for lid, v in ladders.items()}  # ClanBase's own name, which awards refer to

    def shown_name(lid, r, e, name):
        if r['kind'] != 'ladder':
            return cup_name(r, e)
        if lid in more:
            return more_name(default_name(name), REGION_NAMES.get(r['region'], r['region']))
        return default_name(name) + (' North America' if lid in NORTH_AMERICA else '')
    ladders = {lid: (r, e, shown_name(lid, r, e, name)) for lid, (r, e, name) in ladders.items()}
    hosted_cups = {award_key(v[0]['name']) for v in dropped.values() if v[0]['kind'] == 'cup' and hosted_cup(v[0], v[1])}
    dropped_cups = {award_key(v[0]['name']) for v in dropped.values() if v[0]['kind'] == 'cup'} | {
        award_key(f"{re.sub(r'^MoH:?AA ', '', v[0]['name'] or '')} ({v[0]['region']}) ladder")
        for v in dropped.values() if v[0]['kind'] == 'ladder' and v[0]['region'] == 'Europe'}

    # Awards point at competitions by name: "Objective 3on3 (Europe) ladder" or a cup's own name.
    award_lid = {}
    for lid, (r, e, _) in sorted(ladders.items(), key=lambda x: x[0]):
        name = raw_name[lid]
        if r['kind'] == 'cup':
            award_lid.setdefault(award_key(name), lid)
        else:
            key = award_key(f"{re.sub(r'^(?:MoH:?AA|MoH:SH) ', '', name)} ({r['region']}) ladder")
            if game_of(e) == 'aa':
                award_lid.setdefault(key, lid)
            else:  # 'MoH:SH Objective Realism (Europe) ladder', or later just 'Objective Realism (Europe) ladder'
                award_lid.setdefault('moh:sh ' + key, lid)
                if lid == 1426:  # its later names
                    for size in ('2on2-4on4', '2v2-5v5'):
                        award_lid['moh:sh ' + key.replace('2on2', size)] = lid
                if lid == 2633:  # first a 2on2 ladder: 'Obj Realism Rifle Only 2on2 (Europe) ladder'
                    award_lid.setdefault('moh:sh ' + key.replace('2on2/3on3', '2on2'), lid)
    # Cup awards name the edition in several ways ("MoHSH Obj Real OpenCup Spring 09", "Eurocup IX MoH Objective Realism"):
    # found by game, type, edition and mode
    cups_by_name = {'aa': {}, 'sh': {}}
    for lid, (r, e, name) in ladders.items():
        if r['kind'] == 'cup':
            cups_by_name[game_of(e)].setdefault(name.lower(), lid)

    def cup_by_title(title):
        game = 'sh' if re.search(r'MoH:? ?SH|Spearhead', title, re.I) else 'aa' if re.search(r'MoH', title) else None
        if not game or re.search(r'hosted|polish|belgian|benelux|dutch|iberian|sniper', title, re.I):
            return None
        kind = next((k for k, rx in (('EuroCup', r'euro ?cup|\bEC\b'), ('NationsCup', r'nations? ?cup|\bNC\b'), ('SummerCup', r'summer'),
                                     ('OpenCup', r'open ?cup|\bOC\b|cup (?:spring|fall)|(?:spring|fall) \d')) if re.search(rx, title, re.I)), None)
        when = re.search(r'(spring|fall) (?:20)?(\d\d)\b', title, re.I)
        number, year = re.search(r'\b([XVI]+)\b', title), re.search(r'20(\d\d)|\b(0\d|1[0-3])$', title)
        edition = (f'OpenCup {when.group(1)} 20{when.group(2)} - ' if kind == 'OpenCup' and when else f'{kind} {number.group(1)} ' if number and kind in ('EuroCup', 'NationsCup')
                   else f"SummerCup 20{year.group(1) or year.group(2)} - " if kind == 'SummerCup' and year else None)
        if not edition:
            return None
        real, rifle = re.search(r'real|\brea\b', title, re.I), re.search(r'\bRO\b|rifle', title, re.I)
        mode = ('ckr' if re.search('ckr', title, re.I) else 'nvision' if re.search('new vision|nvision', title, re.I)
                else ('tdm' if re.search('tdm', title, re.I) else 'objective') + (' realism' if real else ' default') + (' rifle only' if rifle else ''))
        return next((lid for name, lid in cups_by_name[game].items() if name.startswith(edition.lower()) and (name.endswith(mode) or (mode == 'ckr' and 'ckr' in name))), None)

    def keep_award(title):
        _, _, name = award_parts(title)
        region = re.search(r'\(([^)]+)\) ladder$', name or '')
        key = award_key(name)
        if '(hosted)' in (title or '').lower() or key in hosted_cups:  # hosted cups have no page here: Medal of Honor's awards are shown, by request
            return bool(MOH_TITLE.search(title or '') and not OTHER_GAMES.search(title or ''))
        return not ((region and region.group(1) != 'Europe' and key not in award_lid)
                    or key in dropped_cups or re.sub(r'^moh:?aa ', '', key) in dropped_cups)

    def award_row(a, played, matches, own=None):
        """An award's row; `played`: the ladders and cups the clan was in, which tell the game when the title doesn't
        (in both games' ladder of that name: the one with most of its `matches`). `own`: the same two for the merged
        account that won it, which go first if it was in either ladder."""
        icon, league, name = award_parts(a['title'])
        key = award_key(name)
        if key in hosted_cups and '(hosted)' not in key:  # ClanBase listed it with the hosted cups, though its title doesn't say so
            name = f'{name} (hosted)'
        lid = award_lid.get(key) or award_lid.get(re.sub(r'^moh:?aa ', '', key)) or cup_by_title(name or '')
        if not lid and re.fullmatch(r'(?:objective|deathmatch)[^(]* ladder', key):  # the first titles had no region: "Objective 2on2 ladder"
            lid = award_lid.get(key.replace(' ladder', ' (europe) ladder'))
            lid = lid if lid in played else None
        sh = award_lid.get('moh:sh ' + key)
        if own and own[0] & {lid, sh}:
            played, matches = own
        if sh and (matches[sh] > 3 * matches[lid] if lid in played else sh in played or (played and all(game_lid.get(x) != 'aa' for x in played))):
            lid, name = sh, f'MoH:SH {name}'
        return [icon, league, name, lid, (a.get('first_seen') or '')[:10], award_place(a['title'])]

    def in_by_account(acc):
        """The ladders and cups one account was in, and its matches in each."""
        n = Counter(m['lid'] for m in by_clan.get(acc, []))
        return set(n) | set(clan_ladders[acc]) | {s['lid'] for s in clan_extra[acc].get('standings', [])} | set(hibernating.get(acc, {})), n

    def cup_of(icon, titles):
        """ClanBase's icon and tooltip, minus awards from left-out competitions (no icon if none are left)."""
        kept = [t for t in titles if keep_award(t)]
        return (icon, '\n'.join(kept)) if icon and kept else (None, None)

    matches = [m for m in q('select * from matches order by date is null, date, wid') if m['lid'] in ladders and m['wid'] not in REMOVED_MATCHES]
    by_ladder = defaultdict(list)
    by_clan = defaultdict(list)
    years = Counter()
    for m in matches:
        by_ladder[m['lid']].append(m)
        by_clan[m['clan1_cid']].append(m)
        by_clan[m['clan2_cid']].append(m)
        if m['date']:
            years[m['date'][:4]] += 1

    rankings = defaultdict(lambda: defaultdict(list))
    hibernating = defaultdict(dict)  # cid -> lid -> latest hibernation-list row
    for r in q('select * from rankings order by lid, snapshot, rank'):
        if r['lid'] not in ladders or (r['lid'], r['snapshot']) in SKIPPED_SNAPSHOTS:
            continue
        rankings[r['lid']][r['snapshot']].append(r)
        if r['tab'] == 'hibernating':
            hibernating[r['cid']][r['lid']] = r
    snapshots = {lid: pair_snapshots(by_t) for lid, by_t in rankings.items()}
    for target in BEST_RATINGS:
        accounts = [target] + [a for a, t in MERGES.items() if t == target]
        for lid, by_t in rankings.items():
            best = max((x['rating'] for rows in by_t.values() for x in rows if x['cid'] in accounts and x['rating'] is not None), default=None)
            if best is not None:
                RATING_FIXES[(target, lid)] = best
    merged_elo = {}
    for target in set(MERGES.values()):
        accounts = [target] + [a for a, t in MERGES.items() if t == target]
        merged_elo[target], _ = replay_merged(target, accounts, by_clan, rankings, ladders)
        for lid, st in list(merged_elo[target].items()):
            # a ladder only one of the accounts played in keeps that account's own saved rows
            involved = {a for a in accounts if any(m['lid'] == lid for m in by_clan.get(a, []))
                        or any(x['cid'] == a for rows in rankings.get(lid, {}).values() for x in rows)}
            if len(involved) <= 1:
                del merged_elo[target][lid]
                continue
            saved, record = {}, {}  # each account's last saved rating, and last saved W-L-D (with its date)
            for t, rows in sorted(rankings.get(lid, {}).items()):
                for x in rows:
                    if x['cid'] in accounts and x['rating'] is not None:
                        saved[x['cid']] = (x['rating'], t[:10])
                    if x['cid'] in accounts and x['wins'] is not None:
                        record[x['cid']] = (x['wins'] or 0, x['losses'] or 0, x['draws'] or 0, t[:10])
            if saved:
                st['rating'], st['last'] = max(saved.values())
            # Combined record: each account's ClanBase record when last saved, plus the recovered matches it played
            # after that (all of them for an account never saved), without matches between merged accounts
            wld = [0, 0, 0]
            for a in accounts:
                w, l, d, since = record.get(a, (0, 0, 0, ''))
                wld = [wld[0] + w, wld[1] + l, wld[2] + d]
                for m in by_clan.get(a, []):
                    r = result_for(m, a)
                    if m['lid'] == lid and r and (m['date'] or '')[:10] > since and canon(m['clan1_cid']) != canon(m['clan2_cid']):
                        wld['wld'.index(r)] += 1
            st['w'], st['l'], st['d'] = wld

    def rank_row(x):
        return [x['rank'], canon(x['cid']), clan_label(x['cid'], x['clan_name']), CLAN_TAGS.get(canon(x['cid']), x['tag']), CLAN_COUNTRIES.get(canon(x['cid']), x['country']),
                x['rating'], x['wins'], x['losses'], x['draws'], x['streak'], x['activity_30d'],
                x['nr1_since'] if x['rank'] == 1 else None,  # page-2 parses put another date here
                x['cup_group'], x['rounds'],
                *cup_of(x['cup_icon'], (x['cup_title'] or '').split('\n'))]  # ClanBase's award GIF and its tooltip

    def all_clans(lid):
        """Every clan saved in a ladder's rankings, once, at its last saved row (main ranking,
        page 2 or hibernation list), ranked by that rating: the ladder as if no clan were
        hibernating. Rank 1's rating was hidden; it sorts just above that page's rank 2."""
        last = {}
        for t, rows in sorted(rankings.get(lid, {}).items()):
            second = next((x['rating'] for x in rows if x['rank'] == 2 and x['rating']), None)
            for x in rows:
                if x['cid'] in HIBERNATED or x['cid'] in HIBERNATED_IN.get(lid, ()):
                    continue
                key = x['rating'] if x['rating'] is not None else ((second or 0) + 0.5 if x['rank'] == 1 else None)
                if key is not None:
                    last[canon(x['cid'])] = (key, t, x)  # merged accounts: one row, the newest
        rows = [(k, rank_row(x)[:11] + [None, None, None] + rank_row(x)[14:16] + [t[:10]]) for k, t, x in last.values()]
        for target, per_lid in merged_elo.items():  # merged clans: their replayed rating and combined record
            st = per_lid.get(lid)
            if not st:
                continue
            row = next((r for k, r in rows if r[1] == target), None)
            if row is None:
                c = clan_rows.get(target)
                row = [None, target, clan_label(target), c['tag'] if c else None, c['country'] if c else None] + [None] * 9 + [None, None, None]
            row[5:11] = [st['rating'], st['w'], st['l'], st['d'], None, None]
            row[16] = st['last']
            rows = [(k, r) for k, r in rows if r[1] != target] + [(st['rating'], row)]
        st = forte_standing.get(lid)
        if st and st.get('rating'):  # forte, at its ScrimBase rating for the same kind of ladder
            rows.append((st['rating'], [None, FORTE_CID, forte['name'], None, forte['country'], st['rating'],
                                        None, None, None, None, None, None, None, None, *forte_cup,
                                        f"{forte['standings_saved'][:4]}-{forte['standings_saved'][4:6]}-{forte['standings_saved'][6:8]}"]))
        for (cid, fl), rating in RATING_FIXES.items():  # ratings set by request
            if fl == lid:
                rows = [((rating if r[1] == cid else k), (r[:5] + [rating] + r[6:] if r[1] == cid else r)) for k, r in rows]
        for (cid, fl), record in RECORD_FIXES.items():
            if fl == lid:
                rows = [(k, r[:6] + list(record) + r[9:] if r[1] == cid else r) for k, r in rows]
        rows.sort(key=lambda v: (-v[0], v[1][16] or ''))
        return [r for _, r in rows]

    def snap_src(rows):
        return wayback(sources, rows[0]['source_id']) if rows else None

    def match_row(m):
        """Compact row for match lists: [wid, date, c1, n1, c2, n2, s1, s2, result, maps, detail]."""
        detail = 1 if m['extra'] and '"detail"' in m['extra'] else 0
        return [m['wid'], m['date'], canon(m['clan1_cid']), clan_label(m['clan1_cid'], m['clan1_name']),
                canon(m['clan2_cid']), clan_label(m['clan2_cid'], m['clan2_name']),
                m['score1_raw'] if m['score1'] is None else m['score1'],
                m['score2_raw'] if m['score2'] is None else m['score2'],
                (m['result'] or ''), maps_text(m['maps']), detail]

    index_ladders = []
    for lid, (r, e, name) in sorted(ladders.items()):
        lm = by_ladder.get(lid, [])
        my = Counter(m['date'][:4] for m in lm if m['date'])
        snaps = snapshots.get(lid, [])
        span = sorted(set(my) | {s['t'][:4] for s in snaps})
        region = 'North America' if lid in NORTH_AMERICA else REGION_NAMES.get(r['region'], r['region']) or ('International' if r['kind'] == 'cup' else None)
        index_ladders.append({
            'id': lid, 'name': name, 'game': game_of(e), 'kind': r['kind'], 'region': region, **({'more': 1} if lid in more else {}),
            'series': r['cup_series'], 'size': r['team_size'],
            'from': span[0] if span else (r['first_capture'] or '')[:4] or None,
            'to': span[-1] if span else (r['last_capture'] or '')[:4] or None,
            'matches': len(lm), 'snaps': len(snaps), 'clans': r['clans_total'],
            **({**dict(zip(('type', 'mode'), cup_kind(r, e))), 'year': cup_year(r)} if r['kind'] == 'cup' else {}),
        })

        snap_out = [{'t': sn['t'], 'src': snap_src(sn['rows']), 'rows': [rank_row(x) for x in sn['rows']],
                     'hyb': {'t': sn['hyb']['t'], 'src': snap_src(sn['hyb']['rows']),
                             'rows': [rank_row(x) for x in sn['hyb']['rows']]} if sn['hyb'] else None}
                    for sn in snaps]

        sups = {}
        for s in q('select * from ladder_supervisors where lid=? order by seen', lid):
            sups[s['nick']] = s['role']
        rules = e.get('rules') or {}
        holder = r['record_holder_cid']
        dump(OUT / 'l' / f'{lid}.json', {
            'id': lid, 'name': name, 'game': game_of(e), 'kind': r['kind'], 'region': region, 'series': r['cup_series'],
            **(dict(zip(('type', 'mode'), cup_kind(r, e))) if r['kind'] == 'cup' else {}),
            'size': r['team_size'], 'platform': r['platform'], 'started': r['started'], 'irc': r['irc'],
            'record': r['rank1_record'],
            'holder': {'cid': holder, 'name': clan_label(holder, e.get('record_holder_name'))} if holder else None,
            'clans': r['clans_total'], 'active': r['active_clans'],
            'first': r['first_capture'], 'last': r['last_capture'],
            'sups': [{'nick': n, 'role': role} for n, role in sups.items()],
            'map_pool': rules.get('map_pool') or [], 'settings': rules.get('server_settings') or [],
            'chapters': {k: v for k, v in (rules.get('chapters') or {}).items() if k != 'Introduction'},
            'map_pools': e.get('map_pools') or [], 'top_maps': top_maps(e.get('map_counts')),
            'match_years': dict(sorted(my.items())), 'match_total': len(lm),
            'recent': [match_row(m) for m in sorted((m for m in lm if m['date']), key=lambda m: m['date'], reverse=True)[:RECENT]],
            'snaps': snap_out, 'src': wayback(sources, r['source_id']),
            # [rank, cid, name, tag, country, rating, w, l, d, streak, act30, -, -, -, cupIcon, cupTitle, saved]
            'all': all_clans(lid) if r['kind'] == 'ladder' and snaps else [],
        })
        per_year = defaultdict(list)
        for m in lm:
            per_year[m['date'][:4] if m['date'] else 'undated'].append(match_row(m))
        for y, rows in per_year.items():
            dump(OUT / 'lm' / f'{lid}-{y}.json', rows[::-1])

    # --- clans
    roster = defaultdict(list)
    for r in q('select * from roster order by last_seen desc, pos, nick collate nocase'):
        roster[r['cid']].append(r)
    for k, rows in (json.loads(ROSTERS.read_text()) if ROSTERS.exists() else {}).items():
        rows.sort(key=lambda r: (r['pos'] is not None, r['pos'] or 0, (r['nick'] or '').lower()))
        roster[int(k)] = sorted(rows, key=lambda r: r['last_seen'] or '', reverse=True)
    clan_ladders = defaultdict(set)
    for r in q('select cid, lid from clan_ladders'):
        if r['lid'] in ladders:
            clan_ladders[r['cid']].add(r['lid'])

    shards = defaultdict(dict)
    search_clans = []
    kept_cids = set()
    game_lid = {lid: game_of(e) for lid, (r, e, _) in ladders.items()}
    clan_games = {}  # cid -> {game: matches in it}
    clan_states = json.loads(CLAN_STATES.read_text()) if CLAN_STATES.exists() else {}
    player_ids = {r[0] for r in q('select player_id from players')}
    player_of = {r[0]: r[1] for r in q('select pid, player_id from members')}  # membership -> player (build.py: identify_members)

    # A member known by nick only has a page with an id of our own (add_players.py), which someone may have taken back. When an older
    # clan page now says which membership that was, the page stays: the membership gets none of its own
    own_page = {tuple(k.split('/', 1)) for k in (json.loads(ADDED_PLAYERS.read_text()) if ADDED_PLAYERS.exists() else {})}
    known_before = set(pins.get('memberships', []))
    listed_before = set(pins.get('listed', []))  # on a clan's list on 25 Dec 2026, before the second lot of older clan pages
    listed_since = set(pins.get('listed_since', []))  # ... and after it, before the third
    later = lambda pid: 0 if pid in listed_before else 1 if pid in listed_since else 2
    nameless = {r['pid'] for r in q('select cid, pid, hid, nick from roster') if known_before and r['pid'] not in known_before and not r['hid']
                and player_of.get(r['pid']) == f"pid:{r['pid']}" and any((str(c), nickname(None, r['nick'])) in own_page or (str(c), r['nick']) in own_page
                                                                         for c in {r['cid'], canon(r['cid'])})}
    player_ids -= {f'pid:{p}' for p in nameless}

    def link_to(hid, pid):
        """The player page of a person or a membership, if there is one."""
        return next((k for k in (hid and f'hid:{hid}', player_of.get(pid), pid and f'pid:{pid}') if k and k in player_ids), None)
    for cid, r in clan_rows.items():
        if cid in MERGES:
            continue  # shown on the clan it was merged into
        e = clan_extra[cid]
        accounts = [cid] + [a for a, t in MERGES.items() if t == cid and a in clan_rows]
        standings = defaultdict(list)
        for acc in accounts:
            for s in clan_extra[acc].get('standings', []):
                if s['lid'] in ladders:
                    if (s['lid'], s['snapshot']) in SKIPPED_SNAPSHOTS:
                        s = max((dict(x) for t, rows in rankings[s['lid']].items() for x in rows if x['cid'] == acc and x['tab'] == 'active'),
                                key=lambda x: x['snapshot'], default=None)
                    if s:
                        standings[s['lid']].append(s)
        ladders_out = []
        hib = {}
        for acc in accounts:
            for lid, h in hibernating.get(acc, {}).items():
                if lid not in hib or h['snapshot'] > hib[lid]['snapshot']:
                    hib[lid] = h
        for lid in set(standings) | set().union(*(clan_ladders[a] for a in accounts)) | set(hib):
            ss = sorted(standings.get(lid, []), key=lambda s: s['snapshot'])
            last = ss[-1] if ss else {}
            best = min((s['rank'] for s in ss if s.get('rank')), default=None)
            name = ladders[lid][2] if lid in ladders else f'Ladder #{lid}'
            h = hib.get(lid)
            if h is not None and (h['snapshot'] > (last.get('snapshot') or '')):
                # last seen in the hibernation list: show that rating and record
                last = {'rank': None, 'rating': h['rating'], 'wins': h['wins'], 'losses': h['losses'],
                        'draws': h['draws'], 'snapshot': last.get('snapshot')}
            if lid in merged_elo.get(cid, {}):  # merged clan: replayed rating, combined record
                st = merged_elo[cid][lid]
                last = dict(last, rating=st['rating'], wins=st['w'], losses=st['l'], draws=st['d'])
            if (cid, lid) in RECORD_FIXES:
                last = dict(last, **dict(zip(('wins', 'losses', 'draws'), RECORD_FIXES[(cid, lid)])))
            if (cid, lid) in RATING_FIXES:
                last = dict(last, rating=RATING_FIXES[(cid, lid)])
            ladders_out.append([lid, name, best, last.get('rank'), last.get('rating'), last.get('wins'),
                                last.get('losses'), last.get('draws'), len(ss),
                                (ss[0]['snapshot'][:10] if ss else None), (last.get('snapshot') or '')[:10] or None,
                                h['snapshot'][:10] if h is not None else None])
        ladders_out.sort(key=lambda x: (x[2] is None, x[2] or 0, -(x[8])))

        ms = []
        seen_wids = set()
        for m in sorted((m for a in accounts for m in by_clan.get(a, [])), key=lambda m: (m['date'] or '', m['wid']), reverse=True):
            if m['wid'] in seen_wids or canon(m['clan1_cid']) == canon(m['clan2_cid']):
                continue  # a match between merged accounts would be the clan playing itself
            if cid in OWN_MATCHES_BEFORE and (m['date'] or '') >= OWN_MATCHES_BEFORE[cid]:
                continue
            seen_wids.add(m['wid'])
            mine = canon(m['clan1_cid']) == cid
            side = m['clan1_cid'] if mine else m['clan2_cid']
            opp = m['clan2_cid'] if mine else m['clan1_cid']
            oname = m['clan2_name'] if mine else m['clan1_name']
            s1 = m['score1'] if m['score1'] is not None else m['score1_raw']
            s2 = m['score2'] if m['score2'] is not None else m['score2_raw']
            ms.append([m['wid'], m['date'], m['lid'], canon(opp), clan_label(opp, oname),
                       s1 if mine else s2, s2 if mine else s1, result_for(m, side), maps_text(m['maps']),
                       m['points1'] if mine else m['points2']])  # this clan's rating points from the match

        if not ms and not ladders_out:
            continue  # only played in left-out ladders and cups
        kept_cids.add(cid)
        clan_games[cid] = {g: sum(game_lid[m[2]] == g for m in ms) for g in GAME_TAGS
                           if any(game_lid[m[2]] == g for m in ms) or any(game_lid.get(x[0]) == g for x in ladders_out)}

        # Everyone is shown as a member: suspended players join the clan's main squad, if it had squads at all.
        members = roster.get(cid, []) + [x for a in accounts[1:] for x in roster.get(a, [])]
        latest = roster[cid][0]['last_seen'] if roster.get(cid) else None
        known = {x['pid'] for x in members} & listed_before
        if cid in pins.get('listless', []):
            latest = None  # this account's own list came in later and is older than that of an account merged into it
        leads = lambda x: x['leader'] if x['cid'] == cid and latest or not known or x['pid'] in known else 0  # older pages don't add leaders
        squads = Counter((x['squad_no'], x['squad']) for x in members if x['last_seen'] == latest and x['squad'])
        main = next((k for k in squads if re.search(r'member', k[1], re.I)), None) or (squads.most_common(1)[0][0] if squads else (None, None))

        # ClanBase wrapped outside links in its own redirect (cvs.php?url=...).
        homepage = re.sub(r'^https?://(www\.)?clanbase(\.ggl)?\.com/cvs\.php\?url=', '', r['homepage'] or '').strip()
        if not homepage or re.match(r'^(https?://)?(www\.)?clanbase(\.ggl)?\.com/?$', homepage) or not re.search(r'\w\.\w', homepage):
            homepage = None
        shards[cid % CLAN_SHARDS][cid] = {
            'name': clan_label(cid), 'games': list(clan_games[cid]), 'tag': r['tag'], 'country': r['country'], 'irc': irc_of(r['irc']),
            'home': no_ip(homepage), 'founded': r['founded'], 'modified': r['last_modified'],
            'profile': bool(r['profile_captured']),
            'names': list(dict.fromkeys(n for a in accounts for n in clan_extra[a].get('names_seen', []) + [clan_rows[a]['name'] or '']
                                        if n not in (clan_label(cid), r['tag']) and n not in JUNK_NAMES)),
            # [icon, league, competition, lid, first seen, place], as on ClanBase's awards page
            'awards': [award_row(a, {x[0] for x in ladders_out} | {m[2] for m in ms}, Counter(m[2] for m in ms), in_by_account(acc) if len(accounts) > 1 else None)
                       for a, acc in sorted({aw['title']: (aw, acc) for acc in reversed(accounts) for aw in clan_extra[acc].get('awards', [])}.values(),
                                            key=lambda x: x[0].get('first_seen') or '')
                       if keep_award(a['title'])],
            'ladders': ladders_out,
            # [player id, nick, country, squad, leader, status, first seen, last seen, squad number,
            #  member since, trustee, on the latest saved page]; the latest page's members come first, in its order
            'roster': [[link_to(x['hid'], x['pid']), nickname(link_to(x['hid'], x['pid']), x['nick']), x['country'],
                        squad_of(x['squad']) or (squad_of(main[1]) if x['status'] == 'suspended' else None), leads(x), 'member',
                        (x['first_seen'] or '')[:10], (x['last_seen'] or '')[:10],
                        x['squad_no'] if x['squad'] else (main[0] if x['status'] == 'suspended' else None),
                        x['member_since'], x['trustee'], int(x['last_seen'] == latest),
                        json.loads(x['fields']) if 'fields' in x.keys() and x['fields'] else {}, later(x['pid']) if known or listed_since else 0]
                       for x in members],
            'cup': (lambda c: (lambda ic, t: {'icon': ic, 'title': t} if ic else None)(*cup_of(c.get('icon'), c.get('awards') or [])))(
                max((clan_extra[a].get('cup') or {} for a in accounts), key=lambda c: c.get('seen') or '')),
            'matches': ms,
            'src': wayback(sources, r['source_id']),
            'archived': (sources.get(r['source_id']) or {}).get('t') if r['profile_captured'] else None,
        }
        st = clan_states.get(str(cid))
        if st:  # the clan as it was on that page
            rec = shards[cid % CLAN_SHARDS][cid]
            def pl_of(m):
                return link_to(m.get('hid'), m.get('pid'))  # older pages only give the membership's id
            rec.update({
                'tag': st.get('tag') or rec['tag'], 'country': CLAN_COUNTRIES.get(cid) or st.get('country') or rec['country'],
                'irc': irc_of(st.get('irc')) or rec['irc'], 'home': no_ip(st.get('homepage')) or rec['home'],
                'modified': None if st.get('as_of') else st.get('last_modified') or rec['modified'], 'profile': True,  # none for a list replayed from the log
                'roster': sorted([[pl_of(m), strip_tag(cid, nickname(pl_of(m), m['nick'])), m.get('country'), squad_of(m.get('squad') or None), int(bool(m.get('leader'))),
                                   'member', st['captured'][:8], st['captured'][:8], m.get('squad_no'), m.get('since'),
                                   int(bool(m.get('trustee'))), 1, m.get('fields') or {}]
                                  for m in st['members'] if m['nick'] not in SAME_PERSON.get(cid, set()) | HIDE_MEMBERS.get(cid, set())],
                                 key=lambda r: r[1].lower() if st.get('combined') else 0),
                'src': st['url'], 'archived': st['captured'],
                'names': list(dict.fromkeys(n for a in accounts for n in clan_extra[a].get('names_seen', []) + ([clan_rows[a]['name'] or ''] if a != cid else [])
                                            if n != rec['name'] and n not in JUNK_NAMES)),  # also those of the accounts merged into it, to find it by
            })
        rec = shards[cid % CLAN_SHARDS][cid]
        rec['names'] = tidy_names(rec['names'], rec['name'], rec['tag'])
        aka = ' | '.join(shards[cid % CLAN_SHARDS][cid]['names'])
        saved_by_lad = Counter(str(m[2] if m[2] is not None else m[10]) for m in rec['matches'])
        played_total = sum(max(saved_by_lad.pop(str(l[0]), 0), (l[5] or 0) + (l[6] or 0) + (l[7] or 0) if l[5] is not None else 0) for l in rec['ladders']) + sum(saved_by_lad.values())
        search_clans.append([cid, clan_label(cid), r['tag'], r['country'], played_total] + ([aka] if aka else []))
    for acc, target in MERGES.items():  # the old ids open the merged clan
        if target in kept_cids:
            shards[acc % CLAN_SHARDS][acc] = {'merged_into': target, 'name': clan_rows[acc]['name']}
    for target in set(MERGES.values()):
        clan = shards[target % CLAN_SHARDS].get(target)
        if not clan or 'roster' not in clan:
            continue
        for acc in (a for a, t in MERGES.items() if t == target):  # members only on a merged account's restored page
            for m in (clan_states.get(str(acc)) or {}).get('members', []):
                pl = link_to(m.get('hid'), m.get('pid'))
                day = clan_states[str(acc)]['captured'][:8]
                clan['roster'].append([pl, nickname(pl, m['nick']), m.get('country'), squad_of(m.get('squad')), 0, 'member', day, day, m.get('squad_no'), None, 0, 0])
        shown = (clan_states.get(str(target)) or {}).get('captured', '')[:8]
        for acc in (a for a, t in MERGES.items() if t == target and shown):  # ... and on its own list, when that is the older one
            for x in sorted(roster.get(acc, []), key=lambda x: (x['pos'] is not None, x['pos'] or 0, (x['nick'] or '').lower())):
                day = (x['last_seen'] or '')[:10]
                if day and day.replace('-', '') < shown:
                    pl = link_to(x['hid'], x['pid'])
                    clan['roster'].append([pl, nickname(pl, x['nick']), x['country'], squad_of(x['squad']), 0, 'member', day, day, x['squad_no'], None, 0, 0])
        seen, kept = set(), []
        for row in sorted(clan['roster'], key=lambda row: (-row[11], sum(row[13:]))):  # everyone once; the current list wins, then what was known before
            keys = {k for k in (row[0], 'nick:' + (row[1] or '').strip().lower()) if k}
            if not keys & seen or row[11] and row[0] and row[0] not in seen:  # two people of one nick on the current list are two
                kept.append(row)
            seen |= keys
        clan['roster'] = kept
    extra_members = json.loads(EXTRA_MEMBERS.read_text()) if EXTRA_MEMBERS.exists() else {}
    for cid, added in extra_members.items():
        clan = shards[int(cid) % CLAN_SHARDS].get(int(cid))
        if not clan or 'roster' not in clan:
            continue
        current = clan['roster']
        if int(cid) in EXTRA_ONE_LIST:  # one alphabetical list, the merged accounts' members too (Sco)2pioN led the 2009 one)
            for row in current:
                row[3] = row[8] = None
                row[11] = 1
            squad = (None, None)
        else:  # into the clan's own playing squad, after its members
            squad = next(((r[3], r[8]) for r in current if r[11] and r[3] and re.search('moh|medal of honor', r[3], re.I)), (None, None))
        link = lambda m: EXTRA_MEMBER_PLAYERS.get(m['nick']) or link_to(m.get('hid'), m.get('pid'))
        current += [[link(m), nickname(link(m), m['nick']), m.get('country'), squad[0], 0, 'member', m['first'], m['last'], squad[1], None,
                     int(m['trustee']), 1, {}] for m in added]
        clan['roster'] = sorted(current, key=lambda row: row[1].lower()) if int(cid) in EXTRA_ONE_LIST else current
    for cid, leader in LEADERS.items():
        for row in shards[cid % CLAN_SHARDS].get(cid, {}).get('roster', []):
            row[4] = int(leader in (row[0], row[1]))
    for cid, pl in LEFT_OUT_MEMBERS:
        clan = shards[cid % CLAN_SHARDS].get(cid) or {}
        clan['roster'] = [row for row in clan.get('roster', []) if row[0] != pl]
    shown = {r['player_id']: (shown_nick(r['player_id'], r['nick']) or '').lower() for r in player_rows()}
    for d in shards.values():  # a clan lists a person once, also with several memberships in it: as on its newest list, under their own nick
        for clan in d.values():
            best, leads = {}, set()
            rank = lambda row: (row[11] or 0, -sum(row[13:]), (row[1] or '').lower() == shown.get(row[0]), row[4] or 0, (row[7] or '').replace('-', ''))
            for row in clan.get('roster', []) if isinstance(clan, dict) else []:
                if row[0] and row[11] and row[4]:
                    leads.add(row[0])
                if row[0] and (row[0] not in best or rank(row) > rank(best[row[0]])):
                    best[row[0]] = row
            if best:
                clan['roster'] = [row for row in clan['roster'] if not row[0] or best[row[0]] is row]
                for row in clan['roster']:
                    row[4] = 1 if row[0] in leads else row[4]
    for d in shards.values():  # players' countries set by request, on every clan's list
        for clan in d.values():
            for row in clan.get('roster', []) if isinstance(clan, dict) else []:
                del row[12:]  # the clans' own columns (connection, weapon, task...) are not shown; nor whether it came in later
                if row[0] in PLAYER_COUNTRIES:
                    row[2] = PLAYER_COUNTRIES[row[0]]
    for cid, rename in CLAN_NICKS.items():
        for row in shards[cid % CLAN_SHARDS].get(cid, {}).get('roster', []):
            row[1] = rename(row[0], row[1])
    # One icon per clan, the same everywhere: its best cup when it has one, never a ladder icon beside or instead of it.
    # (ClanBase's own rankings showed whichever award was newest on the day the page was saved.)
    badges = {}
    for d in shards.values():
        for cid, clan in d.items():
            badge = cup_badge(clan.get('awards') or [])
            if badge:
                clan['cup'] = badges[cid] = badge
    for lid in ladders:  # ... in every ranking, whatever the day it was saved
        path = OUT / 'l' / f'{lid}.json'
        if not path.exists():
            continue
        L = json.loads(path.read_text())
        parts = [L.get('all') or []] + [x['rows'] for sn in L.get('snaps') or [] for x in (sn, sn.get('hyb')) if x]
        for rows in parts:
            for row in rows:
                if row[1] in badges:
                    row[14], row[15] = badges[row[1]]['icon'], badges[row[1]]['title']
        dump(path, L)
    for n, d in shards.items():
        dump(OUT / 'c' / f'{n}.json', d)
    forte_members = {}  # player id -> membership, for the players' clan histories
    if forte:
        by_nick, by_id = defaultdict(list), {}
        for pl in player_rows():
            by_nick[(pl['nick'] or '').lower()].append(pl)
            by_id[pl['player_id']] = pl

        def player_for(nick):
            """The ClanBase player with this nick (the one in most clans when several share it)."""
            cands = by_nick.get(nick.lower(), [])
            return max(cands, key=lambda pl: len(json.loads(pl['extra'] or '{}').get('memberships', [])), default=None)

        saved = forte['standings_saved']
        saved_day = f'{saved[:4]}-{saved[4:6]}-{saved[6:8]}'
        roster_rows = []
        for m in forte['members']:  # one list, no squads; the leader in bold, the officer marked *
            pl = by_id.get(m.get('clanbase_id')) or player_for(m.get('clanbase_nick') or m['nick'])  # e.g. mrcl played on ClanBase as MoffenMoller
            since = m.get('since') or ('-'.join(reversed(m['joined'].split('-'))) if m['joined'] else None)
            roster_rows.append([pl['player_id'] if pl else None, m['nick'], m.get('country') or (pl['country'] if pl else None),
                                None, int(m['role'] == 'Team Leader'), 'member', m['joined'] or saved_day, saved_day,
                                None, since, int(m['role'] == 'Team Officer'), 1, {}])
            if pl:
                forte_members[pl['player_id']] = {'cid': FORTE_CID, 'clan': forte['name'],
                                                  'nick': nickname(pl['player_id'], m['nick']), 'squad': None,
                                                  'cup': {'icon': forte_cup[0], 'title': forte_cup[1]} if forte_cup[0] else None,
                                                  'first': m['joined'] or saved_day, 'last': saved_day}
        names = {v[0]['lid']: v[2] for v in ladders.values()}
        shards[FORTE_CID % CLAN_SHARDS][FORTE_CID] = {
            'name': forte['name'], 'games': ['aa'], 'tag': None, 'country': forte['country'], 'irc': None, 'home': None,
            'founded': forte['created'].split(' at ')[0], 'modified': forte['modified'], 'profile': True,
            'source': 'ScrimBase', 'names': [],
            'awards': [['smallcup.gif', 'Premier', a['competition'], None, a['date'], '1st'] for a in forte_wins] +
                      [[f'ladder{n}.gif', 'Premier', SCRIM_LADDERS[a['competition']][1], SCRIM_LADDERS[a['competition']][0], a['date'], ordinal(n)]
                       for n, a in forte_awards if a['competition'] in SCRIM_LADDERS],
            'manual': forte.get('manual_note'),
            'ladders': [[lid, names.get(lid, f'Ladder #{lid}'), st['rank'], st['rank'], st['rating'], None, None, None,
                         1, saved_day, saved_day, None] for lid, st in forte_standing.items() if lid in ladders],
            'roster': roster_rows,
            'cup': {'icon': forte_cup[0], 'title': forte_cup[1]} if forte_cup[0] else None,
            # ScrimBase matches, under the ClanBase ladder of the same kind (no match page)
            'matches': [[None, m['date'], SCRIM_LADDERS.get(m['ladder'], (None,))[0], None, m['opponent'], *(m['score'] or ['–', '–']),
                         {'win': 'w', 'loss': 'l', 'draw': 'd'}[m['result']], '', m.get('points'),
                         None if m['ladder'] in SCRIM_LADDERS else f"ScrimBase {m['ladder']}"]
                        for m in forte['matches']],
            'src': forte['url'], 'archived': forte['saved'],
        }
        dump(OUT / 'c' / f'{FORTE_CID % CLAN_SHARDS}.json', shards[FORTE_CID % CLAN_SHARDS])
        search_clans.append([FORTE_CID, forte['name'], None, forte['country'], len(forte['matches'])])
        kept_cids.add(FORTE_CID)
        clan_games[FORTE_CID] = {'aa': len(forte['matches'])}
    search_clans.sort(key=lambda x: -x[4])
    dump(OUT / 'search-clans.json', search_clans)

    # --- matches
    mshards = defaultdict(dict)
    for m in matches:
        e = json.loads(m['extra'] or '{}')
        d = e.get('detail') or {}
        res = d.get('result') or {}
        media = []
        for u in json.loads(m['media'] or '[]'):
            u = re.sub(r'^https?://www\.clanbase\.com/cvs\.php\?url=www\.clanbase\.com/img\.php\?url=', '', u)
            if not u.startswith('http'):
                u = 'http://www.clanbase.com/' + u.lstrip('/')
            media.append(u)
        mshards[m['wid'] % MATCH_SHARDS][m['wid']] = {
            'lid': m['lid'], 'lname': ladders[m['lid']][2] if m['lid'] in ladders else None, 'game': game_lid[m['lid']],
            'date': m['date'], 'date_raw': e.get('date_raw'),
            'c1': canon(m['clan1_cid']), 'n1': clan_label(m['clan1_cid'], m['clan1_name']),
            'c2': canon(m['clan2_cid']), 'n2': clan_label(m['clan2_cid'], m['clan2_name']),
            's1': m['score1'] if m['score1'] is not None else m['score1_raw'],
            's2': m['score2'] if m['score2'] is not None else m['score2_raw'],
            'result': m['result'], 'p1': m['points1'], 'p2': m['points2'], 'maps': maps_text(m['maps']),
            'media': media,
            'detail': {'time': d.get('date'), 'size': d.get('team_size'), 'rules': d.get('rules') or {},
                       'text': res.get('text')} if d else None,
            'src': wayback(sources, m['source_id']),
        }

    # --- players
    in_state = defaultdict(list)  # player -> [(clan, member)] on restored lists, where a saved page names the person
    for cid, st in clan_states.items():
        for m in st['members']:
            if m.get('hid') and canon(int(cid)) in kept_cids:
                in_state[f"hid:{m['hid']}"].append((canon(int(cid)), m, (st.get('as_of') or day_of(st['captured']))[:10]))
    pshards = defaultdict(dict)
    search_players = []
    game_players = Counter()
    for r in player_rows():
        e = json.loads(r['extra'] or '{}')
        mem = [{'cid': canon(x['cid']), 'clan': clan_label(x['cid'], x.get('clan_name')),
                'nick': CLAN_NICKS.get(canon(x['cid']), lambda p, n: n)(r['player_id'], strip_tag(x['cid'], nickname(r['player_id'], x.get('nick')))),
                'squad': squad_of(x.get('squad')),
                'cup': shards[canon(x['cid']) % CLAN_SHARDS].get(canon(x['cid']), {}).get('cup'),
                'first': (x.get('first_seen') or '')[:10], 'last': (x.get('last_seen') or '')[:10]}
               for x in e.get('memberships', []) if canon(x['cid']) in kept_cids and (canon(x['cid']), r['player_id']) not in LEFT_OUT_MEMBERS]
        day = lambda d: f'{d[:4]}-{d[4:6]}-{d[6:8]}'
        mem += [{'cid': int(cid), 'clan': clan_label(int(cid)), 'nick': CLAN_NICKS.get(int(cid), lambda p, n: n)(r['player_id'], nickname(r['player_id'], m['nick'])),
                 'squad': None, 'cup': shards[int(cid) % CLAN_SHARDS].get(int(cid), {}).get('cup'), 'first': day(m['first']), 'last': day(m['last'])}
                for cid, added in extra_members.items() for m in added  # clans they were added to by hand
                if r['player_id'] in (m.get('hid') and f"hid:{m['hid']}", EXTRA_MEMBER_PLAYERS.get(m['nick']))]
        mem += [{'cid': cid, 'clan': clan_label(cid), 'nick': nickname(r['player_id'], m['nick']), 'squad': None,
                 'cup': shards[cid % CLAN_SHARDS].get(cid, {}).get('cup'), 'first': on, 'last': on}
                for cid, m, on in in_state.get(r['player_id'], []) if cid not in {x['cid'] for x in mem}]
        once = {}  # a clan once, over all its accounts and memberships: the newest nick, the whole time span
        for m in mem:
            o = once.get(m['cid'])
            if o is None:
                once[m['cid']] = m
            else:
                new, prev = (m, o) if m['last'] > o['last'] else (o, m)
                firsts = [d for d in (m['first'], o['first']) if d]
                once[m['cid']] = {**new, 'first': min(firsts) if firsts else ''}
        mem = list(once.values())
        if r['player_id'] in forte_members:
            mem.append(forte_members[r['player_id']])
        if not mem:
            continue  # only in clans that are left out
        games = [g for g in GAME_TAGS if any(g in clan_games.get(m['cid'], {}) for m in mem)]
        game_players.update(games)
        pshards[player_shard(r['player_id'])][r['player_id']] = {
            'nick': shown_nick(r['player_id'], r['nick']), 'country': PLAYER_COUNTRIES.get(r['player_id'], r['country']),
            'nicks': [] if r['player_id'] in PLAYER_NICKS else
                     list(dict.fromkeys(n for n in (nickname(None, x) for x in [*([r['nick']] if r['player_id'] in PAGE_NICKS else []), *e.get('nicks', [])])
                                        if n and n != PAGE_NICKS.get(r['player_id'], nickname(None, r['nick'])))),
            'games': games, 'clans': mem,
            'src': wayback(sources, r['source_id']),
        }
        search_players.append([r['player_id'], shown_nick(r['player_id'], r['nick']), PLAYER_COUNTRIES.get(r['player_id'], r['country']), len(mem)]
                              + ([' | '.join(e.get('nicks', []))] if r['player_id'] in PLAYER_NICKS and r['player_id'] not in HIDE_OLD_NICKS else
                                 [' | '.join(pshards[player_shard(r['player_id'])][r['player_id']]['nicks'])] if r['player_id'] in PAGE_NICKS else []))
    listed_players = {pl for d in pshards.values() for pl in d}
    for r in q('select pid, player_id from members where not listed_person'):  # its page is now its person's: the old address leads there
        old = f"pid:{r['pid']}"
        if old not in listed_players and r['player_id'] in listed_players:
            pshards[player_shard(old)][old] = {'moved': r['player_id']}
    for n, d in pshards.items():
        dump(OUT / 'p' / f'{n}.json', d)
    search_players.sort(key=lambda x: (-x[3], (x[1] or '').lower()))
    dump(OUT / 'search-players.json', search_players)

    known = {p[0]: p[2] for p in search_players}  # player id -> country
    player_nick = {p[0]: p[1] for p in search_players}
    in_clan = defaultdict(lambda: defaultdict(set))  # cid -> nick (lower) -> player ids, from every saved member list
    for r in q('select cid, pid, hid, nick from roster'):
        pl = link_to(r['hid'], r['pid'])
        if pl in known:
            in_clan[canon(r['cid'])][(r['nick'] or '').strip().lower()].add(pl)
    bare = lambda v: re.sub(r'[\W_]+', '', v.lower())

    def by_nick(cid, nick, loosely=False):
        """The clan's one member with this nick; loosely: also when one of the two carries a tag ("KaoS.mQ! N1K" / "N1K")."""
        members = in_clan.get(canon(cid) if cid else None, {})
        found = members.get((nick or '').strip().lower(), set())
        if not found and loosely and len(bare(nick or '')) >= 3:
            n = bare(nick)
            found = {pl for m, pls in members.items() for pl in pls if len(bare(m)) >= 3 and (n.endswith(bare(m)) or bare(m).endswith(n))}
        return next(iter(found)) if len(found) == 1 else None

    def poster(pid, cid=None, nick=None):
        pl = link_to(None, pid)
        if pl not in known and not (pl or '').startswith('hid:'):
            pl = by_nick(cid, nick)
        return (pl, known.get(pl)) if pl in known else (None, None)

    # --- cup match extras (scraper/build_cup_reports.py): lineups, the report, comments
    cup_file = DATASET / 'cup-reports.json'
    if cup_file.exists():
        for wid, x in json.loads(cup_file.read_text()).items():
            m = mshards[int(wid) % MATCH_SHARDS].get(int(wid))
            if m is None:
                continue
            def who(pid, cid=None, nick=None):
                return poster(pid, cid, nick)
            m['cup'] = {
                'lineups': [{'cid': canon(side['cid']) if canon(side['cid']) in kept_cids else None,
                             'clan': clan_label(side['cid'], side['clan']) if side['cid'] else side['clan'],
                             'players': [[nickname(pl, p['nick']), pl, PLAYER_COUNTRIES.get(pl, p['country']), int(p['potm']), p.get('votes')]
                                         for p, pl in ((p, (who(p['pid'])[0] if p.get('pid') else None)
                                                        or by_nick(side['cid'], p['nick'], loosely=True)) for p in side['players'])]}
                            for side in x['lineups']],
                'report': ({'title': x['report']['title'], 'nick': nickname(who(x['report']['pid'])[0], x['report']['nick']),
                            'player': who(x['report']['pid'])[0],
                            'html': x['report']['html'], 'full': bool(x['report'].get('full'))} if x['report'] else None),
                'comments': [[nickname(who(c['pid'], c['cid'], c['nick'])[0], c['nick']), *who(c['pid'], c['cid'], c['nick']), c['clan'], canon(c['cid']) if canon(c['cid']) in kept_cids else None, c['date'], c['html']]
                             for c in x['comments']],
            }
    # --- what other saved match pages say (scraper/build_match_extras.py): who played, and both clans' reports
    in_clan_from = defaultdict(set)  # cid -> (nick without its signs, player id, country) of every member ever listed
    for r in q('select cid, pid, hid, nick, country from roster'):
        pl = link_to(r['hid'], r['pid'])
        if pl in known and len(bare(r['nick'] or '')) >= 2:
            in_clan_from[canon(r['cid'])].add((bare(r['nick']), pl, r['country']))

    def surely(cid, nick, country):
        """The player page of a name in a line-up, only when there is no doubt: the clan's one member with that nick (or the
        same one with or without a clan tag) under the same flag."""
        n = bare(nick)
        mine = [(b, pl) for b, pl, c in in_clan_from.get(canon(cid) if cid else None, ()) if c == country]
        same = {pl for b, pl in mine if b == n} or {pl for b, pl in mine if min(len(b), len(n)) >= 4 and (b.endswith(n) or n.endswith(b))}
        return next(iter(same)) if len(n) >= 2 and len(same) == 1 else None

    # A match page reads its m/ file at once. A long report is cut short there and whole in x/, read when someone opens it
    long_texts = defaultdict(dict)

    def cut(wid, n, html):
        text = re.sub(r'\s+', ' ', html_lib.unescape(re.sub(r'<[^>]+>', ' ', html))).strip()
        if len(text) <= 400:
            return [html]
        long_texts[int(wid) % TEXT_SHARDS].setdefault(int(wid), {}).setdefault('reports', {})[n] = html
        return [html_lib.escape(text[:300].rsplit(' ', 1)[0]) + '…', 1]

    extras_file = DATASET / 'match-extras.json'
    for wid, x in (json.loads(extras_file.read_text()) if extras_file.exists() else {}).items():
        m = mshards[int(wid) % MATCH_SHARDS].get(int(wid))
        talk = [c for c in x.get('comments', []) if 'out' not in c]
        said = [r for r in x.get('reports', []) if 'out' not in r]  # not those that accuse someone of cheating or insult a people
        if m is None or 'cup' in m or not (x.get('lineups') or said or talk):
            continue
        ours = {m['c1']: m['n1'], m['c2']: m['n2']}  # the clans by the names they have on this page
        sides = []
        for side in x.get('lineups', []):
            cid = canon(side['cid']) if side['cid'] else None
            players = []
            for p in side['players']:
                pl = surely(side['cid'], p['nick'], p['country'])
                players.append([nickname(pl, p['nick']), pl, PLAYER_COUNTRIES.get(pl, p['country']), int(p['potm']), None])
            sides.append({'cid': cid if cid in kept_cids else None, 'clan': ours.get(cid) or clan_label(side['cid']), 'players': players})
        sides.sort(key=lambda side: side['cid'] != m['c1'])  # in the order of the score
        said.sort(key=lambda r: canon(r['cid']) != m['c1'])
        m['cup'] = {'lineups': sides, 'report': None, 'comments': [], 'reports': [
            [nickname(poster(r['pid'], r['cid'], r['nick'])[0], r['nick']), *poster(r['pid'], r['cid'], r['nick']),
             ours.get(canon(r['cid'])) or (clan_label(r['cid']) if r['cid'] else None), canon(r['cid']) if canon(r['cid']) in kept_cids else None, r['date'], *cut(wid, n, r['html'])]
            for n, r in enumerate(said)]}
        if talk:  # folded on the page, and read from x/ when opened
            m['cup']['talk'] = len(talk)
            long_texts[int(wid) % TEXT_SHARDS].setdefault(int(wid), {})['comments'] = [
                [nickname(poster(c['pid'], c['cid'], c['nick'])[0], c['nick']), *poster(c['pid'], c['cid'], c['nick']), c['clan'],
                 canon(c['cid']) if canon(c['cid']) in kept_cids else None, c['date'], one_quote(c['html'])] for c in talk]
    for n, d in long_texts.items():
        dump(OUT / 'x' / f'{n}.json', d)
    for n, d in mshards.items():
        dump(OUT / 'm' / f'{n}.json', d)

    # --- clan logs (scraper/build_clan_logs.py), for the clans whose log was fetched
    logs_file = DATASET / 'clan-logs.json'
    if logs_file.exists():
        def linked(html):
            def a(m):
                pl, _ = poster(int(m.group(1)))
                raw = html_lib.unescape(m.group(2)) if m.group(2) else (player_nick.get(pl) or '(no name)')  # a nick of spaces only
                shown = html_lib.escape(nickname(pl, raw) or '(no name)')
                return f'<a href="archive-player?id={pl}">{shown}</a>' if pl else html_lib.escape(raw)
            return re.sub(r'<a data-pid="(\d+)">(.*?)</a>', a, html)
        merged_logs = defaultdict(list)  # merged accounts' logs join the clan they were merged into
        for cid, entries in json.loads(logs_file.read_text()).items():
            merged_logs[canon(int(cid))] += entries
        for cid, entries in merged_logs.items():
            if cid not in kept_cids:
                continue
            entries = [e for e in entries if e[0] < OWN_MATCHES_BEFORE.get(cid, '9')]
            entries = sorted({(e[0], e[2]): e for e in entries}.values(), key=lambda e: e[0], reverse=True)
            dump(OUT / 'log' / f'{cid}.json', [[e[0], e[1], linked(e[2])] for e in entries])
            clan = shards[cid % CLAN_SHARDS][cid]
            clan['log'] = len(entries)
            dump(OUT / 'c' / f'{cid % CLAN_SHARDS}.json', shards[cid % CLAN_SHARDS])

    # --- forums (scraper/build_forum.py): one file per thread, every post on it
    for game, name in (('aa', 'forum.json'), ('sh', 'forum-sh.json')):
        forum_file = DATASET / name
        if not forum_file.exists():
            continue
        threads = json.loads(forum_file.read_text())

        index = []
        for n, t in enumerate(threads):
            title = t['title']
            rows = []
            by_id = {po['id']: po for po in t['posts']}
            for po in t['posts']:
                pl, country = poster(po['pid'], po['cid'], po['nick'])
                subj = po['subject']
                bare = re.sub(r'^(re:\s*)+', '', subj, flags=re.I).strip().lower()
                text = html_lib.unescape(re.sub(r'<[^>]+>', ' ', po['html'])).strip().lower()
                if re.match(r're:', subj, re.I) or bare == title.lower() or (bare and text.startswith(bare.rstrip('.… '))):
                    subj = ''  # "RE:..." (the reply sits under the post it answers), or the message's own first words
                body = re.sub(r'(?:<br>\s*){3,}', '<br><br>', unquote(po['html'], by_id.get(po.get('parent'))))
                body = re.sub(r'^(?:\s*<br>)+|(?:<br>\s*)+$', '', body.strip())
                if re.search(r'\bAge\s*:\s*\d', body):  # a pasted profile
                    body = re.sub(r'(?:<br>\s*)?\b(?:Sex|Age|Location|City|Real name)\s*:[^<]{1,40}(?=<br>|$)', '', body)
                up = (by_id.get(po.get('parent')) or {}).get('subject') or ''
                if re.match(r're\w', subj, re.I) and up.lower().endswith(subj[2:].lower()):
                    subj = ''  # "RE:Problems", whose ":P" ClanBase turned into a smiley
                letters = lambda v: re.sub(r'\W+', '', v).lower()
                if subj and letters(subj) == letters(html_lib.unescape(re.sub(r'<[^>]+>', ' ', body))):
                    body, subj = html_lib.escape(subj), ''  # the title is the message, with its smiley as text
                rows.append([nickname(pl, po['nick']), pl, country, po['clan'], canon(po['cid']) if canon(po['cid']) in kept_cids else None,
                             int(po['crew']), po['date'], subj, body, po.get('depth', 0)])
            first, last = t['posts'][0], max(t['posts'], key=lambda po: po['date'] or '')
            dump(OUT / 'forum' / f"{t['id']}.json", {
                'id': t['id'], 'game': game, 'title': title, 'posts': rows,
                'newer': threads[n - 1]['id'] if n else None, 'older': threads[n + 1]['id'] if n + 1 < len(threads) else None})
            index.append([t['id'], title, nickname(poster(first['pid'], first['cid'], first['nick'])[0], first['nick']), poster(first['pid'], first['cid'], first['nick'])[0],
                          first['date'], last['date'], len(t['posts']), nickname(poster(last['pid'], last['cid'], last['nick'])[0], last['nick'])])
        dump(OUT / ('forum-index.json' if game == 'aa' else f'forum-index-{game}.json'), index)

    # One overview per game: index.json (Allied Assault) and index-sh.json. It counts every recovered
    # match, also those of ladders and cups left out of the site
    all_games = {r['lid']: game_of(json.loads(r['extra'] or '{}')) for r in q('select lid, extra from ladders')}
    every = defaultdict(list)
    for m in q('select lid, date, extra from matches'):
        every[all_games.get(m['lid'], 'aa')].append(m)
    label = {c[0]: c for c in search_clans}
    for game in GAME_TAGS:
        mine = [x for x in index_ladders if x['game'] == game]
        ms = every[game]
        dates = [m['date'] for m in ms if m['date']]
        clans = {cid: g[game] for cid, g in clan_games.items() if game in g}
        dump(OUT / ('index.json' if game == 'aa' else f'index-{game}.json'), {
            'totals': {'ladders': sum(1 for x in mine if x['kind'] == 'ladder'),
                       'cups': sum(1 for x in mine if x['kind'] == 'cup'),
                       'clans': len(clans), 'profiles': sum(1 for c in clans if c in clan_rows and clan_rows[c]['profile_captured']),
                       'matches': len(ms), 'match_pages': sum(1 for m in ms if m['extra'] and '"detail"' in m['extra']),
                       'players': game_players[game], 'snapshots': sum(len(snapshots.get(x['id'], [])) for x in mine),
                       'first': min(dates)[:10] if dates else None, 'last': max(dates)[:10] if dates else None},
            'years': dict(sorted(Counter(d[:4] for d in dates).items())),
            'ladders': mine,
            'top_clans': [label[c][:4] + [n] for c, n in sorted(clans.items(), key=lambda x: -x[1])[:12] if c in label],
        })
    # what clan pages need of every ladder and cup, whatever the game: [name, kind, game]
    dump(OUT / 'ladders.json', {x['id']: [x['name'], x['kind'], x['game']] for x in index_ladders})

    old = live.with_name('.data-old')
    if old.exists():
        shutil.rmtree(old)
    if live.exists():
        live.rename(old)
    OUT.rename(live)
    OUT = live
    if old.exists():
        shutil.rmtree(old)
    merge_ladders(OUT)  # Allied Assault's 2on2 and 3on3 ladders are one, by request
    add_players(OUT)  # members added by request, and a player page for those known by their nick only
    merge_players(OUT)  # some players' pages are one, by request
    hidden = {cid: {(strip_tag(cid, nickname(None, n)) or '').lower() for n in names | HIDE_MEMBERS.get(cid, set())}
              for cid, names in {**HIDE_MEMBERS, **SAME_PERSON}.items()}
    out_of = LEFT_OUT_MEMBERS | {(cid, now(OUT, link_to(m.get('hid'), m.get('pid')))) for cid, names in HIDE_MEMBERS.items()
                                 for m in clan_states[str(cid)]['members'] if m['nick'] in names and link_to(m.get('hid'), m.get('pid'))}
    add_earlier_members(OUT, lambda cid, pl, nick: cid in PAGE_MEMBERS_ONLY or (cid, pl) in out_of or (nick or '').lower() in hidden.get(cid, ()))
    apply_clan_requests(OUT)  # clans' names and members changed by request
    old_sections(OUT)
    flags_from_pages(OUT)

    clan_icons(OUT)
    hide_solo(OUT)
    add_scrimbase(OUT)  # ScrimBase's clans, players and matches after ClanBase
    forte_first(OUT)  # Forte's two ladders where ScrimBase hid its rating
    merge_later(OUT)  # players' pages that are one with a ScrimBase player's, by request
    add_later_cups(OUT)  # cups of later years, by request
    add_cup_facts(OUT, DATASET)  # every cup's first three and top scorers, every ladder's number ones
    add_scrimbase_cups(OUT)  # ScrimBase's own cups of 2020
    add_scrimbase_comments(OUT)  # and the comments on its matches
    sync_match_report_flags(OUT)  # Report column: only when a written report or comments exist
    # Recompute search-clans.json match counts from final clan shards (after ladder merges, ScrimBase, and cups)
    clan_totals = {}
    for f in (OUT / 'c').glob('*.json'):
        for cid_s, C in json.loads(f.read_text(encoding='utf-8')).items():
            if isinstance(C, dict) and not C.get('merged_into'):
                by_lad = Counter(str(m[2] if m[2] is not None else m[10]) for m in C.get('matches') or [])
                clan_totals[int(cid_s)] = sum(max(by_lad.pop(str(l[0]), 0), (l[5] or 0) + (l[6] or 0) + (l[7] or 0) if l[5] is not None else 0) for l in C.get('ladders') or []) + sum(by_lad.values())
    sc_rows = json.loads((OUT / 'search-clans.json').read_text(encoding='utf-8'))
    for row in sc_rows:
        if row[0] in clan_totals:
            row[4] = clan_totals[row[0]]
    sc_rows.sort(key=lambda r: -r[4])
    dump(OUT / 'search-clans.json', sc_rows)

    # --- players' own logs (scraper/build_logs.py): every clan they joined and left. Last, when it is settled which pages are one
    logs_file = DATASET / 'player-logs.json'
    own_logs = defaultdict(list)
    for pl, entries in (json.loads(logs_file.read_text()) if logs_file.exists() else {}).items():
        own_logs[now(OUT, pl)] += entries

    def to_clan(m):
        cid = canon(int(m.group(1)))
        name = m.group(2).strip() or html_lib.escape(clan_label(cid))
        return f'<a href="archive-clan?id={cid}">{name}</a>' if cid in kept_cids else name
    for pl, entries in own_logs.items():
        f = OUT / 'p' / f'{player_shard(pl)}.json'
        shard = json.loads(f.read_text(encoding='utf-8'))
        if pl not in shard:
            continue
        entries = sorted({(e[0], e[2]): e for e in entries}.values(), key=lambda e: e[0], reverse=True)
        shard[pl]['log'] = len(entries)
        dump(f, shard)
        dump(OUT / 'log' / f"{pl.replace(':', '-')}.json", [[e[0], e[1], re.sub(r'<a data-cid="(\d+)">(.*?)</a>', to_clan, e[2])] for e in entries])

    files = list(OUT.rglob('*.json'))
    size = sum(f.stat().st_size for f in files)
    print(f'wrote {len(files)} files, {size / 1e6:.1f} MB, to {OUT.relative_to(ROOT)}')
    print('Now run: node backend/extract.mjs')  # its data version is what makes browsers fetch the new files



def sync_match_report_flags(out):
    """Set row[10] in lm/*.json and l/*.json['recent'] from final m/*.json shards.

    Bitmask (non-zero ONLY when an actual written report or comments exist):
      1 = written match report, 2 = comments, 4 = lineups (only combined with 1 or 2).
    Matches with only generic warinfo boilerplate or lineups-only get 0 so the Report column
    stays '—' while clicking the score still opens the match page with details and lineups.
    """
    flags = {}
    for f in (out / 'm').glob('*.json'):
        for wid_s, M in json.loads(f.read_text(encoding='utf-8')).items():
            cup = M.get('cup') if isinstance(M, dict) else None
            if not cup:
                continue
            has_report = bool(cup.get('report') or cup.get('reports'))
            has_comments = bool(cup.get('comments') or cup.get('talk'))
            if not (has_report or has_comments):
                continue
            has_lineups = any(side.get('players') for side in cup.get('lineups') or [])
            flags[int(wid_s)] = (1 if has_report else 0) | (2 if has_comments else 0) | (4 if has_lineups else 0)
    lm_updated = 0
    report_years = defaultdict(dict)
    for f in (out / 'lm').glob('*.json'):
        lid_s, yr = f.stem.split('-', 1)
        rows = json.loads(f.read_text(encoding='utf-8'))
        changed, rep_n = False, 0
        for r in rows:
            if len(r) > 10:
                val = flags.get(r[0], 0)
                if r[10] != val:
                    r[10] = val
                    changed = True
                if val:
                    rep_n += 1
        if rep_n:
            report_years[lid_s][yr] = rep_n
        if changed:
            f.write_text(json.dumps(rows, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
            lm_updated += 1
    l_updated = 0
    for f in (out / 'l').glob('*.json'):
        L = json.loads(f.read_text(encoding='utf-8'))
        changed = False
        for r in L.get('recent') or []:
            if len(r) > 10:
                val = flags.get(r[0], 0)
                if r[10] != val:
                    r[10] = val
                    changed = True
        ry = dict(sorted(report_years.get(f.stem, {}).items()))
        if ry:
            if L.get('report_years') != ry:
                L['report_years'] = ry
                changed = True
        elif 'report_years' in L:
            del L['report_years']
            changed = True
        if changed:
            f.write_text(json.dumps(L, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
            l_updated += 1
    c_updated = 0
    for f in (out / 'c').glob('*.json'):
        shard = json.loads(f.read_text(encoding='utf-8'))
        changed = False
        for C in shard.values():
            if not isinstance(C, dict) or C.get('merged_into'):
                continue
            reps = {str(m[0]): flags[m[0]] for m in C.get('matches') or [] if m[0] in flags}
            if reps:
                if C.get('reports') != reps:
                    C['reports'] = reps
                    changed = True
            elif 'reports' in C:
                del C['reports']
                changed = True
        if changed:
            f.write_text(json.dumps(shard, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
            c_updated += 1
    print(f'Match report flags: {len(flags)} matches with report/comments ({lm_updated} lm, {l_updated} l, {c_updated} c files updated)')


def flags_from_pages(out):
    """A member listed under a country the site has no flag for (Tibet, Taiwan...) gets the one of their own page, when that
    one has a flag: the same flag as on their page, instead of none. Members whose page has no flag either (mostly people
    known by their nick only, from a clan's log or an old list without flags) get their clan's, by request, when that is a
    country's, or Europe's (the EU flag), not another region's; and so does their page, when their clans agree on it."""
    src = (ROOT / 'mockups' / 'partials.js').read_text(encoding='utf-8')
    block = src[src.index('window.cbFlags = {'):]
    flags = {a or b for a, b in re.findall(r"(?:'([^']+)'|(\w+))\s*:\s*'[a-z][a-z-]*'", block[:block.index('};')])}
    regions = {'International', 'North America', 'N.America'}  # "Europe": the EU flag, by request
    pages = {f: json.loads(f.read_text(encoding='utf-8')) for f in (out / 'p').glob('*.json')}
    country = {pl: P['country'] for shard in pages.values() for pl, P in shard.items() if P.get('country') in flags}
    fixed, from_clan, clan_of = 0, 0, defaultdict(set)
    for f in (out / 'c').glob('*.json'):
        shard, changed = json.loads(f.read_text(encoding='utf-8')), False
        for C in shard.values():
            for row in C.get('roster') or [] if isinstance(C, dict) else []:
                if row[2] in flags:
                    continue
                if row[0] in country:
                    row[2], changed = country[row[0]], True
                    fixed += 1
                elif C.get('country') in flags and C['country'] not in regions:
                    row[2], changed = C['country'], True
                    from_clan += 1
                    if row[0]:
                        clan_of[row[0]].add(C['country'])
        if changed:
            f.write_text(json.dumps(shard, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    given = {pl: next(iter(lands)) for pl, lands in clan_of.items() if len(lands) == 1}
    for f, shard in pages.items():
        if any(pl in shard and not shard[pl].get('moved') and shard[pl].get('country') not in flags for pl in given):
            for pl, land in given.items():
                if pl in shard and not shard[pl].get('moved') and shard[pl].get('country') not in flags:
                    shard[pl]['country'] = land
            f.write_text(json.dumps(shard, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    search = out / 'search-players.json'
    rows = json.loads(search.read_text(encoding='utf-8'))
    for r in rows:
        if r[0] in given and r[2] not in flags:
            r[2] = given[r[0]]
    search.write_text(json.dumps(rows, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'{fixed} members without a flag on a clan list get the one of their page, {from_clan} their clan\'s ({len(given)} pages too)')

if __name__ == '__main__':
    main()
