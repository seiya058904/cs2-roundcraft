import {equipmentLabel} from '../labels';
import {getZone} from '../domain/maps';
import type {GameMap,RoundEvent,RoundResult} from '../domain/types';
import {killFeed} from './feed';
import {keyMoments} from './mapProjection';

export const FILTERS={key:'关键事件',kills:'全部击杀',grenades:'投掷与效果',hits:'伤害明细'};
export type Filter=keyof typeof FILTERS;
const kind:Record<string,string>={smoke:'烟雾',he:'手雷',flash:'闪光',fire:'燃烧'};
const body:Record<string,string>={head:'头部',chest:'胸部',stomach:'腹部',leg:'腿部'};

// Only accept the already-revealed prefix. Consequences are linked by event
// IDs, including two simultaneous grenades and collateral damage from a blast.
export function combatLog(map:GameMap,round:RoundResult,events:RoundEvent[],nick:(id?:string)=>string){
  const byId=new Map(events.map(e=>[e.id,e]));
  const kills=killFeed(round,events);
  const direct=(e:RoundEvent)=>e.causes.map(id=>byId.get(id)).find(Boolean);
  const names=(id:string)=>getZone(map,id).name;
  const details=new Map<string,string>();
  const hits=events.filter(e=>e.kind==='damage');
  const throws=events.filter(e=>Object.hasOwn(kind,e.kind));
  for(const e of hits){
    const source=direct(e);
    const part=body[String(source?.detail.hitGroup)]??'';
    details.set(e.id,[part,`${e.hpBefore} → ${e.hpAfter} HP`].filter(Boolean).join(' · '));
  }
  for(const e of events)if(e.kind==='launch'){
    details.set(e.id,[names(String(e.detail.origin))+' → '+names(e.zone!),e.detail.reason,'飞行 '+(Number(e.detail.landAt)-e.at)+' 秒'].join(' · '));
  }
  for(const e of throws){
    const affected=events.filter(x=>x.causes.includes(e.id));
    const points=affected.filter(x=>x.kind==='damage').reduce((n,x)=>n+(x.damage??0),0);
    const blind=affected.filter(x=>x.kind==='blind').map(x=>nick(x.target)+' '+(Number(x.detail.until)-x.at).toFixed(1).replace(/\.0$/,'')+' 秒');
    const origin=typeof e.detail.origin==='string'?names(e.detail.origin)+' → ':'';
    const launch=byId.get(String(e.detail.launch));
    const info=[origin+names(e.zone!),e.detail.reason,launch&&launch.at+' 秒出手',points&&points+' 伤害',blind.length&&'闪白 '+blind.join('、'),
      e.detail.gapUntil&&'破烟 '+(Number(e.detail.gapUntil)-e.at)+' 秒',affected.some(x=>x.kind==='extinguish')&&'灭火'];
    details.set(e.id,info.filter(Boolean).join(' · '));
  }
  for(const k of kills){
    const hit=direct(byId.get(k.id)!);
    const duel=hit&&direct(hit);
    details.set(k.id,[duel?.detail.posted&&'预架',duel?.detail.lastSeen&&'追扫',k.headshot?'爆头':body[k.hitGroup??''],k.throughSmoke&&'穿烟',k.trade&&'补枪',
      k.flash&&nick(k.flash)+' 闪助',hit&&hit.hpBefore+' → 0 HP'].filter(Boolean).join(' · '));
  }
  const catalog:Record<Filter,RoundEvent[]>={key:keyMoments(events),kills:events.filter(e=>e.kind==='kill'),grenades:throws,hits};
  const utilityDamage=hits.reduce((sum,e)=>sum+(['HE','fire'].includes(e.weapon??'')?e.damage??0:0),0);
  function label(e:RoundEvent){
    if(e.kind==='damage')return nick(e.actor)+' '+equipmentLabel(e.weapon??'')+' › '+nick(e.target)+' −'+e.damage;
    if(kind[e.kind])return nick(e.actor)+' · '+kind[e.kind];
  }
  return {catalog,details,label,utilityDamage,headshots:kills.filter(k=>k.headshot).length};
}
