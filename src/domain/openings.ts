import {defaultPosts} from './proPlay';
import {getZone, openingPath} from './maps';
import {getTactic} from './tactics';
import type {Decision, GameMap, Player, Role, Side} from './types';

const roles:Record<Side, Record<Role,number>>={
  T:{Entry:0,IGL:1,Rifler:2,Support:2,Anchor:2,AWPer:3,Lurker:4},
  CT:{Entry:0,Support:1,Anchor:1,Rifler:2,AWPer:2,IGL:3,Lurker:4},
};

// Same ordering on the board and in seeded play, independent of the serialized fighter array.
export function deploymentOrder(players:Player[], ids:string[], side:Side){
  const rank=(id:string)=>roles[side][players.find(p=>p.id===id)!.role];
  return ids.slice().sort((a,b)=>rank(a)-rank(b)||(a<b?-1:a>b?1:0));
}

export function deployment(map:GameMap, tacticId:string, target:'A'|'B'|'adaptive', ids:string[],pro=false){
  const t=getTactic(tacticId), [crossA,crossB,overwatch]=map.holds!;
  const {siteA:a,siteB:b,laneA:x,laneB:y,mid:m,alternateA:u,alternateB:v}=map;
  let zones:string[];
  if(t.side==='CT'){
    zones=target==='A'?[a,crossA,b,overwatch,u]:target==='B'?[b,crossB,a,overwatch,v]:[a,crossA,b,overwatch,crossB];
    if(t.id==='aggressionA') zones=[x,a,b,overwatch,crossA];
    if(t.id==='aggressionB') zones=[y,b,a,overwatch,crossB];
    if(t.id==='midContest') zones=[m,a,b,overwatch,crossB];
    if(t.id==='earlyInfo') zones=[x,a,b,overwatch,y];
    if(t.id==='retake') zones=[crossA,crossB,map.ctSpawn,overwatch,map.ctSpawn];
    // Nuke keeps a Ramp player above the lower site. The player can
    // contest Trophy or retreat down the ramp after contact.
    if(map.id==='nuke'&&['standard','fastRotate','passive','stackB'].includes(t.id))
      zones=zones.map(z=>z===crossB?y:z);
    // A late B split comes through Arch. It isn't a third B defender's post.
    if(map.id==='inferno' && t.id==='stackB') zones=[b,crossB,a,overwatch,y];
    if(pro&&target==='adaptive'&&['standard','fastRotate'].includes(t.id))zones=defaultPosts(map);
  } else if(t.id==='default') zones=[x,m,y,x,y];
  else if(t.id==='midControl') zones=[m,m,u,v,m];
  else if(t.id==='lurk') zones=[x,y,m,u,v];
  else {
    // Contact calls are unresolved until the seeded side choice. Do not predict that draw.
    if(target==='adaptive') return {};
    const lane=target==='A'?x:y, flank=target==='A'?u:v, decoy=target==='A'?y:x;
    zones=t.fake?[decoy,lane,lane,flank,decoy]:t.split?[lane,lane,lane,flank,flank]:[lane,lane,lane,lane,lane];
  }
  return Object.fromEntries(ids.map((id,i)=>[id,zones[i]])) as Record<string,string>;
}

export function validatePositions(map:GameMap, decision:Decision, side:Side, ids:string[]){
  for(const orders of [decision.positions,decision.via]){
    if(orders===undefined) continue;
    if(!orders||typeof orders!=='object'||Array.isArray(orders)) throw new Error('站位指令格式错误');
    for(const [id,zone] of Object.entries(orders)){
      if(!ids.includes(id)) throw new Error('只能配置本队首发站位');
      if(zone===''&&orders===decision.positions) continue;
      if(getZone(map,zone).site==='neutral') throw new Error('不能布置在出生点');
    }
  }
  for(const [id,via] of Object.entries(decision.via??{})){
    const goal=decision.positions?.[id];
    if(!map.holds || !goal || via===goal) throw new Error('途经点需要独立的目标区域');
    const path=openingPath(map,side==='T'?map.tSpawn:map.ctSpawn,goal,via);
    if(new Set(path.zones).size!==path.zones.length) throw new Error('途经点导致重复绕行');
  }
}
