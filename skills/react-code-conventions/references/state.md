# 状态、表单与异步性能

只选与本次改动相关的条目核对。异步与缓存优化不得破坏数据一致性、掩盖失败原因或引入竞态覆盖。

## 异步时序检查

| 动作 | 检查不变量 |
|---|---|
| 先回填详情，候选项稍后到 | 未加载与确认为空分开。选项未就绪时不清理已保存值 |
| 连续切换 A → B，A 最后返回 | 结果、错误提示和 loading 都归属于对应请求，旧响应不能覆盖 B |
| 修改后切走，再激活缓存页 | 编辑草稿不被后台刷新覆盖；只读模式同步最新值 |
| 提交失败后重试、成功后重开 | 失败保留可修正输入，重复点击不重复提交，成功才刷新相关视图 |
| 切换实体、筛选或分页 | 分清输入草稿与已提交条件；相关分页/选择按业务重置，旧缓存不串用 |

## 异步与请求性能规则

- **【默认】识别真实依赖，独立请求并行**：无依赖关系的请求尽量并行发起，消除串行瀑布。区分「全部成功才能继续」（`Promise.all`）与「允许部分失败/降级展示」（`Promise.allSettled` 或单项容错），不要把所有请求一刀切塞进 `Promise.all`。
- **【默认】先廉价同步守卫，再延迟 `await`**：本地 props、权限标记或已加载状态不满足时早返回；只有特定分支才需要的请求放进该分支内发起，避免阻塞无关路径。
- **【条件】部分依赖尽早启动**：有部分依赖时先创建独立任务的 Promise，再 `await` 前置任务，无需为此引入额外依赖库（如 `better-all`）。列表项各自有嵌套依赖时，在每项内部链式 `.then()`，避免单个慢项卡住其余所有项。
- **【默认】并行请求仍须管竞态、取消与归属**：切换对象、筛选或组件卸载时，优先用 `AbortController`（若请求层支持）配合递增请求序号/版本号拦截过期响应，保证数据、错误提示和 loading 只归属当前请求。
- **【默认】优先复用项目已有请求与缓存机制**：若项目已使用 React Query / SWR / ahooks `useRequest` / Store 封装，复用其请求去重、缓存和失效能力，避免多组件各自挂载重复拉取，不擅自引入新库。
- **【条件】缓存与本地存储必须明确边界**：内存缓存或请求缓存需明确作用域（全局/租户/用户/页签）、缓存键、失效条件和刷新时机。`localStorage`/`sessionStorage` 仅存必要非敏感字段，键名带版本前缀，读写均用 `try/catch` 兜底（兼容无痕模式、配额超限或被禁用）。
- **【条件】去重全局事件订阅**：多个同类组件实例监听同一个全局事件（如 `keydown`、`resize`）时合并为单一监听源；仅读取不调用 `preventDefault()` 的滚动/触摸监听器加 `{ passive: true }`。

## 典型业务正反例

### 例 1：编辑弹窗详情与下拉选项并行加载

**触发场景**：打开订单编辑弹窗，需要加载订单详情与不依赖详情结果的字典选项（如仓库列表、付款方式）。

**不推荐**：

```tsx
async function loadModalData(orderId: string, signal: AbortSignal) {
  const detail = await fetchOrderDetail(orderId, { signal });
  // 选项并不依赖 detail，却被迫串行等待
  const warehouses = await fetchWarehouses({ signal });
  const paymentMethods = await fetchPaymentMethods({ signal });
  return { detail, warehouses, paymentMethods };
}
```

**推荐**：

```tsx
async function loadModalData(orderId: string, signal: AbortSignal) {
  // 无依赖请求并行启动；用 allSettled 区分核心失败与可降级选项
  const [detailRes, warehousesRes, paymentRes] = await Promise.allSettled([
    fetchOrderDetail(orderId, { signal }),
    fetchWarehouses({ signal }),
    fetchPaymentMethods({ signal }),
  ]);

  if (detailRes.status === 'rejected') {
    throw detailRes.reason;
  }

  return {
    detail: detailRes.value,
    warehouses: warehousesRes.status === 'fulfilled' ? warehousesRes.value : [],
    paymentMethods: paymentRes.status === 'fulfilled' ? paymentRes.value : [],
    optionsLoadFailed:
      warehousesRes.status === 'rejected' || paymentRes.status === 'rejected',
  };
}
```

