# Neural Garden V5 前端接口接入方案

本文按页面说明请求的触发时机和数据用途。参见[前端配置](../frontend/README.md)、[后端接口](./BACKEND-API-PLAN-V5.md)和[请求实现](../frontend/src/services/index.ts)。

## 1. 接入方式

### 1.1 地址与配置

默认使用 API 模式。[Vite 代理](../frontend/vite.config.ts)将 `/api` 转发到 `http://127.0.0.1:8766` 并移除前缀。开发与预览环境的目标可用 `API_PROXY_TARGET` 覆盖。

本文表格均列浏览器请求路径；前端统一请求函数已拼接 base，调用时仍传 `/search` 等相对路径，避免重复 `/api/api`。动态路径 ID 使用 `encodeURIComponent`，Query 使用 `URLSearchParams`。

### 1.2 代码位置

- 所有真实请求统一放在 `frontend/src/services/index.ts`；页面通过 `GardenService` 调用，不在页面散落 fetch。
- 公共数据类型在 `frontend/src/types.ts`、`frontend/src/graph-types.ts`；问答 snake_case 转换集中在 `services/answerAdapter.ts`。
- 首页数据组合在 `services/home.ts`，最近阅读核验在 `services/readings.ts`。这些是前端组合逻辑，不新增首页后端接口。
- API 模式失败直接显示错误，不回退 Mock。`services/contracts.ts` 负责运行时响应校验。
- 笔记默认关闭，`/notes/*` 仍跳转首页，笔记服务方法保留定义但不调用。

## 2. 首页 `/`

页面代码：`pages/Home.tsx`。

| 页面具体位置 / 动作 | 浏览器接口地址 | 参数 | 返回数据如何使用 |
| --- | --- | --- | --- |
| 页面初始化的空库判断、刷新 | `GET /api/documents` | Query：`name=""&sort=updated&page=1&page_size=1` | `total=0` 才显示空库引导 |
| “继续阅读”卡片和列表的身份核验 | `GET /api/documents` | Query：`ids=本机记录的文档ID列表&name=""&sort=updated&page=1&page_size=20` | 用 id+identity 匹配本机记录，读取当前 title/version/available；不预取全部正文 |
| “探索概念”标签区域 | `GET /api/documents/{id}/concepts` | Query：`identity, version, name="", page=1, page_size=20` | 对最近 3 篇身份及版本有效的文章分别请求；前端按稳定概念 ID 去重，最多显示 6 个 |
| 顶部快捷搜索按钮或 Enter | 首页不发检索请求 | 将输入与一次性提交标识交接到 `/search` | 搜索页执行一次 `POST /api/search` |
| “继续阅读”按钮 | 本页只导航到 `/documents/{id}` | 路由状态携带原记录身份、版本和位置 | 阅读器加载全文并再次核验 |
| “打开图谱”按钮 | 本页只导航到 `/graph?center={conceptId}` | center 为选中概念 ID | 图谱页调用一跳图接口 |

点击概念标签只切换当前预览，不重复请求。

## 3. 搜索与提问 `/search`

页面代码：`pages/Search.tsx`，来源面板：`components/SourcePanel.tsx`。

### 3.1 “找资料”提交

`POST /api/search`

```json
{"query":"用户输入的关键词或问题","top_k":5}
```

- 触发：搜索按钮、Enter、首页交接的一次性提交、明确重试。
- 返回：`SearchResult[]`。标题显示 title，“相关摘要”显示 summary，“原文片段”显示 excerpt，rank 用于排名。
- 打开原文携带整个来源对象，尤其是 documentId、identity、version、chunkId、hash、anchor；不能只传数字 ID。

### 3.2 “问知识库”提交

`POST /api/answers`

```json
{"question":"用户输入的问题","top_k":5}
```

- 返回：`status`、`claims[]`、`sources[]`。
- “找资料”和“问知识库”均使用 ES + Chroma 混合检索及启动内存图增强，默认 top_k=5；问答另按原文生成回答，sources 数量受证据预算限制。
- `answerAdapter.ts` 将 `answered` 转换为页面的 `ok`，并将 source_id、document_id、chunk_id、content_hash、text、document_identity、document_version 转换为页面字段。
- 按 source_ids 映射引用；显示来源 title，使用原文 text 作证据，不按数组位置猜编号。
- insufficient_evidence 显示资料不足，不当作网络异常。

