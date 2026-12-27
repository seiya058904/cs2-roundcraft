import {expect,it} from 'vitest';
import {newWorld} from '../src/data';
import {createSeries,autoVeto,newMapState} from '../src/domain/series';
import {resolveRound} from '../src/domain/engine';
import {validateRound} from '../src/domain/invariants';
import {MAPS,getZone,sightRange} from '../src/domain/maps';
import {defaultDecision} from '../src/domain/tactics';
import {snapshotAt} from '../src/domain/replay';
import {mapActivity} from '../src/match/mapProjection';
import {sampleFor,watchLine,defaultPosts} from '../src/domain/proPlay';
import sources from '../docs/pro-demo-sources.json';
import games from '../docs/pro-games.json';

const world=newWorld();
function start(map:typeof MAPS[number]){
  const s=createSeries(world,'team-3','team-7',1,20261005);
  autoVeto(s);
  s.maps=[map.id];
  s.mapStates=[newMapState(s,map.id,'T')];
  return s;
}

it.each(MAPS)('$id 职业样本、模拟站位、可以架住的出口一致',map=>{
  const data=sampleFor(map.id),set=sources.filter(s=>s.id===map.id);
  expect(set).toHaveLength(5);
  expect(new Set(set.map(s=>s.sha256)).size).toBe(5);
  expect(games.filter(g=>g.id===map.id).reduce((a,g)=>a+g.rounds,0)).toBe(data.rounds);
  for(const [name] of data.holds){
    const [a,b]=String(name).split('>').map(i=>map.zones[Number(i)].id);
    expect(sightRange(map,a,b)).not.toBeNull();
  }
  expect(defaultPosts(map).some(z=>watchLine(map,z))).toBe(true);
  const s=start(map);
  const r=resolveRound(s,{0:{...defaultDecision('T'),tactic:'slowA'},1:defaultDecision('CT')});
  const first=r.events.find(e=>e.kind==='move'&&e.team===0)!;
  expect(first.at).toBeLessThan(5);
  expect(r.events.some(e=>e.kind==='position'&&e.detail.probeAt&&e.at<Number(e.detail.probeAt))).toBe(true);
  expect(r.initial.filter(f=>f.equipment.utility.length)).toHaveLength(4);
  for(const e of r.events.filter(e=>e.kind==='launch')){
    expect(getZone(map,String(e.detail.origin)).lower).toEqual(getZone(map,e.zone!).lower);
    expect(r.events.some(x=>x.at===e.at&&x.actor===e.actor&&x.kind==='duel')).toBe(false);
  }
  expect(validateRound(r)).toEqual([]);
});

it('出手时消耗库存，在途不挡视野，落地一次生效，伪造时刻或重复落地均被拦截',()=>{
  const s=start(MAPS.find(m=>m.id==='mirage')!);
  const r=resolveRound(s,{0:defaultDecision('T'),1:defaultDecision('CT')});
  const impact=r.events.find(e=>e.kind==='smoke'&&e.detail.launch)!;
  const launch=r.events.find(e=>e.id===impact.detail.launch)!;
  const before=snapshotAt(r,r.events.indexOf(launch)-1);
  const flight=snapshotAt(r,r.events.indexOf(launch));
  const after=snapshotAt(r,r.events.indexOf(impact));
  const stock=(frame:typeof before)=>frame.fighters.find(p=>p.id===launch.actor)!.equipment.utility;
  expect(stock(before)).toContain('smoke');
  expect(stock(flight)).not.toContain('smoke');
  expect(stock(after)).not.toContain('smoke');
  const active=mapActivity(flight.events,flight.fighters);
  expect(active.air.has(launch.id)).toBe(true);
  expect(active.effects.has(impact.zone!)).toBe(false);
  expect(mapActivity(after.events,after.fighters).effects.get(impact.zone!)?.until).toBe(impact.at+18);
  const expected=launch.detail.landAt;
  launch.detail.landAt=launch.at;
  expect(validateRound(r)).toContain('道具飞行时间无效');
  launch.detail.landAt=expected;
  r.events.splice(r.events.indexOf(impact)+1,0,{...impact,id:'second-impact'});
  expect(validateRound(r)).toContain('落点与出手不匹配');
});

it('保留道具的静步开局不触发模板投掷',()=>{
  for(const map of MAPS){
    const s=start(map);
    const r=resolveRound(s,{0:{...defaultDecision('T'),tactic:'contact',phases:{utility:'reserve'}}});
    expect(r.events.some(e=>e.team===0&&e.kind==='launch'&&e.detail.reason==='开局封枪线')).toBe(false);
  }
});
