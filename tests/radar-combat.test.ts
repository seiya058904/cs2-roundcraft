import {expect,it} from 'vitest';
import {newWorld} from '../src/data';
import {createSeries,autoVeto} from '../src/domain/series';
import {resolveRound} from '../src/domain/engine';
import {validateRound} from '../src/domain/invariants';
import {WEAPONS} from '../src/domain/economy';
import {shot,flashHelper} from '../src/domain/contact';
import {clearSight,MAPS,mapForRound} from '../src/domain/maps';
import {combatLog} from '../src/match/combatLog';
import {mapActivity} from '../src/match/mapProjection';
import type {RoundEvent} from '../src/domain/types';

function fixture(){
  const s=createSeries(newWorld(),'team-3','team-7',1,422);
  autoVeto(s);resolveRound(s);
  return resolveRound(s);
}

it('头盔、部位、射程和枪种共同决定一次命中的伤害',()=>{
  const victim=fixture().initial[0];
  Object.assign(victim.equipment,{helmet:true,armor:100});
  const ak=WEAPONS['AK-47'], m4=WEAPONS['M4A1-S'];
  expect(shot(ak,'mid',84,victim,0).amount).toBeGreaterThanOrEqual(100);
  expect(shot(m4,'mid',84,victim,0).amount).toBeLessThan(100);
  expect(shot(ak,'mid',84,victim,.95)).toMatchObject({part:'leg',armored:false});
  expect(shot(ak,'long',84,victim,.45).amount).toBeLessThan(shot(ak,'close',84,victim,.45).amount);
  victim.equipment.helmet=false;
  expect(shot(m4,'mid',84,victim,0).amount).toBeGreaterThanOrEqual(100);
  expect(shot(ak,'mid',84,victim,.78)).toMatchObject({part:'stomach',armored:true});
});

it('烟雾遮断中间枪线，手雷只短暂打开视野，补烟会立即封住缺口',()=>{
  const map=MAPS.find(m=>m.zones.some(z=>z.sightlines.some(line=>line.through)))!;
  const from=map.zones.find(z=>z.sightlines.some(line=>line.through))!;
  const {to,through}=from.sightlines.find(line=>line.through)!;
  const zone=through!,smoke=new Map([[zone,28]]),gaps=new Map([[zone,16]]);
  const visible=(at:number)=>clearSight(map,from.id,to,smoke,at,gaps);
  expect(visible(14)).toBe(true);expect(visible(15)).toBe(true);
  expect(visible(16)).toBe(false);expect(visible(28)).toBe(true);
  const events:RoundEvent[]=[
    {id:'s1',at:10,kind:'smoke',zone,detail:{},causes:[]},
    {id:'h',at:14,kind:'he',zone,detail:{gapUntil:16},causes:[]}
  ];
  expect(mapActivity(events,[]).effects.get(zone)).toEqual({type:'smoke',until:28,gapUntil:16});
  events.push({id:'s2',at:15,kind:'smoke',zone,detail:{},causes:[]});
  expect(mapActivity(events,[]).effects.get(zone)).toEqual({type:'smoke',until:33});
});

it('两颗同秒闪光分别追踪，不会给先发生的击杀补记助攻或泄露后续效果',()=>{
  const round=fixture(),map=mapForRound(round);
  const [shooter,helper]=round.initial;
  const target=round.initial.find(f=>f.team!==helper.team&&f.team!==shooter.team)!.id;
  const flash:RoundEvent={id:'f1',kind:'flash',at:30,actor:helper.id,zone:map.siteA,detail:{origin:map.laneA},causes:[]};
  const next={...flash,id:'f2',actor:shooter.id};
  const blind:RoundEvent={id:'b',kind:'blind',at:30,actor:helper.id,target,detail:{until:32},causes:[flash.id]};
  const kill:RoundEvent={id:'k',kind:'kill',at:30,actor:shooter.id,target,detail:{},causes:[]};
  expect(flashHelper([kill,blind],kill)).toBeUndefined();
  expect(flashHelper([blind,kill],kill)).toBe(blind);
  const later={...kill,at:32};
  expect(flashHelper([blind,later],later)).toBeUndefined();
  round.events=[flash,next,blind,kill];
  const log=(n:number)=>combatLog(map,round,round.events.slice(0,n),id=>id??'');
  expect(log(2).details.get('f1')).not.toContain('闪白');
  expect(log(3).details.get('f1')).toContain('闪白 '+target+' 2 秒');
  expect(log(3).details.get('f2')).not.toContain('闪白');
  expect(log(3).catalog.kills).toEqual([]);
  expect(log(4).details.get('k')).toContain(helper.id+' 闪助');
});

it('开火和投掷互斥，同一方向每秒最多两人通过，回放拒绝伪造的出手点',()=>{
  const r=fixture(),thrown=new Set<string>(),lanes=new Map<string,number>();
  expect(validateRound(r)).toEqual([]);
  for(const e of r.events){
    const key=e.actor+'@'+e.at;
    // The player can shoot when a grenade lands, but never while releasing it.
    if(e.kind==='launch'||(!e.detail.launch&&['fire','he','smoke','flash'].includes(e.kind)))thrown.add(key);
    if(e.kind==='duel')expect(thrown.has(key)).toBe(false);
    if(e.kind==='move'){
      const lane=e.zone+'>'+e.detail.to+'@'+e.at;
      lanes.set(lane,1+(lanes.get(lane)??0));
    }
  }
  expect(Math.max(...lanes.values())).toBe(2);
  const throwEvent=r.events.find(e=>e.detail.origin)!;
  throwEvent.detail.origin='invalid-id';
  expect(validateRound(r)).toContain('投掷位置错误');
});
