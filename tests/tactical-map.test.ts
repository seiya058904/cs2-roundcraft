import {expect,it} from 'vitest';
import {newWorld} from '../src/data';
import {getMap,MAPS} from '../src/domain/maps';
import {autoVeto,createSeries} from '../src/domain/series';
import {resolveRound} from '../src/domain/engine';
import {defaultDecision} from '../src/domain/tactics';
import {commentarySnapshot,snapshotAt} from '../src/domain/replay';
import {keyMoments,layouts,mapActivity,markers,openingReport,openingRoutes,replayStops} from '../src/match/mapProjection';
import type {RoundEvent} from '../src/domain/types';

it('each of the seven schematics covers all regions and no corridor crosses an unrelated room',()=>{
  for(const map of MAPS){
    const points=layouts[map.id];
    expect(points.length).toBe(map.zones.length);
    for(const [i,zone] of map.zones.entries()){
      const [x,y]=points[i];
      expect(x>=54&&x<=486&&y>=32&&y<=264).toBe(true);
      for(const [j,[u,v]] of points.entries()){
        if(j===i)continue;
        expect(Math.abs(x-u)>=100||Math.abs(y-v)>=60).toBe(true);
        for(const edge of zone.paths){
          if(map.zones[j].id===edge.to) continue;
          const [a,b]=points[map.zones.findIndex(z=>z.id===edge.to)];
          for(let step=1;step<100;step++){
            const dx=Math.abs(x+(a-x)*step/100-u),dy=Math.abs(y+(b-y)*step/100-v);
            if(dx<55&&dy<31)throw new Error(`${zone.id} → ${edge.to} crosses ${map.zones[j].id}`);
          }
        }
      }
    }
  }
});

it('uses actual routes and confirmed arrivals, including positions reassigned by the simulation',()=>{
  const s=createSeries(newWorld(),'team-3','team-7',3,20261005);
  autoVeto(s);
  const map=getMap(s.maps[0]),team=s.teams[0],id=team.startingFive[0];
  const positions={[id]:map.laneB};
  const planned=openingRoutes(map,team,'T',positions);
  expect(planned[0].zones).toEqual([map.tSpawn,map.laneB]);
  expect(planned[0].seconds).toBe(10);
  expect(planned.slice(1).every(p=>p.seconds===0)).toBe(true);
  const r=resolveRound(s,{0:{...defaultDecision('T'),positions}});
  const report=openingReport(r,0);
  const arrival=r.events.find(e=>e.kind==='position'&&e.actor===id&&e.zone===map.laneB);
  expect(arrival).toBeDefined();
  expect(report).toEqual([{id,zone:map.laneB,arrival}]);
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
