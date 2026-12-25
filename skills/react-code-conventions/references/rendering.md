# 渲染机制与重渲染优化

先追踪「谁触发了重渲染、影响范围有多大、实际耗时在哪里」，再决定是否优化。结构隔离通常比到处补 `memo` 更简单、更持久。

## 渲染与重渲染规则

- **【默认】缩小状态影响范围**：把高频变化状态（输入框、悬停态、倒计时、展开态）下沉到真正需要它的最小子组件，或通过 `children` 组合把稳定重型子树抬出高频状态组件，避免整个页面跟着刷新。
- **【默认】可派生数据直接计算**：能由当前 props/state 计算出的值（过滤列表、汇总金额、是否可提交、完整标题）在渲染期直接派生，不维护冗余 `state`，也不用 `useEffect` 同步。切换实体需要整体重置子组件状态时，优先在边界挂 `key={entityId}` 而非用 Effect 逐字段清空。
- **【默认】用户动作逻辑放事件回调**：提交、点击、拖拽引发的副作用直接放在事件处理器中，不要用 `submitted` 布尔态 + `useEffect` 模拟动作（避免无关依赖变动时重复执行）。
- **【默认】阻止 Effect 更新链并收窄依赖**：拆分彼此无关的 Effect 与 `useMemo`，避免 A Effect 改状态触发 B Effect。依赖优先写原始值或派生布尔（如 `user.id`、`isMobile`）而非整包对象，同时保持依赖诚实完整。
- **【默认】函数式更新与惰性初始化**：新状态依赖旧状态时用 `setState(prev => ...)`，避免闭包过期并减少 `useCallback` 依赖。高开销初始值（解析 storage、构建索引）用 `useState(() => init())`；简单字面量无需包函数。
- **【条件】按需订阅，避免过度订阅**：只在事件回调里读取的动态值（如某次点击时才读取的 URL 查询参数）不要在渲染期订阅。连续高频值（窗口宽度、滚动位置）优先订阅离散派生布尔（如媒体查询结果）而非每像素重渲染。高频且不驱动 UI 的瞬时值（鼠标坐标、定时器 ID、上次滚动位置）存 `useRef`。
- **【条件】理性使用 `memo` / `useMemo` / `useCallback`**：
  - 廉价原始表达式（几个布尔/算术/字符串运算）**不包** `useMemo`。
  - 只有当下游是 `memo` 组件、或作为 Effect / 昂贵计算的依赖时，稳定引用（`useCallback` / `useMemo`）才有收益。
  - `memo` 组件的可选非原始类型默认参数（如 `onChange = () => {}`、`items = []`、`style = {}`）须提取为模块常量，否则每次渲染新建默认引用会击穿 `memo`。
  - 若高开销计算仅在非 loading / 非空态需要，可将其下沉到 `memo` 子组件中，外层早返回即可跳过计算。
  - **React Compiler 提示**：若项目已启用 React Compiler，常规 `memo`、`useMemo`、`useCallback` 和静态 JSX 提升可交由编译器处理；但函数式更新、拒绝 Effect 同步派生状态和保持渲染纯净仍必须遵守。
- **【条件】Context、Store 与表单订阅隔离**：Context 拆分高频变动与低频稳定值（或读写分离）。Store selector 精确选取必要字段，避免返回每次新建的对象或数组。复杂表单优先使用字段级订阅/局部监听，避免输入一个字符触发整页重绘。
- **【默认】稳定列表 `key` 与显式条件渲染**：可增删、排序、筛选的列表用稳定业务 ID 作 `key`，不用数组下标。条件值可能为 `0` 或 `NaN` 时使用三元运算符（`count > 0 ? <Badge count={count} /> : null`），避免 `{count && <Badge />}` 意外渲染出 `"0"` 或 `"NaN"`。
- **【按证据】大表格与长列表治理**：先确认瓶颈是 DOM 节点数、单元格计算还是订阅扩散，再选择后端分页、虚拟列表/虚拟表格、行/单元格局部隔离，或对纯展示长列表使用 CSS `content-visibility: auto`（配合 `contain-intrinsic-size` 防滚动条跳动，核对浏览器兼容性）。

## React 版本并发与可见性能力

严禁为使用新 API 擅自升级项目依赖；按锁文件实际版本选用：

| 版本范围 | 可用能力 | 适用场景与注意 |
|---|---|---|
| React 17 及以下 / 类组件 | 状态拆分、防抖节流、分页/虚拟化、`useRef` | 无并发调度 API，优先结构隔离与减少渲染节点 |
| React 18+ | `startTransition` / `useTransition`、`useDeferredValue` | 标记非紧急同步更新；`useDeferredValue` 需配合 `useMemo` 推迟重型筛选/图表计算，否则仍会每次重算 |
| React 19+ | 异步 `useTransition`（Actions） | 原生支持 `async` 回调并自动维护 `isPending` 与错误恢复；注意跨 `await` 后的状态更新如需保持过渡语义须再次包裹 `startTransition` |
| React 19.2+ | `useEffectEvent`、`<Activity mode="visible" \| "hidden">` | `useEffectEvent` 仅供 Effect 内调用，**禁止**写入依赖数组；`<Activity>` 隐藏时保留表单/滚动状态并自动清理 Effect（需核对版本与配套 `eslint-plugin-react-hooks`） |

## 典型业务正反例

### 例 1：使用 Effect 维护可以直接派生的状态

**触发场景**：商品列表页根据筛选关键词计算过滤结果与勾选总金额。

**不推荐**：

