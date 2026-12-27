import {BROADCAST_ENGINES, PLANNED_ENGINES, classifyEconomy, resolveBattlePlan, validatePlanInput, shouldWaitForSmoke, regroupReady, shouldReserveUtility, shouldSave} from './battlePlan';
import type {BattlePlan} from './battlePlan';
import { DEFAULT_TIMEOUT_RULES } from './rules';
import type { Series, Decision, Fighter, RoundEvent, EventKind, TeamIndex, RoundResult, EconomyEntry } from './types';
import { Random, clamp } from './random';
import {blindDuration,setPlay,shot} from './contact';
import {deployment, deploymentOrder, validatePositions} from './openings';
import {approach,canThrow,coverThrow,earlyTarget,flightTime,sampleFor,stagingPoint,watchLine} from './proPlay';
import type {ThrowPlan} from './proPlay';
import { BATTLE_ENGINE, usesAtlas, clearSight, mapForEngine, openingPath, getZone, shortestPath, sightRange } from './maps';
import { ECONOMY, WEAPONS, emptyEquipment, purchase, purchaseForTeammates } from './economy';
import { chooseAI, getTactic } from './tactics';
import { aiTimeout } from './coach';
import { sidesForRound, mapWinner, completeMap } from './series';
import { renderCommentary } from './narrative';
/** Seeded initiative for contested actions; storage order never grants first use of a drop or flash. */
function initiativeOrder(fighters: Fighter[], rng: Random): Fighter[] {
    const order = [...fighters];
    for (let i = order.length - 1; i > 0; i--) {
        const j = rng.int(i + 1);
        [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
}
/** Pure simulation boundary: all entropy is stored in Series.rngState. No UI or clock reads. */
export function resolveRound(series: Series, manual?: Partial<Record<TeamIndex, Decision>>): RoundResult {
    if (series.status !== 'playing')
        throw new Error('当前没有可执行的回合');
    const planned = PLANNED_ENGINES.includes(series.engineVersion ?? '');
    // v5: retake utility clears close angles, so established post-plant holders keep less cover.
    const postPlantCover = BROADCAST_ENGINES.includes(series.engineVersion ?? '') ? .1 : .35;
    const pro = series.engineVersion === BATTLE_ENGINE;
    const atlas = usesAtlas(series.engineVersion);
    const fairOrder = atlas || series.engineVersion === 'causal-plans-v6';
    const modern = planned || series.engineVersion === 'causal-2026-10-v3';
    const ms = series.mapStates.at(-1)!;
    if (ms.winner !== null)
        throw new Error('地图已经结束');
    const rng = new Random(series.rngState), map = mapForEngine(ms.map,series.engineVersion), n = ms.rounds.length, sides = sidesForRound(ms.startSide, n);
    for (const index of [0, 1] as const) {
        const decision = manual?.[index];
        if (!decision)
            continue;
        if (planned) validatePlanInput(decision, sides[index]);
        if (getTactic(decision.tactic).side !== sides[index])
            throw new Error('该战术不适用于当前攻守方');
        if (!['auto', 'eco', 'halfBuy', 'forceBuy', 'fullBuy', 'awpPriority'].includes(decision.buy) || !['conservative', 'balanced', 'aggressive'].includes(decision.risk))
            throw new Error('无效回合指令');
        if(atlas || decision.via) validatePositions(map,decision,sides[index],series.teams[index].startingFive);
        else for (const [id, zone] of Object.entries(decision.positions ?? {})) {
            if (!series.teams[index].startingFive.includes(id))
                throw new Error('只能配置本队首发站位');
            if (zone)
                getZone(map, zone);
        }
        for (const [id, stance] of Object.entries(decision.stances ?? {}))
            if (!series.teams[index].startingFive.includes(id) || !['close', 'standard'].includes(stance))
                throw new Error('无效架点方式');
    }
    // Normalize serialized arrays before assigning random draws. Keep legacy byte streams untouched.
    if (fairOrder) ms.fighters.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const reset = n === 0 || n === 12 || n >= 24 && (n - 24) % 3 === 0;
    if (reset) {
        ms.lossTiers = [ECONOMY.initialLossTier, ECONOMY.initialLossTier];
        for (const f of ms.fighters) {
            f.cash = n >= 24 ? ECONOMY.otCash : ECONOMY.startCash;
            f.equipment = emptyEquipment(sides[f.team]);
        }
    }
    for (const f of ms.fighters) {
        f.side = sides[f.team];
        f.hp = 100;
        f.alive = true;
        f.blindedUntil = 0;
        f.hasBomb = false;
        f.zone = f.side === 'T' ? map.tSpawn : map.ctSpawn;
    }
    for (const index of [0, 1] as const)
        if (!manual?.[index])
            aiTimeout(series.teams[index], index, ms, rng);
    const decisions = [0, 1].map(i => structuredClone(manual?.[i as TeamIndex] ?? chooseAI(series.teams[i], i as TeamIndex, ms, sides[i], rng, planned))) as [
        Decision,
        Decision
    ];
    for (const index of [0, 1] as const) {
        const effect = ms.effects[index];
        if (effect?.kind === 'position' && effect.expiresAfterRound >= n + 1)
            decisions[index].tactic = sides[index] === 'T' ? (effect.site === 'A' ? 'splitA' : 'splitB') : (effect.site === 'A' ? 'stackA' : 'stackB');
    }
    decisions.forEach((d, i) => { if (getTactic(d.tactic).side !== sides[i])
        throw new Error('该战术不适用于当前攻守方'); });
    const events: RoundEvent[] = [];
    let now = 0;
    const alive = () => [ms.fighters.filter(f => f.team === 0 && f.alive).length, ms.fighters.filter(f => f.team === 1 && f.alive).length] as [
        number,
        number
    ];
    const emit = (kind: EventKind, data: Partial<Omit<RoundEvent, 'kind' | 'id' | 'at'>> = {}): RoundEvent => { const e: RoundEvent = { id: `r${n + 1}-e${events.length + 1}`, at: now, kind, causes: [], detail: {}, ...data }; events.push(e); return e; };
    const playerById=new Map(series.players.map(p=>[p.id,p]));
    const player = (f:Fighter)=>playerById.get(f.id)!;
    const support=pro&&(n===0||n===12)?series.teams.map(t=>t.startingFive.slice().sort((a,b)=>playerById.get(b)!.attributes.utility-playerById.get(a)!.attributes.utility).slice(0,2)):undefined;
    const economy: EconomyEntry[] = ms.fighters.map(f => { const effect = ms.effects[f.team]; let policy = effect?.kind === 'economy' && effect.expiresAfterRound >= n + 1 ? 'auto' : decisions[f.team].buy; if (policy === 'auto' && (n === 0 || n === 12))
        policy = 'fullBuy'; const before = f.cash; const bought = purchase(f, policy, player(f).role === 'AWPer', effect?.kind === 'economy' ? 100 : series.teams[f.team].dynamics.economyDiscipline, atlas && ['Support','IGL','Anchor'].includes(player(f).role), support?support[f.team].indexOf(f.id)+1:0); emit('buy', { actor: f.id, team: f.team, weapon: f.equipment.weapon, detail: { cashBefore: before, spend: bought.spend, cashAfter: f.cash, armor: f.equipment.armor, helmet: f.equipment.helmet } }); return { playerId: f.id, cashBefore: before, spend: bought.spend, cashAfterBuy: f.cash, loadout: bought.loadout, killRewards: 0, objectiveRewards: 0, teamRewards: 0, cashAtEnd: 0, carriedEquipment: null, lossTierBefore: ms.lossTiers[f.team], lossTierAfter: 0 }; });
    const cashBook = (id: string) => economy.find(e => e.playerId === id)!;
    for (const gift of purchaseForTeammates(ms.fighters, decisions.map(d => d.buy) as [
        Decision['buy'],
        Decision['buy']
    ], new Set(series.players.filter(p => p.role === 'AWPer').map(p => p.id)))) {
        const donor = ms.fighters.find(f => f.id === gift.donor)!, recipient = ms.fighters.find(f => f.id === gift.recipient)!;
        const book = cashBook(donor.id);
        book.spend += gift.price;
        book.cashAfterBuy = donor.cash;
        cashBook(recipient.id).loadout = structuredClone(recipient.equipment);
        emit('donation', { actor: donor.id, target: recipient.id, team: donor.team, weapon: gift.weapon, detail: { price: gift.price, cashAfter: donor.cash } });
    }
    const plans = planned ? ([0,1] as const).map(i => {
        const effect=ms.effects[i], active=effect && effect.expiresAfterRound>=n+1;
        return resolveBattlePlan(decisions[i],sides[i],classifyEconomy(n+1,active&&effect.kind==='economy'?'auto':decisions[i].buy,ms.fighters.filter(f=>f.team===i),economy),ms.rounds,i,Boolean(active&&effect.kind==='position'));
    }) as [BattlePlan,BattlePlan] : undefined;
    const tTeam = sides[0] === 'T' ? 0 : 1, ctTeam = (1 - tTeam) as TeamIndex;
    const attackRoleOrder = { Entry: 0, IGL: 1, Rifler: 2, Support: 2, Anchor: 2, AWPer: 3, Lurker: 4 };
    const defenseRoleOrder = { Entry: 0, Support: 1, Anchor: 1, Rifler: 2, AWPer: 2, IGL: 3, Lurker: 4 };
    const ts = ms.fighters.filter(f => f.side === 'T').sort((a, b) => attackRoleOrder[player(a).role] - attackRoleOrder[player(b).role]);
    const cts = ms.fighters.filter(f => f.side === 'CT').sort((a, b) => defenseRoleOrder[player(a).role] - defenseRoleOrder[player(b).role]);
    (ts.find(f => player(f).role === 'Support') ?? ts.find(f => player(f).role === 'IGL') ?? ts[0]).hasBomb = true;
    const initial = structuredClone(ms.fighters);
    const tactics = decisions.map(d => ({ ...getTactic(d.tactic) }));
    tactics.forEach((t, i) => { if (t.side === 'T')
        t.pace = Math.max(3, t.pace + (decisions[i].risk === 'conservative' ? 8 : decisions[i].risk === 'aggressive' ? -6 : 0)); });
    let target = tactics[tTeam].site === 'adaptive' ? (rng.next() < .5 ? 'A' : 'B') : tactics[tTeam].site;
    const siteZone = () => target === 'A' ? map.siteA : map.siteB;
    const effect = ms.effects[ctTeam];
    const ctSite = effect?.kind === 'position' && effect.expiresAfterRound >= n + 1 ? effect.site : tactics[ctTeam].site;
    let allocation = ctSite === 'A' ? ['A', 'A', 'A', 'mid', 'B'] : ctSite === 'B' ? ['A', 'mid', 'B', 'B', 'B'] : ['A', 'A', 'mid', 'B', 'B'];
    const assign = (index:TeamIndex, site:'A'|'B'|'adaptive')=>deployment(map,decisions[index].tactic,site,
        deploymentOrder(series.players,series.teams[index].startingFive,sides[index]),pro);
    const defense = atlas ? assign(ctTeam,ctSite) : undefined;
    const attack = atlas ? assign(tTeam,target) : undefined;
    const destinations = new Map<string, string[]>(), transit = new Map<string, {
        to: string;
        at: number;
        start: number;
        from: string;
        cause: string;
    }>();
    const readyAt = new Map<string, number>(), lastShot = new Map<string, number>(), smokes = new Map<string, number>(), fires = new Map<string, {
        until: number;
        actor: Fighter;
        cause: string;
    }>();
    const arrivedAt = new Map<string, number>(), entrance = new Map<string, string>();
    const order = (f: Fighter, to: string, via?:string) => {
        destinations.set(f.id, openingPath(map, f.zone, to, via).zones.slice(1));
    };
    for (const [i, f] of cts.entries()) {
        const assignment = allocation[i];
        let zone = assignment === 'A' ? map.siteA : assignment === 'B' ? map.siteB : map.mid;
        if (tactics[ctTeam].aggression > 0 && i % 2 === 0)
            zone = assignment === 'A' ? map.laneA : assignment === 'B' ? map.laneB : map.mid;
        if (tactics[ctTeam].id === 'retake')
            zone = i < 3 ? map.ctSpawn : zone;
        // Passive anchors hold covered site corners; pushing the attacker's lane is a different tactic.
        if(defense) zone=defense[f.id];
        const override = decisions[ctTeam].positions?.[f.id];
        if (override) {
            getZone(map, override);
            zone = override;
        }
        order(f, zone,decisions[ctTeam].via?.[f.id]);
    }
    const tempo=pro?approach(map,tactics[tTeam].id,tactics[tTeam].pace,rng.next()):undefined;
    const staging=new Map<string,{zone:string,until:number}>();
    let attackSite = target;
    for (const [i, f] of ts.entries()) {
        let lane = target === 'A' ? map.laneA : map.laneB;
        if (tactics[tTeam].split && i > 2)
            lane = target === 'A' ? map.alternateA : map.alternateB;
        if (tactics[tTeam].fake && i < 2)
            lane = target === 'A' ? map.laneB : map.laneA;
        if(attack) lane=attack[f.id];
        const override = decisions[tTeam].positions?.[f.id];
        if (override) {
            getZone(map, override);
            lane = override;
        }
        const team = series.teams[tTeam], familiarity = team.dynamics.tacticFamiliarity[ms.map + ':' + decisions[tTeam].tactic] ?? 60;
        const coordinationGap = (300 - team.dynamics.execution - familiarity - team.dynamics.chemistry) / 24;
        order(f, lane,decisions[tTeam].via?.[f.id]);
        const gap=rng.next()*coordinationGap;
        readyAt.set(f.id,pro?Math.max(1,Math.ceil(gap*.45)+(i>=3?1:0)):Math.max(0,tactics[tTeam].pace-10)+gap);
        if(tempo&&!tempo.rush&&!override){
            const zone=stagingPoint(map,destinations.get(f.id)!);
            if(zone) staging.set(f.id,{zone,until:tempo.probe+(i<2?i:i===4?7:3)});
        }
    }
    for (const i of [0, 1] as const) {
        emit('tactic', { team: i, detail: { id: decisions[i].tactic, name: tactics[i].name, side: sides[i], target: i === tTeam ? target : ctSite } });
        const timeout = ms.timeoutHistory.find(t => t.round === n + 1 && t.team === i);
        if (timeout)
            emit('coachTimeout', { team: i, detail: { kind: timeout.kind, reason: timeout.reason, durationSeconds: (ms.timeoutRules ?? DEFAULT_TIMEOUT_RULES).durationSeconds } });
    }
    for (const f of ms.fighters)
        emit('position', { actor: f.id, team: f.team, zone: f.zone, detail: { side: f.side } });
    let plantAt: number | null = null, plantStart: number | null = null, planter: string | null = null, bombZone: string | null = null, defuseStart: number | null = null, defuser: string | null = null;
    let defuseStartEvent: RoundEvent | null = null;
    const recordDefuseStop=()=>{
        if(!planned||!defuseStartEvent)return;
        const death=events.slice(events.indexOf(defuseStartEvent)+1).find(e=>e.kind==='kill'&&e.target===defuseStartEvent!.actor);
        emit('defuseStop',{actor:defuseStartEvent.actor,team:defuseStartEvent.team,zone:defuseStartEvent.zone,causes:[defuseStartEvent.id,...(death?[death.id]:[])],detail:{}});
        defuseStartEvent=null;
    };
    let winner: TeamIndex | null = null, reason: RoundResult['reason'] = 'time';
    let observedAt: number | null = null, observedZone: string | null = null, rotated = false, executing = false;
    let lastReport = -20, pressure = 0;
    const regroupUntil = new Map<string,number>();
    let retriever:string | undefined, dropCause:string | undefined;
    let adapted = false;
    const saving = new Set<string>();
    const ruleStates = new Map<string,{id:string;status:string;team:TeamIndex;actor?:string}>();
    const rule = (id:string,status:string,team:TeamIndex,reason:string,actor?:string,zone?:string,causes:string[]=[]) => {
        const key=id+':'+(actor??team);
        if(ruleStates.get(key)?.status===status)return;
        ruleStates.set(key,{id,status,team,actor});
        emit('tactic',{team,actor,zone,causes,detail:{rule:id,status,reason,version:'plans-1'}});
    };

    const lastDeaths = new Map<string, {
        at: number;
        killer: string;
        event: string;
        zone: string;
    }>();
    const tradeResponse = new Map<string, {
        target: string;
        readyAt: number;
        cause: string;
    }>();
    const drops: {
        zone: string;
        weapon: string;
        taken: boolean;
        cause: string;
        owner: string;
    }[] = [];
    const form = new Map(ms.fighters.map(f => { const p = player(f); const calm = ms.effects[f.team]?.kind === 'belief' && ms.effects[f.team]!.expiresAfterRound >= n + 1; const pressure = Math.max(...ms.score) >= 11; const variance = (100 - p.attributes.consistency) * (pressure ? (110 - p.attributes.composure) / 70 : 1) * (calm ? .45 : 1) / 200; return [f.id, (rng.next() - .5) * variance + (rng.next() < .015 ? p.attributes.peakPotential / 600 : 0)]; }));
    function damage(attacker: Fighter, victim: Fighter, amount: number, weapon: string, cause: string) {
        if (winner !== null)
            return;
        if ((!attacker.alive && weapon !== 'fire' && !(pro&&weapon==='HE')) || !victim.alive)
            throw new Error('死者参与伤害');
        const hpBefore = victim.hp;
        const actual = Math.min(hpBefore, Math.max(1, Math.round(amount)));
        victim.hp -= actual;
        const hit = emit('damage', { actor: attacker.id, target: victim.id, team: attacker.team, zone: victim.zone, weapon, damage: actual, hpBefore, hpAfter: victim.hp, causes: [cause] });
        if (victim.hp === 0) {
            victim.alive = false;
            transit.delete(victim.id);
            destinations.delete(victim.id);
            const kill = emit('kill', { actor: attacker.id, target: victim.id, team: attacker.team, zone: victim.zone, weapon, alive: alive(), causes: [hit.id] });
            cashBook(attacker.id).killRewards += WEAPONS[weapon]?.killReward ?? 300;
            drops.push({ zone: victim.zone, weapon: victim.equipment.weapon, taken: false, cause: kill.id, owner: victim.id });
            for (const [id, death] of (pro ? [...lastDeaths].reverse() : lastDeaths))
                if (death.killer === victim.id && now - death.at <= 5 && (pro||shortestPath(map, death.zone, attacker.zone).seconds <= 5)) {
                    emit('trade', { actor: attacker.id, target: id, team: attacker.team, zone: attacker.zone, causes: [death.event, kill.id] });
                    break;
                }
            lastDeaths.set(victim.id, { at: now, killer: attacker.id, event: kill.id, zone: victim.zone });
            for (const ally of ms.fighters.filter(f => (!pro||attacker.alive) && f.alive && f.team === victim.team && !transit.has(f.id) && (atlas ? !transit.has(attacker.id)&&visible(f,attacker) : sightRange(map, f.zone, attacker.zone) !== null))) {
                const rawDelay=(100-series.teams[ally.team].dynamics.chemistry)/35+(100-player(ally).attributes.teamwork)/70;
                const delay=pro?Math.max(1,Math.round(sampled.tradeTime*rawDelay*.72)):Math.round(rawDelay);
                const previous = tradeResponse.get(ally.id);
                if (previous?.target === attacker.id && previous.readyAt <= now + delay)
                    continue;
                const response = emit('info', { actor: ally.id, target: attacker.id, team: ally.team, zone: attacker.zone, causes: [kill.id], detail: { reason: '队友倒下后的补枪反应', readyAt: now + delay, reactionSeconds: delay } });
                tradeResponse.set(ally.id, { target: attacker.id, readyAt: now + delay, cause: response.id });
            }
            if (victim.hasBomb) {
                victim.hasBomb = false;
                bombZone = victim.zone;
                dropCause = kill.id;
            }
            if (plantAt === null && !ms.fighters.some(f => f.alive && f.team === victim.team)) {
                winner = (1 - victim.team) as TeamIndex;
                reason = 'elimination';
            }
        }
    }
    const closeHold = (f: Fighter) => !transit.has(f.id) && now - (arrivedAt.get(f.id) ?? now) >= 4 &&
        (decisions[f.team].stances?.[f.id] === 'close' || (!decisions[f.team].stances?.[f.id] && f.side === 'CT' && tactics[ctTeam].id === 'passive' && WEAPONS[f.equipment.weapon].category !== 'awp'));
    const gaps=new Map<string,number>(), routines=new Set<string>();
    const smokedAt=(zone:string)=>(smokes.get(zone)??0)>now && (gaps.get(zone)??0)<=now;
    const executeAt=tempo?.go??tactics[tTeam].pace+(atlas && tactics[tTeam].id.startsWith('fast')?4:12);
    const tucked=(f:Fighter)=>pro && f.side==='T' && f.zone!==map.tSpawn && !executing && (readyAt.get(f.id)??0)>now;
    const visible=(a:Fighter,b:Fighter)=>{
        if(modern && a.blindedUntil>now) return false;
        if(a.zone===b.zone) return true;
        if(tucked(a)||tucked(b)||closeHold(a)||closeHold(b)) return false;
        return modern?clearSight(map,a.zone,b.zone,smokes,now,gaps):sightRange(map,a.zone,b.zone)!==null;
    };
    const openingPending=(f:Fighter)=>atlas && decisions[f.team].positions?.[f.id] && destinations.get(f.id)?.length;
    function arrive(f:Fighter){
        const travel = transit.get(f.id);
        if (travel && now >= travel.at) {
            f.zone = travel.to;
            transit.delete(f.id);
            arrivedAt.set(f.id, now);
            entrance.set(f.id, travel.from);
            const hold=pro&&f.side==='CT'&&!destinations.get(f.id)?.length?watchLine(map,f.zone):undefined;
            const wait=staging.get(f.id);
            if(wait?.zone===f.zone && !adapted && !executing && retriever!==f.id)readyAt.set(f.id,Math.max(now,wait.until));
            if(wait?.zone===f.zone)staging.delete(f.id);
            emit('position', { actor: f.id, team: f.team, zone: f.zone, causes: [travel.cause], detail: { ...(hold?{hold}:{}),...(Number(readyAt.get(f.id))>now&&pro?{probeAt:readyAt.get(f.id)!}:{}), from: travel.from, departAt: travel.start, travelSeconds: travel.at - travel.start } });
        }
    }
    function detonate(f:Fighter,item:string,zone:string,reason:string,familiarity:number,enemy?:Fighter,foes:Fighter[]=[],launch?:RoundEvent){
        const utility = emit(item as EventKind, { actor: f.id, team: f.team, zone, causes:launch?[launch.id]:[], detail: { item, familiarity,
            ...(atlas?{origin:launch?.detail.origin??f.zone,reason,...(launch?{launch:launch.id}:{})}:{}) } });
        if (f.side === 'T' && observedAt === null && (!modern || cts.some(c => c.alive && !transit.has(c.id) && (c.zone === zone || sightRange(map, c.zone, zone) !== null)))) {
            observedAt = now;
            observedZone = zone;
            pressure=1;
        }
        if (item === 'smoke') {
            smokes.set(zone, now + 18);
            gaps.delete(zone);
            const fire = fires.get(zone);
            if (fire && fire.until > now) {
                fires.delete(zone);
                emit('extinguish', { actor: f.id, team: f.team, zone, causes: [utility.id, fire.cause], detail: { item: 'smoke' } });
            }
        }
        if (item === 'fire' && (smokes.get(zone) ?? 0) <= now){
            const until=now+(atlas&&f.side==='CT'?5:7);
            if(atlas)utility.detail.until=until;
            fires.set(zone, { until, actor: f, cause: utility.id });
        }
        if(item==='he'&&atlas&&(smokes.get(zone)??0)>now){
            utility.detail.gapUntil=Math.min(now+2,smokes.get(zone)!);
            gaps.set(zone,utility.detail.gapUntil);
        }
        if(atlas&&(item==='flash'||item==='he')){
            // Choose a landing point first. Cover and occupancy affect the
            // result but never inform a set throw through an unseen doorway.
            const cover=getZone(map,zone).cover;
            const exposed=ms.fighters.filter(o=>o.alive&&o.team!==f.team&&!transit.has(o.id)&&(o.zone===zone||
                (pro&&item==='flash'&&!closeHold(o)&&!tucked(o)&&getZone(map,o.zone).lower===getZone(map,zone).lower&&
                    clearSight(map,o.zone,zone,smokes,now,gaps))));
            for(const other of exposed){
                if(item==='flash'){
                    const indirect=other.zone!==zone;
                    const facing=indirect&&watchLine(map,other.zone)===zone;
                    const distant=indirect&&sightRange(map,other.zone,zone)==='long';
                    const base=blindDuration(player(f),player(other),cover,!facing&&(arrivedAt.get(other.id)??0)<now-3,rng.next());
                    const duration=indirect?Math.max(0,base-(facing?0:1)-(distant?1:0)):base;
                    if(!duration||other.blindedUntil>=now+duration)continue;
                    other.blindedUntil=now+duration;
                    emit('blind',{actor:f.id,target:other.id,zone:other.zone,causes:[utility.id],detail:{until:other.blindedUntil,duration,...(indirect?{from:zone,facing}:{})}});
                }else{
                    const falloff=other===enemy?1:.49+rng.next()*.3;
                    const blast=(other.equipment.armor>0?48:88)*falloff*(1-cover*.55)*(.72+player(f).attributes.utility/320);
                    damage(f,other,blast,'HE',utility.id);
                }
            }
        }else if (item === 'flash'){
            for (const e of foes) if (rng.next() < player(f).attributes.utility / 110) {
                e.blindedUntil = now + 2 + player(f).attributes.utility / 40;
                emit('blind', { actor: f.id, target: e.id, zone: e.zone, causes: [utility.id], detail: { until: e.blindedUntil } });
            }
        }else if(item==='he')damage(f,enemy!,10+player(f).attributes.utility*.3,'HE',utility.id);
    }
    const air:{at:number,land:()=>void}[]=[];
    function release(f:Fighter,{item,zone,reason}:ThrowPlan,familiarity:number,enemy?:Fighter){
        const at=now+flightTime(map,f.zone,zone,item);
        const launch=emit('launch',{actor:f.id,team:f.team,zone,detail:{origin:f.zone,item,reason,landAt:at}});
        air.push({at,land:()=>detonate(f,item,zone,reason,familiarity,enemy,[],launch)});
    }
    const sampled=sampleFor(map.id);
    const openers=new Map<string,{at:number,plan:ThrowPlan}>();
    if(pro)for(const squad of [ts,cts]){
        const side=squad[0].side;
        if(plans?.[squad[0].team].utility==='reserve'||(side==='CT'&&tactics[ctTeam].id==='retake'))continue;
        const team=squad.slice().sort((a,b)=>player(b).attributes.utility-player(a).attributes.utility);
        for(const rank of [0,1]){
            const kinds=side==='T'?['smoke']:rank?['he','fire']:['fire','he'];
            const f=team.find(x=>!openers.has(x.id)&&kinds.some(item=>x.equipment.utility.includes(item)));
            if(!f)continue;
            const item=kinds.find(k=>f.equipment.utility.includes(k))!;
            const zone=earlyTarget(map,side,rank);
            const at=(side==='T'?Math.max(1,Math.round(sampled.firstNade)):6)+rank*3;
            openers.set(f.id,{at,plan:{item,zone,reason:side==='T'?'开局封枪线':'压制首轮抢位'}});
        }
    }
    const nextThrow=new Map<string,number>();
    const volley=new Map<string,number>();
    const cooldown=new Map<string,number>();
    const lastPeek=new Set<string>();
    const sightMemory=new Map<string,RoundEvent>();
    const clearing=new Set<string>();
    for (now = 1; now <= 160; now++) {
        const movers = ms.fighters.filter(f => f.alive);
        const initiative = fairOrder ? initiativeOrder(movers,rng) : movers;
        if(atlas) initiative.forEach(arrive);
        const handsBusy=new Set<string>();
        // Land after arrivals but before the next movement order. Flight is
        // independent of the thrower's later position or survival.
        while(air.length&&winner===null){
            const index=air.findIndex(g=>g.at<=now);
            if(index<0)break;
            air.splice(index,1)[0].land();
        }
        if(winner!==null)break;
        // Contested intermediate zones must get an engagement tick before
        // either side leaves. Uncontested movement still matches the board clock.
        const exposed = new Set<string>();
        const entries = new Map<string,number>();
        if(atlas) for(const f of movers){
            const peeking=pro && f.side==='T' && readyAt.get(f.id)===now && f.zone!==map.tSpawn&&!lastPeek.has(f.id);
            if(peeking) lastPeek.add(f.id);
            if(!peeking&&arrivedAt.get(f.id) !== now) continue;
            for(const enemy of movers){
                if(!enemy.alive||enemy.team===f.team||transit.has(enemy.id)||(!visible(f,enemy)&&!visible(enemy,f))) continue;
                exposed.add(f.id);
                exposed.add(enemy.id);
            }
        }
        for (const f of initiative) {
            if(!f.alive)continue;
            if(!atlas) arrive(f);
            if (transit.has(f.id))
                continue;
            const early=openers.get(f.id);
            if(early&&now>=early.at&&now<=early.at+6&&!exposed.has(f.id)&&f.blindedUntil<=now){
                const {plan}=early,stock=f.equipment.utility;
                if(stock.includes(plan.item)&&canThrow(map,f.zone,plan.zone)&&f.zone!==plan.zone){
                    stock.splice(stock.indexOf(plan.item),1);
                    openers.delete(f.id);
                    release(f,plan,series.teams[f.team].dynamics.tacticFamiliarity[ms.map+':'+decisions[f.team].tactic]??60);
                    handsBusy.add(f.id);
                    nextThrow.set(f.id,now+3);
                    continue;
                }
            }
            const route = destinations.get(f.id);
            const collect = atlas && plantAt===null && f.side==='T' && bombZone===f.zone;
            if (!collect && !exposed.has(f.id) && (!atlas||f.blindedUntil<=now) && route?.length && now >= (readyAt.get(f.id) ?? 0)) {
                const next=route[0];
                // A doorway admits a pair per second. A split through two
                // independent entries can bring both pairs in at once.
                const lane=f.zone+'>'+next;
                if(atlas && (entries.get(lane)??0)>=2) continue;
                // Opposing traffic on a shared edge meets at the receiving end.
                // Keep the second mover there until the first arrival is resolved.
                if(atlas && (f.side==='T'?cts:ts).some(other=>{
                    const incoming=transit.get(other.id);
                    return other.alive && incoming?.from===next && incoming.to===f.zone;
                })) continue;
                if(pro&&!exposed.has(f.id)&&!saving.has(f.id)&&!clearing.has(f.id)&&!decisions[f.team].positions?.[f.id]&&
                    ((f.side==='CT'&&plantAt!==null&&next===bombZone&&plantAt+40-now>(f.equipment.kit?12:17))||
                     (f.side==='T'&&plantAt===null&&!executing&&!tempo?.rush&&now>9&&now<executeAt-3))&&
                    plans?.[f.team].utility!=='reserve'&&f.equipment.utility.length&&canThrow(map,f.zone,next)){
                    const key=f.team+':'+next;
                    const items=f.side==='CT'&&f.equipment.kit&&cts.filter(c=>c.alive).length<=2?['smoke','flash','he','fire']:['flash','he','fire'];
                    const item=items.find(i=>f.equipment.utility.includes(i)&&!smokedAt(next));
                    if(item&&(cooldown.get(key)??0)<=now&&(nextThrow.get(f.id)??0)<=now){
                        clearing.add(f.id);
                        cooldown.set(key,now+6);
                        f.equipment.utility.splice(f.equipment.utility.indexOf(item),1);
                        handsBusy.add(f.id);
                        nextThrow.set(f.id,now+3);
                        release(f,{item,zone:next,reason:item==='smoke'?'封烟掩护拆包':f.side==='CT'?'回防清入口':'掩护首轮探点'},player(f).attributes.utility);
                        continue;
                    }
                }
                if(atlas && plantAt!==null && f.side==='CT' && next===bombZone && !saving.has(f.id) && plans?.[ctTeam].postPlant!=='retake'){
                    // Don't trickle into a site alone. Wait at the last doorway for
                    // another live defender, bounded by the fuse and the kit clock.
                    const remaining=plantAt+ECONOMY.bombSeconds-now;
                    const need=shortestPath(map,f.zone,next).seconds+(f.equipment.kit?5:10);
                    const others=cts.filter(c=>c!==f&&c.alive&&!saving.has(c.id));
                    const support=others.some(c=>c.zone===next||transit.get(c.id)?.to===next
                        ||(!transit.has(c.id)&&destinations.get(c.id)?.[0]===next));
                    if(!regroupUntil.has(f.id)) regroupUntil.set(f.id,now+(pro?Math.round(sampled.rotation*.65):5));
                    if(others.length && !support && remaining>need+4 && now<regroupUntil.get(f.id)!){
                        rule('retake','waiting',f.team,'等队友到达另一侧入口再回防',f.id,f.zone);
                        continue;
                    }
                    if(ruleStates.get('retake:'+f.id)?.status==='waiting')
                        rule('retake','executing',f.team,support?'队友接应，一同回防':'结束等待，立即回防',f.id,next);
                }
                const kitSmoke=pro&&plantAt!==null&&next===bombZone&&f.side==='CT'&&smokedAt(next)&&
                    events.slice().reverse().find(e=>e.kind==='smoke'&&e.zone===next)?.detail.reason==='封烟掩护拆包';
                if(plans && plans[f.team].smoke==='respect' && smokedAt(next)&&!kitSmoke){
                    const remaining=plantAt===null?ECONOMY.roundSeconds-now:plantAt+ECONOMY.bombSeconds-now;
                    const travel=shortestPath(map,f.zone,plantAt===null?(f.side==='T'?siteZone():route.at(-1)!):bombZone!).seconds+(f.side==='T'?ECONOMY.plantSeconds:f.equipment.kit?5:10);
                    const smoke=events.slice().reverse().find(e=>e.kind==='smoke'&&e.zone===next);
                    if(shouldWaitForSmoke(smokes.get(next)!,now,remaining,travel)){
                        rule('smoke','waiting',f.team,'前方烟雾尚未散去，暂缓穿越',f.id,next,smoke?[smoke.id]:[]);
                        continue;
                    }
                    rule('smoke','interrupted',f.team,'剩余时间不足以等烟，立即推进',f.id,next,smoke?[smoke.id]:[]);
                } else if(plans && ruleStates.get('smoke:'+f.id)?.status==='waiting') {
                    rule('smoke','completed',f.team,'当前路线不再受烟雾阻挡，恢复推进',f.id,next);
                }
                if(plans?.[f.team].smoke==='cross'&&smokedAt(next))rule('smoke','crossing',f.team,'按指令穿过烟区，继续当前路线',f.id,next,events.filter(e=>e.kind==='smoke'&&e.zone===next).slice(-1).map(e=>e.id));
                const to = route.shift()!;
                if(atlas) entries.set(lane,(entries.get(lane)??0)+1);
                const edge = getZone(map, f.zone).paths.find(p => p.to === to);
                if (!edge)
                    throw new Error('非法瞬移');
                const blocked = (fires.get(to)?.until ?? 0) > now ? 3 : 0;
                const move = emit('move', { actor: f.id, team: f.team, zone: f.zone, detail: { to, travelSeconds: edge.seconds + blocked } });
                transit.set(f.id, { from: f.zone, to, at: now + edge.seconds + blocked, start: now, cause: move.id });
                continue;
            }
            const pickup = drops.find(d => !d.taken && d.zone === f.zone && WEAPONS[d.weapon].price > WEAPONS[f.equipment.weapon].price);
            if (pickup) {
                f.equipment.weapon = pickup.weapon;
                pickup.taken = true;
                emit('pickup', { actor: f.id, team: f.team, zone: f.zone, weapon: pickup.weapon, causes: [pickup.cause], detail: { fromPlayer: pickup.owner } });
            }
            if (f.side === 'T' && bombZone === f.zone && plantAt === null && !ts.some(t => t.hasBomb)) {
                f.hasBomb = true;
                bombZone = null;
                if(atlas){
                    retriever=undefined;
                    if(executing) order(f,siteZone());
                }
                emit('pickup', { actor: f.id, team: f.team, zone: f.zone, detail: { item: 'bomb' } });
            }
        }
        // A defender's first information is actual visible contact or an audible utility event.
        const seenAttackers = ts.filter(t => t.alive && !transit.has(t.id) && cts.some(c => c.alive && !transit.has(c.id) && visible(c, t)));
        // Reinforce the strongest observed sector, not the first player in role order.
        const counts={A:0,B:0,mid:0,neutral:0};
        for(const f of seenAttackers) counts[getZone(map,f.zone).site]++;
        const strength=(f:Fighter)=>counts[getZone(map,f.zone).site];
        if(atlas && seenAttackers.length>1) seenAttackers.sort((a,b)=>strength(b)-strength(a));
        const contact = seenAttackers.find(t => getZone(map, t.zone).site === 'A' || getZone(map, t.zone).site === 'B') ?? seenAttackers[0];
        const contactCount=contact?strength(contact):0;
        if (contact && now - lastReport >= 5 && (observedAt === null || observedZone !== contact.zone || (atlas && pressure<3 && contactCount>=3))) {
            pressure=contactCount;
            observedAt = now;
            observedZone = contact.zone;
            rotated = false;
            lastReport = now;
            emit('sight', { actor: contact.id, team: ctTeam, zone: contact.zone, detail: { observedBy: 'CT', visibleAttackers: seenAttackers.length, ...(atlas?{inSector:pressure}:{}) } });
        }
        const throwingFrom=new Set<string>();
        const throwers = ms.fighters.filter(f => f.alive && !transit.has(f.id));
        for (const f of fairOrder ? initiativeOrder(throwers, rng) : throwers) {
            if (winner !== null)
                break;
            if (!f.alive)
                continue; // Earlier HE in this tick may have killed a queued thrower.
            const foes = ms.fighters.filter(x => x.alive && x.team !== f.team && !transit.has(x.id) && visible(f, x));
            // The squad spaces throws from the same doorway. A second lane
            // can still combine its flash or grenade with the first.
            const throwingLane=f.team+f.zone;
            if(atlas && throwingFrom.has(throwingLane)) continue;
            if(pro&&(handsBusy.has(f.id)||(nextThrow.get(f.id)??0)>now))continue;
            if(atlas&&(f.blindedUntil>now||f.id===defuser||(f.id===planter&&plantAt===null)))continue;
            const ownFire=fires.get(f.zone);
            if(atlas && ownFire && ownFire.until>now && ownFire.until-now<=5 && f.blindedUntil<=now
                && ownFire.actor.team!==f.team && f.equipment.utility.includes('smoke')){
                f.equipment.utility.splice(f.equipment.utility.indexOf('smoke'),1);
                throwingFrom.add(throwingLane);
                const use=emit('smoke',{team:f.team,actor:f.id,zone:f.zone,detail:{item:'smoke',reason:'封烟灭火'}});
                smokes.set(f.zone,now+18);
                gaps.delete(f.zone);
                handsBusy.add(f.id);
                fires.delete(f.zone);
                emit('extinguish',{team:f.team,actor:f.id,zone:f.zone,causes:[use.id,ownFire.cause],detail:{item:'smoke'}});
                continue;
            }
            const familiarity = series.teams[f.team].dynamics.tacticFamiliarity[ms.map + ':' + decisions[f.team].tactic] ?? 60;
            const reserve=plans && shouldReserveUtility(plans[f.team].utility,f.side,executing,plantAt!==null,foes.some(e=>e.zone===f.zone));
            if(reserve && foes.length && f.equipment.utility.length) rule('utility','waiting',f.team,'保持远处接触，暂时保留道具',f.id,f.zone);
            if(!reserve && ruleStates.get('utility:'+f.id)?.status==='waiting')rule('utility','released',f.team,'进入执行阶段或近点交火，允许使用道具',f.id,f.zone);
            const stock=f.equipment.utility;
            if(reserve||saving.has(f.id)||!stock.length)continue;
            // A posted defender with a loaded weapon takes the first shot.
            // Grenades are used from cover or between bursts.
            if(atlas && f.side==='CT' && foes.length && !lastShot.has(f.id) && plantAt===null) continue;
            const lastHop=destinations.get(f.id)?.[0];
            const entry=plantAt===null?siteZone():bombZone!;
            let plannedThrow=atlas && plantAt===null ? setPlay(map,f,now,executeAt,tactics[ctTeam].id==='retake'):undefined;
            if(atlas && !plannedThrow&&stock.includes('he')&&lastHop&&(smokes.get(lastHop)??0)>now+2&&(gaps.get(lastHop)??0)<=now
               &&sightRange(map,f.zone,lastHop))plannedThrow={item:'he',zone:lastHop,reason:'炸烟开视野'};
            if(atlas && !plannedThrow && stock.includes('flash') && (plantAt!==null?f.side==='CT':f.side==='T'&&now>=executeAt-1)
                && (lastHop===entry||(!executing&&sightRange(map,f.zone,entry))) && f.zone!==entry
                && (smokes.get(entry)??0)<=now && movers.some(o=>o.alive&&o!==f&&o.team===f.team&&(o.zone===f.zone||transit.get(o.id)?.to===entry)))
                plannedThrow={item:'flash',zone:entry,reason:plantAt===null?'掩护队友进点':'回防闪光'};
            if(pro&&!plannedThrow&&plantAt!==null&&!foes.length&&(volley.get(throwingLane)??0)<=now){
                const timeLeft=plantAt+ECONOMY.bombSeconds-now;
                if(f.side==='CT'&&stock.includes('smoke')&&lastHop===entry&&timeLeft>(f.equipment.kit?8:13)&&!smokedAt(entry))
                    plannedThrow={item:'smoke',zone:entry,reason:'封烟掩护拆包'};
                if(f.side==='T'&&defuseStartEvent&&f.zone!==entry&&shortestPath(map,f.zone,entry).seconds<=5){
                    const item=stock.includes('he')?'he':stock.includes('fire')&&!smokedAt(entry)?'fire':undefined;
                    if(item)plannedThrow={item,zone:entry,reason:'听到拆包声后阻止拆除'};
                }
                if(f.side==='T'&&!plannedThrow&&now-plantAt<=7&&stock.includes('fire')){
                    const approach=shortestPath(map,map.ctSpawn,entry).zones.at(-2)!;
                    if(approach!==f.zone&&!smokedAt(approach))plannedThrow={item:'fire',zone:approach,reason:'延缓回防入场'};
                }
            }
            if(pro&&!plannedThrow&&f.side==='CT'&&plantAt===null&&observedAt!==null&&observedZone&&now-observedAt<=3&&
                !foes.length&&!smokedAt(observedZone)&&stock.includes('flash')&&cts.some(c=>c!==f&&c.alive&&!transit.has(c.id)&&
                    sightRange(map,c.zone,observedZone!)!==null))
                plannedThrow={item:'flash',zone:observedZone,reason:'接报后给队友反闪'};
            if(pro&&!plannedThrow&&!foes.length&&plantAt===null&&(f.side==='CT'||(!executing&&now<executeAt-7))&&now>9
                &&(volley.get(throwingLane)??0)<=now&&!decisions[f.team].positions?.[f.id]){
                // Use only the team's own clock and the lanes known at freeze
                // time. CTs cannot react to a hidden execute countdown.
                const defender=f.side==='CT';
                const approach=defender?watchLine(map,f.zone):destinations.get(f.id)?.[0];
                const gate=approach??(defender?getZone(map,f.zone).sightlines.find(l=>[map.mid,map.laneA,map.laneB].includes(l.to))?.to:undefined);
                const probe=readyAt.get(f.id)??0;
                if(gate&&canThrow(map,f.zone,gate)&&!smokedAt(gate)&&!smokedAt(f.zone)){
                    const time=defender?Math.round(sampled.firstKill)-now:probe-now;
                    const key=f.team+':'+gate;
                    const kind=time>7?'fire':time>3?'he':defender?'smoke':'flash';
                    if(time>=1&&time<=13&&stock.includes(kind)&&(cooldown.get(key)??0)<=now&&!routines.has(f.team+':'+kind+':'+gate)){
                        plannedThrow={item:kind,zone:gate,reason:defender?'分段延缓突破':'提前清理近点'};
                        cooldown.set(key,now+(kind==='fire'?6:3));
                    }
                }
            }
            if(pro && !plannedThrow && !foes.length){
                const retake=plantAt!==null && f.side==='CT';
                const window=plantAt===null && f.side==='T' && now>=executeAt-Math.round(sampled.flashLead) && now<=executeAt+3;
                const aim=retake?bombZone!:entry;
                const supported=movers.some(o=>o.alive&&o.team===f.team&&o!==f&&(o.zone===f.zone||transit.get(o.id)?.to===aim||o.zone===aim));
                if((window||retake)&&supported&&f.zone!==aim&&(volley.get(throwingLane)??0)<=now)
                    plannedThrow=coverThrow(map,f,aim,retake,routines);
            }
            if(pro&&plannedThrow&&!canThrow(map,f.zone,plannedThrow.zone))plannedThrow=undefined;
            if(plannedThrow){
                const {item,zone}=plannedThrow;
                const key=f.team+':'+item+':'+zone;
                if(routines.has(key)||!stock.includes(item)||(item!=='he'&&((smokes.get(zone)??0)>now||(fires.get(zone)?.until??0)>now)))plannedThrow=undefined;
                else routines.add(key);
            }
            if (plannedThrow || (foes.length && rng.next() < .1 + familiarity / 800)) {
                const enemy = plannedThrow?undefined:rng.pick(foes), zone=plannedThrow?.zone??enemy!.zone;
                let choice=plannedThrow?stock.indexOf(plannedThrow.item):0;
                if(atlas && !plannedThrow){
                    const smoked=(smokes.get(zone)??0)>now;
                    const burning=(fires.get(zone)?.until??0)>now;
                    const pack=foes.filter(o=>o.zone===zone).length>=2;
                    const priorities=f.side==='CT'&&pack?['fire','he','flash','smoke']
                        :zone===f.zone?['he','flash']:['flash','he','smoke','fire'];
                    const item=priorities.find(u=>stock.includes(u)&&!(u==='fire'&&(smoked||burning))
                        &&!(u==='smoke'&&(smoked||burning)));
                    if(!item)continue;
                    choice=stock.indexOf(item);
                }
                if(atlas){throwingFrom.add(throwingLane);handsBusy.add(f.id);}
                const item = stock.splice(choice,1)[0];
                if(pro){
                    volley.set(throwingLane,now+2);
                    nextThrow.set(f.id,now+3);
                    release(f,{item,zone,reason:plannedThrow?.reason??'接触投掷'},familiarity,enemy);
                }else detonate(f,item,zone,plannedThrow?.reason??'接触投掷',familiarity,enemy,foes);
            }
        }
        for (const [zone, fire] of fires)
            if (fire.until > now) {
                for (const victim of ms.fighters.filter(f => f.alive && f.team !== fire.actor.team && !transit.has(f.id) && f.zone === zone))
                    damage(fire.actor, victim, 8 + player(fire.actor).attributes.utility / 20, 'fire', fire.cause);
            }
        if (winner !== null)
            break;
        if (!adapted && !executing && decisions[tTeam].adaptive && now >= tactics[tTeam].pace + 7 && now < 70) {
            const seenDefenders = cts.filter(c => c.alive && !transit.has(c.id) && ts.some(t => t.alive && !transit.has(t.id) && visible(t, c)));
            const ownIGL = ts.find(f => f.alive && player(f).role === 'IGL') ?? (modern && ts.some(f => player(f).role === 'IGL') ? undefined : ts.filter(f => f.alive).sort((a, b) => player(b).attributes.gameSense - player(a).attributes.gameSense)[0]);
            const guards=seenDefenders.filter(c=>getZone(map,c.zone).site===target);
            const overloaded=guards.length>=3 || !!(pro&&guards.length>=2&&now<executeAt-7&&
                ts.some(t=>t.alive&&!transit.has(t.id)&&getZone(map,t.zone).site===(target==='A'?'B':'A')&&!seenDefenders.some(c=>visible(t,c))));
            if (ownIGL && overloaded && rng.next() < player(ownIGL).attributes.gameSense / 125) {
                const old = target;
                target = target === 'A' ? 'B' : 'A';
                attackSite = target;
                adapted = true;
                if(pro)for(const t of ts)readyAt.set(t.id,now);
                const info = emit('info', { actor: ownIGL.id, team: tTeam, zone: siteZone(), detail: { fromSite: old, toSite: target, observedDefenders: seenDefenders.length, reason: 'IGL 依据已看见的多人防守改变进攻方向' } });
                for (const f of ts.filter(f => f.alive && !transit.has(f.id) && !openingPending(f)))
                    order(f, siteZone());
                emit('tactic', { team: tTeam, causes: [info.id], detail: { id: decisions[tTeam].tactic, target, adapted: true } });
            }
        }
        // A committed rush goes through the first doorway without camping there
        // for the same setup window as a contact or split.
        let canExecute=true;
        if(plans?.[tTeam].execution==='regroup'&&!executing&&now>=executeAt){
            const aliveTs=ts.filter(f=>f.alive);
            const staged=aliveTs.filter(f=>!transit.has(f.id)&&!destinations.get(f.id)?.length&&f.zone!==map.tSpawn).length;
            const travel=Math.max(...aliveTs.map(f=>shortestPath(map,f.zone,siteZone()).seconds))+ECONOMY.plantSeconds;
            canExecute=regroupReady(aliveTs.length,staged,now,executeAt,ECONOMY.roundSeconds-now,travel);
            rule('regroup',canExecute?'executing':'waiting',tTeam,canExecute?`结束集结等待，${staged} 名队员已就位`:`等待分路队友就位，当前 ${staged}/${aliveTs.length}`);
        }
        if (!executing && now >= executeAt && canExecute) {
            executing = true;
            if(plans)rule('execution','executing',tTeam,'进攻队伍开始向目标包点推进',undefined,siteZone());
            for (const f of ts.filter(f => f.alive && !saving.has(f.id))) {
                if (transit.has(f.id) || openingPending(f))
                    continue;
                if(pro) readyAt.set(f.id,now);
                order(f, siteZone());
            }
        }
        // Finish paths from staging points after they arrive (including fakes and split routes).
        if (executing)
            for (const f of ts.filter(f => f.alive && !transit.has(f.id) && !saving.has(f.id))){
                if(atlas && plantAt!==null && f.zone!==bombZone && sightRange(map,f.zone,bombZone!) && !smokedAt(f.zone)){
                    // Keep the planted bomb covered from an actual flank. A close
                    // holder cannot guard the bomb from a neighbouring room.
                    if(!closeHold(f)&&decisions[tTeam].stances?.[f.id]!=='close'){
                        destinations.delete(f.id);
                        continue;
                    }
                }
                if (!destinations.get(f.id)?.length && f.zone !== siteZone()) order(f, siteZone());
            }
        if(atlas && bombZone && plantAt===null){
            // Send one survivor to the known C4 drop. Keep that assignment in transit.
            const drop=bombZone;
            const runner=ts.find(f=>f.id===retriever&&f.alive)??ts.filter(f=>f.alive&&!transit.has(f.id))
                .sort((a,b)=>shortestPath(map,a.zone,drop).seconds-shortestPath(map,b.zone,drop).seconds)[0];
            if(runner&&!transit.has(runner.id)){
                if(runner.id!==retriever){
                    retriever=runner.id;
                    emit('info',{team:tTeam,actor:runner.id,zone:drop,causes:dropCause?[dropCause]:[],
                        detail:{reason:'就近回收掉落的炸弹',recoverBomb:true}});
                }
                if(pro) readyAt.set(runner.id,now);
                order(runner,drop);
            }
        }
        const preparation = series.teams[ctTeam].dynamics.mapPreparation[ms.map];
        const responseTime=Math.max(1,16-series.teams[ctTeam].dynamics.communication/10-preparation/20);
        const urgency=atlas&&pressure>=3?2:pro&&pressure===2?1:0;
        if(plans?.[ctTeam].rotation==='hold' && observedAt!==null && plantAt===null)rule('rotation','held',ctTeam,'接到接触报告，按指令保持当前防区',undefined,observedZone??undefined,events.filter(e=>e.kind==='sight').slice(-1).map(e=>e.id));
        if ((!atlas || plantAt===null) && plans?.[ctTeam].rotation!=='hold' && decisions[ctTeam].adaptive && observedAt !== null && (!modern || now - observedAt <= 12) && !rotated && now >= observedAt + responseTime + (tactics[ctTeam].id === 'fastRotate' ? -2 : 0) - urgency) {
            rotated = true;
            const seen = getZone(map, observedZone!).site;
            const dest = seen === 'A' ? map.siteA : seen === 'B' ? map.siteB : map.mid;
            emit('info', { team: ctTeam, zone: observedZone!, detail: { delay: now - observedAt, observedAt, informationAge: now - observedAt, ...(atlas?{inSector:pressure}:{}) } });
            // No secret T target is used here: only the first observed zone.
            if (seen === 'A' || seen === 'B') {
                const opposite = seen === 'A' ? map.siteB : map.siteA;
                const candidates = cts.filter(f => f.alive && !transit.has(f.id)
                    && !openingPending(f) && (!atlas || !seenAttackers.some(enemy=>visible(f,enemy))) && f.zone !== dest && !destinations.get(f.id)?.includes(dest));
                const anchor = candidates.find(f => modern ? getZone(map, f.zone).site === getZone(map, opposite).site : f.zone === opposite);
                const responders = candidates.filter(f => f !== anchor || (!modern && tactics[ctTeam].id === 'fastRotate')).sort((a, b) => shortestPath(map, a.zone, dest).seconds - shortestPath(map, b.zone, dest).seconds);
                const limit = atlas ? (pressure>=3?3:pressure<=1 && tactics[ctTeam].id!=='fastRotate'?1:2)
                                    : tactics[ctTeam].id === 'fastRotate' ? 4 : 2;
                for (const f of responders.slice(0,limit))
                    order(f, dest);
            }
        }
        if(atlas && tactics[ctTeam].id==='earlyInfo' && observedAt===now && plantAt===null){
            for(const scout of cts.filter(f=>f.alive&&!transit.has(f.id)&&!decisions[ctTeam].positions?.[f.id])){
                if(![map.laneA,map.laneB].includes(scout.zone)||!seenAttackers.some(t=>visible(scout,t))) continue;
                const dest=scout.zone===map.laneA?map.siteA:map.siteB;
                order(scout,dest);
                emit('info',{actor:scout.id,team:ctTeam,zone:scout.zone,detail:{reason:'前探确认接触，回撤守点',fallBack:dest}});
            }
        }
        if (plantAt !== null)
            for (const f of cts.filter(f => f.alive && !transit.has(f.id) && !saving.has(f.id))) {
                const required = shortestPath(map, f.zone, bombZone!).seconds + (f.equipment.kit ? 5 : 10), remaining = plantAt + 40 - now;
                const hopeless = cts.filter(x => x.alive).length <= 2 && ts.filter(x => x.alive).length >= 4;
                const unfavorable=hopeless && decisions[f.team].risk !== 'aggressive' && player(f).attributes.gameSense >= 65 && WEAPONS[f.equipment.weapon].price >= 1050;
                const safeSave = plans ? shouldSave(plans[ctTeam].postPlant,remaining,required,unfavorable) : remaining <= required || unfavorable;
                if(plans && unfavorable && !safeSave) rule('retake','executing',ctTeam,'人数不利，按指令继续回防',f.id,bombZone!,events.filter(e=>e.kind==='plant').map(e=>e.id));
                if(atlas&&f.zone===bombZone)destinations.delete(f.id);
                if (safeSave && f.zone !== bombZone) {
                    saving.add(f.id);
                    order(f, map.ctSpawn);
                    emit('save', { actor: f.id, team: f.team, zone: f.zone, weapon: f.equipment.weapon, detail: { decision: true, reason: remaining <= required ? '无法及时到达并拆包' : '人数劣势，保留长枪', remaining, required } });
                }
                else if (f.zone !== bombZone && (atlas ? destinations.get(f.id)?.at(-1)!==bombZone : !destinations.get(f.id)?.length))
                    order(f, bombZone!);
            }
        // An established angle has initiative over an exposed arrival. Blind or
        // smoked-off defenders still need a legal sightline before they can fire.
        const holding = (f:Fighter) => now-(arrivedAt.get(f.id)??now)>=3
            && (plantAt===null ? f.side==='CT' : f.side==='T');
        const initiativeBonus=(f:Fighter)=>{
            if(!atlas)return 0;
            const ready=exposed.has(f.id)&&holding(f);
            if(!pro)return ready?.62:0;
            const answer=tradeResponse.get(f.id);
            if(answer?.readyAt===now)return .24;
            if(!ready)return 0;
            const bearing=watchLine(map,f.zone);
            const posted=ms.fighters.some(o=>o.team!==f.team&&o.alive&&exposed.has(o.id)&&!transit.has(o.id)&&
                (o.zone===bearing||(o.zone===f.zone&&closeHold(f)))&&visible(f,o));
            // A static gun has to turn when a split arrives off the held line.
            return posted?.62:bearing?0:.17;
        };
        const shooters = ms.fighters.filter(f => f.alive && !transit.has(f.id)).map(f => ({f,priority:rng.next()-initiativeBonus(f)})).sort((a,b)=>a.priority-b.priority).map(x=>x.f);
        for (const f of shooters) {
            if (winner !== null)
                break;
            if (!f.alive || handsBusy.has(f.id) || (planter === f.id && plantStart !== null && plantAt === null) || (defuser === f.id && defuseStart !== null) || now - (lastShot.get(f.id) ?? -10) < (WEAPONS[f.equipment.weapon].category === 'awp' ? 3 : atlas && WEAPONS[f.equipment.weapon].category!=='pistol' ? 1 : 2))
                continue;
            const response = tradeResponse.get(f.id);
            const foes = ms.fighters.filter(e => e.alive && e.team !== f.team && !transit.has(e.id) && visible(f, e) && !(response?.target === e.id && now < response.readyAt));
            const last=sightMemory.get(f.id);
            let suppress:RoundEvent|undefined;
            // Smoke does not bypass the same reaction clock as a visible trade.
            if(pro&&!foes.length&&last&&now-last.at<=2&&f.blindedUntil<=now&&last.detail.from===f.zone&&
                !(response && response.target===last.target && now<response.readyAt)&&
                !closeHold(f)&&WEAPONS[f.equipment.weapon].category!=='awp'&&sightRange(map,f.zone,last.zone!)&&
                !clearSight(map,f.zone,last.zone!,smokes,now,gaps)){
                // Fire at the last exposed position, not a tracked target. A
                // moved player is never hit and no new sight report is issued.
                const target=ms.fighters.find(e=>e.id===last.target&&e.alive&&e.zone===last.zone&&!transit.has(e.id));
                sightMemory.delete(f.id);
                if(target&&now-(arrivedAt.get(target.id)??0)>now-last.at&&!tucked(target)&&!closeHold(target)){
                    foes.push(target);
                    suppress=last;
                }else{
                    lastShot.set(f.id,now);
                    emit('info',{actor:f.id,team:f.team,zone:last.zone,causes:[last.id],detail:{reason:'向烟前最后位置短扫',suppression:true}});
                }
            }
            if (!foes.length)
                continue;
            // Narrow entrances expose a lead pair, with the rest providing trades rather than five simultaneous guns.
            if (f.side === 'T' && (plantAt === null || atlas)) {
                const entry = entrance.get(f.id);
                const peers = ts.filter(t => t.alive && !transit.has(t.id) && t.zone === f.zone && ((atlas && (plantAt!==null || ![map.siteA,map.siteB].includes(f.zone))) || entrance.get(t.id) === entry)).sort((a, b) => player(b).attributes.entry - player(a).attributes.entry);
                if (peers.indexOf(f) >= 2 && foes.some(e => e.zone === f.zone || getZone(map, e.zone).site === getZone(map, f.zone).site))
                    continue;
            }
            const aimLine=pro&&holding(f)?watchLine(map,f.zone):undefined;
            const threat=(o:Fighter)=>(o.zone===aimLine?3:0)+(o.zone===f.zone?4:0)+((lastShot.get(o.id)??-10)>=now-1?2:0)
                +(now-(arrivedAt.get(o.id)??0)<=1?1:0);
            const enemy = (modern && response && now >= response.readyAt ? foes.find(e => e.id === response.target) : undefined) ?? foes.sort((a,b)=>atlas?threat(b)-threat(a):a.hp-b.hp||a.id.localeCompare(b.id))[0];
            lastShot.set(f.id, now);
            const gun = WEAPONS[f.equipment.weapon], p = player(f), team = series.teams[f.team];
            const zone = getZone(map, enemy.zone), range = closeHold(f) || closeHold(enemy) ? 'close' : sightRange(map, f.zone, enemy.zone)!, ri = range === 'close' ? 0 : range === 'mid' ? 1 : 2;
            const allies = ms.fighters.filter(x => x.alive && x.team === f.team && !transit.has(x.id) && visible(x, enemy)).length;
            const lone = ms.fighters.filter(x => x.team === f.team && x.alive).length === 1;
            const positioning = (p.attributes.positioning - 70) / 500, aim = (p.attributes.aim - 70) / 160, role = gun.category === 'awp' ? (p.attributes.awp - 70) / 200 : 0;
            const tactical = (f.side === 'CT' ? (p.attributes.defense - 70) / 450 : events.some(e => e.kind === 'kill') ? 0 : (p.attributes.entry - 70) / 350);
            const synergy = Math.min(.08, (allies - 1) * p.attributes.teamwork / 2000);
            const mapSkill = (p.mapProficiency[ms.map] - 70) / 600;
            const blindness = f.blindedUntil > now ? .22 : 1, smoke = suppress ? .26 : smokedAt(enemy.zone) ? .48 : 1;
            const belief = (team.dynamics.belief - 70) / 1500;
            const enemyAttacking = enemy.side === 'T' && plantAt === null;
            const established = now - (arrivedAt.get(enemy.id) ?? 0) >= 4 && !enemyAttacking;
            const crossfire = atlas && established && (!pro || (enemy.blindedUntil<=now&&!smokedAt(enemy.zone))) && !enemyAttacking && plantAt===null
                && cts.some(c=>c!==enemy&&c.alive&&c.zone!==enemy.zone&&!transit.has(c.id)&&visible(c,f));
            // A fixed percentage-point deduction once drove e.g. a ranged Glock
            // to the minimum hit chance regardless of the shooter's attributes.
            const exposureScale=atlas && gun.category==='pistol' ? Math.min(1,gun.accuracy[ri]/.73) : 1;
            const cover = exposureScale * zone.cover * (established ? (plantAt !== null && enemy.side === 'T' ? postPlantCover : crossfire ? .64 : atlas ? .53 : .35) : .04);
            const coordinated=pro&&allies>1&&(enemy.blindedUntil>now||response?.target===enemy.id);
            const movingPenalty = now - (arrivedAt.get(f.id) ?? 0) < 2 ? exposureScale*(coordinated?.07:atlas&&plantAt===null&&f.side==='T'&&gun.category!=='pistol'?.21:.12) : 0;
            const linedUp=aimLine===enemy.zone;
            const revenge=pro&&response?.target===enemy.id&&now>=response.readyAt&&now<=response.readyAt+2;
            const chance = clamp((gun.accuracy[ri]+(linedUp?.045:0)+(revenge?.075:0) + aim + role + positioning + tactical + synergy + mapSkill + (lone ? (p.attributes.clutch - 70) / 350 : 0) + (form.get(f.id) ?? 0) + belief - cover - movingPenalty) * blindness * smoke, .035, .94);
            const duel = emit('duel', { actor: f.id, target: enemy.id, team: f.team, zone: enemy.zone, weapon: gun.id, ...(suppress?{causes:[suppress.id]}:{}), detail: { ...(pro?{from:f.zone}:{}),...(suppress?{lastSeen:suppress.id}:{}),...(revenge?{respondingTo:response!.cause}:{}),...(linedUp?{posted:true}:{}),...(crossfire?{crossfire:true}:{}), range, chance, aim, role, positioning, tactical, synergy, mapSkill, blindness, smoke, allies, cover, movingPenalty } });
            if(pro&&!suppress)sightMemory.set(f.id,duel);
            const hitShot = rng.next() < chance;
            if (planned) duel.detail.hit = hitShot;
            if (hitShot) {
                const roll=rng.next();
                const impact=atlas?shot(gun,range,p.attributes.aim,enemy,roll):undefined;
                const headshot=impact?impact.part==='head':roll<.1+p.attributes.aim/650;
                duel.detail.headshot=headshot;
                if(impact)duel.detail.hitGroup=impact.part;
                const armored=impact?.armored??(enemy.equipment.armor>0 && (!headshot || enemy.equipment.helmet));
                const armorFactor=armored?gun.penetration:1;
                damage(f,enemy,impact?.amount??gun.damage*(headshot?3:1)*armorFactor,gun.id,duel.id);
                if (armored)
                    enemy.equipment.armor = Math.max(0, enemy.equipment.armor - 5);
            }
        }
        if (winner !== null)
            break;
        const ta = ts.filter(f => f.alive), ca = cts.filter(f => f.alive);
        if (plantAt === null) {
            if (!ca.length) {
                winner = tTeam;
                reason = 'elimination';
                break;
            }
            if (!ta.length) {
                winner = ctTeam;
                reason = 'elimination';
                break;
            }
            const carrier = ta.find(f => f.hasBomb && !transit.has(f.id) && f.zone === siteZone());
            if (carrier && (!pro||!handsBusy.has(carrier.id)) && !ca.some(f => !transit.has(f.id) && f.zone === carrier.zone)) {
                if(planter!==carrier.id&&pro&&plans?.[ctTeam].rotation!=='hold'&&decisions[ctTeam].adaptive){
                    const listener=ca.find(f=>!transit.has(f.id)&&shortestPath(map,f.zone,carrier.zone).seconds<=5);
                    if(listener){
                        const call=emit('info',{actor:listener.id,team:ctTeam,zone:carrier.zone,detail:{plantSound:true,reason:'近点听到下包声，通知队友回防'}});
                        for(const f of ca){
                            if(transit.has(f.id)||openingPending(f)||ts.some(t=>t.alive&&!transit.has(t.id)&&visible(f,t)))continue;
                            order(f,carrier.zone);
                            rule('retake','responding',ctTeam,'收到下包声报告，向包点靠拢',f.id,carrier.zone,[call.id]);
                        }
                    }
                }
                if (planter !== carrier.id) {
                    plantStart = now;
                    planter = carrier.id;
                }
                if (plantStart !== null && now - plantStart >= ECONOMY.plantSeconds && now <= ECONOMY.roundSeconds) {
                    plantAt = now;
                    bombZone = carrier.zone;
                    carrier.hasBomb = false;
                    cashBook(carrier.id).objectiveRewards += ECONOMY.plantPersonal;
                    emit('plant', { actor: carrier.id, team: tTeam, zone: bombZone, detail: { site: attackSite, explodeAt: now + ECONOMY.bombSeconds, startAt: plantStart, duration: now - plantStart } });
                }
            }
            else {
                plantStart = null;
                planter = null;
            }
            if (plantAt === null && now >= ECONOMY.roundSeconds) {
                winner = ctTeam;
                reason = 'time';
                emit('timerEnd', { team: ctTeam });
                break;
            }
        }
        else {
            const available=ca.filter(f=>!transit.has(f.id)&&f.zone===bombZone&&(!pro||!handsBusy.has(f.id)));
            const defender=atlas ? available.find(f=>f.id===defuser)??available.find(f=>f.equipment.kit)??available[0] : available[0];
            const clearRequired=plans?.[ctTeam].postPlant==='clear'&&ta.length>0;
            if(defender && clearRequired)rule('clear','waiting',ctTeam,'已到达包点，按指令先清除剩余对手再拆包',defender.id,bombZone!);
            if(defender && !clearRequired && ruleStates.get('clear:'+defender.id)?.status==='waiting')rule('clear','completed',ctTeam,'对手已经清空，可以开始拆包',defender.id,bombZone!,events.filter(e=>e.kind==='kill').slice(-1).map(e=>e.id));
            if (defender && !clearRequired && !ta.some(f => !transit.has(f.id) && (pro&&defender.blindedUntil>now?f.zone===defender.zone:visible(defender, f)))) {
                if (defuser !== defender.id) {
                    recordDefuseStop();
                    defuser = defender.id;
                    defuseStart = now;
                    if(planned&&now<plantAt+ECONOMY.bombSeconds){
                        const plant=events.find(e=>e.kind==='plant')!;
                        defuseStartEvent=emit('defuseStart',{actor:defender.id,team:ctTeam,zone:bombZone!,causes:[plant.id],detail:{kit:defender.equipment.kit,duration:defender.equipment.kit?5:10}});
                    }
                }
                const duration = defender.equipment.kit ? 5 : 10;
                if (defuseStart !== null && now - defuseStart >= duration && now < plantAt + 40) {
                    winner = ctTeam;
                    reason = 'defuse';
                    cashBook(defender.id).objectiveRewards += ECONOMY.defusePersonal;
                    emit('defuse', { actor: defender.id, team: ctTeam, zone: bombZone!, ...(planned&&defuseStartEvent?{causes:[defuseStartEvent.id]}:{}), detail: { startAt: defuseStart, duration, kit: defender.equipment.kit } });
                    break;
                }
            }
            else {
                recordDefuseStop();
                defuser = null;
                defuseStart = null;
                defuseStartEvent = null;
            }
            if (now >= plantAt + 40) {
                winner = tTeam;
                reason = 'explode';
                emit('explode', { team: tTeam, zone: bombZone! });
                break;
            }
        }
    }
    if (winner === null)
        throw new Error(`回合无合法终局 seed=${series.seed}`);
    if(plans){
        for(const state of ruleStates.values()){
            if(state.status!=='waiting')continue;
            const f=ms.fighters.find(f=>f.id===state.actor);
            rule(state.id,'interrupted',state.team,f&&!f.alive?'选手阵亡，等待指令终止':'回合结束，未完成的等待指令终止',f?.id,f?.zone,events.filter(e=>e.kind==='kill'&&e.target===state.actor).slice(-1).map(e=>e.id));
        }
    }
    for (const f of ms.fighters.filter(f => f.alive))
        emit('save', { actor: f.id, team: f.team, zone: f.zone, weapon: f.equipment.weapon, detail: { winner: f.team === winner } });
    emit('roundEnd', { team: winner, alive: alive(), detail: { reason } });
    for (const index of [0, 1] as const) {
        const old = ms.lossTiers[index];
        ms.lossTiers[index] = winner === index ? Math.max(0, old - 1) : Math.min(4, old + 1);
        const d = series.teams[index].dynamics;
        d.belief = clamp(70 + (d.belief - 70) * .92 + (winner === index ? 1.4 : -1.4), 48, 86);
        d.chemistry = clamp(d.chemistry + .015);
        const key = ms.map + ':' + decisions[index].tactic;
        d.tacticFamiliarity[key] = clamp((d.tacticFamiliarity[key] ?? 60) + .08);
    }
    const ctKills = events.filter(e => e.kind === 'kill' && e.team === ctTeam).length;
    for (const f of ms.fighters) {
        const book = cashBook(f.id);
        let reward = winner === f.team ? (reason === 'defuse' || reason === 'explode' ? ECONOMY.bombWin : ECONOMY.win) : ECONOMY.loss[book.lossTierBefore];
        if (reason === 'time' && f.side === 'T' && f.alive)
            reward = 0;
        if (f.side === 'T' && reason === 'defuse')
            reward += ECONOMY.plantedLoss;
        if (f.side === 'CT')
            reward += ctKills * ECONOMY.ctKillTeam;
        book.teamRewards = reward;
        f.cash = Math.min(ECONOMY.maxCash, f.cash + book.killRewards + book.objectiveRewards + reward);
        book.cashAtEnd = f.cash;
        book.lossTierAfter = ms.lossTiers[f.team];
        book.carriedEquipment = f.alive ? structuredClone(f.equipment) : null;
        if (!f.alive)
            f.equipment = emptyEquipment(f.side);
    }
    ms.score[winner]++;
    const result: RoundResult = { number: n + 1, map: ms.map, sides, decisions: structuredClone(decisions), winner, reason, events, economy, initial, final: structuredClone(ms.fighters), commentary: [], score: [...ms.score] };
    if(atlas) result.topology='atlas-1';
    if(plans) result.plans=structuredClone(plans);
    result.commentary = renderCommentary(result, series);
    ms.rounds.push(result);
    ms.winner = mapWinner(ms.score);
    series.rngState = rng.state;
    completeMap(series);
    return result;
}
export function simulateSeries(series: Series) { let count = 0; while (series.status === 'playing') {
    resolveRound(series);
    if (++count > 2000)
        throw new Error('超出安全回合上限');
} return series; }
