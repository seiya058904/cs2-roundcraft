import {memo, useId} from 'react';
import {frame,labels,labelScale,markerAt,splitLevel,tracks,fireLanes,lowerOffset} from './radarLayout';
import {getZone} from '../domain/maps';
import type {GameMap, Point, RoundEvent} from '../domain/types';
import {EVENT_LABELS, equipmentLabel} from '../labels';
import {along,location,segment,type Marker,type Route,type mapActivity} from './mapProjection';

export type Nick = (id?: string) => string;
type Activity = ReturnType<typeof mapActivity>;
type Props = {
  map: GameMap; pieces: Marker[]; routes: Route[]; activity?: Activity;
  focus?: string; onAssign?: (zone: string) => void; moving?: boolean;
  sight?:string; compact?:boolean; preview?:boolean; inspect?:string; hideLabels?:boolean;
};
const sideClass = (side:string) => side === 'T' ? 'side-t' : 'side-ct';

export function actionText(event: RoundEvent, nick: Nick) {
  const actor = event.actor ? nick(event.actor) : '';
  const victim = event.target ? nick(event.target) : '';
  if (event.kind === 'pickup' && event.detail.item==='bomb') return `${actor} 拾取炸弹`;
  if (event.kind === 'blind') return `${actor} 闪白 ${victim}`;
  if (event.kind === 'damage') return `${actor} ${event.weapon?equipmentLabel(event.weapon):''} › ${victim} −${event.damage} HP`;
  if (event.kind === 'kill') return `${actor}  ${event.weapon ? equipmentLabel(event.weapon) : '击杀'}  ›  ${victim}`;
  return `${actor} ${EVENT_LABELS[event.kind]}`.trim();
}

const line=(points:Point[])=>'M'+points.join('L');

const charts=import.meta.glob<string>('../assets/radars/*.png',{eager:true,import:'default',query:'?url'});
const imageFor=(id:string)=>charts['../assets/radars/'+id+'.png'];
const isSite=(map:GameMap,id:string)=>id===map.siteA||id===map.siteB;
const Blueprint=memo(function Blueprint({map,uid}:{map:GameMap;uid:string}){
  if(!map.holds){
    // Older match ledgers have different routes and fewer positions.
    return <g aria-hidden="true" className="old-chart">
      {map.zones.map(z=><g key={z.id}>
        {z.paths.filter(p=>z.id<p.to).map(p=><path key={p.to} d={line(segment(map,z.id,p.to))}/>)}
        <circle cx={location(map,z.id)[0]} cy={location(map,z.id)[1]} r="19"/>
      </g>)}
    </g>;
  }
  return <g className="radar-ground" aria-hidden="true">
    <image href={imageFor(map.id)} width="1024" height="1024"/>
    {splitLevel(map)&&<>
      <defs><clipPath id={uid+'-cut'}><rect x="1040" y="260" width="382" height="545"/></clipPath></defs>
      <g clipPath={'url(#'+uid+'-cut)'}>
        <image x={lowerOffset} href={imageFor('nuke-lower')} width="1024" height="1024"/>
      </g>
      <path d="M1036 200V846" fill="none" stroke="var(--line-strong)" strokeWidth="3" strokeDasharray="10 12"/>
      <text className="deck-label" x="142" y="263">上层 · A</text>
      <text className="deck-label" x="1218" y="243">下层 · B</text>
    </>}
  </g>;
});

function Arrows({map,routes,focus,moving}:Pick<Props,'map'|'routes'|'focus'|'moving'>){
  const paths=new Map<string,{from:string;to:string;route:Route}>();
  for(const route of routes)route.zones.slice(1).forEach((to,i)=>{
    const from=route.zones[i],key=from+'>'+to+route.side;
    if(!paths.has(key)||route.id===focus) paths.set(key,{route,from,to});
  });
  const k=labelScale(map);
  return <g>{[...paths].sort((a,b)=>Number(a[1].route.id===focus)-Number(b[1].route.id===focus)).map(([key,{from,to,route}])=>{
    const parts=tracks(map,from,to),highlight=route.id===focus;
    const d=parts.map(line).join('');
    const progress=route.progress??0;
    const bead=progress>0 && parts.length?along(parts[parts.length===2&&progress>=.5?1:0],parts.length===2?(progress*2)%1:progress):null;
    return <g key={key} className={`map-route ${sideClass(route.side)} ${highlight?'focused':''} ${route.history?'past':''}`}
      opacity={focus&&!highlight ? .39 : 1}>
      <path d={d} className="route-under"/>
      <path d={d} className="route-line"/>
      {moving&&!route.history&&<path key={route.zones.at(-1)} d={d} className="route-flow"/>}
      {parts.map((points,i)=>{
        const {x,y,angle}=along(points,.54);
        return <path key={i} transform={`translate(${x} ${y}) rotate(${angle}) scale(${k})`} d="M9 0L-6 -7V7Z" fill="var(--side-strong)" stroke="var(--bg)" strokeWidth="1.6"/>;
      })}
      {bead&&<circle cx={bead.x} cy={bead.y} r={6*k} stroke="var(--side)" strokeWidth="3" fill="var(--text)"/>}
    </g>;
  })}</g>;
}

function lineOfFire(map:GameMap,from:string,to:string) {
  return fireLanes(map,from,to).map(line).join('');
}

