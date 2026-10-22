# Foldscape learning clone

这是一个用于学习前端工程与蛋白质结构可视化的私人复刻项目。目标是在不复制
原站源代码的前提下，根据公开可见的界面和交互逐阶段重建 Foldscape。

## 当前完成度

当前为 **阶段 1：浅色应用外壳**。

- 已采用 Vite + 原生 ES Modules，将数据、状态和页面逻辑分离。
- 已重建浅色三栏布局、顶部模式切换、左右信息卡和底部时间线。
- 默认状态锁定为 1UBI、Fold、Native、Cartoon、Secondary structure、
  Annotations on、300 K。
- 已加入十个蛋白的集中式目录数据，以及 Stages / Elements、Live / About、
  主题、表示方式、相机、温度和时间线等外壳交互。
- 中央蛋白质目前仍是阶段 1 的 SVG 占位结构；真正基于 PDB 原子记录的
  Three.js 渲染器属于阶段 2，不能把当前占位图称为分子结构计算结果。

参考状态和截图位于 `docs/reference/`。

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
- `src/state.js`：应用的单一状态模型。
- `src/main.js`：界面渲染与交互连接。
- `src/styles.css`：布局、主题和组件视觉。
- `test/`：无需浏览器即可运行的数据与状态测试。
- `data/`：后续 3D 阶段使用的本地结构数据。

## 科学证据边界

PDB 坐标、残基、B-factor 和结构记录可以作为真实结构数据。折叠阶段之间的动画、
能量路径和部分教学读数，在获得独立计算或实验依据前都必须明确标记为教学模型，
不能描述成真实的分子动力学轨迹。
