"""Optional, offline research. Convert a local CS2 GOTV recording to a small 8 Hz extract.
Run with demoparser2 0.42.2. The game ships neither the reader nor the recordings.
"""
import json
import sys
from pathlib import Path
from demoparser2 import DemoParser

EVENTS = {
    'smokegrenade_detonate': 'smoke', 'inferno_startburn': 'molotov',
    'hegrenade_detonate': 'he', 'flashbang_detonate': 'flash'
}
WEAPONS = {'smokegrenade': 'smoke', 'hegrenade': 'he', 'flashbang': 'flash',
           'incgrenade': 'molotov', 'molotov': 'molotov'}


def read(path):
    demo = DemoParser(str(path))
    header = demo.parse_header()
    events = list(EVENTS) + ['round_freeze_end', 'round_end', 'player_death',
                             'bomb_planted', 'bomb_defused', 'grenade_thrown','player_hurt']
    rows = {k: df.to_dict('records') for k, df in demo.parse_events(
        events, player=['team_num', 'X', 'Y', 'Z', 'yaw'], other=['total_rounds_played'])}
    # A warmup can offset the parser's displayed round number by one.
    # Match each live interval to the last unconsumed freeze end by tick.
    starts = rows['round_freeze_end']
    rounds = []
    for r in rows['round_end']:
        if r['winner'] not in ('CT','T'):
            continue
        prev = rounds[-1]['endTick'] if rounds else 0
        start = max((s for s in starts if prev < s['tick'] < r['tick']),key=lambda s:s['tick'])
        rounds.append(dict(number=start['total_rounds_played']+1, freezeEndTick=start['tick'],
                           endTick=r['tick'], winner=r['winner']))
    assert all(r['number'] == i + 1 and r['freezeEndTick'] < r['endTick']
               for i, r in enumerate(rounds))
    ticks = [t for r in rounds for t in range(r['freezeEndTick'],r['endTick']+1,8)]
    players = demo.parse_ticks(['X','Y','Z','team_num','yaw','health'],ticks=ticks)
    frames = {}
    for row in players.itertuples():
        if row.team_num in (2,3) and row.health > 0:
            frames.setdefault(row.tick,[]).append([row.name,round(row.X,1),round(row.Y,1),
                round(row.yaw),int(row.health),int(row.team_num),0,round(row.Z,1)])
    kills = [dict(tick=e['tick'],killer=e['attacker_name'],victim=e['user_name'],
                  killerTeam=e['attacker_team_num'], victimTeam=e['user_team_num'],
                  headshot=e['headshot'],throughSmoke=e['thrusmoke'])
             for e in rows['player_death'] if e['attacker_team_num'] in (2,3)]
    damages = [dict(tick=e['tick'],weapon=e['weapon'],health=e['dmg_health'],
                    attackerTeam=e['attacker_team_num'],victimTeam=e['user_team_num'])
               for e in rows['player_hurt'] if e['attacker_team_num'] in (2,3)]
    def point(e):
        return dict(x=e['user_X'],y=e['user_Y'],z=e['user_Z'])
    bomb = [dict(tick=e['tick'],type=kind,pos=point(e))
            for key,kind in [('bomb_planted','planted'), ('bomb_defused','defused')]
            for e in rows.get(key,[])]
    throws = [dict(tick=e['tick'],type=WEAPONS[e['weapon']],team=e['user_team_num'],
                   player=e['user_name'],pos=point(e))
              for e in rows['grenade_thrown'] if e['weapon'] in WEAPONS]
    effects = [dict(startTick=e['tick'],type=kind,team=e['user_team_num'],
                    player=e['user_name'],pos={'x':e['x'],'y':e['y'],'z':e['z']})
               for key,kind in EVENTS.items() for e in rows.get(key,[])]
    return dict(meta=dict(map=header['map_name'],tickRate=64,server=header['server_name']),
                rounds=rounds,frames=[dict(t=t,p=frames[t]) for t in sorted(frames)],
                kills=kills,damages=damages,throws=throws,effects=effects,bomb=bomb)


if __name__=='__main__':
    for name in sys.argv[1:]:
        file=Path(name).resolve()
        parsed=read(file)
        print(file.name,parsed['meta'],len(parsed['rounds']),len(parsed['frames']),flush=True)
        file.with_suffix('.extract').write_text(json.dumps(parsed,separators=(',',':')),encoding='utf-8')
