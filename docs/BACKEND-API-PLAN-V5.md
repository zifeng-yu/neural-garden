# Neural Garden V5 后端接口与实现

[启动和路由清单](../README.md#http-接口) · [按页面查请求](FRONTEND-API-INTEGRATION-V5.md) · [FastAPI 教程](fastapi-api-guide.md) · [SQLite 表结构](../表结构设计.md)

## 如何查契约

[应用入口](../src/application/app.py)导出 `src.application.app:app`。业务接口不带 `/api` 前缀。启动后访问 [Swagger UI](http://127.0.0.1:8766/docs) 查看参数范围、必填字段和响应类型。无需启动服务也能从应用中列出全部业务方法和路径。

```bash
uv run python - <<'PY'
from src.application.app import app
for path, operations in app.openapi()["paths"].items():
    for method in operations:
        print(method.upper(), path)
PY
```

各模块由 `*_api.py` 声明路由和输入校验，`*_service.py` 编排业务，`*_aggregate.py` 负责数据查询、文件或外部服务调用。健康检查直接返回进程状态。首页组合已有接口，笔记、文档导入和反馈写入没有 HTTP 路由。

| 模块 | 接口数 | 输入与响应定义 |
|---|---:|---|
| [settings](../src/application/settings_api/settings_api.py) | 1 | `HealthResponse` |
| [search](../src/application/search_api/search_api.py) | 2 | `SearchRequest`、`AnswersRequest` 和[回答及引用](../src/application/search_api/search_models.py) |
| [library](../src/application/library_api/library_api.py) | 1 | `name`、`sort`、`page`、`page_size`、`ids`，复用阅读器的 `DocumentListResponse` |
| [reader](../src/application/reader_api/reader_api.py) | 3 | [文档、来源与附件](../src/application/reader_api/reader_models.py)，图片直接返回二进制 |
| [graph](../src/application/graph_api/graph_api.py) | 7 | [分组、概念、邻域、文档和证据](../src/application/graph_api/graph_models.py) |

## 搜索和问答

两条路由共用[候选核验与融合](../src/application/search_api/search_aggregate.py)及[原文核验](../src/application/search_api/search_service.py)。提交 JSON 时分别使用 `{"query":"关键词","top_k":5}` 和 `{"question":"问题","top_k":5}`。`top_k` 可省略，额外字段会被拒绝。

1. ES 和 Chroma 各取最多 20 条。先核对知识单元 ID、文档和分块归属及检索文本，ES 另查分块哈希。再用 RRF 合并为最多 10 条。已有空向量集合允许保留 BM25 结果。依赖访问失败返回错误。
2. 依据分块提及选最多 3 个种子概念，沿入边和出边各方向查找一跳邻居，每个种子合计最多使用 4 条具有有效 `both` 证据的关系。直接提及与邻居文章交错排序，图候选最多 10 条。
3. 核对图候选的启动快照与当前原文，和基础命中再次融合。最终按资料身份、版本及片段哈希去重。限制 `top_k` 不改变前面的召回数量。
4. `POST /search` 返回 `Source` 加 `summary` 和从 1 开始的 `rank`。摘要来自已入库记录。只在[同一事务](../src/repository/search_sessions.py)中写入会话和最终结果，空结果也保存会话，保存失败回滚。
5. `POST /answers` 不保存检索会话。按顺序选取可放入 12,000 字符预算的完整原文，为每条来源分配 `S1` 等编号。`claims[].source_ids` 对应 `sources[].source_id`，回答来源使用 snake_case。没有可用证据时返回 `insufficient_evidence`，HTTP 状态为 200。无效模型输出或引用编号会导致请求失败。

## 文档、版本和附件

- [列表](../src/application/library_api/library_aggregate.py)先筛选、去重和分页，再检查当前页的源文件。`ids` 用逗号分隔，去重后至多 20 个。排序支持 `updated` 和 `name`。页码从 1 起，常规列表每页默认 20 条，最多 100 条。
- [阅读器](../src/application/reader_api/reader_service.py)将文档行号作为字符串 ID，按文件名哈希和文件名推导 `identity`。`version` 是 `md5:` 加全文内容哈希。片段的 `hash` 对应分块内容。客户端应原样返回这些值，不自行拼接。
- [文件读取](../src/application/reader_api/reader_aggregate.py)只返回与入库哈希一致的正文。若文件缺失、重名或已修改，保留文档元数据并返回 `available=false`、空正文。分块可独立核验。[定位算法](../src/application/reader_api/reader_files.py)仅为能确认位置的片段提供章节锚点。
- 附件 ID 包含资料身份、版本、相对引用和图片内容哈希。后端只读取源目录内、已核验文章引用的图片，外部图片不代理。旧附件在文档或图片变化后可能失效。
- 当前表没有历史原文快照，也无法区分同名同内容的彻底替换。不能通过重叠分块拼接被覆盖的原文。

## 图谱读取

[图服务](../src/application/graph_api/graph_service.py)在启动时从 SQLite 加载文档、提及和关系，构建并冻结 NetworkX `MultiDiGraph`。每个进程保留独立快照，重新入库后需重启全部进程。[概念 ID](../src/application/graph_api/graph_ids.py)来自规范名称，关系 ID 由行号和关系内容签名组成。

| 查询 | 规则 |
|---|---|
| 全局预览 | [Louvain 分组](../src/application/graph_api/graph_overview.py)使用临时无向投影与固定随机种子。默认每页 8 群，最多 12 群，各群至多 3 个代表概念。无关系节点单独归组 |
| 群内概念 | 每页默认 20 个，最多 50 个，支持名称和别名筛选。群 ID 失效时返回全局预览重选 |
| 概念搜索 | 字面匹配名称和别名，默认 10 条，最多 50 条，不调用模型 |
| 一跳图 | 保留入边、出边和不同类型的平行关系，排除提及边和自关联。含中心在内最多 30 个节点、60 条关系，截断时看 `truncated` |
| 相关文章 | 默认每页 10 篇。`mention` 可空，不能将单端提及当成关系证据 |
| 关系证据 | 默认每页 5 条。按需检查来源是否仍可用。`changed` 或 `removed` 返回不可用原因，不能把新版正文作为旧证据 |
| 本文概念 | 每页默认 20 条，核对 `identity`、`version` 和图快照。资料已更新而图未更新时返回 `409 graph_outdated` |

## 错误与回归

响应头提供 `X-Request-ID`。异常处理器返回 `code`、`message`、`requestId`。404 表示资源不存在或无法核验，409 表示身份、版本、片段或图谱冲突，422 表示参数不合法，500 表示服务执行失败。

```bash
uv run pytest -q tests/test_api_contract.py tests/test_api_answers.py tests/test_application_v5.py
```

前端代理回归见[验证命令](../frontend/README.md#验证)。真实的模型质量与检索效果由[评估项目](../evaluation/README.md)单独记录。
