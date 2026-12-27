import {useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode} from 'react';
import {snapshotAt} from '../domain/replay';
import {getMap} from '../domain/maps';
import {TACTICS} from '../domain/tactics';
import {STRATEGY_LABELS, type StrategyStyle} from '../domain/battlePlan';
import type {Decision, GameMap, RoundResult, Series, Side, TeamIndex} from '../domain/types';
import {SIDE_LABELS} from '../labels';
import {keyMoments, mapActivity, markers, openingReport, openingRoutes, replayStops} from './mapProjection';
import {TacticalMap, actionText, type Nick} from './TacticalMap';

const zoneName = (map: GameMap, id?: string) => map.zones.find(z=>z.id===id)?.name;
const sideClass = (side: Side) => side === 'T' ? 'side-t' : 'side-ct';

function Room({title,subtitle,children,onClose}: {title:string;subtitle:string;children:ReactNode;onClose:()=>void}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  },[]);
  return <dialog ref={ref} className="map-dialog" aria-label={title} data-lenis-prevent="" onCancel={onClose}>
    <header className="room-title"><h2>{title}</h2><span>{subtitle}</span><button onClick={onClose}>关闭</button></header>
    {children}
  </dialog>;
}

type BaseProps = {match:Series;own:TeamIndex;nick:Nick;onClose:()=>void};
type PlanProps = BaseProps & {map:GameMap;side:Side;decision:Decision;onApply:(d:Decision)=>void};

export function MapPlan({match,own,nick,onClose,map,side,decision,onApply}:PlanProps) {
  const team = match.teams[own];
  const [draft,setDraft] = useState(decision);
  const [focus,setFocus] = useState(team.startingFive[0]);
  const routes = openingRoutes(map,team,side,draft.positions);
  const chosen = routes.find(r=>r.id===focus)!;
  function assign(to?:string) {
    const positions = {...draft.positions};
    if (to) positions[focus] = to;
    else delete positions[focus];
    setDraft({...draft,positions});
  }
  const tactic = draft.strategy ?? draft.tactic;
  const zone = map.zones.find(z=>z.id===chosen.zone)!;
  const sight = zone.sightlines.map(line=>zoneName(map,line.to)+'（'+({close:'近',mid:'中',long:'远'})[line.range]+'）');
  return <Room title="图上布阵" subtitle={`${map.name} · ${team.name} · ${SIDE_LABELS[side]}`} onClose={onClose}>
    <div className={`room-content ${sideClass(side)}`}>
      <div className="room-field">
        <div className="field-info"><b>{nick(focus)}</b><span>{chosen.seconds ? chosen.zones.map(id=>zoneName(map,id)).join(' → ') : '选中队员后，点亮色区域指定开局站位'}</span>
          {chosen.seconds>0 && <strong>约 {chosen.seconds} 秒</strong>}</div>
        <TacticalMap map={map} pieces={routes} routes={routes} focus={focus} onAssign={assign}/>
        <div className="coverage-note"><b>{zone.name}</b>
          {!chosen.seconds ? '跟随战术的队员从出生点出发。' :
            draft.stances?.[focus]==='close' ? '近角架点生效后只观察本区。' :
            sight.length ? '常规枪线可看向 '+sight.join('、') : '常规枪线仅覆盖本区。'}
        </div>
        <div className="room-tools">
          <button disabled={!draft.positions?.[focus]} onClick={()=>assign()}>此人跟随战术</button>
          <button disabled={!routes.some(r=>r.seconds)} onClick={()=>setDraft({...draft,positions:undefined})}>重置站位</button>
        </div>
      </div>
      <section className="room-aside">
        <label>开局战术<select value={tactic} onChange={e=>{
          const id = e.target.value;
          setDraft(Object.hasOwn(STRATEGY_LABELS,id)?{...draft,strategy:id as StrategyStyle}:{...draft,tactic:id,strategy:undefined});
        }}>
          {decision.strategy && <option value={decision.strategy}>{STRATEGY_LABELS[decision.strategy]}</option>}
          {TACTICS.filter(t=>t.side===side).map(t=><option value={t.id} key={t.id}>{t.name}</option>)}
        </select></label>
        <div className="room-lineup">{routes.map(r=>
          <button key={r.id} aria-pressed={r.id===focus} onClick={()=>setFocus(r.id)}>
            <b>{r.slot}</b><span>{nick(r.id)}</span><small>{r.seconds ? zoneName(map,r.zone) : '跟随战术'}</small>
          </button>)}</div>
        <p className="fine">时间按最短通路估算，未计等待和交火。指定站位沿用至换边或换图。</p>
      </section>
    </div>
    <footer className="room-footer"><span>应用后切到手动，确认后再执行回合。</span>
      <button className="primary" onClick={()=>onApply(draft)}>应用布阵</button></footer>
  </Room>;
}

type ReviewProps = BaseProps & {round:RoundResult;limit:number;startId?:string;onPlan?:()=>void};

