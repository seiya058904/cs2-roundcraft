import {useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode} from 'react';
import {snapshotAt} from '../domain/replay';
import {mapForRound} from '../domain/maps';
import {TACTICS} from '../domain/tactics';
import {STRATEGY_LABELS, type StrategyStyle} from '../domain/battlePlan';
import type {Decision, GameMap, RoundResult, Series, Side, TeamIndex} from '../domain/types';
import {SIDE_LABELS} from '../labels';
import {combatLog,FILTERS,type Filter} from './combatLog';
import { mapActivity, markers, openingReport, previewOrders, detours, replayStops} from './mapProjection';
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
  const {routes,preset}=previewOrders(map,match,own,side,draft);
  const [showSight,setShowSight]=useState(true);
  const [zoom,setZoom]=useState(false);
  const [names,setNames]=useState(true);
  const chosen = routes.find(r=>r.id===focus)!;
  function assign(to?:string) {
    const positions = {...draft.positions};
    if (to) positions[focus] = to;
    else delete positions[focus];
    const via={...draft.via};
    delete via[focus];
    setDraft({...draft,positions,via});
  }
  const alternatives = map.holds&&chosen.manual?detours(map,side,chosen.zone):[];
  const close=draft.stances?.[focus]==='close';
  const autoClose=side==='CT'&&!draft.stances?.[focus]&&preset==='近点埋伏';
  const tactic = draft.strategy ?? draft.tactic;
  const zone = map.zones.find(z=>z.id===chosen.zone)!;
  const sight = zone.sightlines.map(line=>zoneName(map,line.to)+'（'+({close:'近',mid:'中',long:'远'})[line.range]+'）'+(line.through?'经'+zoneName(map,line.through):''));
  return <Room title="图上布阵" subtitle={`${map.name} · ${team.name} · ${SIDE_LABELS[side]}`} onClose={onClose}>
    <div className={`room-content ${sideClass(side)}`}>
      <div className="room-field">
        <div className="field-info"><b>{nick(focus)}</b><span>{chosen.seconds ? chosen.zones.map(id=>zoneName(map,id)).join(' → ') : '点选地图，指定开局站位'}</span>
          {chosen.seconds>0 && <strong>约 {chosen.seconds} 秒</strong>}</div>
        <div className={zoom?'chart-window zoomed':'chart-window'}>
          <TacticalMap map={map} hideLabels={!names} pieces={routes} routes={routes} focus={focus} onAssign={assign}
            sight={showSight&&!close&&!autoClose&&chosen.seconds?zone.id:undefined}/>
        </div>
        <div className="coverage-note"><b>{zone.name}</b>
          {!chosen.seconds ? '自动站位将在回合开始时确定。' :
            close ? '到位 4 秒后只观察本区。' :
            autoClose ? '到位 4 秒后仅看本区，持狙时保持常规枪线。' :
            sight.length ? '常规枪线可看向 '+sight.join('、') : '常规枪线仅覆盖本区。'}
        </div>
        <div className="room-tools">
          <button aria-pressed={showSight} disabled={close||autoClose} onClick={()=>setShowSight(!showSight)}>枪线 {showSight&&!close&&!autoClose?'开':'关'}</button>
          <button aria-pressed={names} onClick={()=>setNames(!names)}>点位名</button>
          <button aria-pressed={zoom} onClick={()=>setZoom(!zoom)}>{zoom?'全图':'放大'}</button>
          <button disabled={!draft.positions?.[focus]} onClick={()=>assign()}>此人跟随战术</button>
          <button disabled={!routes.some(r=>r.manual)} onClick={()=>setDraft({...draft,positions:undefined,via:undefined})}>重置站位</button>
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
        <div className="order-head"><b>{preset??'开局分配'}</b><span>已指定 {routes.filter(r=>r.manual).length} / 5</span></div>
        <div className="room-lineup">{routes.map(r=>
          <button key={r.id} aria-pressed={r.id===focus} onClick={()=>setFocus(r.id)}>
            <b>{r.slot}</b><span>{nick(r.id)}</span><small>{r.manual&&<i aria-label="已指定"/>}{r.seconds ? zoneName(map,r.zone) : '跟随战术'}</small>
          </button>)}</div>
        <div className="route-select">
          {map.holds&&<label>途经点<select value={draft.via?.[focus]??''} disabled={!alternatives.length} onChange={e=>{
            const via={...draft.via};
            if(e.target.value)via[focus]=e.target.value;
            else delete via[focus];
            setDraft({...draft,via});
          }}>
            <option value="">{chosen.manual?'最短路线':'先在图上指定目标'}</option>
            {alternatives.map(z=><option key={z.id} value={z.id}>{z.name} · 共 {z.seconds} 秒</option>)}
          </select></label>}
          <label>架点方式<select value={draft.stances?.[focus]??''} onChange={e=>{
            const stances={...draft.stances};
            if(e.target.value)stances[focus]=e.target.value as 'close'|'standard';
            else delete stances[focus];
            setDraft({...draft,stances});
          }}><option value="">由战术决定</option><option value="standard">常规枪线</option><option value="close">近角埋伏</option></select></label>
        </div>
        <p className="fine">{!map.holds&&'旧局保留原有点位，雷达路线为示意。'}箭头指向开局目标，白虚线连接可交火的位置。预计用时不含等待和交火。手动站位沿用至换边或换图。</p>
      </section>
    </div>
    <footer className="room-footer"><span>应用后切到手动，确认后再执行回合。</span>
      <button className="primary" onClick={()=>onApply(draft)}>应用布阵</button></footer>
  </Room>;
}

