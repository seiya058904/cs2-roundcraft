import {useState} from 'react';
import {getMap,getZone,MAPS,shortestPath} from '../domain/maps';
import type {MapId} from '../domain/types';
import {sampleFor} from '../domain/proPlay';
import {TacticalMap} from './TacticalMap';

// A read-only scouting board. No match, save or RNG is needed.
export function RouteLab(){
  const [id,setId]=useState<MapId>('mirage');
  const [names,setNames]=useState(true);
  const [study,setStudy]=useState(false);
  const [selection,setSelection]=useState<string>();
  const map=getMap(id), goal=selection??map.siteB;
  const routes=(['T','CT'] as const).map(side=>({
    ...shortestPath(map,side==='T'?map.tSpawn:map.ctSpawn,goal),side,id:side,
  }));
  const target=getZone(map,goal);
  const data=sampleFor(id);
  const pins=(values:(string|number)[][])=>values.slice(0,3).map(([key])=>map.zones[Number(key)].id);
  const angle=String(data.holds[0][0]).split('>').map(i=>map.zones[Number(i)].id) as [string,string];
  const sample={attack:pins(data.attack),defend:pins(data.defend),line:angle,smoke:pins(data.attackSmoke)[0],denial:pins(data.defenseHE)[0]};
  const title=(zone:string)=>getZone(map,zone).name;
  return <section className="route-lab" aria-label="七图战术室">
    <div className="lab-controls">
      <select aria-label="查看战术地图" value={id} onChange={e=>{setId(e.target.value as MapId);setSelection(undefined);}}>
        {MAPS.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      <span>{study?'5 场 · '+data.rounds+' 回合':'点选区域，比到位时间'}</span>
      <button aria-pressed={study} onClick={()=>setStudy(!study)}>职业样本</button>
      <button aria-pressed={names} onClick={()=>setNames(!names)}>点位名</button>
    </div>
    <TacticalMap map={map} pieces={[]} onAssign={key=>{setSelection(key);setStudy(false)}} inspect={study?angle[0]:goal}
      hideLabels={!names} routes={study?[]:routes} study={study?sample:undefined} moving/>
    {study?<div className="pro-read" aria-live="polite">
      <div className="sample-row"><strong>开局 12 秒</strong><span className="orange">T　{sample.attack.slice(0,2).map(title).join(' / ')}</span>
        <span className="cyan">CT　{sample.defend.slice(0,2).map(title).join(' / ')}</span></div>
      <div className="sample-row"><span className="cyan">常架　{angle.map(title).join(' → ')}</span>
        <span>烟　{title(sample.smoke)}</span><span className="orange">火 / 雷　{title(sample.denial)}</span></div>
      <div className="pro-clock">{[['首杀',data.firstKill],['下包',data.plantTime],['补枪间隔',data.tradeTime],['回防进区',data.rotation]].map(([key,value])=>
        <div key={key}>{key}<b>{value}<small> 秒</small></b></div>)}</div>
      <small>回放中位数 · 据停步朝向估算架枪 · 点图看路线</small>
    </div>:
    <div className="lab-times" aria-live="polite">
      <strong>{target.name}</strong>
      {routes.map(r=><span className={r.side==='T'?'orange':'cyan'} key={r.id}
        title={r.zones.map(z=>getZone(map,z).name).join(' → ')}>{r.side} <b>{r.seconds}</b> 秒</span>)}
      <small>模拟净用时</small>
    </div>}
  </section>;
}