```tsx
function ProductSummary({ items, keyword }: Props) {
  const [filteredItems, setFilteredItems] = useState<Product[]>([]);
  const [totalAmount, setTotalAmount] = useState(0);

  // 多出两份冗余 state，触发额外渲染且中间帧可能短暂不一致
  useEffect(() => {
    const next = items.filter((item) => item.name.includes(keyword));
    setFilteredItems(next);
  }, [items, keyword]);

  useEffect(() => {
    // 形成 Effect 链：items/keyword 变 → 改 filteredItems → 再改 totalAmount
    const sum = filteredItems.reduce((acc, item) => acc + item.price, 0);
    setTotalAmount(sum);
  }, [filteredItems]);

  return <Summary count={filteredItems.length} total={totalAmount} />;
}
```

**推荐**：

```tsx
function ProductSummary({ items, keyword }: Props) {
  const normalizedKeyword = keyword.trim();
  const filteredItems = normalizedKeyword
    ? items.filter((item) => item.name.includes(normalizedKeyword))
    : items;

  const totalAmount = filteredItems.reduce((acc, item) => acc + item.price, 0);

  return <Summary count={filteredItems.length} total={totalAmount} />;
}
```

**为什么这样改**：消除冗余 state 和两级 Effect 更新链，渲染一次即得到一致结果，数据流只有单一来源。

**适用条件与例外**：若 `items` 达数千上万条或匹配规则昂贵，在有卡顿证据后将 `filteredItems` 独立包裹 `useMemo`（拆开独立计算，避免不相关依赖触发重算）；若过滤输入本身造成打字掉帧，在 React 18+ 中可配合 `useDeferredValue(keyword)`。

### 例 2：父组件更新导致大量无关子组件刷新

**触发场景**：报表页顶部有输入框/高频草稿状态，下方是一个渲染开销较大的图表或宽表格，用户每敲一个字整张报表卡顿。

**不推荐**：

```tsx
function ReportPage({ reportData }: { reportData: ReportData }) {
  const [noteDraft, setNoteDraft] = useState('');

  // noteDraft 每变化一次，ExpensiveReportTable 都会跟着重新渲染
  return (
    <div>
      <input
        value={noteDraft}
        onChange={(e) => setNoteDraft(e.target.value)}
        placeholder="输入批注"
      />
      <ExpensiveReportTable data={reportData} />
    </div>
  );
}
```

**推荐**：

```tsx
// 方案一（首选）：高频状态下沉到独立组件，无需 memo 或 useCallback
function NoteInput() {
  const [noteDraft, setNoteDraft] = useState('');
  return (
    <input
      value={noteDraft}
      onChange={(e) => setNoteDraft(e.target.value)}
      placeholder="输入批注"
    />
  );
}

function ReportPage({ reportData }: { reportData: ReportData }) {
  return (
    <div>
      <NoteInput />
      <ExpensiveReportTable data={reportData} />
    </div>
  );
}

// 方案二（当父级确实要读取该状态时）：memo 子组件 + 常量默认引用
const EMPTY_COLUMNS: ColumnDef[] = [];

const ExpensiveReportTable = memo(function ExpensiveReportTable({
  data,
  columns = EMPTY_COLUMNS,
}: {
  data: ReportData;
  columns?: ColumnDef[];
}) {
  return <DataGrid data={data} columns={columns} />;
});
```

**为什么这样改**：优先通过结构隔离把高频状态限制在最小子树内，零心智负担且不易被新传入的匿名 props 击穿。仅当父级必须持有该状态且子组件渲染确实昂贵时，再配合 `memo` 并保证可选非原始默认值使用模块常量。

**适用条件与例外**：若 `ExpensiveReportTable` 本身每次都要接收新计算出来的 `data` 引用，单加 `memo` 无效，必须同时核查上游引用来源；若已启用 React Compiler，通常无需手动包 `memo`。

### 例 3：无意义的 `useMemo` 和 `useCallback`

**触发场景**：为简单的布尔表达式和直接传给原生 DOM 元素的回调包裹 `useMemo` / `useCallback`。

**不推荐**：

```tsx
function SubmitBar({
  loading,
  itemCount,
  onSubmit,
}: {
  loading: boolean;
  itemCount: number;
  onSubmit: () => void;
}) {
  // 廉价布尔计算：useMemo 依赖比较成本高于直接运算
  const canSubmit = useMemo(
    () => !loading && itemCount > 0,
    [loading, itemCount]
  );

  // 原生 <button> 不做 memo 浅比较，稳定函数引用没有收益
  const handleClick = useCallback(() => {
    if (canSubmit) onSubmit();
  }, [canSubmit, onSubmit]);

  return (
    <button disabled={!canSubmit} onClick={handleClick}>
      提交
    </button>
  );
}
```

**推荐**：

```tsx
function SubmitBar({
  loading,
  itemCount,
  onSubmit,
}: {
  loading: boolean;
  itemCount: number;
  onSubmit: () => void;
}) {
  const canSubmit = !loading && itemCount > 0;

  return (
    <button disabled={!canSubmit} onClick={onSubmit}>
      提交
    </button>
  );
}
```

**为什么这样改**：去掉无收益的 Hook 包装、依赖数组维护成本和额外内存分配，代码更直白。

**适用条件与例外**：当返回值是对象/数组并作为 `memo` 子组件 props 或 Effect 依赖，或内部执行高开销转换/索引构建时，才值得使用 `useMemo` / `useCallback`。若 `onSubmit` 需在内部拦截 `canSubmit`，直接保留简洁内联函数即可（按钮已 `disabled`，若防键盘/程序调用仍须在业务提交函数内校验）。