**为什么这样改**：3 次往返合并为 1 次并行等待；核心详情失败直接阻断并交给错误态，非核心字典失败可保留明确标记降级提示（注意选项未就绪或失败时不得清空已保存值）。

**适用条件与例外**：如果下拉选项依赖详情返回的租户 ID、业务类型或状态字段，属于真实依赖，不能强行并行，应先拉详情或把无依赖的其余请求提前启动再 `await` 详情。若所有接口缺一不可且无降级语义，直接使用 `Promise.all` 更简洁。

### 例 2：连续切换编辑对象导致旧请求覆盖

**触发场景**：用户在左侧列表快速点击条目 A → 条目 B，A 接口响应更慢、晚于 B 返回。

**不推荐**：

```tsx
function OrderDetailPanel({ orderId }: { orderId: string }) {
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    fetchOrderDetail(orderId)
      .then(setDetail) // A 晚于 B 返回时会覆盖 B 的详情
      .finally(() => setLoading(false)); // 也会提前关掉 B 的 loading
  }, [orderId]);

  return loading ? <Spinner /> : <DetailView data={detail} />;
}
```

**推荐**：

```tsx
function OrderDetailPanel({ orderId }: { orderId: string }) {
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const requestIdRef = useRef(0);

  useEffect(() => {
    const currentId = ++requestIdRef.current;
    const controller = new AbortController();

    setLoading(true);
    setError(null);

    fetchOrderDetail(orderId, { signal: controller.signal })
      .then((data) => {
        if (currentId !== requestIdRef.current) return;
        setDetail(data);
      })
      .catch((err) => {
        if (controller.signal.aborted || currentId !== requestIdRef.current) return;
        setError(err instanceof Error ? err : new Error('加载失败'));
      })
      .finally(() => {
        if (currentId === requestIdRef.current) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [orderId]);

  if (loading) return <Spinner />;
  if (error) return <ErrorState message={error.message} />;
  return <DetailView data={detail} />;
}
```

**为什么这样改**：`AbortController` 尝试取消旧网络请求并避免误报取消错误，递增的 `requestIdRef` 在请求层忽略 `signal` 或响应已抵达微任务队列时仍能兜底，确保数据、错误和 `loading` 严格归属最新一次请求。

**适用条件与例外**：若项目已使用支持竞态管理的请求库（如 React Query / SWR / ahooks `useRequest`），优先复用库能力；老旧请求封装不支持 `signal` 时，仍必须保留请求序号或 `cancelled` 标记校验。

### 例 3：表单异步回填覆盖用户手动输入

**触发场景**：用户打开编辑页并已修改备注字段，随后窗口重新聚焦或后台轮询触发详情刷新。

**不推荐**：

```tsx
function EditOrderForm({ orderId }: { orderId: string }) {
  const { data: detail } = useOrderDetailQuery(orderId);
  const [remark, setRemark] = useState('');

  useEffect(() => {
    if (detail) {
      // 每次后台刷新返回新对象，都会冲掉用户正在编辑的草稿
      setRemark(detail.remark ?? '');
    }
  }, [detail]);

  return <textarea value={remark} onChange={(e) => setRemark(e.target.value)} />;
}
```

**推荐**：

```tsx
function EditOrderForm({ orderId }: { orderId: string }) {
  const { data: detail } = useOrderDetailQuery(orderId);
  const [draftRemark, setDraftRemark] = useState('');
  const [isDirty, setIsDirty] = useState(false);
  const initializedIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!detail) return;
    // 切换实体时必须重置；同实体后台刷新时，仅在用户尚未修改草稿时同步
    const isEntityChanged = initializedIdRef.current !== detail.id;
    if (isEntityChanged || !isDirty) {
      setDraftRemark(detail.remark ?? '');
      setIsDirty(false);
      initializedIdRef.current = detail.id;
    }
  }, [detail, isDirty]);

  const handleChange = (value: string) => {
    setDraftRemark(value);
    setIsDirty(true);
  };

  return (
    <textarea
      value={draftRemark}
      onChange={(e) => handleChange(e.target.value)}
    />
  );
}
```

