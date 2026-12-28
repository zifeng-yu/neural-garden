# Neural Garden 网页

React 19、TypeScript、Vite。真实数据模式使用 [FastAPI 的 14 个业务接口](../README.md#http-接口)。建库和 ES 同步在项目根目录执行，网页不提供导入入口。

## 启动

建议使用 Node.js 22.12+。以下命令在 `frontend/` 目录运行。首次安装或更新锁文件后执行 `npm ci`。

| 目标 | 命令 | 依赖 |
|---|---|---|
| 使用本地知识库 | `npm run dev` | 先按[本地启动](../README.md#本地启动)启动 API |
| 体验演示数据 | `npm run dev:mock` | 无需 API。开发页面可切换空库、超时、来源失效等[演示场景](src/services/scenarios.ts) |
| 构建网页 | `npm run build` | 默认使用真实 API 配置 |
| 构建演示版 | `npm run build:mock` | 使用固定数据，不显示开发场景面板 |

开发地址为 [127.0.0.1:5173](http://127.0.0.1:5173/)。端口固定，两种模式请分开运行。两个构建命令均先检查 TypeScript，再写入 `frontend/dist/`，后一次构建会替换前一次产物。

### 连接设置

默认无需新建环境文件。自定义值可参照 [.env.example](.env.example) 写入本机 `.env.local`。修改后重启开发服务，静态产物需重新构建。`API_KEY` 只配置在后端。

| 配置 | 默认行为 |
|---|---|
| `VITE_DATA_MODE` | 只有 `mock` 使用模拟数据。真实请求失败会显示错误 |
| `VITE_API_BASE_URL` | 默认 `/api`，服务方法仅传 `/search` 等相对路径 |
| `API_PROXY_TARGET` | [Vite 开发及预览代理](vite.config.ts)去掉 `/api` 前缀，转到 `http://127.0.0.1:8766` |

若模式与预期不同，检查已有终端环境变量和本地环境文件。静态站点需自行转发 `/api`，并让页面路由回退到 `index.html`。直接请求 FastAPI 时使用不带 `/api` 的路径。

## 页面与操作

| [页面路由](src/routes.tsx) | 可用功能 |
|---|---|
| `/` | 单行快捷搜索、继续阅读、探索概念。首页提交后由搜索页执行一次查询 |
| `/search` | 默认“找资料”。`/search?mode=ask` 打开“问知识库”。Enter 提交，Shift+Enter 换行。切换模式不发请求 |
| `/library` | 按名称查找，按更新时间或名称排序，切换列表与卡片。`?tab=recent` 查看本机最近阅读 |
| `/documents/:id` | 阅读正文、目录跳转、文内查找、图片、引用定位、相关概念及字号切换 |
| `/graph` | 全局分组、群内筛选、名称和别名搜索、一跳关系图及列表、文章与关系证据。`center` 和 `relation` 可恢复指定位置 |
| `/settings` | 预览并切换 16/18px 正文字号，清除本机阅读记录，检查 API 连接 |

**笔记功能关闭。** [能力配置](src/capabilities.ts) 在 API 和 Mock 模式均为 `notes: false`。访问 `/notes` 或其子路径会回首页并提示一次。旧笔记组件、草稿和隔离测试仍保留，后端没有笔记接口。命令行 Insight 是独立功能。

### 数据与故障排查

- [本机存储](src/lib/storage.ts) 使用 `neural-garden:v1:` 前缀。浏览器保存字号、视图偏好和最多 20 条阅读记录。首页展示最近 4 条，从最多 3 篇通过身份和版本核验的近期文章提取概念。清除阅读记录不删除知识库或后端搜索记录。
- 搜索页面在浏览器会话中缓存输入、结果和位置。网页“找资料”还会在后端记录搜索会话。“问知识库”不写后端问答历史。
- [请求层](src/services/index.ts) 对普通 JSON 请求设置 60 秒时限，图谱请求为 30 秒。连接检查只验证 `/health`。若能阅读但无法搜索，检查 ES 同步、Chroma 集合及后端模型配置。
- [响应校验](src/services/contracts.ts)和[回答适配器](src/services/answerAdapter.ts)核对资料身份、版本和分块哈希。旧来源失效时重新搜索，避免按复用的 ID 错连原文。遇到 `graph_outdated` 时重启 API，重新加载图谱。

## 验证

| 命令 | 覆盖范围 |
|---|---|
| `npm test` | Vitest 服务、组件和页面回归，包含默认关闭笔记的测试 |
| `npm run typecheck` | TypeScript 类型检查 |
| `npm run format:check` | Prettier 格式检查。`npm run format` 会改写文件 |
| `npm run test:proxy` | 用固定响应验证 14 个接口的 Vite 转发、问答参数、图谱分页和图片读取，不访问真实知识库 |

真实联调可分别检查“搜索 → 来源 → 原文 → 返回”和“概念群 → 关系 → 证据 → 原文 → 返回图谱”，并核对分页、图片附件与阅读记录。浏览器请求中不应出现 `/notes`。

[验收目录](qa/) 包含[代理测试](qa/api-proxy-smoke.mjs)、固定样例和 [V3、V4 历史用例对照](qa/coverage-20261016.md)。各轮本机验收报告、知识库截图和请求记录不随仓库分发。
