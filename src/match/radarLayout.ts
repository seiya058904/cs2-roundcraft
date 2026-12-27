import type {GameMap,Point} from '../domain/types';
import {getMap,getZone,shortestPath} from '../domain/maps';
import {location,segment} from './mapProjection';

// Viewports trim only empty margins. World coordinates keep the same scale on both axes.
const frames:Record<GameMap['id'],[number,number,number,number]>={
  dust2:[0,-14,1024,1052],mirage:[55,106,940,814],inferno:[8,24,1016,974],
  nuke:[0,182,1430,690],ancient:[60,20,884,982],anubis:[72,-8,897,1040],cache:[-12,110,1036,820],
};
export const frame=(map:GameMap):[number,number,number,number]=>frames[map.id];
export const splitLevel=(map:GameMap)=>map.id==='nuke';
export const lowerOffset=580;
function place([x,y]:Point,lower?:boolean):Point{return [x+(lower?lowerOffset:0),y]}
export function markerAt(map:GameMap,id:string):Point {
  return place(location(map,id),getZone(getMap(map.id),id).lower);
}

// A single physical transfer is drawn at two matching stairheads. Never draw
// an arrow through the gap between the drawings, including during scrubbing.
export function tracks(map:GameMap,from:string,to:string):Point[][]{
  if(!map.holds){
    // These old edges have only a start and end. Fit their drawing to real
    // corridors without creating intermediate events or changing arrival time.
    if(!getZone(map,from).paths.some(p=>p.to===to))return [];
    const chart=getMap(map.id);
    const ids=shortestPath(chart,from,to).zones;
    const parts:Point[][]=[];
    for(let i=1;i<ids.length;i++) for(const piece of tracks(chart,ids[i-1],ids[i])){
      const last=parts.at(-1),tip=last?.at(-1);
      if(last&&tip&&tip[0]===piece[0][0]&&tip[1]===piece[0][1])last.push(...piece.slice(1));
      else parts.push(piece);
    }
    return parts;
  }
  const path=segment(map,from,to);
  const a=getZone(map,from),b=getZone(map,to);
  if(!path.length)return [];
  if(a.lower===b.lower) return [path.map(p=>place(p,a.lower))];
  const cut=a.lower?path.length-2:1;
  return [path.slice(0,cut+1).map(p=>place(p,a.lower)),path.slice(cut).map(p=>place(p,b.lower))];
}

// Gunfire follows the exposed edge of each area. A transfer between floors
// uses the paired ramp markers rather than a line through the other floor.
export function fireLanes(map:GameMap,from:string,to:string):Point[][]{
  // An old engagement without a matching modern angle gets the impact
  // marker only. Never invent a connecting line through a wall or floor.
  if(!map.holds){
    const chart=getMap(map.id);
    return getZone(chart,from).sightlines.some(s=>s.to===to)?fireLanes(chart,from,to):[];
  }
  const zone=getZone(map,from);
  if(zone.lower!==getZone(map,to).lower)return tracks(map,from,to);
  const ray=zone.sightlines.find(s=>s.to===to)?.ray;
  return [ray?ray.map(p=>place(p,zone.lower)):[markerAt(map,from),markerAt(map,to)]];
}

// The upper rooms directly above decon share only a few metres. Keep their
// names outside the tight cluster and lead them back to the exact anchor.
const nukeLabels:Point[]=[
  [199,567],[865,444],[605,526],[1155,555],[454,538],[591,360],[578,784],[353,621],
  [737,799],[736,611],[1282,466],[344,454],[437,365],[419,704],[592,701],
  [840,696],[704,435],[769,528],[1135,433],[1310,555],[1195,645],[1109,739],[1317,739],
];
const cache=new WeakMap<GameMap,Point[]>();
export function labelScale(map:GameMap){
  return splitLevel(map)?1.85:1.58;
}

// Labels can move around a crowded doorway. Navigation and team markers
// always use the fixed radar position, never the offset label coordinates.
export function labels(map:GameMap):Point[]{
  if(!map.holds){
    const chart=getMap(map.id), pins=labels(chart);
    return map.zones.map(z=>pins[chart.zones.indexOf(getZone(chart,z.id))]);
  }
  if(splitLevel(map))return nukeLabels;
  const saved=cache.get(map);
  if(saved)return saved;
  const result:Point[]=[];
  const [left,top,w,h]=frame(map),k=labelScale(map);
  const reachX=70*k,reachY=39*k;
  const offsets:Point[]=[];
  for(let i=-12;i<=12;i++)for(let j=-12;j<=12;j++) offsets.push([i*10,j*10]);
  offsets.sort(([x,y],[a,b])=>Math.hypot(x,y)-Math.hypot(a,b));
  for(const z of map.zones){
    const [x,y]=markerAt(map,z.id);
    const min=z.lower?1040:left,max=splitLevel(map)&&!z.lower?1030:left+w;
    const step=offsets.find(([dx,dy])=>x+dx>=min+reachX/2&&x+dx<=max-reachX/2&&y+dy>=top+reachY/2&&y+dy<=top+h-reachY/2
      &&result.every(([u,v])=>Math.abs(x+dx-u)>=reachX||Math.abs(y+dy-v)>=reachY));
    result.push(step?[x+step[0],y+step[1]]:[x,y]);
  }
  cache.set(map,result);
  return result;
}