export function TacticalMap({map,pieces,routes,activity,focus,onAssign,moving,sight,compact,preview,inspect,hideLabels}: Props) {
  const uid=useId(), positions=labels(map),k=labelScale(map);
  const action=activity?.action,shooter=activity?.shooter;
  const target=action&&(action.kind==='kill'||action.kind==='damage')?action.zone:undefined;
  const utility=activity?.utility;
  const origin=utility?.detail.origin;
  const landing=utility?.zone;
  const selected=inspect??pieces.find(p=>p.id===focus)?.zone;
  const angles=sight?getZone(map,sight).sightlines:[];
  const offsets=new Map<string,Point>();
  const groups=new Map<string,Marker[]>();
  for(const p of pieces){
    const key=p.zone+p.side;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key)!.push(p);
  }
  const [left,top,width,height]=frame(map);
  for(const group of groups.values()){
    const [x,y]=markerAt(map,group[0].zone);
    const half=group.length*11*k;
    const cx=Math.max(left+half,Math.min(x,left+width-half));
    const cy=Math.max(top+15*k,Math.min(y+(group[0].side==='T'?20:-20)*k,top+height-15*k));
    group.sort((a,b)=>a.slot-b.slot);
    group.forEach((p,i)=>offsets.set(p.id,[cx+(i-(group.length-1)/2)*22*k,cy]));
  }
  return <svg className={`tac-map ${map.holds?'calibrated':''} ${moving?'in-motion':''} ${compact?'inset-map':''}`} viewBox={frame(map).join(' ')}
    role={onAssign?'group':'img'} aria-label={`${map.name} 区域战术图`}>
    <Blueprint map={map} uid={uid}/>
    {!preview&&<>
      {angles.map(a=><path key={a.to} className="sight-line" d={lineOfFire(map,sight!,a.to)}/>)}
      <Arrows map={map} routes={routes} focus={focus} moving={moving}/>
      {landing&&utility&&<g key={utility.id} className={'nade '+utility.kind}>
        {typeof origin==='string'&&origin!==landing&&getZone(map,origin).lower===getZone(map,landing).lower&&
          <path d={line([markerAt(map,origin),markerAt(map,landing)])}/>}
        <circle transform={`translate(${markerAt(map,landing)})`} r={21*k}/>
      </g>}
      {target&&shooter&&shooter!==target&&<path key={action!.id} className="map-shot" d={lineOfFire(map,shooter,target)}/>}
    </>}
    {map.zones.map((zone,i)=>{
      const id=zone.id, site=isSite(map,id),spawn=id===map.tSpawn?'T':id===map.ctSpawn?'CT':undefined;
      if(preview&&!site&&!spawn)return null;
      const enabled=onAssign&&zone.site!=='neutral';
      const effect=activity?.effects.get(id), watched=angles.some(a=>a.to===id);
      const bomb=activity?.bomb===id?'C4':activity?.dropped===id?'掉包':'';
      const important=selected===id||target===id||shooter===id||effect||bomb;
      const show=site||spawn||important||(!compact&&!hideLabels);
      if(!show&&!enabled)return null;
      const [x,y]=markerAt(map,id),[u,v]=positions[i];
      const label=spawn?spawn:site?(id===map.siteA?'A':'B'):zone.label??zone.name;
      const offset=x!==u||y!==v;
      return <g key={id}>
        {show&&offset&&<path d={`M${x} ${y}L${u} ${v}`} className="pin-leader"/>}
        {show&&offset&&<circle cx={x} cy={y} r="6" className="pin-dot"/>}
        {effect&&<circle cx={x} cy={y} r={32*k} className={'area-effect '+effect.type+((effect.gapUntil??0)>activity!.at?' gap':'')}/>}
        {target===id&&<circle cx={x} cy={y} r={26*k} className="impact-ring"/>}
        <g transform={`translate(${u} ${v}) scale(${k})`} data-zone={id}
          className={`map-zone ${site?'site':''} ${spawn?sideClass(spawn):''} ${selected===id?'focused':''} ${enabled?'assignable':''} ${target===id?'impact':''} ${watched?'watched':''}`}
          role={enabled?'button':undefined} tabIndex={enabled?0:undefined} aria-label={enabled?`${inspect?'查看':'布置到'}${zone.name}`:undefined}
          onClick={enabled?()=>onAssign(id):undefined} onKeyDown={enabled?e=>{
            if(e.key==='Enter'||e.key===' '){e.preventDefault();onAssign(id);}
          }:undefined}>
          <title>{zone.name}</title>
          <rect className="map-room" x={site?-16:-31} y={site?-17:-13} width={site?32:62} height={site?34:26} rx="6"/>
          {show&&<text className="map-name" y={site?10:6}>{label}</text>}
          {(effect||bomb)&&<g transform="translate(24 -19)">
            <rect x="-20" y="-11" width="40" height="21" fill="var(--gold)" rx="4"/>
            <text className="map-flag" y="5">{bomb||((effect!.gapUntil??0)>activity!.at?'破烟':(effect!.type==='smoke'?'烟':'火')+(effect!.until-activity!.at))}</text>
          </g>}
          {enabled&&<rect x="-35" y="-19.5" width="70" height="39" fill="transparent"/>}
        </g>
      </g>;
    })}
    {pieces.map(p=>{
      const pos=offsets.get(p.id)!;
      return <g key={p.id} className={`map-piece ${sideClass(p.side)}`} data-player={p.id} data-at={p.zone}
        transform={`translate(${pos}) scale(${k})`} opacity={focus&&p.id!==focus ? .68 : 1}>
        {activity&&(activity.blind.get(p.id)??0)>activity.at&&<circle className="flashed" r="15" fill="none"/>}
        {p.id===focus&&<circle r="14" fill="none" stroke="var(--text)" strokeWidth="2"/>}
        {p.side==='CT'?<rect x="-10" y="-10" width="20" height="20" rx="3"/>:<circle r="11"/>}
        <text y="6">{p.slot}</text>
        {p.bomb&&<path d="M-6 10H6L0 16Z" fill="var(--gold)" stroke="var(--bg)"/>}
      </g>;
    })}
  </svg>;
}