### 3.3 “查看证据”和回答引用

`GET /api/documents/{documentId}/chunks/{chunkId}`

Query 参数：`identity={source.identity}&version={source.version}&hash={source.hash}`。

显示本次结果已保存的 excerpt，同时核验接口返回的身份、版本、片段和 hash。点击“打开全文”进入阅读器；不把核验后返回的另一版本正文覆盖原证据。

搜索页不显示最近阅读、不调用笔记接口。模式切换不自动请求；浏览器 sessionStorage 只用于恢复页面，不等于后端检索 session。

## 4. 知识库 `/library`

页面代码：`pages/Library.tsx`。

| 页面具体位置 / 动作 | 浏览器接口地址 | 参数 | 使用方式 |
| --- | --- | --- | --- |
| “全部”列表初始化、名称查找、排序、翻页、刷新 | `GET /api/documents` | Query：`name=已提交名称&sort=updated或name&page=当前页&page_size=20` | 渲染 items；total 决定分页；修改筛选时回到第 1 页 |
| “最近阅读”视图 | `GET /api/documents` | Query：`ids=本机记录ID列表&name=""&sort=updated&page=1&page_size=20` | 先核验本机最多 20 条记录，再由前端按阅读时间排序、名称筛选和分页 |
| “列表 / 卡片”切换 | 无新增请求 | 复用已取得的 items | 只切换展示 |
| 文档行、“打开”或“继续阅读” | 本页只导航 `/documents/{id}` | 继续阅读时携带本机身份及位置 | 阅读器负责全文请求 |

updatedAt 是入库更新时间；浏览器转本地时区显示。文档 ID 相同但 identity 不同的记录不能显示为同一篇继续阅读。

## 5. 原文阅读 `/documents/:id`

页面代码：`pages/Reader.tsx`；概念面板：`components/DocumentConcepts.tsx`。

### 5.1 正文区域

`GET /api/documents/{id}`，无 Query。

- 触发：进入阅读器、文档 ID 变化、用户重试/刷新正文。
- 返回：文档元数据、markdown、assets。
- 使用 markdown 渲染正文及目录；使用 identity/version 核验引用和阅读位置；available=false 显示全文暂不可用。

### 5.2 来源核验与定位

从搜索、问答或图谱引用进入时，请求：

`GET /api/documents/{id}/chunks/{chunkId}?identity=...&version=...&hash=...`

- 原文引用使用传入的来源快照，核验成功后优先按 anchor 定位。锚点为空时，仅在全文能唯一匹配片段的情况下尝试定位。
- 普通从知识库打开且无引用片段时，不额外请求 chunk，使用本机阅读位置。
- 同身份版本变化提示更新；身份变化阻止跳到无关全文。错误处理按第 8 节区分。

### 5.3 Markdown 本地图片

`GET /api/documents/{id}/assets/{assetId}`。

用正文中的相对路径匹配 assets[].path，再把对应 id 生成图片 URL。由图片元素读取二进制，不调用通用 JSON 解析器。外部图片保持用户主动加载，不送到附件接口。

### 5.4 “相关概念”面板

`GET /api/documents/{id}/concepts`

Query：`identity={doc.identity}&version={doc.version}&name=已提交筛选词&page=当前页&page_size=20`。

- 打开面板、提交名称筛选、翻页和重试时请求。
- 使用 items 渲染概念、total 分页；核对返回 identity/version。
- 点击概念导航图谱，以概念 ID 作为 center；图谱页加载邻域。

目录跳转、文内查找、字号调整、滚动保存均在浏览器完成。阅读器不接笔记列表、新建、编辑或删除接口。

## 6. 知识图谱 `/graph`

页面代码：`pages/Graph.tsx`；详情组件：`components/GraphDetails.tsx`。

