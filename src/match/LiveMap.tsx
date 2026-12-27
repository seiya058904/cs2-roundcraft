import {useState} from 'react';
import type {Fighter,GameMap,RoundEvent,Series,TeamIndex,Decision} from '../domain/types';
import {mapActivity,markers,previewOrders} from './mapProjection';
import {TacticalMap,actionText,type Nick} from './TacticalMap';

type Props = {
  map: GameMap; match: Series; fighters: Fighter[]; events?: RoundEvent[]; nick: Nick; own:TeamIndex;
  draft?: Decision; carrier?:string; onOpen:()=>void; moving:boolean;
};

export function LiveMap({map,match,fighters,events,nick,own,draft,carrier,onOpen,moving}:Props) {
  const [hidden,setHidden] = useState(false);
  const activity = events && mapActivity(events,fighters,undefined,carrier);
  const plan=events?undefined:previewOrders(map,match,own,fighters.find(f=>f.team===own)!.side,draft);
  const routes = activity?.routes ?? plan!.routes;
  const pieces = markers(fighters,match.teams).map(piece => {
    if (events) return piece;
    const order = routes.find(r=>r.id===piece.id);
    return {...piece,zone:order?.zones.at(-1) ?? (piece.side==='T'?map.tSpawn:map.ctSpawn)};
  });
  const action = activity?.action;
  const zone = map.zones.find(z=>z.id===action?.zone);
  return <div className={`live-map ${events?'':'pregame'} ${events&&hidden?'collapsed':''}`}>
    <div className="live-map-head">
      <b>{map.name}{!map.holds&&<small title="保留开赛时的点位与计时，路线按雷达通道示意"> · 旧局</small>}</b>
      <span title={action ? actionText(action,nick) : undefined}>{events ? action ? `${action.at}″  ${actionText(action,nick)}  ${zone?.name??''}` : `${activity!.at} 秒 · ${activity!.at?'双方调动':'开局部署'}` : plan?.preset ? '开局站位 · '+plan.preset : '开局站位'}</span>
      {events && <><button onClick={()=>setHidden(!hidden)} aria-expanded={!hidden}>{hidden?'显示地图':'收起地图'}</button>
        <button className="open-replay" onClick={onOpen}>走位回放 <span aria-hidden="true">↗</span></button></>}
    </div>
    {(!events || !hidden) && <button className="live-field" aria-label={events?'放大战术图，回看走位':'打开战术图布阵'} onClick={onOpen}>
      <TacticalMap compact map={map} pieces={pieces} routes={routes} activity={activity} moving={moving}/>
    </button>}
    {!events && <div className="map-legend">
      <span className="orange">● T 进攻</span><span className="cyan">■ CT 防守</span>
      <span>编号对应阵容</span>
      <button onClick={onOpen}>图上布阵 <span aria-hidden="true">↗</span></button>
    </div>}
  </div>;
}
