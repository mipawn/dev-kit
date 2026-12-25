# 组件与 Hook 设计

拆分和抽象的目标是让「变化原因」与「职责边界」清晰可见，而不是追求文件短小或层数齐全。

## 四层职责边界

| 层级 | 负责什么 | 不负责什么 | 命名与放置 |
|---|---|---|---|
| 页面 / 容器组件 | 路由参数、数据获取、权限编排、协调子组件与提交反馈 | 细碎样式细节、内嵌复杂业务判断算法 | 表达业务页面/容器语义，关联逻辑就近放置 |
| 展示组件 | 消费明确 props、渲染结构与交互、向上抛出意图事件 | 隐式请求接口、读取无关全局 Store、内置多页面私有分支 | 语义清晰，尽量可预测、易单独阅读 |
| 业务 Hook | 封装有状态、副作用或生命周期的复用交互（如分页协调、轮询、草稿保护） | 包装只转发一次的请求、包装纯计算函数 | 以 `use` 开头，表达具体业务能力或行为 |
| 纯函数 | 字段映射转换、校验、金额/状态/权限等业务规则判定 | 依赖 React 状态、直接读写 DOM 或全局可变状态 | 用业务动词/名词命名，独立可测、可多入口复用 |

## 组件拆分与复用判断

- **【默认】按职责、生命周期和变化原因拆分**：不要为了减少行数把连续易读的逻辑硬切成多份小文件。若修改一个需求要同时跳 4～5 个文件且每层只转发 props，应合并回就近位置。
- **【默认】区分「业务语义相同」与「界面外观相似」**：业务规则相同（如订单能否取消、状态文案映射）必须集中到同一领域入口。只是布局或表单外观相似、但未来演化方向不同时，先保持局部，等出现稳定语义再抽离。
- **【默认】优先组合，控制布尔参数膨胀**：优先使用 `children`、插槽 props（如 `footer`、`extra`）或按语义拆分的薄组件。当一个组件出现 2～3 个以上互相影响渲染分支的布尔开关（如 `isCreate`、`isAudit`、`showReject`、`hideFooter`）时，应审视拆分或改为组合。
- **【默认】拒绝无意义抽象层**：避免只转发一次的 Hook、只透传 props 不消费的中间组件、把无状态的格式化/计算强行写成 `useXxx`。
- **【默认】明确受控与非受控归属**：同一个值要么完全由父级受控（`value` + `onChange`），要么由子组件非受控维护（`defaultValue`，切换实体时用 `key` 重置）。避免“接收 `value` prop 又在内部用 `useState` 拷贝并靠 `useEffect` 同步”制造双真相冲突。

## 渲染纯净、组件身份与闭包安全

- **【默认】渲染过程保持纯净**：不在渲染体中原地修改 props、state 或外部数组，不直接发起请求、写存储或改 `document`。
- **【默认】严禁在组件渲染体内定义子组件**：每次父组件渲染都会生成新的函数引用，React 会将其视为全新组件类型，触发整棵子树卸载与重挂载（导致输入框失焦、内部 state 丢失、滚动位置归零、Effect 反复执行）。
- **【默认】诚实处理闭包与依赖数组**：不用禁用 `react-hooks/exhaustive-deps` 来掩盖过期闭包。按场景和 React 版本选用：
  - 基于旧状态更新 → 函数式更新 `setState(prev => ...)`。
  - 事件监听器/定时器中需读取最新回调但不希望反复解绑重绑 → 项目支持 React 19.2+ 时可用 `useEffectEvent`（不放入依赖数组，仅在 Effect 内调用）；旧版本可在 Effect 外用 `ref` 同步最新回调引用（避免在渲染体直接写 `ref.current` 引发并发撕裂）。
- **【条件】应用级单次初始化不依赖 `useEffect([])`**：组件在 React 18+ 开发态 StrictMode 或路由切换重挂载时，`useEffect([])` 会多次执行。只需运行一次的全局初始化应放在入口模块或用模块级守卫保护。

## 典型业务正反例

### 例 1：多个业务入口重复实现同一个判断条件

**触发场景**：订单列表行操作与订单详情页顶部按钮都要判断当前订单是否允许“取消”。

**不推荐**：

```tsx
// OrderListPage.tsx
const showCancel =
  (row.status === 'PENDING' || row.status === 'WAIT_PAY') &&
  !row.hasPaid &&
  permissions.includes('order:cancel');

// OrderDetailPage.tsx —— 另一处复制粘贴，后续新增“部分发货禁止取消”极易漏改
const canCancel =
  (detail.status === 'PENDING' || detail.status === 'WAIT_PAY') &&
  detail.paidAmount === 0 &&
  user.role === 'ADMIN';
```

**推荐**：