| 页面具体位置 / 动作 | 浏览器接口地址 | 参数 | 返回数据如何使用 |
| --- | --- | --- | --- |
| 全局预览与翻页 | `GET /api/graph/overview` | `page`、`page_size=8` | 显示全局统计、分组与代表概念 |
| 进入概念群、筛选或翻页 | `GET /api/graph/groups/{id}/concepts` | `name`、`page`、`page_size=20` | 验证群 ID，按名称或别名筛选，打开概念后进入一跳图 |
| 概念查找输入框的提交/重试 | `GET /api/concepts` | Query：`query=已提交概念名称&limit=10` | items 渲染候选，hasMore 显示更多匹配提示，empty 表示全库是否为空；当前页面不在每次输入时请求 |
| 选中候选、从首页/阅读器进入、切换中心 | `GET /api/concepts/{id}/neighborhood` | Path：稳定概念 ID；无 Query | center/nodes/relations 渲染画布和列表，version 判断缓存状态，truncated 显示截断提示 |
| 选中概念后的“相关文章”详情、翻页 | `GET /api/concepts/{id}/documents` | Query：`page=当前页&page_size=10` | items 渲染文章，total 分页；mention 存在时支持提及片段定位 |
| 选中关系后的“原文证据”详情、翻页 | `GET /api/relations/{id}/evidence` | Query：`page=当前页&page_size=5` | 核对 relationId，展示 state、roles、availability 和 source.excerpt；total 分页 |
| 证据/提及的“打开原文” | 导航阅读器，由阅读器请求全文与片段接口 | 携带 Source 和图谱返回上下文 | 返回时恢复中心、关系、筛选、画布位置 |

画布拖动、缩放、局部筛选、图/列表切换不新增后端请求。概念详情信息从邻域节点取得，不增加 `GET /concepts/{id}`。

## 7. 设置 `/settings`

页面代码：`pages/Settings.tsx`。

- “检查连接”：`GET /api/health`，无参数，返回 `{status:"ok"}` 后显示“API 已连接”。
- “正文字号”：保存浏览器偏好，不请求接口。
- “清除本机阅读记录”：只清理本机阅读记录，不请求文档删除、笔记或统计接口。

## 8. 请求与错误处理

- `services/errors.ts` 区分 404、409、422 与网络错误。409 中的 `graph_outdated` 提示图谱未同步，身份、版本和片段变化分别提示重新核查。
- `services/answerAdapter.ts` 和 `services/contracts.ts` 核对引用编号、来源归属、图谱端点和分页数据。资料不可用时保留失效提示，不能用新版正文替代旧证据。
- 普通 JSON 请求限时 60 秒，图谱请求 30 秒。用户停止等待时前端取消相应请求。

## 9. 接口覆盖清单

| 序号 | 接口（不含代理前缀） | 前端服务方法 |
| --- | --- | --- |
| 1 | `GET /health` | `health()` |
| 2 | `POST /search` | `search()` |
| 3 | `POST /answers` | `answer()` |
| 4 | `GET /documents` | `documents()` |
| 5 | `GET /documents/{id}` | `document()` |
| 6 | `GET /documents/{id}/chunks/{chunkId}` | `chunk()` |
| 7 | `GET /documents/{id}/assets/{assetId}` | `asset()` |
| 8 | `GET /concepts` | `graph.concepts()` |
| 9 | `GET /concepts/{id}/neighborhood` | `graph.neighborhood()` |
| 10 | `GET /concepts/{id}/documents` | `graph.conceptDocuments()` |
| 11 | `GET /relations/{id}/evidence` | `graph.evidence()` |
| 12 | `GET /documents/{id}/concepts` | `graph.documentConcepts()` |
| 13 | `GET /graph/overview` | `graph.overview()` |
| 14 | `GET /graph/groups/{id}/concepts` | `graph.groupConcepts()` |

接入验收：使用真实数据走通“首页 → 搜索 → 原文 → 返回”和“概念 → 关系 → 证据 → 原文 → 返回图谱”，检查列表分页、附件显示及设置连接。网络请求中不得出现 `/notes`；Mock 通过不视为真实接口联调通过。
