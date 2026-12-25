# 打包加载与 JavaScript 性能

优先解决主包体积和热点复杂度的真实大头（如整包引入重型库、表格单元格反复全量遍历），不要为了微小理论收益牺牲可读性。

## 打包体积与资源加载规则

- **【默认】避免无意引入大型整包依赖**：警惕图标库、工具库（如 `lodash`）、国际化日期包、重型组件库的全量导入，优先遵循项目现有导入约定与按需加载配置。
- **【条件】关注聚合导出（barrel file）、副作用与 Tree-shaking**：
  - 大型 `index.ts` 的全量重导出在构建/开发期可能拖慢冷启动与 HMR，或因 `sideEffects` 未声明阻碍摇树。
  - 改写第三方库为深路径导入前，先确认其导出规范与 TypeScript 类型（部分库深路径无 `.d.ts`，会退化为隐式 `any`）。
  - 避免不可静态分析的动态路径（如 `import(variable)` 或拼接变量路径）；改为显式字面量映射表，确保打包器能精准切分 chunk。
- **【条件】按真实构建链选择方案，不机械套用 Next.js 专属方案**：
  - **Webpack 4/5**：关注包内 `sideEffects`、按需插件（如 `babel-plugin-import`）、`splitChunks` 分包策略和 bundle 分析产物。
  - **Vite / Rollup / esbuild**：生产依赖 ESM 静态分析，开发期注意避免导入过大的聚合入口。
  - **Next.js（仅当项目本身使用 Next.js）**：才考虑 `optimizePackageImports`、`next/dynamic`、`next/script` 等框架能力。
- **【条件】重型与低频功能按需加载**：图表库（如 ECharts）、富文本/代码编辑器、导入导出（Excel/PDF）、低频弹窗及非首屏路由使用 `React.lazy` + `Suspense`（或事件回调内条件 `import()`），配合加载态与错误边界兜底。注意**条件渲染为真时才挂载组件**，否则隐藏状态下仍可能触发 chunk 下载。
- **【条件】非关键第三方脚本延后加载**：埋点、客服、监控等非首屏脚本不要阻塞 HTML 解析（使用 `defer`/`async`，或在首屏稳定后再动态加载）。
- **【按证据】意图预加载须权衡网络成本**：对用户高频点击的重型入口，可在 `onMouseEnter` / `onFocus` 时提前触发 `import()`；避免对低频功能或全站菜单盲目预加载造成弱网流量浪费。

## JavaScript 热路径与浏览器性能

- **【默认】重复查找建 `Map` / `Set` 索引**：表格单元格字典转换、跨列表关联、在循环/`filter` 中反复 `.find()` 或 `.includes()` 大数组时，改为预建 `Map`/`Set` 实现 O(1) 查找。
- **【默认】保持数据不可变并兼顾环境兼容性**：严禁原地 `.sort()`、`.reverse()`、`.splice()` 修改 props 或 state。现代环境（Chrome 110+、Safari 16+、Firefox 115+、Node 20+）可使用 `.toSorted()` 等非变异方法；需兼容旧浏览器时使用 `[...items].sort(...)`。
- **【默认】及时清理资源**：定时器、事件监听器、`ResizeObserver`/`IntersectionObserver`、WebSocket/SSE 订阅必须在卸载或依赖变更时配对清理。
- **【条件】避开无谓高开销操作**：
  - 仅求最小/最大值用单次循环，不用整组排序，也不对未知大数组使用 `Math.min(...arr)`（有调用栈溢出风险）。
  - 数组深比较前先判断 `length`；结果已确定时早返回。
  - 避免在渲染热点反复深拷贝或 `JSON.stringify` 大对象。
  - 静态正则提至模块顶层；注意带 `/g` 标志的正则存在可变 `lastIndex` 状态，不要在多处并发/连续 `.test()` 中共享复用。
- **【条件】避免强制同步布局（Layout Thrashing）**：在同一帧或循环内交替修改样式与读取布局属性（如 `offsetWidth`、`getBoundingClientRect()`）会触发反复回流。优先切换 CSS class，或先批量读完再批量写。有主线程阻塞证据的非关键后台任务可用 `requestIdleCallback`（并提供 `setTimeout` 降级）。
- **【按证据】热点遍历合并**：仅在大数据量或性能剖析确认热点后，将多轮 `filter`/`map` 合并为单次循环或 `flatMap`。不要为了微小的理论收益（如手动缓存对象属性、把几条数据的清晰链式写法改写成晦涩循环）牺牲可读性。