type ReviewProps = BaseProps & {round:RoundResult;limit:number;startId?:string;onPlan?:()=>void};

export function MapReview({match,own,nick,onClose,round,limit,startId,onPlan}:ReviewProps) {
  const map = mapForRound(round);
  const events = useMemo(()=>round.events.slice(0,limit+1),[round,limit]);
  const [filter,setFilter]=useState<Filter>('key');
  const log=useMemo(()=>combatLog(map,round,events,nick),[map,round,events,nick]);
  const moments=log.catalog[filter];
  const orders = useMemo(()=>events.at(-1)?.kind==='roundEnd' ? openingReport(round,own) : [],[events,round,own]);
  const stops = useMemo(()=>{
    const frames = new Set(replayStops(events));
    for (const order of orders) {
      if(order.outcome)frames.add(events.indexOf(order.outcome));
      if(order.checkpoint)frames.add(events.indexOf(order.checkpoint));
    }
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
  const [zoom,setZoom]=useState(false);
  const [names,setNames]=useState(true);
  const [delay,setDelay] = useState(420);
  const frame = useMemo(()=>snapshotAt(round,stops[index]),[round,stops,index]);
  const activity = mapActivity(frame.events,frame.fighters,focus,round.initial.find(f=>f.hasBomb)?.id);
  const {action,shooter,at} = activity;
  const current = frame.events.at(-1);
  const source = shooter && shooter !== action?.zone ? zoneName(map,shooter) : undefined;
  const field=useRef<HTMLDivElement>(null);
  // On stacked layouts the picker can sit a full viewport below the action.
  const showField=()=>field.current?.closest('dialog')?.scrollTo({top:0,behavior:'instant'});
  const jump=(event:RoundResult['events'][number])=>{
    const kill=event.kind==='damage'&&event.hpAfter===0?events.find(e=>e.kind==='kill'&&e.causes.includes(event.id)):undefined;
    const dest=events.indexOf(kill??event);
    seek(stops.findIndex(i=>i>=dest));
    showField();
  };
  const seek = (i:number) => {setPlaying(false);setIndex(i);};
  useEffect(()=>{
    if (!playing) return;
    if (index >= end) {setPlaying(false);return;}
    const timer = setTimeout(()=>setIndex(i=>i+1),delay);
    return ()=>clearTimeout(timer);
  },[playing,index,end,delay]);
  return <Room title="走位回放" subtitle={`${map.name} · R${round.number} · ${events.at(-1)?.kind==='roundEnd'?'全回合':'截至已播进度'}`} onClose={onClose}>
    <div className="room-content">
      <div className="room-field" ref={field}>
        <div className="field-info"><b>{at} 秒</b><span>{action ? (at>action.at ? action.at+'″  ' : '')+actionText(action,nick) : at ? '双方调动' : '开局部署'}</span>
          <strong>{source && source+' → '}{zoneName(map,action?.zone)}</strong></div>
        <div className={zoom?'chart-window zoomed':'chart-window'}>
          <TacticalMap map={map} hideLabels={!names} pieces={markers(frame.fighters,match.teams)} routes={activity.routes} focus={focus} activity={activity} moving={playing}/>
        </div>
        <div className="replay-belt">
          <span>{[activity.bomb?'已下包 · '+zoneName(map,activity.bomb):activity.dropped?'掉包 · '+zoneName(map,activity.dropped):'',
            ...[...activity.effects].map(([id,e])=>zoneName(map,id)+' '+((e.gapUntil??0)>at?'破烟':(e.type==='smoke'?'烟':'火')+' '+(e.until-at)+'秒'))].filter(Boolean).join(' / ')
            ||(focus?'虚线为已走路线，实线为当前移动':'点选队员追踪路线')}</span>
          <button aria-pressed={names} onClick={()=>setNames(!names)}>点位名</button>
          <button aria-pressed={zoom} onClick={()=>setZoom(!zoom)}>{zoom?'全图':'放大'}</button>
        </div>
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
      <section className="room-aside replay-aside">
        <h3>选手轨迹 <small>点选追踪</small></h3>
        <div className="track-teams">{([own,1-own] as TeamIndex[]).map(team=>
          <div key={team} className={`room-lineup ${sideClass(round.sides[team])}`}>
            <strong>{match.teams[team].name} · {frame.alive[team]} 人</strong>
            {match.teams[team].startingFive.map((id,i)=>{
              const f = frame.fighters.find(f=>f.id===id)!;
              return <button key={id} aria-pressed={focus===id} className={f.alive?'':'eliminated'} onClick={()=>{setFocus(focus===id?undefined:id);showField();}}>
                <b>{i+1}</b><span>{nick(id)}</span><small>{f.alive?(f.blindedUntil>at?'闪白 · ':'')+f.hp:'阵亡'}</small>
              </button>;
            })}
          </div>)}</div>
        {current&&log.details.has(current.id)&&<div className="event-facts">
          <b>{actionText(current,nick)}</b>
          <span>{log.details.get(current.id)}</span>
          {current.detail.launch&&<button onClick={()=>jump(events.find(e=>e.id===current.detail.launch)!)}>看出手</button>}
          {current.kind==='launch'&&events.some(e=>e.detail.launch===current.id)&&<button onClick={()=>jump(events.find(e=>e.detail.launch===current.id)!)}>看落点</button>}
        </div>}
        <p className="trace-note">{focus ? <><b>{nick(focus)}</b> · {activity.track.map(id=>zoneName(map,id)).join(' → ') || '出生点'}
          {activity.departure!==undefined && <span className="travel-clock">第 {activity.departure} 秒出发{activity.arrival!==undefined && ` · 第 ${activity.arrival} 秒抵达 ${zoneName(map,activity.track.at(-1))}`}</span>}</> :
          '编号对应队内顺序。箭头显示移动或架枪方向，虚线标示投掷。'}</p>
      </section>
    </div>
    {orders.length>0 && <section className="moment-list" aria-label="布阵执行">
      <strong>布阵执行</strong>
      {orders.map(({id,zone,outcome,checkpoint,note})=><div key={id} className="order-jump">
        {checkpoint&&<button onClick={()=>{setFocus(id);seek(stops.indexOf(events.indexOf(checkpoint)));showField();}}>
          途经 {zoneName(map,checkpoint.zone)} <time>{checkpoint.at} 秒</time>
        </button>}
        <button aria-pressed={focus===id} onClick={()=>{
          setFocus(id);
          seek(outcome?stops.indexOf(events.indexOf(outcome)):end);showField();
        }}>{nick(id)} → {zoneName(map,zone)} <time>{note}</time></button>
      </div>)}
    </section>}
    <div className="review-tools">
      <select aria-label="筛选回放事件" value={filter} onChange={e=>setFilter(e.target.value as Filter)}>
        {(Object.keys(FILTERS) as Filter[]).map(key=><option key={key} value={key}>{FILTERS[key]} · {log.catalog[key].length}</option>)}
      </select>
      <span>已播 · {log.catalog.kills.length} 杀　{log.headshots} 爆头　{log.utilityDamage} 道具伤害</span>
    </div>
    <section className={`moment-list review-list ${filter}`} aria-label={`已播${FILTERS[filter]}`}>
      {moments.length ? moments.map(e=>
        <button key={e.id} aria-pressed={current?.id===e.id} onClick={()=>jump(e)}>
          <time>{e.at} 秒</time> {log.label(e)??actionText(e,nick)} {filter!=='grenades'&&zoneName(map,e.zone)}
          {filter!=='key'&&<small>{log.details.get(e.id)}</small>}
        </button>) : <span>当前进度暂无{FILTERS[filter]}</span>}
    </section>
    <footer className="room-footer"><span>{map.holds?'仅回看已播事件，关闭后回到原进度。':'旧局保留原有点位和计时，路线为示意。'}</span>
      {onPlan && <button onClick={onPlan}>布置下一回合</button>}</footer>
  </Room>;
}
