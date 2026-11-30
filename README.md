# Foldscape learning clone

这是一个用于学习前端工程与蛋白质结构可视化的私人复刻项目。目标是在不复制
原站源代码的前提下，根据公开可见的界面和交互逐阶段重建 Foldscape。

## 当前完成度

当前为 **阶段 3 / 第 2 步：真实 Residue 交互、Sequence 与动态注释**。

- 已采用 Vite + 原生 ES Modules，将数据、状态和页面逻辑分离。
- 已重建浅色三栏布局、顶部模式切换、左右信息卡和底部时间线。
- 默认状态锁定为 1UBI、Fold、Native、Cartoon、Secondary structure、
  Annotations on、300 K。
- 已加入十个蛋白的集中式目录数据，以及 Stages / Elements、Live / About、
  主题、表示方式、相机、温度和时间线等外壳交互。
- Three.js `0.185.1` 和 PDB 文本均打包在本地，服务器运行和 Finder 双击运行
  都不依赖运行时网络。
- 十个目录蛋白都已使用本地 RCSB PDB，并按各自的模型和主链范围生成真实
  WebGL 结构；不再存在中央 SVG 蛋白占位图。解析器支持 MODEL、altLoc、
  insertion code、蛋白质 HETATM、DNA、配体和离子，并排除水分子。
- 主蛋白链、DNA 上下文链、配体和离子的角色集中在 `ProteinDefinition` 中。
  DNA、配体和离子目前已解析和保存，将在后续 Anatomy / Chemistry 实现时显示。
- Elements 面板直接统计当前 PDB 的 HELIX / SHEET 记录，可区分 α-Helix、
  β-Sheet、3₁₀-Helix、π-Helix 和 Loop，只显示实际存在的类别。例如 2BEG
  显示 β-Sheet 77% 与 Loop 23%。
- 所有真实坐标会生成有厚度、圆角、法线和逐顶点颜色的真实 3D ribbon。
- 已实现 Cartoon、Surface、Trace、Atoms、Sticks 五种表示；支持二级结构、
  残基化学性质、链和 B-factor 四种着色，以及 Front / Top / Side 相机预设、
  轨道旋转、缩放、隐藏结构与 PNG 截图。
- 灯光包含环境光、主光、补光和轮廓光；ribbon、原子和分子表面均使用 PBR
  材质，并启用抗锯齿、色调映射、投影及接触阴影。
- WebGL 或 PDB 解析失败时显示明确错误，不再展示可能被误认为真实结构的
  SVG fallback。
- Cartoon、Trace、Atoms、Sticks 和 Surface 五种表示都支持真实 residue hover。
  Tooltip 显示 `residue code · Chain`；点击锁定选择，点击画布空白取消。
- residue 的统一主键为 `chainId:resSeq:insertionCode`，因此多链蛋白不会把相同
  编号的残基混为一谈。Surface 命中通过最近重原子映射回真实 residue。
- Sequence 直接来自当前 PDB，显示真实氨基酸名称、化学类别、二级结构和
  B-factor。多链同聚体显示代表链，但 badge 保留整个装配体总残基数。条带始终
  保持固定高度，已折叠的局部 residue 沿序列横轴显色，尚未折叠的 residue 保持
  灰色，不再让整条 Sequence 同时纵向缩放。
- residue 选择不再叠加一个容易被误认为原子的发光球。Cartoon / Trace 直接在
  ribbon 上生成柔和的局部浅色过渡；Atoms / Sticks 更新目标实例颜色；Surface
  使用局部材质高亮。
- 四张结构说明卡现在由当前蛋白的真实 residue anchor 生成；连线会随相机旋转、
  Front / Top / Side 和视口尺寸实时重新投影。不存在的结构类型会自动隐藏。

参考状态和截图位于 `docs/reference/`；本阶段的固定视口验收图位于
`docs/reference/stage-3-phase-2/` 与 `docs/reference/stage-3-phase-2b/`。

## 运行

```bash
npm install
npm run dev
```

默认开发地址为 <http://127.0.0.1:4173/>。如果该端口已被其他服务占用，可运行：

```bash
npm exec vite -- --host 127.0.0.1 --port 4174
```

也可以从 Finder 直接双击 `index.html`。这种方式会自动使用
`standalone/foldscape.js`，不需要先启动服务器。每次修改 `src/` 后运行
`npm run build`，会同时更新服务器构建和这个双击可用的独立脚本。

## 验证

```bash
npm test
npm run build
```

## 项目结构

