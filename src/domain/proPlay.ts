import reference from '../data/pro-reference.json' with {type:'json'};
import type {Fighter, GameMap, MapId, Side} from './types';
import {getZone,shortestPath} from './maps';
import {clamp} from './random';

// Observations are pooled by map, never by player or by team. A post is only
// useful if the current route graph actually contains the line of fire.
export const sampleFor=(id:MapId)=>reference[id];
const postedAngles=new WeakMap<GameMap,Map<string,string>>();
export function watchLine(map:GameMap,zone:string){
    let angles=postedAngles.get(map);
    if(!angles){
        angles=new Map();
        for(const [key] of reference[map.id].holds){
            const [from,to]=String(key).split('>').map(i=>map.zones[Number(i)]);
            if(from&&to&&!angles.has(from.id)&&from.sightlines.some(l=>l.to===to.id))angles.set(from.id,to.id);
        }
        postedAngles.set(map,angles);
    }
    return angles.get(zone);
}

// Two anchors, their second guns and a rotator. Keep the side distribution
// explicit, even if the five most common observed positions were all on B.
const posts:Record<MapId,number[]>={
    dust2:[4,7,3,13,20],mirage:[17,2,3,10,18],inferno:[18,20,3,4,15],
    nuke:[14,16,3,15,5],ancient:[21,7,3,11,8],anubis:[7,19,3,14,10],cache:[2,13,3,15,18],
};
export const defaultPosts=(m:GameMap)=>posts[m.id].map(i=>m.zones[i].id);

// Derive a window, not a scripted contact. Manual paths and rushes are never
// held back. On a slower call the entry pair clears first and the lurker trails.
export function approach(map:GameMap,id:string,pace:number,roll:number){
    const s=reference[map.id],rush=id.startsWith('fast'),jitter=Math.round((roll-.5)*26);
    const go=rush?pace+4:clamp(Math.round(s.plantTime-15+(pace-35)*.84+jitter),28,92);
    const probe=clamp(Math.round(s.firstKill-6+(pace-35)*.55+jitter*.7),8,go-4);
    return {go,probe,rush};
}
export function stagingPoint(map:GameMap,path:string[]){
    const options=path.slice(0,-1);
    // Prefer a common early position on the actual route. Do not take a
    // shortcut via a different lane to reach the heatmap maximum.
    const preferred=reference[map.id].attack.map(([key])=>map.zones[Number(key)].id);
    return options.find(z=>preferred.includes(z))??options[0];
}
export function flightTime(m:GameMap,from:string,to:string,item:string){
    const a=getZone(m,from).point!,b=getZone(m,to).point!;
    const span=Math.hypot(a[0]-b[0],a[1]-b[1]);
    if(item==='smoke')return clamp(Math.round(reference[m.id].smokeFlight*span/330),1,4);
    return span<110?1:2;
}
export type ThrowPlan={item:string,zone:string,reason:string};
export function canThrow(map:GameMap,from:string,to:string){
    const a=getZone(map,from),b=getZone(map,to);
    // A route cannot serve as a line-up across the floors of Nuke.
    if(a.lower!==b.lower)return false;
    return from===to||a.sightlines.some(l=>l.to===to)||shortestPath(map,from,to).seconds<=13;
}
export function earlyTarget(map:GameMap,side:Side,rank:number){
    const seen=reference[map.id],spots=side==='T'?seen.attackSmoke:seen.defenseHE;
    return map.zones[Number(spots[rank]?.[0]??spots[0][0])].id;
}
export function coverThrow(map:GameMap,f:Fighter,entry:string,retake:boolean,used:Set<string>):ThrowPlan|undefined{
    const site=getZone(map,entry),stock=f.equipment.utility;
    const key=(kind:string,zone:string)=>f.team+':'+kind+':'+zone;
    const goals=[...site.sightlines.map(l=>l.to),entry].filter(z=>z!==f.zone&&canThrow(map,f.zone,z));
    const active=retake?'回防':'进点';
    for(const item of ['flash','fire','he','smoke']){
        if(!stock.includes(item))continue;
        // Keep a route to the objective. Utility behind it isolates the
        // supporting gun instead of always smoking the bomb.
        const target=item==='flash'?[entry]:goals.filter(z=>z!==entry&&!getZone(map,z).paths.some(p=>p.to===f.zone&&item==='smoke'));
        const zone=target.find(z=>z!==f.zone&&!used.has(key(item,z))&&canThrow(map,f.zone,z));
        if(zone)return {zone,item,reason:active+({flash:'配合闪',fire:'清近点',he:'压制架枪位',smoke:'封支援线'}[item]??'')};
    }
}
