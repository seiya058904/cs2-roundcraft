import {useId} from 'react';
import type {GameMap, RoundEvent} from '../domain/types';
import {EVENT_LABELS, equipmentLabel} from '../labels';
import {layouts, type Marker, type Route, type mapActivity} from './mapProjection';

export type Nick = (id?: string) => string;
type Activity = ReturnType<typeof mapActivity>;
type Props = {
  map: GameMap; pieces: Marker[]; routes: Route[]; activity?: Activity;
  focus?: string; onAssign?: (zone: string) => void; moving?: boolean;
};
const sideClass = (side:string) => side === 'T' ? 'side-t' : 'side-ct';

export function actionText(event: RoundEvent, nick: Nick) {
  const actor = event.actor ? nick(event.actor) : '';
  const victim = event.target ? nick(event.target) : '';
  if (event.kind === 'pickup' && event.detail.item==='bomb') return `${actor} 拾取炸弹`;
  if (event.kind === 'kill') return `${actor}  ${event.weapon ? equipmentLabel(event.weapon) : '击杀'}  ›  ${victim}`;
  if (event.kind === 'damage') return `${actor} 命中 ${victim}  −${event.damage}`;
  return `${actor} ${EVENT_LABELS[event.kind]}`.trim();
}

export function TacticalMap({map,pieces,routes,activity,focus,onAssign,moving}: Props) {
  const uid = useId();
  const points = new Map(map.zones.map((zone, i) => [zone.id, layouts[map.id][i]]));
  const point = (id: string) => points.get(id)!;
  const edges = map.zones.flatMap((zone, i) => zone.paths.filter(p => zone.id < p.to)
    .map(p => <path key={zone.id + p.to} d={`M${layouts[map.id][i]} L${point(p.to)}`}/>));
  const paths = new Map<string, {from:string;to:string;side:string;highlight:boolean}>();
  for (const route of routes) {
    route.zones.slice(1).forEach((to,i) => {
      const from = route.zones[i], key = from + to + route.side;
      if (!points.has(from) || !points.has(to) || from === to) return;
      if (!paths.has(key) || route.id === focus) paths.set(key, {from,to,side:route.side,highlight:route.id === focus});
    });
  }
  const action = activity?.action, impact = action?.zone, shooter = activity?.shooter;
  const target = impact && points.has(impact) && (action.kind === 'kill' || action.kind === 'damage') ? impact : undefined;
  const offsets = new Map<string, number[]>();
  for (const [id, [x,y]] of points) {
    for (const side of ['T','CT']) {
      const group = pieces.filter(p => p.zone === id && p.side === side).sort((a,b) => a.slot - b.slot);
      group.forEach((p,i) => offsets.set(p.id,[x + (i - (group.length-1)/2)*19, y + (side === 'T' ? 19 : -19)]));
    }
  }
  return <svg className={`tac-map ${moving?'in-motion':''}`} viewBox="0 0 540 300" role={onAssign?'group':'img'} aria-label={`${map.name} 区域战术图`}>
    <defs>
      <pattern id={uid+'-grid'} width="18" height="18" patternUnits="userSpaceOnUse">
        <path d="M18 0H0V18" fill="none" stroke="var(--line)" strokeWidth=".8"/>
        <path d="M0 0h2v2H0z" fill="var(--line-strong)"/>
      </pattern>
      <pattern id={uid+'-stripes'} width="6" height="6" patternTransform="rotate(35)" patternUnits="userSpaceOnUse">
        <rect width="2" height="6" fill="currentColor" opacity=".35"/>
      </pattern>
      <g id={uid+'-roads'}>{edges}</g>
    </defs>
    <rect width="540" height="300" fill={`url(#${uid}-grid)`}/>
    <path className="map-corners" d="M8 22V8H22M518 8H532V22M532 278V292H518M22 292H8V278"/>
    <g fill="none" strokeLinejoin="round">
      <use href={'#'+uid+'-roads'} stroke="var(--bg)" strokeWidth="25"/>
      <use href={'#'+uid+'-roads'} stroke="var(--line-strong)" strokeWidth="21"/>
      <use href={'#'+uid+'-roads'} stroke="var(--surface-3)" strokeWidth="18"/>
      <use href={'#'+uid+'-roads'} stroke="var(--subtle)" opacity=".55" strokeDasharray="3 5"/>
    </g>
    {[...paths].map(([key,{from,to,side,highlight}]) => {
      const [x,y] = point(from), [a,b] = point(to);
      return <g key={key} className={`map-route ${sideClass(side)} ${highlight?'focused':''}`} opacity={focus && !highlight ? .35 : 1}>
        <path d={`M${x} ${y}L${a} ${b}`} stroke="var(--side)" strokeWidth={highlight ? 5 : 3}/>
        <path transform={`translate(${(x+a)/2} ${(y+b)/2}) rotate(${Math.atan2(b-y,a-x)*180/Math.PI})`} d="M7 0L-5 -6V6Z" fill="var(--side-strong)" stroke="var(--bg)" strokeWidth="1.5"/>
      </g>;
    })}
    {target && shooter && points.has(shooter) && shooter !== target &&
      <path key={action!.id} className="map-shot" d={`M${point(shooter)}L${point(target)}`}/>}
    {map.zones.map(zone => {
      const id = zone.id, [x,y] = point(id);
      const site = id === map.siteA || id === map.siteB;
      const spawn = id === map.tSpawn ? 'T' : id === map.ctSpawn ? 'CT' : undefined;
      const enabled = onAssign && zone.site !== 'neutral';
      const selected = pieces.some(p => p.zone === id && p.id === focus);
      const effect = activity?.effects.get(id);
      const flags = [activity?.bomb === id ? 'C4' : activity?.dropped === id ? '掉包' : '',effect?.type === 'smoke'?'烟':effect?'火':''].filter(Boolean);
      const outline = site ? 'M-50 -20H32L50 -6V26H-33L-50 12Z' : 'M-43 -17H32L43 -6V17H-43Z';
      return <g key={id} transform={`translate(${x} ${y})`} data-zone={id}
        className={`map-zone ${site?'site':''} ${spawn?sideClass(spawn):''} ${selected?'focused':''} ${enabled?'assignable':''} ${target===id?'impact':''}`}
        role={enabled?'button':undefined} tabIndex={enabled?0:undefined} aria-label={enabled?`布置到${zone.name}`:undefined}
        onClick={enabled?()=>onAssign(id):undefined} onKeyDown={enabled?e=>{
          if (e.key === 'Enter' || e.key === ' ') {e.preventDefault();onAssign(id);}
        }:undefined}>
        <path className="map-room" d={outline}/>
        {site && <path d={outline} fill={`url(#${uid}-stripes)`}/>}
        {target===id && <path className="impact-ring" d="M-50 -9V-21H-38M38 21H50V9M-50 9V21H-38M38 -21H50V-9"/>}
        <text className="map-name" x={flags.length ? -9 : 0} y="5">{spawn ? spawn+' 出生' : zone.name}</text>
        {flags.length>0 && <g transform="translate(43 0)">
          <rect x="-16" y="-9" width="32" height="18" fill="var(--gold)" rx="3"/>
          <text className="map-flag" y="5">{flags.join(' ')}</text>
        </g>}
        {enabled && <rect x="-47" y="-27" width="94" height="54" fill="transparent"/>}
      </g>;
    })}
    {pieces.map(p => {
      const pos = offsets.get(p.id);
      if (!pos) return null;
      return <g key={p.id} className={`map-piece ${sideClass(p.side)}`} data-player={p.id} data-at={p.zone}
        style={{transform:`translate(${pos[0]}px,${pos[1]}px)`}} opacity={focus && p.id !== focus ? .6 : 1}>
        {p.id === focus && <circle r="12" fill="none" stroke="var(--text)" strokeWidth="2"/>}
        {p.side==='CT'?<rect x="-9" y="-9" width="18" height="18" rx="4"/>:<circle r="10"/>}
        <text y="5">{p.slot}</text>
        {p.bomb && <path d="M-4 10H4L0 15Z" fill="var(--gold)"/>}
      </g>;
    })}
  </svg>;
}
