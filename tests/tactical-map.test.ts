import {expect,it} from 'vitest';
import {frame,labels,labelScale,markerAt,tracks} from '../src/match/radarLayout';
import {newWorld} from '../src/data';
import {clearSight,getMap,getZone,MAPS,LEGACY_MAPS,shortestPath} from '../src/domain/maps';
import {autoVeto,createSeries} from '../src/domain/series';
import {resolveRound} from '../src/domain/engine';
import {defaultDecision} from '../src/domain/tactics';
import {commentarySnapshot,snapshotAt} from '../src/domain/replay';
import {along,detours,keyMoments,location,previewOrders,segment,mapActivity,markers,openingReport,openingRoutes,replayStops} from '../src/match/mapProjection';
import type {RoundEvent} from '../src/domain/types';

it('maps every old ledger position onto the calibrated radar and routes steps on the correct deck',()=>{
  for(const old of LEGACY_MAPS)for(const z of old.zones){
    const chart=getMap(old.id);
    expect(getZone(chart,z.id).name).toEqual(z.name);
    expect(markerAt(old,z.id)).toEqual(markerAt(chart,z.id));
    for(const p of z.paths){
      const parts=tracks(old,z.id,p.to);
      expect(parts[0][0]).toEqual(markerAt(chart,z.id));
      expect(parts.at(-1)!.at(-1)).toEqual(markerAt(chart,p.to));
      if(old.id==='nuke')for(const path of parts)expect(new Set(path.map(([x])=>x>1036)).size).toBe(1);
    }
  }
});

it('all seven charts share directed geometry with the simulator, clear labels and hit targets',()=>{
  for(const map of MAPS){
    expect(map.zones.length).toBeGreaterThanOrEqual(22);
    const pins=labels(map), k=labelScale(map);
    const [left,top,w,h]=frame(map);
    for(const [index,z] of map.zones.entries()){
      const [x,y]=location(map,z.id);
      expect(x>=0&&x<1024&&y>=0&&y<1024,z.id).toBe(true);
      expect(new Set(z.paths.map(p=>p.to)).size).toBe(z.paths.length);
      const [px,py]=pins[index];
      expect(px>=left+34*k&&px<=left+w-34*k&&py>=top+19*k&&py<=top+h-19*k,z.id).toBe(true);
      for(const [a,b] of pins.slice(0,index)){
        expect(Math.abs(px-a)>=70*k||Math.abs(py-b)>=39*k,z.id+' overlaps an earlier label').toBe(true);
      }
      for(const p of z.paths){
        const path=segment(map,z.id,p.to),end=getZone(map,p.to);
        expect(p.seconds).toBeGreaterThan(0);
        expect(path[0]).toEqual(z.point);
        expect(tracks(map,z.id,p.to)).toHaveLength(z.lower===end.lower?1:2);
        expect(path.at(-1)).toEqual(end.point);
        if(end.paths.some(e=>e.to===z.id)) expect(segment(map,p.to,z.id)).toEqual(path.slice().reverse());
        const mid=along(path,.5);
        expect(Number.isFinite(mid.x+mid.y+mid.angle)).toBe(true);
      }
      for(const angle of z.sightlines){
        expect(getZone(map,angle.to).sightlines).toContainEqual({...angle,to:z.id,ray:angle.ray?.slice().reverse()});
        if(angle.through){
          getZone(map,angle.through);
          const smoke=new Map([[angle.through,19]]);
          expect(clearSight(map,z.id,angle.to,smoke,18)).toBe(false);
          expect(clearSight(map,angle.to,z.id,smoke,19)).toBe(true);
        }
      }
    }
  }
});

it('a drop is directional, and simultaneous floors have no accidental shortcuts',()=>{
  const nuke=getMap('nuke'), mirage=getMap('mirage'),anubis=getMap('anubis');
  expect(nuke.zones.flatMap(z=>z.lower?[]:z.paths.filter(e=>getZone(nuke,e.to).lower))).toHaveLength(3);
  expect(shortestPath(nuke,nuke.siteA,nuke.siteB).zones).toContain('nuke-9');
  expect(segment(mirage,'mirage-10',mirage.mid)).not.toHaveLength(0);
  expect(segment(mirage,mirage.mid,'mirage-10')).toEqual([]);
  expect(segment(anubis,'anubis-13','anubis-8')).toEqual([]);
  expect(segment(anubis,'anubis-20','anubis-21')).toEqual([]);
  const path=shortestPath(mirage,mirage.tSpawn,mirage.siteA);
  path.zones.splice(0);
  expect(shortestPath(mirage,mirage.tSpawn,mirage.siteA).zones.length).toBeGreaterThan(2);
});

