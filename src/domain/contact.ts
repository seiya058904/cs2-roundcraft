import type {Fighter,GameMap,Player,RoundEvent,Weapon,Zone} from './types';
import {clamp} from './random';
import {getZone} from './maps';

type Range=Zone['range'];
// A hit is a landed shot, not an entire magazine. The factors approximate
// damage falloff across the three range bands used by the round ledger.
export function shot(gun:Weapon,range:Range,aim:number,victim:Fighter,roll:number){
    const scoped=gun.category==='awp', pistol=gun.category==='pistol';
    const headChance=scoped?.065:clamp(.23+(aim-75)/420+(pistol?.07:0)-(range==='long'?.035:0),.13,.4);
    const part=roll<headChance?'head':roll>.90?'leg':roll>.70?'stomach':'chest';
    const armored=part!=='leg'&&victim.equipment.armor>0&&(part!=='head'||victim.equipment.helmet);
    const mult=part==='head'?(gun.id==='M4A1-S'?3.47:4):part==='leg'?.75:part==='stomach'?1.25:1;
    const drop=scoped?.012:pistol||gun.category==='smg'?.11:.04;
    const factor=1-drop*(range==='long'?2:range==='mid'?1:0);
    return {part,armored,amount:gun.damage*mult*factor*(armored?gun.penetration:1)};
}

// Utility targets follow named positions on each chart. Both the mid denial
// and the two site isolations are selected before querying any enemy state.
// A throw can cover an angle even if nobody happens to be holding it.
const screens:Record<GameMap['id'],[number,number,number]>={
    dust2:[18,8,13], mirage:[17,11,10], inferno:[11,16,22], nuke:[16,19,15],
    ancient:[9,20,11], anubis:[19,17,15], cache:[14,19,15],
};
export function setPlay(map:GameMap,f:Fighter,now:number,go:number,hold:boolean){
    const a=f.zone===map.laneA||f.zone===map.alternateA;
    const b=f.zone===map.laneB||f.zone===map.alternateB;
    const mid=f.zone===map.mid;
    if(f.side==='T'&&(a||b||mid)&&now>=go-4&&now<=go+4){
        const zone=map.zones[screens[map.id][mid?2:a?0:1]].id;
        if(zone!==f.zone) return {item:'smoke',zone,reason:mid?'封锁中路架枪位':'封锁回防枪线'};
    }
    if(f.side==='CT'&&!hold&&now>=10&&now<=17&&(f.zone===map.siteA||f.zone===map.siteB)){
        const lane=f.zone===map.siteA?map.laneA:map.laneB;
        if(getZone(map,f.zone).sightlines.some(l=>l.to===lane))
            return {item:f.equipment.utility.includes('fire')?'fire':'smoke',zone:lane,reason:'延缓入口提速'};
    }
}

// Facing is estimated from contact, nearby cover and the defender's awareness.
// A player partially turning away loses one tick. Durations use [at, until).
export function blindDuration(thrower:Player,observer:Player,cover:number,ready:boolean,roll:number){
    const exposed=clamp(.80+(thrower.attributes.utility-observer.attributes.gameSense)/230-cover*.29-(ready?.17:0),.24,.9);
    if(roll>exposed+.15)return 0;
    if(roll>exposed*.67)return 1;
    return roll<exposed*.22?3:2;
}

export function flashHelper(events:readonly RoundEvent[],kill:RoundEvent){
    // Search only the events preceding this kill, including same-second events.
    for(let i=events.indexOf(kill)-1;i>=0;i--){
        const e=events[i];
        if(e.at<kill.at-5)break;
        if(e.kind==='blind'&&e.target===kill.target&&e.actor!==kill.actor&&e.at<=kill.at&&Number(e.detail.until)>kill.at)return e;
    }
}
