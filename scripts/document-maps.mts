import {MAPS,getZone} from '../src/domain/maps.ts';
import {writeFileSync} from 'node:fs';
const lines=['# 地图区域与轮转路线','','本文件由 `scripts/document-maps.mts` 从当前实际配置生成。新比赛使用 atlas-1。Minimaps by [setpos.gg](https://setpos.gg) · [CC BY 4.0](https://github.com/setposgg/cs2-minimaps#credit)。点位、耗时、枪线与掩体为 Roundcraft 的区域级估计。','','**路径按出发方向列出。** 单向落差不能原路返回。表内仅计净移动秒数，拥堵、等队友、烟火和交火可能延迟抵达。跨区交火必须有对应枪线，烟会封住出发区、目标区或注明的中间区域。近角架点落位后会放弃跨区视野。','','Nuke 上下层只通过坡道、秘密通道、通风管等路线连接，不因名称相近就隔层对射。',''];
for(const map of MAPS){
 lines.push(`## ${map.name}`,'','| 区域 | 可步行相邻区域（秒） | 可见相邻枪线 |','| --- | --- | --- |');
 const name=(id:string)=>map.zones.find(z=>z.id===id)!.name;
 for(const zone of map.zones)lines.push(`| ${zone.name} | ${zone.paths.map(p=>`${name(p.to)} ${p.seconds}s${getZone(map,p.to).paths.some(edge=>edge.to===zone.id)?'':'（单向）'}`).join('、')} | ${zone.sightlines.map(p=>`${name(p.to)}（${({close:'近',mid:'中',long:'远'})[p.range]}${p.through?'，经'+name(p.through):''}）`).join('、')||'无跨区域枪线'} |`);
 lines.push('');
}
lines.push('## 边界','','区域内采用代表性露身点。模拟省略了精确视点、高度坐标、可穿透材质、可破坏物、烟雾体素、弹跳轨迹与像素级投掷点位。不能用本表推断真实 CS2 中的精确跑图时间。配置改变后应重新生成本文件，并运行所有区域连通与无瞬移测试。','');
writeFileSync('docs/MAP_TOPOLOGY.md',lines.join('\n'));
console.log(`生成 ${MAPS.length} 张地图、${MAPS.reduce((n,m)=>n+m.zones.length,0)} 个区域的实际连接表`);
