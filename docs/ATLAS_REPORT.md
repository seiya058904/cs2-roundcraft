# Roundcraft 七图与比赛模拟验收

> 本文记录 v7。当前版本的职业比赛研究、旧存档雷达修复和新验收结果见[职业赛研究与验收](PRO_REPORT.md)。

新开系列赛使用 `causal-plans-v7`、`atlas-1` 和 `wp-v7-1`。[在线游玩](https://seiya058904.github.io/cs2-roundcraft/) · [上手指南](PLAY_GUIDE.md) · [逐点路线与视野](MAP_TOPOLOGY.md) · [模拟原始计数](atlas-audit.json) · [概率留出集](atlas-calibration.json)

**七张地图使用真实 CS2 场地的社区雷达图，走位和交火按区域模拟。** 比赛内用固定朝向的全图，保留场地比例和原有轮廓。画面与比赛左上角的可旋转、可裁切雷达有差别。本站叠加编号、点位、动线、烟火和事件。没有用 CS2 客户端逐帧测量或导入比赛录像。

## 先用两回合验收

1. 在总览的七图战术室选 Mirage，点 B，比较 T 和 CT 两条起跑路线。换到 Nuke 点 B 下层，可看到跨层入口。想看空底图及官方版式，可在“数据与规则”找到社区图来源和七张原图的外部对照页。
2. 用全新快速开赛的 Vitality 对 FURIA，保持默认均衡、种子 20261005。第一回合点 19 秒那次 Glock 首杀，对照两队存活条、molodoy 的阵亡位置和击杀信息。回放只能走到已播进度。
3. 播完第二回合，进入走位回放，筛选“投掷与效果”。第 34 秒 flameZ 从小屋向三楼投闪。向前一步，可见 YEKINDAR 的闪白标记。切到“全部击杀”和“伤害明细”，可以定位每次击杀及伤害的 HP 变化。这里的选手行动全部由游戏生成。
4. 另开沙盒 BO1，选一张图，开局战术切到夹击 B，指定 apEX 目标和途经点。播完回合后看“布阵执行”，核对途经、到达或阵亡。刷新后再看同一回合。选用其他指令、阵容或引擎时，结果会不同。

![Nuke 第二回合闪光及后续效果](media/atlas/flash.png)

[桌面比赛画面](media/match-desktop.png) · [390 像素的回放界面](media/match-mobile.png)

## 雷达来源和七图

Minimaps by [setpos.gg](https://setpos.gg)，采用作者明确按 [CC BY 4.0](https://github.com/setposgg/cs2-minimaps#credit) 发布的社区绘图。固定[源版本](https://github.com/setposgg/cs2-minimaps/tree/e7db55e2870a70f679efeae4683c5c79511638d0)，保留八张 1024 × 1024 深色 PNG 原始文件、[许可文本](../src/assets/radars/LICENSE.txt)和[逐图校准参数及 Git 对象编号](../src/assets/radars/sources.json)。游戏按比例显示并裁去多余边距。Valve 的客户端贴图仅通过 [CS2 Map Icons](https://github.com/MurkyYT/cs2-map-icons) 外链供对照。地图更新可能使两个来源存在版本差异。

下面的链接是 Chromium 渲染的实机布阵画面。每张图都用同一操作流程，亮色路线对应选中的队员。开局显示的是预计行程，计时从实际出发算起，等待队友、交火、烟火或回撤都会改变抵达时刻。

| 实机布阵 | 重点观察 | 本地 BO1 操作记录 |
| --- | --- | --- |
| [Dust II](media/atlas/DustII.png) | A 大道与猫道分流，B 洞出口、B 门和 B 窗各有独立枪线 | 34 秒经 B 车，同秒阵亡 |
| [Mirage](media/atlas/Mirage.png) | A 坡和宫殿的露身点分开，中路能接拱门或 B 短，窗口下跳单向 | 32 秒经 B 公寓，同秒阵亡 |
| [Inferno](media/atlas/Inferno.png) | 香蕉道过木堆、沙袋至石板，防守可由棺材或教堂支援，公寓可经阳台落点 | 34 秒经沙袋，同秒阵亡 |
| [Nuke](media/atlas/Nuke.png) | 左上层、右下层同尺度，坡道、风管和秘密通道负责换层。管底经单门或双开门进 B | 30 秒经黄门，42 秒到 B 下层 |
| [Ancient](media/atlas/Ancient.png) | 分开中路、甜甜圈、红房和洞穴，B 主道与洞穴支持夹击 | 34 秒经洞穴，38 秒到 B |
| [Anubis](media/atlas/Anubis.png) | 石桥和下方运河按通路分开，B 主道与水侧 B 连接形成两个入口 | 30 秒经 B 主道，37 秒到 B |
| [Cache](media/atlas/Cache.png) | 中路经公路转 A，或经通风管、棋盘房进 B，保留双架落差 | 30 秒经中路，38 秒到 B |

旧图共 78 个区域、208 条有向通路、47 组跨区枪线。新图对应 **159、435、163**。坐标由[地图数据](../src/domain/atlas.ts)管理，开局指令与模拟共用[人员分配](../src/domain/openings.ts)和[寻路](../src/domain/maps.ts)。[地图投影](../src/match/radarLayout.ts)区分区域中心、标签和露身点。72 组中心连线在透明边界处存在问题，已设置专用露身点。跨层转移分别画在两个入口，避免横穿两层画面。

[浏览器检查](../tests/e2e/tactical-map.spec.ts)在实际加载的雷达图片上按约一个像素的间距采样每段通路和双向枪线，检查透明度至少为 96/255。390 像素下逐一检查 145 个非出生点的点击中心。检查能排除明显的越界和标签遮挡。它无法识别所有不透明墙面、箱体高度、真实人物碰撞或像素级穿点。

## 参考职业赛后改了什么

- [HLTV 对 Astralis 在 Nuke 的历史复盘](https://www.hltv.org/news/25528/astraliss-nuke-analyzing-the-26-0-streak)强调外围拿信息、存活拖延、队友轮转和交叉火力。该文是 CS:GO 时期的战术参考。新模拟把前探、定点守枪和轮转分开，防守侧依据可见接触、投掷线索、情报延迟和同区压力安排支援，保留留守者。进攻侧可用夹击、假打和自由人牵制。连续打同一侧失利后，自动决策可换目标。
- [HLTV 关于轮转位的分析](https://www.hltv.org/news/38747/why-more-and-more-igls-are-taking-up-the-supportive-rotator-role)和[不同防守位的统计](https://www.hltv.org/news/39290/how-different-are-ct-positions-from-one-another-really)说明站位会改变支援和道具机会。新模拟按地图选择中路封锁、包点隔断和入口拖延。例如 Mirage 的窗口、售票亭和超市承担不同的烟位。投掷计划可在没有发现敌人时执行，是否命中再按实际占位结算。
- [Vitality 对 NAVI 的 Nuke 战报](https://www.hltv.org/news/44513/vitality-sweep-navi-to-win-their-fifth-title-in-a-row-at-blast-rivals-s1)提到道具压制和混烟扫射。[Valve 对烟雾交互的说明](https://www.counter-strike.net/cs2)包含枪弹和爆炸对烟体的影响。这里模拟烟封枪线、同区混烟命中衰减和 HE 暂时破烟。跨区盲扫和逐发子弹开洞尚未实现。
- [HLTV 观赛指南](https://www.hltv.org/news/38480/how-to-watch-counter-strike)和[职业统计口径说明](https://www.hltv.org/news/42485/introducing-rating-30)用于区分首杀、补枪和局势影响。游戏沿用自己的评分与胜率模型。职业队名和选手来自项目原有阵容快照，不把游戏数值当职业选手的实际比赛数据。

### 事件规则与边界

| 系统 | 新回合的可观察行为 |
| --- | --- |
| 走位 | 同秒先结算到达，再决定出发。同一方向每秒至多进入两人，双方不能在同一通路对穿。移动圆点表示在途进度，编号按到达记录更新。 |
| 道具 | 出手当秒不能开枪。闪光根据掩体、准备程度等估计 0 至 3 秒干扰。闪助只归给击杀前已生效、尚未到期的队友闪光。HE 对落点内多名敌人分别计算衰减和防具影响。 |
| 烟火 | 烟 18 秒，CT 燃烧弹 5 秒、T 燃烧瓶 7 秒。烟可灭火。HE 对烟造成最多 2 秒的缺口，过后按剩余时间重新封锁，补烟立即关闭缺口。时长是整数步长的游戏参数。 |
| 交火 | 武器、距离、移动、架枪时长、站位、交叉火力和闪白影响交锋。命中区分头、胸、腹、腿，护甲和头盔按部位参与。致命伤害从击杀追溯到具体命中，多人同秒交火也能区分。 |
| 掉包与回防 | 依据路线找回掉落的 C4。回防考虑接应、剩余爆炸时间和拆弹器，时间紧时提前结束等待。 |
| 复盘 | 只消费已揭示事件。关键事件、击杀、投掷和伤害可分别跳转。投掷结果只汇总已播部分，逐步播放仍按发生顺序显示。旧系列赛保留旧地图、模型和随机序列。 |

模拟以秒和命名区域为单位。移动途中暂不参加枪线交火，进入区域后结算。没有完整的三维物理、视角转动、压枪散布、墙体穿透、道具反弹、友军伤害或体积烟。投掷连线用于说明起点与落点。

## 模拟对照

固定 Vitality 和 FURIA，每张图 24 个种子 350001 至 350024，每个种子分别从 T 和 CT 开局。两个版本各 336 场 BO1。旧版通过当前程序的 v6 兼容分支执行。两轮完整审计中，除耗时以外全部逐图计数相同。共检查每轮 13,950 个回合的事件守恒和解说依据。明细在[原始计数](atlas-audit.json)。

| 量度 | v6 | v7 |
| --- | ---: | ---: |
| 回合 | 6,956 | 6,994 |
| CT 获胜 | 42.0% | 49.7% |
| CT 手枪局获胜 | 69.3% | 59.1% |
| CT 首杀后获胜 | 68.1% | 72.7% |
| T 首杀后获胜 | 86.0% | 72.0% |
| 爆头击杀占全部击杀 | 46.6% | 49.4% |
| 每人每回合道具伤害 | 5.19 | 6.35 |
| 下包率 | 63.7% | 59.7% |
| 成功拆包 | 438 | 726 |
| 未下包且因时间耗尽结束 | 132 | 5 |
| 移动事件 | 196,429 | 288,972 |

v7 记录 43,397 次击杀，含 21,453 次爆头。另有 6,130 条补枪记录、15,980 颗烟、15,539 颗闪、13,067 次闪白、10,404 颗 HE、2,954 次破烟和 6,618 次燃烧投掷。HE 与燃烧合计 443,908 点伤害。投掷数和生效人数分开统计。

### 对照职业赛

图名链接到点位资料，职业 CT 胜率链接到 HLTV 的 CS2 地图统计快照来源。首杀转化的分母是 CT 拿到首杀的回合。数据随网页更新，采样队伍、时期、补丁、地图版本及战术分布均与本次模拟不同。每图手枪局仅 96 回合，比较用于发现偏差，不用于证明对真实赛事的预测力。

| 地图 | 区域 / 有向路 / 枪线 | v7 回合 | 模拟 CT 胜率 v6 → v7 | 职业 CT 胜率及图数 | CT 首杀转化 模拟 / 职业 | 模拟 CT 手枪局 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Dust II](https://grindhouse.gg/docs/maps/dust2/) | 22 / 58 / 26 | 996 | 44.6% → 46.3% | [49.9% · 10,082 图](https://www.hltv.org/stats/maps/map/31/Dust2?allowEmpty=false&csVersion=CS2&firstKillsOnly=false&showDeathDataset=false&showDeaths=false&showKillDataset=true&showKills=true) | 68.6% / 69.7% | 55.2% |
| [Mirage](https://grindhouse.gg/docs/maps/mirage/) | 23 / 67 / 25 | 974 | 40.6% → 50.3% | [52.8% · 11,784 图](https://www.hltv.org/stats/maps/map/32/Mirage?allowEmpty=false&csVersion=CS2&firstKillsOnly=false&showDeathDataset=false&showDeaths=false&showKillDataset=true&showKills=true) | 72.2% / 71.9% | 60.4% |
| [Inferno](https://grindhouse.gg/docs/maps/inferno/) | 23 / 62 / 23 | 1008 | 39.5% → 47.8% | [49.8% · 8,499 图](https://www.hltv.org/stats/maps/map/33/Inferno?allowEmpty=true&csVersion=CS2&firstKillsOnly=false&showDeathDataset=true&showDeaths=true&showKillDataset=false&showKills=false&sides=COUNTER_TERRORIST&sides=TERRORIST) | 76.3% / 68.5% | 60.4% |
| [Nuke](https://grindhouse.gg/docs/maps/nuke/) | 23 / 66 / 23 | 1014 | 42.3% → 53.1% | [53.6% · 10,200 图](https://www.hltv.org/stats/maps/map/34/Nuke?allowEmpty=true&csVersion=CS2&firstKillsOnly=false&showDeathDataset=true&showDeaths=false&showKillDataset=false&showKills=true&sides=COUNTER_TERRORIST&sides=TERRORIST) | 77.3% / 71.8% | 54.2% |
| [Ancient](https://grindhouse.gg/docs/maps/ancient/) | 22 / 60 / 20 | 974 | 38.5% → 47.0% | [50.8% · 12,762 图](https://www.hltv.org/stats/maps/map/47/Ancient?allowEmpty=true&csVersion=CS2&firstKillsOnly=false&showDeathDataset=false&showDeaths=false&showKillDataset=true&showKills=true&sides=COUNTER_TERRORIST&sides=TERRORIST) | 69.7% / 70.1% | 63.5% |
| [Anubis](https://grindhouse.gg/docs/maps/anubis/) | 23 / 61 / 22 | 1024 | 41.8% → 51.2% | [45.7% · 7,562 图](https://www.hltv.org/stats/maps/map/48/Anubis?allowEmpty=true&csVersion=CS2&firstKillsOnly=false&showDeathDataset=false&showDeaths=true&showKillDataset=true&showKills=false&sides=COUNTER_TERRORIST&sides=TERRORIST) | 73.2% / 66.8% | 59.4% |
| [Cache](https://grindhouse.gg/docs/maps/cache/) | 23 / 61 / 24 | 1004 | 47.2% → 52.0% | [51.9% · 1,509 图](https://www.hltv.org/stats/maps/map/29/Cache?allowEmpty=false&csVersion=CS2&firstKillsOnly=false&showDeathDataset=false&showDeaths=false&showKillDataset=true&showKills=true) | 72.4% / 71.4% | 60.4% |

Nuke 和 Cache 总胜率最接近参考。Anubis 的 CT 胜率高出 5.5 个百分点，Ancient 低 3.8 个百分点。Inferno、Nuke 和 Anubis 防守方首杀后转化偏高。整体 CT 手枪局仍有优势。后续优先用多队、不同经济条件和同版本比赛回合检验 Anubis 的两路入点、手枪局远距离交火和回防等待。不要把全局胜率调到五五开就视为逐图拟真。

### 胜率显示和性能

[胜率校准](atlas-calibration.json)另用六组对阵，训练 672 场、留出 336 场，互不重叠。对比同一批 v7 回合中的未校准开局公式与新版估计。Brier 分数为概率与胜负之差的平方均值，越低越好。

| 留出样本 | 数量 | 原公式 | 校准后 |
| --- | ---: | ---: | ---: |
| 手枪局 | 672 | 0.37122 | 0.24310 |
| 其他回合 | 6,430 | 0.24473 | 0.20729 |

实况估计保留原有存活人数和下包状态模型。47,909 个留出状态的 Brier 分数为 0.12709。开局概率只影响展示和分析解说。测试比较关闭和开启模型后的事件、经济、随机流与胜负。

- 用 Node 24.15.0 对同一套新地图枚举 3,613 个有序起终点组合，逐一比较 [c111dde 的寻路实现](https://github.com/seiya058904/cs2-roundcraft/blob/c111dde8c59a01f3a0307019683550b4d2d969fd/src/domain/maps.ts)与新版。所有经过点和耗时完全一致。先校验再交替执行七次，整批查询中位耗时 59.75 毫秒 → 0.64 毫秒。收益来自按出发区缓存路径树，适用于重复查询。
- 同一进程内，每版 336 场模拟连同事件和解说核验，首次记录 31.24 秒 → 35.39 秒，增加约 13%。这是本机负载下的一次批量测量。每局事件量、胜负和回合数随引擎变化。构建仍提示解说与模拟 Worker 体积较大，约 623 和 805 kB，未测实体低端手机帧率。

## 验收与复现

Windows 本机 Node 24.15.0、Chrome 159.0.8154.113 无头浏览器及 Playwright Chromium，隔离存档。实跑七图 BO1 和默认 BO3 前两回合。桌面按 1440 × 960 采集，另验 1280 × 800 等视口。390 × 844 是触摸视口模拟，没有物理手机或 CS2 客户端实测。

| 检查 | 本地结果 |
| --- | --- |
| 单元及模拟 | 35 个测试文件，304 项通过，覆盖旧引擎固定样本、闪助时序、部位护甲、投掷和枪线。旧版 84 局校准回归保留，新引擎另用 672 局镜像阵营测试。 |
| 数据及生产构建 | 50 队、250 席通过校验，40 个角色由原数据推断。TypeScript 和 Vite 通过，有上述体积提醒。 |
| 浏览器 | 56 项通过。已重测窄屏事件跳转后的地图可见性、1280 × 800 字幕裁切、存档重载、禁选、BO5、生涯和逐段防剧透。 |
| 离线和 Pages 子路径 | 两个生产预览各 1 项通过。断网刷新恢复存档，解码八张雷达与 24 个装备图标，Worker 继续完成 BO3。 |

以下命令从项目根目录执行。检查脚本使用已有锁定依赖。最后两条生成地图文档及概率参数，复核时在独立工作副本运行。

```sh
npm ci
npm test -- --maxWorkers=2
npm run data:validate
npm run build
npm run test:e2e
npm run test:offline
npm run test:pages
node --import tsx scripts/audit-atlas.mts 24 audit-local.json
node --import tsx scripts/document-maps.mts
npm run sim:winprob -- --report=calibration-local.json
```

[线上发布记录](https://github.com/seiya058904/cs2-roundcraft/actions/workflows/pages.yml)按提交可核验服务端校验与部署状态。
