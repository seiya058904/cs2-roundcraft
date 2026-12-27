/** Offline analysis, deliberately separate from browser and from the random stream.
 * Input: .extract from parse-pro.py or public 8 Hz replay JSON, plus pinned atlas. */
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {MAPS} from '../src/domain/maps.ts';
import sources from '../docs/pro-demo-sources.json';
import radars from '../src/assets/radars/sources.json';

const dir=process.argv[2]??'artifacts/pro';
type Pos={x:number,y:number,z:number};
type Kind='he'|'flash'|'smoke'|'molotov';
interface Replay {
 meta:{map:string,tickRate:number};
 rounds:{number:number,freezeEndTick:number,endTick:number,winner:string}[];
 frames:{t:number,p:number[][]}[];
 damages:{tick:number,weapon:string,health:number,attackerTeam:number,victimTeam:number}[];
 flashes?:{tick:number,duration:number,teamFlash:boolean}[];
 kills:{tick:number,killer:number|string,victim:number|string,killerTeam:number,victimTeam:number,headshot:boolean,throughSmoke:boolean}[];
 bomb:{tick:number,type:string,site?:string,pos:Pos}[];
 throws:{tick:number,type:Kind,player:number,team:number}[];
 effects:{startTick:number,player:number,type:Kind,pos:Pos}[];
}
const result:Record<string,unknown>={};
const count=(xs:string[])=>{
 const counts=new Map<string,number>();
 for(const x of xs)counts.set(x,(counts.get(x)??0)+1);
 return [...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'en'));
};
const median=(xs:number[])=>{
 const a=xs.slice().sort((u,v)=>u-v);
 return a.length?Math.round(5*(a[(a.length-1)>>1]+a[a.length>>1]))/10:0;
};
const diff=(a:number,b:number)=>Math.abs((a-b+540)%360-180);
const games=[];
for(const m of MAPS){
 const {posX,posY,scale}=radars.files.find(f=>f.id===m.id)!.calibration;
 const toRadar=(x:number,y:number)=>[(x-posX)/scale,(posY-y)/scale];
 // Avoid inferring Nuke floors from overlapping XY coordinates alone.
 const near=(x:number,y:number,z?:number)=>{
   const [a,b]=toRadar(x,y);
   let best=Infinity,idx=-1;
   for(const [i,zone] of m.zones.entries()){
     if(m.id==='nuke'&&z!==undefined&&zone.lower!==(z<-495))continue;
     const [u,v]=zone.point!,d=(a-u)**2+(b-v)**2;
     if(d<best){best=d;idx=i}
   }
   return idx;
 };
 let heDamage=0,fireDamage=0,blindRounds=0,blinds=0,rounds=0,kills=0,headshots=0,smokeKills=0,ct=0,pistols=0,pistolCT=0,frames=0,defuses=0,plantsA=0,retakes=0,reposts=0;
 const earlyT:string[]=[],earlyCT:string[]=[],angles:string[]=[],first:number[]=[],trades:number[]=[],plants:number[]=[];
 const opens:number[]=[],smokes:string[]=[],defense:string[]=[],rotations:number[]=[],executes:number[]=[],flight:number[]=[];
 const utility={smoke:0,flash:0,he:0,molotov:0},turns:string[]=[],corridors:string[]=[];
 for(const s of sources.filter(s=>s.id===m.id)){
   const raw=s.input==='dem';
   const file=join(dir,raw?s.key+'-'+s.id+'.dem':s.key+'-0.bin');
   const bytes=readFileSync(file);
   assert.equal(createHash('sha256').update(bytes).digest('hex'),s.sha256,s.key);
   const j:Replay=JSON.parse((raw?readFileSync(file.replace('.dem','.extract')):bytes).toString());
   assert.equal(j.meta.map,'de_'+m.id);assert.equal(j.meta.tickRate,64);
   const before=rounds;
   for(const r of j.rounds){
     const t=r.freezeEndTick,last=r.endTick;
     assert.ok(t>0&&last>t&&['CT','T'].includes(r.winner),s.key+' round '+r.number);
     const inRound=(e:{tick:number})=>e.tick>=t&&e.tick<=last;
     const rows=j.frames.filter(f=>f.t>=t&&f.t<=last);
     assert.ok(rows.length>0);
     frames+=rows.length;
     const at=(tick:number)=>(rows.find(f=>f.t>=tick)??rows.at(-1)!).p;
     rounds++;ct+=Number(r.winner==='CT');
     if(r.number===1||r.number===13){pistols++;pistolCT+=Number(r.winner==='CT')}
     for(const d of j.damages.filter(inRound)){
       if(d.victimTeam===d.attackerTeam||![2,3].includes(d.attackerTeam)||![2,3].includes(d.victimTeam))continue;
       if(['hegrenade','HE Grenade'].includes(d.weapon))heDamage+=d.health;
       if(['inferno','molotov','Incendiary Grenade','Molotov'].includes(d.weapon))fireDamage+=d.health;
     }
     if(j.flashes){
       blindRounds++;
       blinds+=j.flashes.filter(e=>inRound(e)&&!e.teamFlash&&e.duration>=1).length;
     }
     const deaths=j.kills.filter(e=>inRound(e)&&[2,3].includes(e.killerTeam)&&[2,3].includes(e.victimTeam)&&e.killerTeam!==e.victimTeam);
     kills+=deaths.length;
     if(deaths.length)first.push((deaths[0].tick-t)/64);
     for(let i=0;i<deaths.length;i++){
       const d=deaths[i];
       if(d.headshot)headshots++;if(d.throughSmoke)smokeKills++;
       const a=deaths.slice(0,i).reverse().find(k=>k.killer===d.victim&&k.victimTeam===d.killerTeam&&d.tick-k.tick<=320);
       if(a)trades.push((d.tick-a.tick)/64);
     }
     const plant=j.bomb.find(e=>inRound(e)&&e.type==='planted');
     if(plant){
       const site=plant.site??(nearSite(plant.pos)?'A':'B');
       function nearSite(p:Pos){
         if(m.id==='nuke')return p.z>=-495;
         const [x,y]=toRadar(p.x,p.y);
         const dist=(i:number)=>Math.hypot(m.zones[i].point![0]-x,m.zones[i].point![1]-y);
         return dist(2)<dist(3);
       }
       plants.push((plant.tick-t)/64);plantsA+=Number(site==='A');
       const retake=at(plant.tick-8).filter(p=>p[4]>0&&p[5]===3);
       if(retake.length){
         retakes++;
         for(const p of retake){
           const start=near(p[1],p[2],p[7]);
           if(m.zones[start].site===site)continue;
           for(const f of rows){
             if(f.t<=plant.tick)continue;
             const v=f.p.find(q=>q[0]===p[0]&&q[4]>0);
             if(v&&m.zones[near(v[1],v[2],v[7])].site===site){rotations.push((f.t-plant.tick)/64);break;}
           }
         }
       }
       if(j.bomb.some(e=>inRound(e)&&e.type==='defused'))defuses++;
     }
     if(last>t+12*64){
       const opening=at(t+12*64),previous=at(t+11*64),early=at(t+6*64);
       for(const p of opening){
         if(!(p[4]>0&&[2,3].includes(p[5])))continue;
         const idx=near(p[1],p[2],p[7]);
         (p[5]===2?earlyT:earlyCT).push(String(idx));
         const prev=previous.find(q=>q[0]===p[0]);
         const initial=early.find(q=>q[0]===p[0]);
         const z=m.zones[idx];
         if(p[5]===2&&initial){
           const via=near(initial[1],initial[2],initial[7]);
           if(via!==idx) corridors.push(via+'>'+idx);
           const end=last>=t+30*64&&at(t+30*64).find(q=>q[0]===p[0]&&q[4]>0);
           if(end){
             const sector=m.zones[near(end[1],end[2],end[7])].site;
             if(z.site!==sector&&['A','B'].includes(sector))turns.push(z.site+'>'+sector);
           }
         }
         // A stationary player facing a known exit, within 35 degrees, is a
         // held-angle proxy. It cannot establish exact crosshair or visibility.
         if(p[5]!==3||!prev||Math.hypot(prev[1]-p[1],prev[2]-p[2])>65)continue;
         reposts++;
         const [x,y]=toRadar(p[1],p[2]);
         let nearest=35,aim='';
         for(const view of z.sightlines){
           const to=m.zones.findIndex(v=>v.id===view.to);
           const [u,v]=view.ray?.[1]??m.zones[to].point!;
           const angle=diff(Math.atan2(y-v,u-x)*180/Math.PI,p[3]);
           if(angle<nearest){nearest=angle;aim=idx+'>'+to;}
         }
         if(aim)angles.push(aim);
       }
     }
     const grenades=j.throws.filter(e=>inRound(e)&&Object.hasOwn(utility,e.type));
     if(grenades.length)opens.push((grenades[0].tick-t)/64);
     for(const e of grenades){
       utility[e.type]++;
       const effect=j.effects.find(x=>x.player===e.player&&x.type===e.type&&x.startTick>=e.tick&&x.startTick-e.tick<=512);
       if(!effect)continue;
       if(e.type==='smoke')flight.push((effect.startTick-e.tick)/64);
       if(e.type==='flash'&&e.team===2&&plant&&plant.tick>e.tick&&plant.tick-e.tick<=1280)executes.push((plant.tick-e.tick)/64);
       if(e.tick>t+20*64)continue;
       if(m.id==='nuke'&&effect.pos.z===undefined&&!raw)continue;
       const landing=near(effect.pos.x,effect.pos.y,effect.pos.z);
       if(e.team===2&&e.type==='smoke')smokes.push(String(landing));
       if(e.team===3&&['molotov','he'].includes(e.type))defense.push(String(landing));
     }
   }
   games.push({key:s.key,id:m.id,rounds:rounds-before,frames:j.frames.length});
 }
 const top=(xs:string[])=>count(xs).slice(0,5);
 result[m.id]={rounds,frames,kills,headshots,smokeKills,ct,pistols,pistolCT,plants:plants.length,plantsA,retakes,defuses,utility,heDamage,fireDamage,blindRounds,blinds,
   firstKill:median(first),plantTime:median(plants),firstNade:median(opens),tradeKills:trades.length,tradeTime:median(trades),
   postPlantEntries:rotations.length,rotation:median(rotations),smokeFlight:median(flight),flashLead:median(executes),
   attack:top(earlyT),defend:top(earlyCT),lanes:top(corridors),moves:top(turns),holds:top(angles),stationary:reposts,
   attackSmoke:top(smokes),defenseHE:top(defense)};
 console.log(m.id,rounds,kills,'first',median(first),'plant',median(plants),'entry',median(rotations),'smoke',median(flight));
}
writeFileSync('docs/pro-games.json',JSON.stringify(games,null,2)+'\n');
writeFileSync('src/data/pro-reference.json',JSON.stringify(result,null,2)+'\n');
