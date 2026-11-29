# 行为模型 vs 游戏代码核对报告

对照对象:`docs/launch-behavior-model.md`(模拟器) vs 反编译的 DSP 游戏代码(版本以测试副本为准)。
证据文件:`decompiled/EjectorComponent.cs`、`FactorySystem.cs`、`DysonSwarm.cs`、`GameMain.cs`、`EjectorDesc.cs`。

## 一致的部分

| 模型规则 | 游戏代码证据 | 结论 |
|---|---|---|
| 仰角 [5°, 60°] 闭区间 | `EjectorComponent.cs:401,443`:`vector2.y >= 0.08715574 && <= 0.8660254`(sin5°/sin60°,`>=`/`<=`) | ✅ 一致,含边界 |
| 切向插入点(投影+顺时针90°) | `EjectorComponent.cs:436`:`starPos + Cross(orbit.up, starPos-muzzle).normalized * radius`,等价于模型公式 | ✅ 一致 |
| 帆飞行方向(从 +N 看顺时针) | `EjectorComponent.cs:533`:`uEndVel = Cross(radialOut, up).normalized * sqrt(gravity/radius)` | ✅ 一致 |
| 槽位 0=无,1..20,最小空闲槽,>20 拒绝 | `DysonSwarm.cs:948-986` `NewOrbit`(`num > 20 → -1`,找最小空闲) | ✅ 一致 |
| 未配置槽被跳过 | `EjectorComponent.cs:378-389` while 循环跳过 disabled/不存在槽 | ✅ 一致 |
| 目标槽 0 时只测递增序列 | `EjectorComponent.cs:367`:`orbitId != 0` 才测目标 | ✅ 一致 |
| 自身星球不遮挡 | `EjectorComponent.cs:406,453`:`i == planetId` 跳过 | ✅ 一致 |
| 满功率充能速率 | `FactorySystem.cs:721`:`chargeSpend = ejectorChargeFrame * 10000`,每 tick `time += power*10000*(1+acc)` | ✅ 机制明确 |

## 差异(按对验证指标的影响排序)

### D1. 发射节拍:充能+冷却,恢复后首发有滞后
游戏:`direction` 状态机,充能 `chargeSpend` tick → 发射 → 冷却 `coldSpend` tick → 再充能(`EjectorComponent.cs:511-567`)。
`EjectorDesc` 默认 chargeFrame=60/coldFrame=60(1s+1s=2s/发 → 30/min);实际 prefab 值待运行时读取确认(若 90+90 则 3s/发 → 20/min)。
**目标恢复可用后,要先完成冷却+充能才发射第一发**——模型"可用即发射"没有这个滞后。
影响:每小时发射数系统性偏低(每次重捕获损失约一个节拍)。对比时应同时记录"可用时间"(timeline)与"发射数"(shots),分别对应模型的 availability 与考虑节拍后的预期。

### D2. 搜索时序:每弹射器独立相位,每 0.5s 两次测试
模型:全局 0.5s 网格,每 tick 测一个候选(target/cursor 交替)。
游戏:`tick % 30 == id % 30` 测目标,`(tick % 30 + 15) % 30 == id % 30` 测游标(`EjectorComponent.cs:364-392`)。
即:相位按弹射器 id 错开(非全局网格),每 0.5s 内目标、游标各测一次(间隔 0.25s),搜索速度是模型的 2 倍。
影响:单弹射器窗口边界最多差 ~0.5s;聚合指标(3600s 平均)影响 <0.1%,可接受。

### D3. 遮挡判定:半径 +120、射线而非线段、恒星不参与、范围只到 planetId+2
游戏(`EjectorComponent.cs:404-433, 451-477`):
- 遮挡球半径 `uRadius + 120.0`(120 单位余量)
- 只要求遮挡体中心在弹道前方(`num12 > 0`)+ 垂距判定 —— 是**射线**,不检查交点是否在进入点之前
- 循环从 `num4+1`(恒星索引+1)开始 —— **恒星不是遮挡体**
- 循环上限 `planetId + 2` —— 只覆盖本行星之前的所有天体 + 自身卫星,更外侧行星不遮挡
模型:有限线段、真实半径、恒星遮挡、所有天体。
影响:贴边视线游戏中更容易被判遮挡(+120);穿恒星视线游戏不挡(模型挡)。测试矩阵应避免刻意穿恒星的用例,或单独记录。

### D4. 几何原点:枪口位置而非地表点
游戏:muzzle 高度 = `localAlt + pivotY + (muzzleY-pivotY)/max(0.1, sqrt(1-localDir.y²))`(`EjectorComponent.cs:356-358`),依赖当前瞄准方向;`localDir` 每 tick 向目标 10% 缓动(约 0.5s 稳定)。
模型:地表点。
影响:插入点米级偏移,对可用性判定影响极小,可忽略。

### D5. 初始化与目标切换
模型:autoOrbit 且目标有效时初始化立即成为当前轨道。
游戏:统一走搜索节拍(≤0.5s 延迟);手动 SetOrbit 立即生效(`EjectorComponent.cs:238-248`)。
影响:仅实验起点差 ≤0.5s,协议上让游戏先跑 60s 再开始计数即可消除。

### D6. 电力与库存(模型声明不模拟,harness 需控制)
- `power < 0.1` 停射且搜索暂停;充能速度按功率比例缩放(`EjectorComponent.cs:308-351`)。
- `bulletCount > 0` 才能发射(`EjectorComponent.cs:448`)。
harness 受控条件:Harmony prefix 强制 `power=1f`;每 tick 补满 `bulletCount`。

## 对 harness 设计的关键输入