```ts
// orderRules.ts —— 确认业务语义一致后集中判定，显式接收所需入参
export interface CancelableOrder {
  status: string;
  paidAmount: number;
  shippedCount: number;
}

const CANCELABLE_STATUSES = new Set(['PENDING', 'WAIT_PAY']);

export function canCancelOrder(
  order: CancelableOrder,
  hasCancelPermission: boolean
): boolean {
  if (!hasCancelPermission) return false;
  if (!CANCELABLE_STATUSES.has(order.status)) return false;
  return order.paidAmount === 0 && order.shippedCount === 0;
}
```

```tsx
// 列表与详情各自只负责传入数据、决定提示文案和禁用态；服务端仍须独立鉴权
const cancelable = canCancelOrder(order, hasCancelPermission);
```

**为什么这样改**：下次调整取消条件（比如新增状态或风控标记）只需修改 `canCancelOrder` 一处，消除多入口口径漂移。纯函数无 React 依赖，易于复用和核对。

**适用条件与例外**：若列表页因接口缺字段导致语义确实与详情页不同（例如列表只展示入口，最终以详情判定），不要强行合并成带大量可选开关的函数；应先对齐接口字段或明确区分两个函数名。前端隐藏/禁用按钮绝不能替代服务端鉴权。

### 例 2：组件布尔参数膨胀与过度抽象

**触发场景**：同一个弹窗组件最初只做新建，后来不断叠加查看、编辑、审核、隐藏底部按钮等需求。

**不推荐**：

```tsx
function OrderModal({
  open,
  isCreate,
  isReadonly,
  isAudit,
  showReject,
  hideFooter,
  order,
  onClose,
}: OrderModalProps) {
  return (
    <Modal open={open} onCancel={onClose} footer={hideFooter ? null : undefined}>
      {isCreate ? <OrderForm mode="create" /> : <OrderForm initial={order} disabled={isReadonly || isAudit} />}
      {!hideFooter && (
        <div>
          {isAudit && <Button>通过</Button>}
          {isAudit && showReject && <Button danger>驳回</Button>}
          {!isAudit && !isReadonly && <Button type="primary">{isCreate ? '创建' : '保存'}</Button>}
        </div>
      )}
    </Modal>
  );
}
```

**推荐**：

```tsx
// 1. 稳定外框只负责弹窗布局与插槽，不承接业务分支
function OrderDialogShell({
  open,
  title,
  onClose,
  footer,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Modal open={open} title={title} onCancel={onClose} footer={footer ?? null}>
      {children}
    </Modal>
  );
}

// 2. 各业务场景通过组合装配各自的内容与底部操作
function AuditOrderModal({ open, order, canReject, onApprove, onReject, onClose }: AuditOrderModalProps) {
  return (
    <OrderDialogShell
      open={open}
      title="审核订单"
      onClose={onClose}
      footer={
        <>
          {canReject ? <Button danger onClick={onReject}>驳回</Button> : null}
          <Button type="primary" onClick={onApprove}>通过</Button>
        </>
      }
    >
      <OrderReadonlySummary order={order} />
    </OrderDialogShell>
  );
}
```

**为什么这样改**：消除“新建 + 审核 + 只读”等非法布尔组合，每个场景组件逻辑平铺直叙；下次只改审核按钮无需担心误伤新建或编辑弹窗。

**适用条件与例外**：若仅存在 1 个语义明确的开关（如 `disabled`）且内部无交叉分支，无需强行拆分成多个组件。

### 例 3：在渲染过程中定义子组件导致状态丢失与失焦

**触发场景**：开发者为了省去传 props，在父组件函数体内直接声明子组件访问父级变量。

**不推荐**：

```tsx
function CustomerFilterPanel({ options }: { options: Option[] }) {
  const [keyword, setKeyword] = useState('');

  // 每次 keyword 变化，FilterInput 都是全新的组件类型，触发卸载与重挂载
  const FilterInput = () => (
    <input
      value={keyword}
      onChange={(e) => setKeyword(e.target.value)}
      placeholder="搜索客户"
    />
  );

  return (
    <div>
      <FilterInput />
      <OptionList options={options} keyword={keyword} />
    </div>
  );
}
```

**推荐**：

```tsx
function FilterInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder="搜索客户"
    />
  );
}

function CustomerFilterPanel({ options }: { options: Option[] }) {
  const [keyword, setKeyword] = useState('');

  return (
    <div>
      <FilterInput value={keyword} onChange={setKeyword} />
      <OptionList options={options} keyword={keyword} />
    </div>
  );
}
```

**为什么这样改**：模块顶层定义的 `FilterInput` 在每次渲染中保持相同组件引用，React 只做更新而非销毁重挂载，输入框不会每敲一个字就失焦，子组件内部状态和 Effect 也能稳定存活。

**适用条件与例外**：表格/组件库确实要求的 `renderItem` 等回调只返回 JSX（不要写成 `<LocalComp />` 当作组件类型挂载）；若需要复用组件结构，一律提到父组件外部并通过 props 传递。
