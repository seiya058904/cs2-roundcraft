import assert from 'node:assert/strict';
import {newWorld} from '../src/data/index.ts';
import {createSeries,autoVeto,newMapState} from '../src/domain/series.ts';
import {simulateSeries} from '../src/domain/engine.ts';
import {validateRound} from '../src/domain/invariants.ts';
import {validateNarration} from '../src/domain/narrative.ts';
import {MAPS,PREVIOUS_ATLAS,BATTLE_ENGINE,shortestPath} from '../src/domain/maps.ts';
import {writeFileSync} from 'node:fs';

const world=newWorld(),seeds=Number(process.argv[2]??12);
const result=[];
for(const engine of [PREVIOUS_ATLAS,BATTLE_ENGINE]){
  for(const map of MAPS){
    const times={first:[] as number[],plant:[] as number[],firstNade:[] as number[],trade:[] as number[],return:[] as number[]};
    const median=(x:number[])=>{const a=x.sort((u,v)=>u-v);return a.length?(a[(a.length-1)>>1]+a[a.length>>1])/2:null};
    const totals={launch:0,posted:0,adapted:0,rounds:0,ctWins:0,plants:0,defuses:0,explosions:0,timeouts:0,recoveries:0,orders:0,duels:0,moves:0,seconds:0,headshots:0,kills:0,tradeKills:0,ctOpens:0,ctConverts:0,tOpens:0,tConverts:0,utilityDamage:0,smokes:0,gaps:0,flashes:0,blinds:0,he:0,fires:0,planned:0,pistols:0,pistolCT:0};
    const start=performance.now();
    for(let i=0;i<seeds;i++) for(const mirror of [false,true]){
      const s=createSeries(world,'team-3','team-7',1,350001+i);
      s.engineVersion=engine;
      s.winProbabilityVersion=engine===BATTLE_ENGINE?'wp-v8-1':'wp-v7-1';
      autoVeto(s);s.maps=[map.id];s.mapStates=[newMapState(s,map.id,mirror?'CT':'T')];
      simulateSeries(s);
      for(const r of s.mapStates[0].rounds){
        assert.deepEqual([...validateRound(r),...validateNarration(r)],[],map.id+' '+s.seed+' R'+r.number);
        totals.rounds++;totals.ctWins+=Number(r.sides[r.winner]==='CT');
        totals.seconds+=r.events.at(-1)!.at;
        totals.defuses+=Number(r.reason==='defuse');totals.explosions+=Number(r.reason==='explode');
        totals.timeouts+=Number(r.reason==='time');
        if(r.number===1||r.number===13){totals.pistols++;totals.pistolCT+=Number(r.sides[r.winner]==='CT')}
        const first=r.events.find(e=>e.kind==='kill');
        const bomb=r.events.find(e=>e.kind==='plant');
        const grenade=r.events.find(e=>e.kind==='launch'||['flash','he','fire','smoke'].includes(e.kind));
        if(grenade)times.firstNade.push(grenade.at);
        if(first)times.first.push(first.at);
        if(bomb){
          times.plant.push(bomb.at);
          for(const f of r.initial.filter(f=>f.side==='CT')){
            const entries=r.events.filter(e=>e.kind==='position'&&e.actor===f.id&&e.zone&&map.zones.find(z=>z.id===e.zone)?.site===map.zones.find(z=>z.id===bomb.zone)?.site);
            const next=entries.find(e=>e.at>bomb.at);
            const last=r.events.filter(e=>e.kind==='position'&&e.actor===f.id&&e.at<=bomb.at).at(-1);
            if(next&&last&&!entries.includes(last))times.return.push(next.at-bomb.at);
          }
        }
        if(first?.team!==undefined){
          if(r.sides[first.team]==='CT'){totals.ctOpens++;totals.ctConverts+=Number(r.winner===first.team)}
          else {totals.tOpens++;totals.tConverts+=Number(r.winner===first.team)}
        }
        const events=new Map(r.events.map(e=>[e.id,e]));
        for(const e of r.events){
          if(e.kind==='launch')totals.launch++;
          if(e.detail.posted)totals.posted++;
          if(e.detail.adapted)totals.adapted++;
          if(e.kind==='trade')times.trade.push(e.at-events.get(e.causes[0])!.at);
          if(e.kind==='kill'){
            totals.kills++;
            const hit=events.get(e.causes[0]);
            if(hit&&events.get(hit.causes[0])?.detail.headshot)totals.headshots++;
          }
          if(e.kind==='trade')totals.tradeKills++;
          if(e.kind==='smoke')totals.smokes++;
          if(e.detail.gapUntil)totals.gaps++;
          if(e.kind==='flash')totals.flashes++;
          if(e.kind==='blind')totals.blinds++;
          if(e.kind==='fire')totals.fires++;
          if(e.kind==='he')totals.he++;
          if(e.kind!=='launch'&&e.detail.origin&&e.detail.reason!=='接触投掷')totals.planned++;
          if(e.kind==='damage'&&(e.weapon==='HE'||e.weapon==='fire'))totals.utilityDamage+=e.damage??0;
          if(e.kind==='plant') totals.plants++;
          if(e.kind==='pickup'&&e.detail.item==='bomb') totals.recoveries++;
          if(e.kind==='info'&&e.detail.recoverBomb) totals.orders++;
          if(e.kind==='move') totals.moves++;
          if(e.kind==='duel') totals.duels++;
        }
      }
    }
    const ms=Math.round(performance.now()-start);
    const row={engine,map:map.id,zones:map.zones.length,exits:map.zones.reduce((n,z)=>n+z.paths.length,0),
      sight:map.zones.reduce((n,z)=>n+z.sightlines.length,0)/2,
      medians:Object.fromEntries(Object.entries(times).map(([k,a])=>[k,median(a)])),
      rotation:shortestPath(map,map.siteA,map.siteB).seconds,...totals,ms};
    console.log(map.id,totals.rounds,'CT',Math.round(100*totals.ctWins/totals.rounds),'plant',Math.round(100*totals.plants/totals.rounds),'timeouts',totals.timeouts,'s',Math.round(totals.seconds/totals.rounds),ms+'ms');
    result.push(row);
  }
}
if(process.argv[3])writeFileSync(process.argv[3],JSON.stringify({seeds,firstSeed:350001,pair:[3,7],starts:['T','CT'],result},null,2)+'\n');