- **发射计数 hook**:`DysonSwarm.AddBullet(SailBullet, int orbitId)`(`DysonSwarm.cs:871`)——每发太阳帆必经之路,带轨道号
- **逐 tick 状态**:`ejectorPool[i]` 的 `orbitId / runtimeOrbitId / findingOrbitId / targetState / direction / time / bulletCount`
- **时间**:`GameMain.gameTick`(60 tick/s)、`gameTime = timei/60`
- **轨道创建**:`DysonSwarm.NewOrbitAtIndex / NewOrbit / SetOrbitEnable / RemoveOrbit`
- **弹射器创建**:`FactorySystem.NewEjectorComponent(entityId, PrefabDesc)`;摆放实体需走 PlanetFactory 实体创建(待查)
- **搜索相位**:`id % 30` —— 弹射器 id 影响搜索相位,实验记录 id

## D7(实测发现):自转方向缺失

模拟器 `bodyState` 的自转固定为 +ω(equatorX 向 equatorY,即绕 axis 正向),配置中无任何字段能表达反向自转。
实测(冒烟5,63 发真实太阳帆的炮口世界坐标拟合):游戏该卫星自转 **−0.9618°/s**(周期 374.3s),
而模拟器按 `rotationPeriodSeconds=375.12` 输出 **+0.9597°/s**。方向相反、模长吻合。
DSP 存在 Reverse Rotation 星球(wiki 明确列出),因此这是模型真空缺,需要给 BodyParameters 增加自转方向字段。

验证方法:`shots.csv` 的 `uBegin` 是炮口世界坐标,减去星球中心位置即可还原表面点轨迹。

## 正式实验(1 小时,6 弹射器,2 轨道)结果

- 总样本 216,000(3600s × 0.1s × 6),逐样本一致 **98.68%**(213,144/216,000)
- 单弹射器一致率:99.94 / 99.93 / 99.82 / 97.35 / 99.49 / 95.54 %
- 可用率误差:4/6 个弹射器 <0.1pp;两个受巨行星遮挡影响的 +2.66pp / +4.27pp
- 仰角误差(mean|Δ|):0.05°–0.14°(一个自动轨道弹射器 1.09°,受搜索切换影响)
- 发射数交叉验证:实测 3,078 发;按可用时间上限 ≈3,058 发 → +0.7%(节拍语义自洽,charge 2s + cool 1s)
- 窗口边界:launcher-11/12 完全一致(0.0/0.1s,100% ≤0.5s);launcher-13 为 0.2–0.3s(89% ≤0.5s)

### 误差分解(2,856 个不一致样本)
| 原因 | 样本数 | 占比 |
|---|---|---|
| 遮挡差异(game Blocked,sim OK)— 即 D3 的 +120 半径余量 | 1,846 | 65% |
| 仰角边界量化(±5°/60° 采样边界) | 856 | 30% |
| 搜索时序(gameOK/sim:searching,即 D2) | 104 | 4% |
| 状态组合瞬态(runtime=0 但 targetState=OK) | 50 | 2% |

结论:除"遮挡 +120"这一已知模型差异外,模拟器与游戏在 1 小时尺度上定量一致。
恒星遮挡差异在本场景中未出现(0 例 gameOK/sim:occluded)。

## 修复后复测(同一小时数据)

按游戏语义修复遮挡(半径 +120、射线判定、恒星不参与)后:

- 总一致率 **98.68% → 99.81%**(215,589/216,000,失配 2,856 → 411)
- 遮挡类失配 1,846 → 18
- 全部 6 个弹射器的可用率误差 **< 0.25 个百分点**(修复前两个受巨行星遮挡的分别为 +2.66pp / +4.27pp)
- 剩余失配分解:仰角边界量化 ~190(46%)、搜索时序 ~172(42%)、状态组合 31(8%)、遮挡 18(4%)

## 搜索粒度方案对比与采纳

同一小时数据实测:
| 方案 | 一致率 | 相对 0.5x1 |
|---|---|---|
| 0.5x1(原) | 99.810% | — |
| 0.5x2 | 99.828% | +39 样本 |
| 1x4 | 99.804% | −12 样本 |
| **0.25x1(已采纳)** | **99.838%** | **+60 样本** |

结论:0.25x1 同时对齐游戏搜索吞吐(每 0.5s 两次测试)并细化轨道有效性采样;
已把 SEARCH_TICK_SECONDS 改为 0.25,同步 windows.test.ts 与 docs。

## 泛化验证(新星系 Alshain,新硬件流程)与新增修复

新存档(不同种子:Alshain 星系,Alshain IV 为 Alshain III 巨行星的卫星,轴倾角 −7°,自转 670s 逆行)。

初次对比:97.49%,meanΔelev 1–4°。定位到两个模型缺口:

### D8(新增):倾角方位角缺失
游戏的自转轴倾角方向不一定落在模拟器假设的 (n,Q) 平面内——该卫星的轴在 P 方向有 3° 分量。
修复:BodyParameters 增加 `tiltAzimuthDeg`(默认 0);bodyState 的轴 = cos(tilt)·n + sin(tilt)·(cos(az)·Q + sin(az)·P)。

### D9(新增):赤道框架不正交
轴带方位角后,P 不再垂直于轴,原 bodyState 用 equatorX=P 构造球面坐标会畸变。
修复:equatorX = normalize(P − axis·(P·axis)),equatorY = axis × equatorX。azimuth=0 时与旧行为完全一致。

修复后复测(同一份新星系数据):**99.945%**(215,882/216,000),meanΔelev 0.006–0.009°;
老星系数据回归验证:99.838%(不变)。36/36 测试通过。
