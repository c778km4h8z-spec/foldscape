# Foldscape learning clone

这是一个用于学习前端工程与蛋白质结构可视化的私人复刻项目。目标是在不复制
原站源代码的前提下，根据公开可见的界面和交互逐阶段重建 Foldscape。

## 当前完成度

当前为 **阶段 3 / 第 1 步：十个真实 Native State 与动态 Elements**。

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

参考状态和截图位于 `docs/reference/`；本阶段的固定视口验收图位于
`docs/reference/stage-3-phase-1/`。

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
- `src/structure/ribbon-geometry.js`：Catmull–Rom 中心线、稳定平行移动标架、
  helix / sheet / loop 厚 ribbon 与 sheet 箭头。
- `src/structure/ProteinRenderer.js`：Three.js 场景、五种表示、相机、灯光和阴影。
- `src/structure/local-structures.js`：本地 PDB 来源和解析缓存。
- `src/structure/elements.js`：由真实结构记录生成 Elements 统计。
- `test/`：数据、状态、PDB 解析、ribbon 几何和 Finder 直开测试。
- `data/`：本地 PDB 结构数据。

## 科学证据边界

PDB 坐标、残基、B-factor 和 HELIX / SHEET 记录属于真实结构数据。Cartoon、
Trace 和 Atoms 直接由这些记录生成；Sticks 中的键来自原子距离与共价半径推断；
Surface 是为了交互速度生成的平滑等值面近似，并不是严格计算的溶剂可及表面。

当前折叠滑块尚未改变 3D 坐标，Sequence 和 Anatomy / Chemistry 也尚未接入
本阶段已准备的 residue/context 数据。阶段之间的动画、能量路径和部分教学读数，
在获得独立计算或实验依据前都必须明确标记为教学模型，不能描述成真实的分子动力学轨迹。
