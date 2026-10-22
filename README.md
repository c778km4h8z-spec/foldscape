# Foldscape · Protein Folding Explorer

这是一个从零开始实现的蛋白质折叠可视化教学原型，目标是逐步复刻
`protein-folding-eight.vercel.app` 的主要信息架构与交互。

## 当前版本（阶段 4：高对比度中央结构）

- 深色三栏式界面：蛋白库、结构视图、折叠洞见面板。
- 10 个示例蛋白的选择器，默认展示 1UBI Ubiquitin。
- 5 个折叠阶段：Unfolded → Secondary → Collapse → Packing → Native。
- 可播放、暂停、跳转、调速的折叠时间线。
- Canvas 绘制的可拖拽旋转、滚轮缩放结构视图。
- 默认展示本地 3ENL Enolase（436 个残基）的 Native State，直接对应参考设计中的大型 α/β 蛋白。
- 读取 3ENL PDB 文件内的 `HELIX` / `SHEET` 记录，而不是用距离阈值猜测二级结构。
- 中央结构使用 Catmull–Rom 平滑、按深度排序的连续 cartoon 区段：红色 alpha helix、蓝色 beta sheet、绿色 loop。
- beta sheet 带箭头端，主链带明暗边缘、接触阴影和自动画面适配。
- 中央画布使用浅色高对比背景，DPR 最高为 2，默认主体占据约 80% 可视区域。
- Cartoon / Surface / Trace / Atoms 四种教学表示方式。
- RMSD、回转半径、溶剂可及表面积、氢键等教学指标。
- 序列残基颜色、悬停提示、温度滑块、Hydrogen bonds / Annotations 开关。
- About 弹窗明确区分“真实数据”和“教学模型”。
- 默认的 3ENL Enolase 已接入项目内的完整 PDB 记录；1UBI Ubiquitin 仍保留本地 Cα 坐标（76 个残基）。
- Native state、RMSD 和回转半径会优先使用这组坐标；加载失败时会自动回退到教学模型。
- 1UBI 会直接读取项目内的坐标文件，不再先等待远程 PDB 请求。
- 其他蛋白只在点击时尝试一次远程结构请求，4 秒后自动回退，不再启动时批量预加载。
- 中央结构渲染不再依赖远程 Three.js；当前版本始终可使用本地 depth-cartoon 路径启动。
- 访问 `http://localhost:4173/?offline=1` 可完全关闭其他蛋白的远程结构请求，用于离线学习和测试。

## 运行

因为这是纯前端静态项目，不需要安装 Python 或 JavaScript 依赖。可以在本目录启动一个静态服务器，例如：

```bash
python3 -m http.server 4173
```

然后打开 <http://localhost:4173>。

也可以直接打开 `index.html`；使用静态服务器时模块脚本和后续资源加载更稳定。

## 重要边界

1UBI 与 3ENL 坐标来自 RCSB Protein Data Bank 的公开结构记录。3ENL 保留在 `data/3ENL.pdb`，当前 cartoon 使用其中的 Cα 主链位置及官方 `HELIX` / `SHEET` 区段；文件中的其他主链原子尚未进入几何计算。折叠路径、能量漏斗、氢键计数和温度变化仍是可解释的教学近似，并不是分子动力学模拟。当前 depth cartoon 是基于真实三维坐标的二维投影，不应称为完整的 WebGL 分子渲染器。
