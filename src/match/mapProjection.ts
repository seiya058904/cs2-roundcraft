import {openingPath,getZone} from '../domain/maps';
import {deployment, deploymentOrder} from '../domain/openings';
import {getTactic} from '../domain/tactics';
import {resolveBattlePlan} from '../domain/battlePlan';
import type {Decision,Series,Point,Fighter, GameMap, MapId, RoundEvent, RoundResult, Side, Team, TeamIndex} from '../domain/types';

// Frozen matches keep their original board.
const legacyLayouts: Record<MapId, Point[]> = {
  dust2:   [[268,259],[275,36],[138,35],[457,54],[130,169],[462,209],[270,173],[195,103],[375,120],[57,101],[133,235]],
  mirage:  [[261,260],[258,34],[70,63],[462,102],[57,233],[472,220],[261,175],[175,101],[367,175],[124,167],[280,102],[379,36]],
  inferno: [[274,260],[310,37],[61,85],[467,115],[183,144],[440,227],[288,193],[57,168],[429,42],[143,237],[288,106],[166,37]],
  nuke:    [[234,260],[207,101],[65,81],[472,62],[57,233],[400,167],[255,176],[150,167],[336,89],[231,34],[479,235]],
  ancient: [[266,259],[271,35],[58,85],[470,74],[65,216],[466,220],[269,167],[164,133],[374,140],[163,39]],
  anubis:  [[256,259],[226,34],[59,75],[471,73],[57,166],[471,221],[247,166],[164,100],[366,193],[143,232],[359,100]],
  cache:   [[267,260],[267,35],[71,63],[477,82],[63,218],[472,224],[267,128],[153,129],[382,148],[267,194],[372,41]],
};

export function location(map:GameMap,id:string):Point{
  const zone=getZone(map,id);
  if(zone.point) return zone.point;
  const [x,y]=legacyLayouts[map.id][map.zones.indexOf(zone)];
  return [x*640/540,y*456/300];
}
export function segment(map:GameMap,from:string,to:string):Point[]{
  const edge=getZone(map,from).paths.find(p=>p.to===to);
  return edge?[location(map,from),...edge.bends??[],location(map,to)]:[];
}
export function along(points:Point[],fraction:number){
  const distances=points.slice(1).map(([x,y],i)=>Math.hypot(x-points[i][0],y-points[i][1]));
  let left=distances.reduce((a,b)=>a+b,0)*fraction;
  for(const [i,d] of distances.entries()){
    if(d>0 && (left<=d || i===distances.length-1)){
      const [x,y]=points[i],dx=points[i+1][0]-x,dy=points[i+1][1]-y;
      return {x:x+dx*left/d,y:y+dy*left/d,angle:Math.atan2(dy,dx)*180/Math.PI};
    }
    left-=d;
  }
  return {x:points[0][0],y:points[0][1],angle:0};
}

export type Marker = {id: string; side: Side; slot: number; zone: string; bomb?: boolean};
export type Route = {zones: string[]; side: Side; id: string; progress?:number; history?:boolean};

export function openingRoutes(map: GameMap, team: Team, side: Side, positions: Record<string,string> = {}, via:Record<string,string>={}, defaults:Record<string,string>={}) {
  const spawn = side === 'T' ? map.tSpawn : map.ctSpawn;
  return team.startingFive.map((id, i) => {
    const goal=positions[id] || defaults[id] || spawn;
    const path=openingPath(map,spawn,goal,positions[id]?via[id]:undefined);
    return {id, side, slot:i+1, zone:goal, manual:Boolean(positions[id]), ...path};
  });
}

// Preview only decisions known before purchases. No opponent orders or RNG reads.
export function previewOrders(map:GameMap, series:Series, own:TeamIndex, side:Side, decision?:Decision){
  const team=series.teams[own], current=series.mapStates.at(-1)!;
  let defaults:Record<string,string>={};
  let preset=decision?.tactic;
  const effect=current.effects[own], round=current.rounds.length+1;
  if(effect?.kind==='position' && effect.expiresAfterRound>=round){
    preset=(side==='T'?'split':'stack')+effect.site;
  } else if(decision?.strategy){
    preset=round===1||round===13
      ? resolveBattlePlan({...decision},side,'pistol',current.rounds,own,false).tactic
      : undefined;
  }
  if(map.holds && preset && getTactic(preset).side===side){
    defaults=deployment(map,preset,getTactic(preset).site,deploymentOrder(series.players,team.startingFive,side));
  }
  return {routes:openingRoutes(map,team,side,decision?.positions,decision?.via,defaults),
    preset:preset&&map.holds ? getTactic(preset).name:undefined};
}

export function detours(map:GameMap, side:Side, goal:string){
  const spawn=side==='T'?map.tSpawn:map.ctSpawn;
  const direct=openingPath(map,spawn,goal);
  return map.zones.flatMap(z=>{
    if(z.site==='neutral'||direct.zones.includes(z.id)) return [];
    const path=openingPath(map,spawn,goal,z.id);
    if(new Set(path.zones).size!==path.zones.length) return [];
    return [{...z,seconds:path.seconds}];
  }).sort((a,b)=>a.seconds-b.seconds);
}

/** Report only events actually in the ledger. A death or recovery order is
 * evidence, while an uncompleted arrival alone doesn't prove why it failed. */
