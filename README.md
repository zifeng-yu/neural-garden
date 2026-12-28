# Neural Garden

个人 Markdown 知识库。可以在网页里搜索、阅读原文、核对回答引用和探索概念关系，也可以从命令行、LangGraph Agent 或本地 MCP 客户端使用同一批资料。

[功能入口图](#功能入口图) · [本地启动](#本地启动) · [建库与更新](#建库与更新) · [命令行](#命令行) · [检索与问答](#检索与问答) · [HTTP 接口](#http-接口) · [前端说明](frontend/README.md) · [表结构](表结构设计.md) · [评估记录](evaluation/README.md)

## 功能入口图

[![Neural Garden 功能入口。导入 Markdown、同步 Elasticsearch、启动 API 后打开网页。下方按网页服务、命令行和 Python 调用列出各项功能。](docs/entrypoints.svg)](docs/entrypoints.svg)

<details>
<summary>按功能查找启动命令、页面和接口</summary>

| 入口 | 使用方式 |
|---|---|
| 浏览器 | [启动网页](#启动网页) · [演示模式](frontend/README.md#启动) · [6 个页面及路由](frontend/README.md#页面与操作) |
| FastAPI | [启动后端](#启动-api) · [14 个接口及请求方法](#http-接口) |
| 建库与更新 | [导入 Markdown、同步 ES 并刷新图谱](#建库与更新) |
| 日常工具 | [搜索、问答、绘图和洞察命令](#命令行) · [检索模式与参数](#检索与问答) |
| Agent 与 MCP | [启动命令](#命令行) · [知识问答、指标查询和本地工具](#agent-与-mcp) |
| Python | [检索](src/search.py) · [带引用问答](src/rag_answer.py) · [记录反馈](src/feedback.py) |

</details>

## 本地启动

使用 Python 3.12.10 或更高版本，项目通过 uv 和 [uv.lock](uv.lock) 管理依赖。网页建议使用 Node.js 22.12+。以下命令从仓库根目录执行。

| 想做什么 | 需要准备什么 |
|---|---|
| 只体验网页 | 进入 `frontend/`，运行 `npm ci` 和 `npm run dev:mock`，使用演示数据 |
| 浏览已有资料和图谱 | Python 依赖、SQLite 项目表和 Web API。阅读全文或图片还需原始文件 |
| 首次导入资料 | 源 Markdown 和 DashScope `API_KEY`，见下方建库步骤 |
| 网页搜索与问答 | SQLite、Chroma、已同步的 Elasticsearch 和模型配置。问答会额外调用生成模型 |

### 启动 API

```bash
uv sync --locked
uv run python -m src.repository.init
uv run python -m uvicorn src.application.app:app --host 127.0.0.1 --port 8766
```

初始化创建缺失表和索引，已有数据库可跳过。API 启动时读取 SQLite 构建内存图，加载失败会阻止启动。空库可打开网页，导入资料后需重启 API。可访问 [接口文档](http://127.0.0.1:8766/docs) 或 [健康检查](http://127.0.0.1:8766/health)。

### 启动网页

另开终端执行以下命令。首次安装或依赖变更时运行 `npm ci`。

```bash
cd frontend
npm ci
npm run dev
```

打开 [本地网页](http://127.0.0.1:5173/)。Vite 默认把 `/api` 请求转发给本机 8766 端口，失败时直接显示错误。页面、演示模式和浏览器存储见[前端说明](frontend/README.md)。

## 建库与更新

1. 参照 [.env.example](.env.example) 在根目录的 `.env` 中填写 `API_KEY`，保留已有配置。模型、存储、日志和服务地址见 [config.yaml](config.yaml)。
2. 将 UTF-8 Markdown 文件放入 `pilot_dataset.path` 指定的目录，默认 `data/pilot/`。目录需存在，索引器只读取该层以 `.md` 结尾的文件。
3. 运行 `uv run python -m src.indexer`。程序先补建 SQLite 表，再逐篇处理文档。
4. 使用 BM25、混合检索或网页搜索时，确保 Elasticsearch 可用（默认 `http://127.0.0.1:9201`），然后运行 `uv run python -m src.es --mode upsert`。
5. 重启正在运行的所有 API 进程，加载最新图谱。批量替换数据时先暂停查询，确保原文、数据库和检索索引版本一致后再恢复。

[索引器](src/indexer.py) 按标题和递归字符规则分块，目标长度 500 字符，重叠参数 100。模型提取标题、摘要、关键词和概念。程序先做文档内归一化，再用跨文档向量候选和模型判断归一化。当前相似度阈值分别为 0.2 和 0.4，均使用严格大于。随后写入 SQLite 和 Chroma，提取关系并保存原文证据。

| 文件变化 | 再次建库的行为 |
|---|---|
| 同名且内容相同 | 跳过。模型、提示词或分块参数改变不会触发重建 |
| 同名但内容变化 | 先删除旧记录再重新处理。失败时旧版本可能丢失 |
| 新文件与已有文档同内容 | 复用 SQLite 提取结果，为新的知识单元生成向量 |
| 删除或重命名源文件 | 旧文件对应的入库记录不会自动清理 |

**更新前请备份数据。** SQLite、Chroma 和 ES 没有跨库事务。提取失败时可能只保存原文分块，向量生成失败也可能留下缺失记录。未变化的文件重跑不会自动补齐。ES 同步前会[核对已有知识单元](src/es/ingest.py)的 ID、文本及文档和分块归属，但无法发现所有未生成知识单元的分块。`upsert` 保留旧 ID。

## 命令行

下表各命令均接在 `uv run python -m` 后面。带引号的内容可替换为自己的输入。

| 模块与参数 | 用途 |
|---|---|
| `src.repository.init` | 创建缺失的 SQLite 表 |
| `src.indexer` | 导入或更新文档 |
| `src.es --mode upsert` | 同步 ES。默认 `skip` 跳过同步，`--query "关键词"` 可单独查询 BM25，`--candidate-k` 默认 10 |
| `src.search "关键词" --mode hybrid --use-graph` | 搜索资料，返回候选及排名 |
| `src.rag_answer "问题"` | 用向量检索和原文生成带引用的回答，只接收问题文本 |
| `src.graph` | 构图、输出统计、向 `graphPNG/` 写图。需先创建输出目录，演示代码依赖固定文档 ID，大图绘制可能很慢 |
| `src.insight --title "标题" --content "内容"` | 保存个人洞察并生成独立向量。可加 `--source-title`，`--action-items` 和 `--relation-concepts` 接受 JSON 数组 |
| `src.knowledge_retrieval_agent_cli "问题"` | 模型选择检索与原文读取工具，支持追问 |
| `src.usage_metrics_agent_cli "查询 2026 年 10 月 1 日到 7 日的热门搜索词"` | 按日期查询使用指标 |
| `src.mcp_server` | 由客户端启动本地 stdio MCP 服务 |

**以下重置参数会删除数据。** `src.repository.init --reset` 重建 SQLite 项目表，包括洞察、搜索和反馈记录。`src.indexer --resetAllDB` 还会清空 Chroma 的 `knowledge`、`concept`、`insight` 集合并重新索引 Markdown，个人洞察不会从文章自动恢复。这两条命令均不重置 ES。`src.es --mode reset` 先核对源数据，再删除并重建配置的 ES 索引。

## 检索与问答

| 入口 | 默认检索 | 图增强 | 默认返回上限 | 保存搜索记录 |
|---|---|---|---:|---|
| `src.search` | 向量 | 可选 | 3 | 是 |
| `src.rag_answer` 命令行 | 向量 | 关闭 | 3 | 否 |
| `src.rag_answer.answer_question()` | 向量 | 可选 | 3 | 否 |
| 知识 Agent 工具和 MCP | 向量 | 可选 | 3 | 否 |
| 网页 `POST /search` | 混合 | 固定开启 | 5 | 是 |
| 网页 `POST /answers` | 混合 | 固定开启 | 5 | 否 |

[统一搜索](src/search.py) 支持 `vector`、`bm25`、`hybrid`、`graph`。前三种可加 `--use-graph`。`--top-k` 接受正整数。`src.search` 和 `src.es --query "关键词"` 均可用 `--no-save-session` 跳过记录。问答、知识工具和 HTTP 的 `top_k` 范围为 1～5。

```bash
uv run python -m src.search "人工智能" --mode graph --top-k 3 --no-save-session
uv run python -m src.search "人工智能" --mode hybrid --use-graph --no-save-session
```

- 向量检索使用 Chroma 的 `knowledge` 集合，BM25 使用 ES。混合检索按文档和分块 ID 去重，再通过倒数排名融合（RRF）排序。不同检索方式的分数不能直接比较。
- 独立图检索先匹配概念名称或别名，未命中时尝试概念向量。图增强从基础命中关联的概念出发扩展一跳，再与原候选融合。关联文章仍需核对原文才能作为关系证据。
- CLI、Agent 和 MCP 的图检索按请求构图。HTTP 每个进程在启动时构建 NetworkX 多重有向图，图谱总览按无向投影进行 Louvain 分组，查询保留边的方向和多重关系。
- Python 调用可使用 `answer_question("问题", retrieval_mode="hybrid", use_graph=True)`。CLI 和 Python 问答使用 3,000 字符原文预算，HTTP 使用 12,000 字符。两者均返回 `status`、`claims`、`sources`。证据不足时可返回 `insufficient_evidence`。引用 ID 校验只能确认引用存在。

## HTTP 接口

[FastAPI 入口](src/application/app.py) 注册 14 个业务接口。下表为后端路径，浏览器经 Vite 访问时加 `/api`。完整参数和响应可查看 [OpenAPI](http://127.0.0.1:8766/openapi.json) 或 [ReDoc](http://127.0.0.1:8766/redoc)。

| 方法 | 路径 | 功能 |
|---|---|---|
| GET | `/health` | 检查进程能否响应，不探测数据库或模型 |
| POST | `/search` | 提交 `query`，返回摘要和核验过的原文来源 |
| POST | `/answers` | 提交 `question`，生成带引用的回答 |
| GET | `/documents` | 按名称、排序、页码或文档 ID 列表查资料 |
| GET | `/documents/{id}` | 读取全文及附件清单 |
| GET | `/documents/{id}/chunks/{chunkId}` | 用 `identity`、`version`、`hash` 核验片段 |
| GET | `/documents/{id}/assets/{assetId}` | 读取当前文章引用的本地图片 |
| GET | `/documents/{id}/concepts` | 用 `identity` 和 `version` 核对本文概念 |
| GET | `/graph/overview` | 图谱分组，默认每页 8 群，最多 12 群 |
| GET | `/graph/groups/{id}/concepts` | 群内筛选，默认每页 20 个概念，最多 50 个 |
| GET | `/concepts` | 按名称或别名查找概念 |
| GET | `/concepts/{id}/neighborhood` | 一跳图，最多 30 个节点、60 条关系 |
| GET | `/concepts/{id}/documents` | 关联文档和提及片段 |
| GET | `/relations/{id}/evidence` | 关系证据及可用状态 |

两个 POST 接口均接受 JSON，文本去除首尾空白后为 1～200 字符，可选 `top_k`，不可传入其他字段。参数错误返回 422。错误响应含 `code`、`message`、`requestId`，可按响应头 `X-Request-ID` 排查。

[网页检索](src/application/search_api/search_service.py) 从 ES、Chroma 各取最多 20 个候选，核验后合并为最多 10 条。再从最多 3 个种子概念各扩展最多 4 条有双端证据的关系，取最多 10 条图候选重新融合。`top_k` 只限制最终结果。依赖报错时不自动切换单路检索。网页还核对索引文本、归属和 ES 分块哈希，CLI 问答没有同等的索引过期检查。

全文按需读取并核对文件哈希。文件缺失、同名有歧义或版本不符时，正文为空且 `available=false`。已覆盖的历史原文无法从当前表恢复。若返回 `409 graph_outdated`，请重启 API 加载新图。

## Agent 与 MCP

两个 [LangGraph Agent](src/agent_graph/agent_graph.py) 支持 `--followup "追问"` 和 `--thread-id`。上下文只保存在当前进程内。

- 知识 Agent 与 [MCP](src/mcp_server.py) 共用 `search_knowledge` 和 `read_chunk`。前者返回候选 ID、排名和最多 300 字符的摘要，后者核验文档与分块 ID，返回最多 4,000 字符的原文、截断标记和 `D#:C#` 出处。
- MCP 还提供资源模板 `ng://documents/{document_id}/chunks/{chunk_id}` 和提示词 `grounded_answer(question)`。客户端负责组织回答。协议走 stdout，日志走 stderr 和文件。当前只提供本地 stdio。
- 指标 Agent 查询热门词、零结果词和文档点击次数，每项最多返回五组。日期按上海时间计算，含起始日、不含结束日。点击次数来自 `feedback_events`。网页尚未采集点击反馈，Python 可调用 `src.feedback.create_feedback_event` 写入事件。

## 数据与验证

[SQLite 的 10 张表](表结构设计.md) 保存资料和业务记录。Chroma 存储知识、概念和洞察向量。ES 保存可重建的知识单元检索副本。个人洞察暂不参与主检索和问答。环境密钥、原始资料、数据库和运行日志仅保存在本机。

接口维护见[后端设计](docs/BACKEND-API-PLAN-V5.md)、[前端接入](docs/FRONTEND-API-INTEGRATION-V5.md)和 [FastAPI 指南](docs/fastapi-api-guide.md)。

[Python CI](.github/workflows/ci.yml) 执行以下检查。网页测试和构建命令见[前端验证](frontend/README.md#验证)。

```bash
uv run ruff check src tests
uv run ruff format --check src tests
uv run mypy src tests
uv run pytest
```

功能测试使用隔离数据和外部服务替身。[评估目录](evaluation/README.md) 保存历史样本、方法、失败案例与复测边界。现有结果尚不能证明图增强能整体提升检索或回答质量。

*Project by 俞紫峰 · 2026*
