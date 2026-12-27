import {useState} from 'react';
import {getMap,getZone,MAPS,shortestPath} from '../domain/maps';
import type {MapId} from '../domain/types';
import {TacticalMap} from './TacticalMap';

// A read-only scouting board. No match, save or RNG is needed.
export function RouteLab(){
  const [id,setId]=useState<MapId>('mirage');
  const [names,setNames]=useState(true);
  const [selection,setSelection]=useState<string>();
  const map=getMap(id), goal=selection??map.siteB;
  const routes=(['T','CT'] as const).map(side=>({
    ...shortestPath(map,side==='T'?map.tSpawn:map.ctSpawn,goal),side,id:side,
  }));
  const target=getZone(map,goal);
  return <section className="route-lab" aria-label="七图战术室">
    <div className="lab-controls">
      <select aria-label="查看战术地图" value={id} onChange={e=>{setId(e.target.value as MapId);setSelection(undefined);}}>
        {MAPS.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      <span>点选区域，比到位时间</span>
      <button aria-pressed={names} onClick={()=>setNames(!names)}>点位名</button>
    </div>
    <TacticalMap map={map} pieces={[]} onAssign={setSelection} inspect={goal} hideLabels={!names} routes={routes} moving/>
    <div className="lab-times" aria-live="polite">
      <strong>{target.name}</strong>
      {routes.map(r=><span className={r.side==='T'?'orange':'cyan'} key={r.id}
        title={r.zones.map(z=>getZone(map,z).name).join(' → ')}>{r.side} <b>{r.seconds}</b> 秒</span>)}
      <small>模拟净用时</small>
    </div>
  </section>;
}