export function openingReport(round: RoundResult, team: TeamIndex) {
  return Object.entries(round.decisions[team].positions ?? {}).filter(([,zone])=>zone).map(([id,zone])=>{
    const arrival=round.events.find(e=>e.kind==='position'&&e.actor===id&&e.zone===zone);
    const death=round.events.find(e=>e.kind==='kill'&&e.target===id);
    const recovery=round.events.find(e=>e.kind==='info'&&e.actor===id&&e.detail.recoverBomb);
    const via=round.decisions[team].via?.[id];
    const checkpoint=via&&round.events.find(e=>e.kind==='position'&&e.actor===id&&e.zone===via);
    const outcome=arrival??death??recovery??round.events.at(-1);
    const note=arrival?arrival.at+' 秒抵达':death?death.at+' 秒阵亡':recovery?recovery.at+' 秒转去收包':'回合结束时未到达';
    return {id,zone,arrival,checkpoint,outcome,note};
  });
}

export function markers(fighters: readonly Fighter[], teams: readonly Team[]): Marker[] {
  return fighters.filter(f => f.alive).map(f => ({
    id: f.id, side: f.side, slot: teams[f.team].startingFive.indexOf(f.id) + 1, zone: f.zone, bomb: f.hasBomb,
  }));
}

const keyEvents = new Set(['kill','plant','defuseStart','defuseStop','defuse','explode','timerEnd','roundEnd']);
const actions = new Set([...keyEvents,'blind','smoke','fire','flash','he','damage','pickup','extinguish']);

// Collapse quiet bookkeeping, but give every key event its own stop, even within one second.
// The last stop must be the exact visible prefix, including when opened mid-animation.
export function replayStops(events: readonly RoundEvent[]) {
  const stops = [-1];
  events.forEach((event, i) => {
    const previous = events[stops[stops.length - 1]];
    if (event.kind === 'damage' && event.hpAfter === 0 && events[i+1]?.kind==='kill' && events[i+1].causes.includes(event.id)) return; // Step straight to the kill.
    if (actions.has(event.kind)) stops.push(i);
    else if (event.at > 0 && ['position','move'].includes(event.kind)) {
      if (previous?.at === event.at && !actions.has(previous.kind)) stops[stops.length - 1] = i;
      else stops.push(i);
    }
  });
  if (stops.at(-1) !== events.length - 1) stops.push(events.length - 1);
  return stops;
}

export function mapActivity(events: readonly RoundEvent[], fighters: readonly Fighter[], focus?: string, carrier?: string) {
  const at = events.at(-1)?.at ?? 0;
  const moving = new Map<string, Route>();
  const track: string[] = [];
  const effects = new Map<string, {type: 'smoke'|'fire'; until: number; gapUntil?:number}>();
  const blind=new Map<string,number>();
  let utility:RoundEvent|undefined;
  let bomb: string | undefined, dropped: string | undefined;
  let departure: number | undefined, arrival: number | undefined;
  let action: RoundEvent | undefined;
  let shooter: string | undefined;
  const positions = new Map<string,string>();
  for (const e of events) {
    if (e.kind === 'position' && e.actor && e.zone) {
      moving.delete(e.actor);
      positions.set(e.actor,e.zone);
      if (e.actor === focus) {
        track.push(e.zone);
        if (e.at>0) arrival=e.at;
      }
    }
    if (e.kind === 'move' && e.actor && e.zone && typeof e.detail.to === 'string') {
      if (e.actor===focus) departure ??= e.at;
      const f = fighters.find(f => f.id === e.actor);
      if (f) moving.set(f.id,{id:f.id,side:f.side,zones:[e.zone,e.detail.to],
        progress:Math.min(.95,(at-e.at)/Math.max(1,Number(e.detail.travelSeconds)||1))});
    }
    if (e.kind === 'kill' && e.target) {
      moving.delete(e.target);
      if (carrier === e.target) { dropped = e.zone; carrier = undefined; }
    }
    if (e.kind === 'pickup' && e.detail.item === 'bomb') { carrier = e.actor; dropped = undefined; }
    if (e.kind === 'plant') { bomb = e.zone; carrier = dropped = undefined; }
    if (e.kind === 'defuse' || e.kind === 'explode') bomb = undefined;
    if(e.kind==='blind'&&e.target)blind.set(e.target,Number(e.detail.until));
    if(e.zone && ['smoke','flash','he','fire'].includes(e.kind))utility=e;
    if(e.zone && e.kind==='he' && e.detail.gapUntil){
      const effect=effects.get(e.zone);
      if(effect?.type==='smoke')effect.gapUntil=Number(e.detail.gapUntil);
    }
    if (e.zone && e.kind === 'smoke') effects.set(e.zone,{type:'smoke',until:e.at + 18});
    if (e.zone && e.kind === 'fire') {
      const active = effects.get(e.zone);
      if (active?.type !== 'smoke' || active.until <= e.at) effects.set(e.zone,{type:'fire',until:Number(e.detail.until??e.at+7)});
    }
    if (actions.has(e.kind) && e.kind !== 'roundEnd') {
      action = e;
      // Use the shooter's last confirmed position at impact, never their later location.
      shooter = e.actor && (e.kind === 'kill' || e.kind === 'damage') && !['HE','fire'].includes(e.weapon ?? '')
        ? positions.get(e.actor) : undefined;
    }
  }
  for (const [zone,effect] of effects) if (effect.until <= at) effects.delete(zone);
  if (action && at - action.at > 2) { action = undefined; shooter = undefined; }
  // The terminal frame has no pending movement, even for a survivor still en route.
  if(events.at(-1)?.kind==='roundEnd') moving.clear();
  const routes = [...moving.values()].filter(r => fighters.some(f => f.id === r.id && f.alive));
  const followed = fighters.find(f => f.id === focus);
  if (followed && track.length > 1) routes.push({id:followed.id, side:followed.side, zones:track,history:true});
  if(utility&&utility.at!==at)utility=undefined;
  return {routes,track,departure,arrival,effects,bomb,dropped,action,shooter,at,blind,utility};
}

export function keyMoments(events: readonly RoundEvent[]) {
  return events.filter(e => keyEvents.has(e.kind) && e.kind !== 'roundEnd');
}
