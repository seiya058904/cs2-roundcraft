import {shortestPath} from '../domain/maps';
import type {Fighter, GameMap, MapId, RoundEvent, RoundResult, Side, Team, TeamIndex} from '../domain/types';

// Original schematic coordinates in maps.ts zone order. All connections come from the engine.
export type Point = [number, number];
export const layouts: Record<MapId, Point[]> = {
  dust2:   [[268,259],[275,36],[138,35],[457,54],[130,169],[462,209],[270,173],[195,103],[375,120],[57,101],[133,235]],
  mirage:  [[261,260],[258,34],[70,63],[462,102],[57,233],[472,220],[261,175],[175,101],[367,175],[124,167],[280,102],[379,36]],
  inferno: [[274,260],[310,37],[61,85],[467,115],[183,144],[440,227],[288,193],[57,168],[429,42],[143,237],[288,106],[166,37]],
  nuke:    [[234,260],[207,101],[65,81],[472,62],[57,233],[400,167],[255,176],[150,167],[336,89],[231,34],[479,235]],
  ancient: [[266,259],[271,35],[58,85],[470,74],[65,216],[466,220],[269,167],[164,133],[374,140],[163,39]],
  anubis:  [[256,259],[226,34],[59,75],[471,73],[57,166],[471,221],[247,166],[164,100],[366,193],[143,232],[359,100]],
  cache:   [[267,260],[267,35],[71,63],[477,82],[63,218],[472,224],[267,128],[153,129],[382,148],[267,194],[372,41]],
};

export type Marker = {id: string; side: Side; slot: number; zone: string; bomb?: boolean};
export type Route = {zones: string[]; side: Side; id: string};

export function openingRoutes(map: GameMap, team: Team, side: Side, positions: Record<string,string> = {}) {
  const spawn = side === 'T' ? map.tSpawn : map.ctSpawn;
  return team.startingFive.map((id, i) => {
    const zone = map.zones.find(z => z.id === positions[id] && z.site !== 'neutral');
    const path = shortestPath(map, spawn, zone?.id ?? spawn);
    return {id, side, slot: i + 1, zone: zone?.id ?? spawn, ...path};
  });
}

/** Reaching an assigned zone is observable. Never infer the reason for a detour. */
export function openingReport(round: RoundResult, team: TeamIndex) {
  return Object.entries(round.decisions[team].positions ?? {}).filter(([,zone])=>zone).map(([id,zone])=>({
    id,zone,arrival:round.events.find(e=>e.kind==='position' && e.actor===id && e.zone===zone),
  }));
}

export function markers(fighters: readonly Fighter[], teams: readonly Team[]): Marker[] {
  return fighters.filter(f => f.alive).map(f => ({
    id: f.id, side: f.side, slot: teams[f.team].startingFive.indexOf(f.id) + 1, zone: f.zone, bomb: f.hasBomb,
  }));
}

const keyEvents = new Set(['kill','plant','defuseStart','defuseStop','defuse','explode','timerEnd','roundEnd']);
const actions = new Set([...keyEvents,'smoke','fire','flash','he','damage','pickup','extinguish']);

// Collapse quiet bookkeeping, but give every key event its own stop, even within one second.
// The last stop must be the exact visible prefix, including when opened mid-animation.
export function replayStops(events: readonly RoundEvent[]) {
  const stops = [-1];
  events.forEach((event, i) => {
    const previous = events[stops[stops.length - 1]];
    if (event.kind === 'damage' && event.hpAfter === 0) return; // Step straight to the kill.
    if (keyEvents.has(event.kind)) stops.push(i);
    else if (actions.has(event.kind) || (event.at > 0 && ['position','move'].includes(event.kind))) {
      if (previous?.at === event.at && !keyEvents.has(previous.kind)) stops[stops.length - 1] = i;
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
  const effects = new Map<string, {type: 'smoke'|'fire'; until: number}>();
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
      if (f) moving.set(f.id,{id:f.id,side:f.side,zones:[e.zone,e.detail.to]});
    }
    if (e.kind === 'kill' && e.target) {
      moving.delete(e.target);
      if (carrier === e.target) { dropped = e.zone; carrier = undefined; }
    }
    if (e.kind === 'pickup' && e.detail.item === 'bomb') { carrier = e.actor; dropped = undefined; }
    if (e.kind === 'plant') { bomb = e.zone; carrier = dropped = undefined; }
    if (e.kind === 'defuse' || e.kind === 'explode') bomb = undefined;
    if (e.zone && e.kind === 'smoke') effects.set(e.zone,{type:'smoke',until:e.at + 18});
    if (e.zone && e.kind === 'fire') {
      const active = effects.get(e.zone);
      if (active?.type !== 'smoke' || active.until <= e.at) effects.set(e.zone,{type:'fire',until:e.at + 7});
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
  const routes = [...moving.values()].filter(r => fighters.some(f => f.id === r.id && f.alive));
  const followed = fighters.find(f => f.id === focus);
  if (followed && track.length > 1) routes.push({id:followed.id, side:followed.side, zones:track});
  return {routes,track,departure,arrival,effects,bomb,dropped,action,shooter,at};
}

export function keyMoments(events: readonly RoundEvent[]) {
  return events.filter(e => keyEvents.has(e.kind) && e.kind !== 'roundEnd');
}