- `src/data/`：蛋白质目录和折叠阶段的集中数据。
- `src/data/protein-definitions.js`：十个结构的模型、主链、上下文链和验收残基数。
- `src/state.js`：应用的单一状态模型。
- `src/main.js`：界面状态与 3D 渲染器之间的交互连接。
- `src/styles.css`：布局、主题和组件视觉。
- `src/structure/pdb.js`：PDB 固定列解析、主链拆分和共价键推断。
- `src/dna/translate.js`：DNA → mRNA 转录与标准遗传密码翻译（第一个 AUG 到第一个终止密码子）。
- `src/dna/match-builtin.js`：判断翻译结果是否就是内置蛋白（完全相同，或互相包含且覆盖 ≥ 90%）。
- `src/dna/custom-protein.js`：用户蛋白的目录条目，Live read-outs 按长度和组成粗略估算。
- `src/structure/esmfold.js`：调用公共 ESMFold 接口在线预测结构（≤ 400 个氨基酸、需联网、
  可能被限流）；把 pLDDT 换成 0–100，失败时只显示序列。
- `src/structure/secondary-from-ca.js`：只用 Cα 距离粗估螺旋和折叠片，给没有 HELIX/SHEET
  记录的预测模型上色；在内置结构上与 PDB 记录约 76–91% 一致，不等同 DSSP。
- `src/structure/ribbon-geometry.js`：Catmull–Rom 中心线、稳定平行移动标架、
  helix / sheet / loop 厚 ribbon 与 sheet 箭头。
- `src/structure/ProteinRenderer.js`：Three.js 场景、五种表示、相机、灯光和阴影。
  折叠时在结构副本上逐帧移动原子（每个残基跟随自己的 Cα 和局部骨架标架），原地
  更新顶点和实例矩阵；未折好的部分偏灰，正在形成的螺旋/折叠片从细管长成飘带，
  未折叠部分带轻微热运动（系统开启“减少动态效果”时关闭）。
- `src/structure/local-structures.js`：本地 PDB 来源和解析缓存。
- `src/structure/elements.js`：由真实结构记录生成 Elements 统计。
- `src/structure/residue-data.js`：氨基酸名称、化学类别和二级结构标签。
- `src/structure/sequence.js`：代表链、多链映射和 Sequence 边界。
- `src/structure/annotations.js`：真实结构说明卡与 residue anchor 选择。
- `src/folding/fold-pathway.js`：确定性的折叠路径教学模型。从带真实 Cα 间距的
  自回避无规卷曲出发；螺旋在螺旋倾向（Pace–Scholtz）最高的一段成核后向两端延伸，
  β 发夹从转角处像拉链一样配对；配对伙伴在序列上很远的单条 β 链要等塌缩把伙伴
  带近时才伸直成链（contact order）；多链装配体
  起始时各链分开，靠中心的链先对接，外侧的后到；埋藏的疏水残基先塌缩成保留
  天然拓扑的膨胀“熔球”，再收紧，暴露的 loop 最后到位，终点严格等于 PDB 坐标。
  键长和碰撞在关键帧上松弛、帧间平滑过渡，残基不会一帧一跳。
  每帧只是进度的纯函数，拖动时间轴来回结果一致；同时给出 Cα RMSD、回转半径、
  天然接触分数 Q 和二级结构形成比例。
- `src/folding/residue-foldedness.js`：Sequence 逐残基 foldedness；有坐标时直接取自
  上面的折叠路径，只有序列时退回按二级结构、疏水性排序的估计。
- `src/structure/selection-highlight.js`：不同表示方式共享的 residue 柔和高亮权重。
- `test/`：数据、状态、PDB 解析、ribbon 几何和 Finder 直开测试。
- `data/`：本地 PDB 结构数据。

## 科学证据边界

PDB 坐标、残基、B-factor 和 HELIX / SHEET 记录属于真实结构数据。Cartoon、
Trace 和 Atoms 直接由这些记录生成；Sticks 中的键来自原子距离与共价半径推断；
Surface 是为了交互速度生成的平滑等值面近似，并不是严格计算的溶剂可及表面。

折叠时间轴现在会移动 3D 模型，但这条路径是从已知结构倒推出来的教学示意：
没有溶剂、没有能量函数、没有错误折叠和来回试探，各步先后由规则（螺旋倾向、
contact order、埋藏程度）决定，而不是测得的动力学；展开态也被限制得比真实变性
态更紧凑，方便在画面里看清。RMSD、回转半径、天然接触和 Sequence 显色都是在这个
动画模型上计算的。Anatomy / Chemistry 也尚未显示已解析的 DNA、配体和离子上下文。
阶段之间的动画、能量路径和部分教学读数，在获得独立计算或实验依据前都必须明确标记为教学模型，
不能描述成真实的分子动力学轨迹。