**为什么这样改**：显式区分服务端快照与用户草稿，记录已初始化实体 ID 和脏状态。同实体后台刷新不会覆盖已输入内容；切换到另一个实体时仍能正确初始化。

**适用条件与例外**：只读详情态应始终同步最新服务端值；使用 React Hook Form / Formik / Ant Design Form 时，优先用库提供的 `dirtyFields` / `reset` 选项（或 `keepDirtyValues`）以及在外层对表单组件挂 `key={orderId}` 配合切换确认弹窗，避免手写过多同步 Effect。

### 例 4：列表查询条件、分页与重置

**触发场景**：带筛选栏与分页的列表页，用户修改关键词但未点“查询”就翻到第 2 页，或已停在第 3 页时新输入筛选条件点“查询”。

**不推荐**：

```tsx
function OrderListPage() {
  const [filters, setFilters] = useState({ keyword: '', status: '' });
  const [page, setPage] = useState(1);

  // 输入每个字符都直接请求，且改筛选未重置页码（可能查出第 3 页空数据）
  useEffect(() => {
    fetchOrders({ ...filters, page });
  }, [filters, page]);

  const handleReset = () => {
    setFilters({ keyword: '', status: '' });
    // 忘记重置 page
  };

  return <FilterBar value={filters} onChange={setFilters} onReset={handleReset} />;
}
```

**推荐**：

```tsx
const EMPTY_FILTERS = { keyword: '', status: '' };

function OrderListPage() {
  const [draftFilters, setDraftFilters] = useState(EMPTY_FILTERS);
  const [appliedQuery, setAppliedQuery] = useState({
    ...EMPTY_FILTERS,
    page: 1,
    pageSize: 20,
  });

  useEffect(() => {
    const controller = new AbortController();
    fetchOrders(appliedQuery, { signal: controller.signal });
    return () => controller.abort();
  }, [appliedQuery]);

  const handleSearch = () => {
    // 提交查询条件时回到第 1 页；新建对象确保同条件点击也可刷新
    setAppliedQuery((prev) => ({ ...prev, ...draftFilters, page: 1 }));
  };

  const handleReset = () => {
    setDraftFilters(EMPTY_FILTERS);
    setAppliedQuery((prev) => ({ ...prev, ...EMPTY_FILTERS, page: 1 }));
  };

  const handlePageChange = (nextPage: number, nextPageSize: number) => {
    // 翻页只使用已提交条件，不带走尚未点击查询的输入草稿
    setAppliedQuery((prev) => ({
      ...prev,
      page: prev.pageSize !== nextPageSize ? 1 : nextPage,
      pageSize: nextPageSize,
    }));
  };

  return (
    <>
      <FilterBar
        value={draftFilters}
        onChange={setDraftFilters}
        onSearch={handleSearch}
        onReset={handleReset}
      />
      <OrderTable
        page={appliedQuery.page}
        pageSize={appliedQuery.pageSize}
        onPageChange={handlePageChange}
      />
    </>
  );
}
```

**为什么这样改**：把输入草稿（`draftFilters`）与已提交查询条件（`appliedQuery`）彻底分离，保证单一请求触发源。查询/重置/切换每页条数时统一回到第 1 页，翻页不泄露未提交草稿。

**适用条件与例外**：若产品明确要求“输入即搜”（实时筛选），仍应区分防抖后的已生效查询值，且条件变更时重置页码，避免无意义高频请求与旧页码空结果。需要支持刷新/分享链接时，将 `appliedQuery` 单向映射到 URL 搜索参数，避免 URL 与组件 state 互相同步。