it('preview and movement agree through a waypoint, and invalid detours fail before spending or RNG',()=>{
  const s=createSeries(newWorld(),'team-3','team-7',3,20261005);autoVeto(s);
  const map=getMap(s.maps[0]), id=s.teams[0].startingFive[0];
  const decision={...defaultDecision('T'),tactic:'splitB',positions:{[id]:map.siteB},via:{[id]:'nuke-9'}};
  const before=JSON.stringify(s);
  expect(detours(map,'T',map.siteB).map(z=>z.id)).toContain('nuke-9');
  expect(()=>resolveRound(s,{0:{...decision,via:{[id]:map.siteB}}})).toThrow();
  expect(()=>resolveRound(s,{0:{...decision,via:{[id]:map.ctSpawn}}})).toThrow();
  expect(()=>resolveRound(s,{0:{...decision,via:{[id]:'mirage-2'}}})).toThrow();
  const {routes}=previewOrders(map,s,0,'T',decision);
  expect(JSON.stringify(s)).toBe(before);
  expect(routes[0].zones).toContain('nuke-9');
  // Keep the vent route clear. Aggressive CT posts can now stop this entry at Squeaky.
  const r=resolveRound(s,{0:decision,1:{...defaultDecision('CT'),tactic:'retake'}});
  const trace=r.events.filter(e=>e.kind==='position'&&e.actor===id).map(e=>e.zone);
  expect(trace.slice(0,routes[0].zones.length)).toEqual(routes[0].zones);
  for(const p of routes){
    const move=r.events.find(e=>e.kind==='move'&&e.actor===p.id);
    expect(move?.detail.to).toBe(p.zones[1]);
  }
});

it('uses actual routes and confirmed arrivals, including positions reassigned by the simulation',()=>{
  const s=createSeries(newWorld(),'team-3','team-7',3,20261005);
  autoVeto(s);
  const map=getMap(s.maps[0]),team=s.teams[0],id=team.startingFive[0];
  const positions={[id]:map.laneB};
  const planned=openingRoutes(map,team,'T',positions);
  expect(planned[0].zones).toEqual([map.tSpawn,'nuke-11','nuke-12',map.laneB]);
  expect(planned[0].seconds).toBe(10);
  expect(planned.slice(1).every(p=>p.seconds===0)).toBe(true);
  const r=resolveRound(s,{0:{...defaultDecision('T'),positions}});
  const report=openingReport(r,0);
  const arrival=r.events.find(e=>e.kind==='position'&&e.actor===id&&e.zone===map.laneB);
  expect(arrival).toBeDefined();
  expect(report).toMatchObject([{id,zone:map.laneB,arrival,outcome:arrival}]);
  expect(openingReport({...r,events:r.events.filter(e=>e!==arrival)},0)[0].arrival).toBeUndefined();
  expect(openingReport(r,1)).toEqual([]);
});

it('visible-only replay stops preserve every key moment and use only the actual confirmed positions',()=>{
  for(const seed of [3,13,21,31,73,20261005]){
    const s=createSeries(newWorld(),'team-3','team-7',3,seed);
    autoVeto(s);
    for(let n=0;n<3;n++){
      const r=resolveRound(s),before=JSON.stringify(r);
      for(let step=1;step<=r.commentary.length;step++){
        const visible=commentarySnapshot(r,step),stops=replayStops(visible.events);
        expect(stops.at(-1)).toBe(visible.cutoff);
        expect(stops.every((index,i)=>i===0||index>stops[i-1])).toBe(true);
        expect(keyMoments(visible.events).every(e=>stops.includes(r.events.indexOf(e)))).toBe(true);
      }
      for(const i of replayStops(r.events)){
        const snap=snapshotAt(r,i),pieces=markers(snap.fighters,s.teams);
        expect(pieces.length).toBe(snap.alive[0]+snap.alive[1]);
        for(const p of pieces) {
          const last=snap.events.filter(e=>e.kind==='position'&&e.actor===p.id).at(-1)?.zone;
          if(last && p.zone!==last)throw new Error('Premature arrival');
          if(p.slot<1 || p.slot>5)throw new Error('Unmapped player');
        }
      }
      expect(JSON.stringify(r)).toBe(before);
    }
  }
});

it('tracks smoke extinguishing fire, expiry, bomb and coincident kills at distinct stops',()=>{
  const ev=(kind:RoundEvent['kind'],at:number):RoundEvent=>({id:kind+at,kind,at,zone:'site',detail:{},causes:[]});
  const events=[ev('fire',1),ev('smoke',3),ev('extinguish',3),ev('fire',4),ev('plant',6),ev('kill',7),ev('kill',7)];
  const state=(n:number)=>mapActivity(events.slice(0,n),[]);
  expect(state(1).effects.get('site')?.type).toBe('fire');
  expect(state(4).effects.get('site')?.type).toBe('smoke');
  expect(state(4).bomb).toBeUndefined();
  expect(state(5).bomb).toBe('site');
  expect(replayStops(events).slice(-3)).toEqual([4,5,6]);
  const drop={...ev('kill',3),target:'carrier'};
  const pickup={...ev('pickup',4),actor:'mate',detail:{item:'bomb'}};
  expect(mapActivity([drop],[],undefined,'carrier').dropped).toBe('site');
  expect(mapActivity([drop,pickup],[],undefined,'carrier').dropped).toBeUndefined();
  expect(mapActivity([drop,pickup,{...drop,at:5,target:'mate'}],[],undefined,'carrier').dropped).toBe('site');
  const after=mapActivity([...events,ev('defuse',21)],[]);
  expect(after.effects.size).toBe(0);
  expect(after.bomb).toBeUndefined();
});