export function MapReview({match,own,nick,onClose,round,limit,startId,onPlan}:ReviewProps) {
  const map = getMap(round.map);
  const events = useMemo(()=>round.events.slice(0,limit+1),[round,limit]);
  const moments = useMemo(()=>keyMoments(events),[events]);
  const orders = useMemo(()=>events.at(-1)?.kind==='roundEnd' ? openingReport(round,own) : [],[events,round,own]);
  const stops = useMemo(()=>{
    const frames = new Set(replayStops(events));
    for (const order of orders) if (order.arrival) frames.add(events.indexOf(order.arrival));
    return [...frames].sort((a,b)=>a-b);
  },[events,orders]);
  const end = stops.length-1;
  const [index,setIndex] = useState(()=>{
    if (!startId) return end;
    const start = stops.findIndex(i=>events[i]?.id===startId);
    return start>=0 ? start : end;
  });
  const [focus,setFocus] = useState<string>();
  const [playing,setPlaying] = useState(false);
  const [delay,setDelay] = useState(420);
  const frame = useMemo(()=>snapshotAt(round,stops[index]),[round,stops,index]);
  const activity = mapActivity(frame.events,frame.fighters,focus,round.initial.find(f=>f.hasBomb)?.id);
  const {action,shooter,at} = activity;
  const current = frame.events.at(-1);
  const source = shooter && shooter !== action?.zone ? zoneName(map,shooter) : undefined;
  const seek = (i:number) => {setPlaying(false);setIndex(i);};
  useEffect(()=>{
    if (!playing) return;
    if (index >= end) {setPlaying(false);return;}
    const timer = setTimeout(()=>setIndex(i=>i+1),delay);
    return ()=>clearTimeout(timer);
  },[playing,index,end,delay]);
  return <Room title="走位回放" subtitle={`${map.name} · R${round.number} · ${events.at(-1)?.kind==='roundEnd'?'全回合':'截至已播进度'}`} onClose={onClose}>
    <div className="room-content">
      <div className="room-field">
        <div className="field-info"><b>{at} 秒</b><span>{action ? (at>action.at ? action.at+'″  ' : '')+actionText(action,nick) : at ? '双方调动' : '开局部署'}</span>
          <strong>{source && source+' → '}{zoneName(map,action?.zone)}</strong></div>
        <TacticalMap map={map} pieces={markers(frame.fighters,match.teams)} routes={activity.routes} focus={focus} activity={activity} moving={playing}/>
        <div className="replay-seek">
          <input type="range" aria-label="走位回放进度" min={0} max={end} value={index} onChange={e=>seek(Number(e.target.value))}
            style={{'--progress':`${index/Math.max(1,end)*100}%`} as CSSProperties}/>
          <span>{at} / {events.at(-1)?.at ?? 0} 秒</span>
        </div>
        <div className="room-tools">
          <button disabled={index<=0} onClick={()=>seek(index-1)}>上一步</button>
          <button className="primary" disabled={!end} onClick={()=>{if(index>=end)setIndex(0);setPlaying(!playing);}}>
            {playing?'暂停':index>=end?'从头播放':'播放走位'}</button>
          <button disabled={index>=end} onClick={()=>seek(index+1)}>下一步</button>
          <select aria-label="走位播放节奏" value={delay} onChange={e=>setDelay(Number(e.target.value))}>
            <option value={850}>慢放</option><option value={420}>正常</option><option value={180}>快放</option>
          </select>
        </div>
      </div>
      <section className="room-aside">
        <h3>选手轨迹 <small>点选追踪</small></h3>
        <div className="track-teams">{([own,1-own] as TeamIndex[]).map(team=>
          <div key={team} className={`room-lineup ${sideClass(round.sides[team])}`}>
            <strong>{match.teams[team].name} · {frame.alive[team]} 人</strong>
            {match.teams[team].startingFive.map((id,i)=>{
              const f = frame.fighters.find(f=>f.id===id)!;
              return <button key={id} aria-pressed={focus===id} className={f.alive?'':'eliminated'} onClick={()=>setFocus(focus===id?undefined:id)}>
                <b>{i+1}</b><span>{nick(id)}</span><small>{f.alive?f.hp:'阵亡'}</small>
              </button>;
            })}
          </div>)}</div>
        <p className="trace-note">{focus ? <><b>{nick(focus)}</b> · {activity.track.map(id=>zoneName(map,id)).join(' → ') || '出生点'}
          {activity.departure!==undefined && <span className="travel-clock">第 {activity.departure} 秒出发{activity.arrival!==undefined && ` · 第 ${activity.arrival} 秒抵达${zoneName(map,activity.track.at(-1))}`}</span>}</> :
          '编号对应队内顺序。箭头表示移动方向，抵达后更新位置。'}</p>
      </section>
    </div>
    {orders.length>0 && <section className="moment-list" aria-label="布阵执行">
      <strong>布阵执行</strong>
      {orders.map(({id,zone,arrival})=><button key={id} aria-pressed={focus===id} onClick={()=>{
        setFocus(id);
        const arrivedAt = arrival ? events.indexOf(arrival) : limit;
        seek(stops.indexOf(arrivedAt));
      }}>{nick(id)} → {zoneName(map,zone)} <time>{arrival ? arrival.at+' 秒抵达' : '未到达'}</time></button>)}
    </section>}
    <section className="moment-list" aria-label="已播关键事件">
      {moments.length ? moments.map(e=>
        <button key={e.id} aria-pressed={current?.id===e.id} onClick={()=>seek(stops.indexOf(events.indexOf(e)))}>
          <time>{e.at} 秒</time> {actionText(e,nick)}
        </button>) : <span>暂无已播出的击杀或攻防节点</span>}
    </section>
    <footer className="room-footer"><span>仅回看已播事件，关闭后回到原进度。</span>
      {onPlan && <button onClick={onPlan}>布置下一回合</button>}</footer>
  </Room>;
}