## 典型业务正反例

### 例 1：重型弹窗或图表首次加载

**触发场景**：仪表盘/列表页提供一个“高级导出”或“趋势分析”弹窗按钮，弹窗内依赖体积较大的图表或 Excel 生成库，但多数用户进入页面并不会点击。

**不推荐**：

```tsx
import { AnalyticsChartModal } from './AnalyticsChartModal'; // 静态打入首屏主包

function ReportListPage() {
  const [chartOpen, setChartOpen] = useState(false);

  return (
    <>
      <button onClick={() => setChartOpen(true)}>趋势分析</button>
      {/* 即使 chartOpen 为 false，相关依赖仍随主包下载解析 */}
      <AnalyticsChartModal open={chartOpen} onClose={() => setChartOpen(false)} />
    </>
  );
}
```

**推荐**：

```tsx
import { lazy, Suspense, useState } from 'react';

// 使用显式静态字面量路径，Webpack / Vite 均可自动切分独立 chunk
const loadChartModal = () => import('./AnalyticsChartModal');
const AnalyticsChartModal = lazy(loadChartModal);

function ReportListPage() {
  const [chartOpen, setChartOpen] = useState(false);

  // 高频入口可选：悬停/聚焦时预加载，降低点击后的等待感
  const preload = () => {
    void loadChartModal();
  };

  return (
    <>
      <button
        onMouseEnter={preload}
        onFocus={preload}
        onClick={() => setChartOpen(true)}
      >
        趋势分析
      </button>
      {chartOpen ? (
        <Suspense fallback={<ModalLoadingMask />}>
          <AnalyticsChartModal open={chartOpen} onClose={() => setChartOpen(false)} />
        </Suspense>
      ) : null}
    </>
  );
}
```

**为什么这样改**：首屏不再下载和解析低频重型依赖；`chartOpen` 为真时才挂载懒组件，配合 `Suspense` 提供明确加载反馈。抽出的 `loadChartModal` 同时复用在 `lazy()` 和意图预加载上，兼容常见 Webpack/Vite 项目，不依赖 Next.js。

**适用条件与例外**：若组件很小或首屏必定展示，懒加载反而增加一次网络往返和闪烁，应保持静态导入。若 `AnalyticsChartModal` 为命名导出，需 `.then(m => ({ default: m.AnalyticsChartModal }))` 或在文件内补默认导出；低频入口可省去 `preload`，并确保外层已有 ErrorBoundary 处理弱网分包加载失败。

### 例 2：表格列渲染中反复查找字典

**触发场景**：表格每页展示 100 行数据，状态列与标签列需要根据后端返回的码值数组（或动态字典接口）映射显示名称。

**不推荐**：

```tsx
function OrderTable({ orders, statusOptions }: Props) {
  const columns = [
    {
      title: '状态',
      dataIndex: 'status',
      // 每渲染一行都线性扫描一次 statusOptions：O(行数 × 字典数)
      render: (status: string) =>
        statusOptions.find((item) => item.value === status)?.label ?? status,
    },
  ];

  return <Table rowKey="id" dataSource={orders} columns={columns} />;
}
```

**推荐**：

```tsx
function OrderTable({ orders, statusOptions }: Props) {
  // 仅当字典引用变化时建一次索引，后续每个单元格 O(1) 查找
  const statusLabelMap = useMemo(
    () => new Map(statusOptions.map((item) => [item.value, item.label])),
    [statusOptions]
  );

  const columns = useMemo(
    () => [
      {
        title: '状态',
        dataIndex: 'status',
        render: (status: string) => statusLabelMap.get(status) ?? status,
      },
    ],
    [statusLabelMap]
  );

  return <Table rowKey="id" dataSource={orders} columns={columns} />;
}
```

**为什么这样改**：把查找复杂度从 O(行数 × 字典数) 降为 O(字典数 + 行数)，尤其在多列字典映射、可展开行或大数据量表格中能明显减少重渲染耗时。使用 `??` 而不是 `||`，避免合法的 `0` 或空串被错误覆盖，并对未知码值保留原值兜底。

**适用条件与例外**：若字典是前端写死且只有 3～5 项的静态常量，直接在模块顶层定义 `Record` 或 `Map` 即可，无需 `useMemo`。注意 `status` 若可能为 `null`/`undefined`，需在展示层显式回退占位符（如 `'-'`）。
