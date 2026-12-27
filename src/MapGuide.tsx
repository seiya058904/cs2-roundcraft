import {getZone,MAPS} from './domain/maps';
import type {GameMap} from './domain/types';

function Reference({map}:{map:GameMap}){
 return <a href={`https://murkyyt.github.io/cs2-map-icons/maps/de_${map.id}.html`} target="_blank" rel="noreferrer">{map.name}{map.id==='nuke'?' 双层':''} ↗</a>;
}

export function RadarSources(){
 return <details className="rules-article" open>
  <summary>战术地图与雷达图来源</summary>
  <div>
   <p>Minimaps by <a href="https://setpos.gg" target="_blank" rel="noreferrer">setpos.gg</a> · <a href="https://github.com/setposgg/cs2-minimaps/tree/e7db55e2870a70f679efeae4683c5c79511638d0" target="_blank" rel="noreferrer">CC BY 4.0 ↗</a></p>
   <p>七图使用社区绘制的雷达底图。位置、路线、枪线和道具由 Roundcraft 模拟。Nuke 左上层、右下层，标记按各层显示。</p>
   <p>CS2 游戏原图对照 · © Valve，外部资料由 CS2 Map Icons 整理</p>
   <div className="radar-references">{MAPS.map(map=><Reference key={map.id} map={map}/>)}</div>
  </div>
 </details>;
}

export function MapGuide({map}:{map:GameMap}){
 const name=(id:string)=>map.zones.find(z=>z.id===id)!.name;
 return <details className="panel map-guide"><summary>{map.name} · 查看区域路线与枪线</summary>
  <p className="muted fine">表内是净移动时间。枪线会受烟雾阻挡，近角埋伏只观察本区。原图对照 <Reference map={map}/></p>
  <div className="table-scroll" tabIndex={0}><table><thead><tr><th>区域</th><th>可前往 · 估计秒数</th><th>常规可观察区域</th><th>区域交火距离</th></tr></thead><tbody>{map.zones.map(zone=><tr key={zone.id}><th>{zone.name}</th><td>{zone.paths.map(p=>`${name(p.to)} ${p.seconds} 秒${getZone(map,p.to).paths.some(e=>e.to===zone.id)?'':'（单向）'}`).join(' / ')}</td><td>{zone.sightlines.map(p=>name(p.to)+(p.through?'（经'+name(p.through)+'）':'')).join(' / ')||'仅本区域'}</td><td>{({close:'近',mid:'中',long:'远'})[zone.range]}</td></tr>)}</tbody></table></div>
 </details>;
}
