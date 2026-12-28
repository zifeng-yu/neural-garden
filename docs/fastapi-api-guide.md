# Neural Garden API 层的 FastAPI 教程

本文以仓库当前的 `src/application` 为例，介绍 API 请求从启动、路由匹配、参数解析，到返回响应和处理错误的过程。这里的 API 层负责 HTTP 协议相关工作；主要业务由各模块的 `*_service.py` 和 `*_aggregate.py` 完成。

## 1. API 层的目录结构

```text
src/application/
├── app.py                 # 创建 FastAPI 应用、生命周期、中间件、异常处理、挂载路由
├── common.py              # API 层共享异常及小型辅助函数
├── graph_api/             # 图谱路由、响应模型、图谱状态和业务服务
├── library_api/           # 文档列表
├── reader_api/            # 文档、分块和附件读取
├── search_api/            # 搜索和问答
└── settings_api/          # 健康检查
```

各模块定义自己的 `APIRouter`。`app.py` 将这些 router 注册到同一个 `FastAPI` 实例，因此路径最终都属于同一个 HTTP 服务。项目当前有 14 个业务接口，没有在 `include_router` 时添加统一前缀。

## 2. 创建应用和挂载路由

应用在 `app.py` 创建：

```python
app = FastAPI(
    title="Neural Garden V5",
    lifespan=lifespan,
    responses={status: {"model": ErrorResponse} for status in (404, 409, 422, 500)},
)
```

- `title` 是应用标题，也会显示在自动生成的 OpenAPI 文档中。
- `lifespan` 注册启动和关闭钩子，见下一节。
- `responses` 为文档中的常见错误状态码声明统一错误模型。它主要描述 OpenAPI 响应，并不会自动把运行时错误转换成这个结构；实际转换由异常处理器和中间件完成。

模块先通过 `router = APIRouter()` 创建路由集合，再用装饰器注册路径，例如：

```python
@router.get("/concepts", response_model=ConceptSearchResponse)
def concepts(...):
    ...
```

最后 `app.include_router(router)` 将它挂到应用上。可以把 `APIRouter` 理解成一组可组合、可分模块维护的路由定义。

## 3. 应用生命周期：启动时准备共享图谱

`app.py` 使用 `asynccontextmanager` 定义 lifespan：

```python
@asynccontextmanager
async def lifespan(app):
    setup_logging()
    app.state.graph_snapshot = None
    snapshot = graph_service.initialize_graph()
    app.state.graph_snapshot = snapshot
    try:
        yield {"graph_snapshot": snapshot}
    finally:
        app.state.graph_snapshot = None
```

执行顺序如下：

1. `yield` 之前的代码在应用启动阶段执行，设置日志并初始化内存图谱。
2. 到达 `yield` 后，应用开始接收请求。lifespan 的字典作为 ASGI lifespan state 提供给请求，所以路由依赖可以从 `request.state.graph_snapshot` 读取它。
3. 应用关闭时执行 `finally`，清除 `app.state.graph_snapshot`。

这里有两个状态对象：`app.state` 是应用级状态；`request.state` 是请求级状态。代码把快照直接放入 `app.state`，同时也从 lifespan 的 `yield` 字典提供给 `request.state`。`graph_snapshot()` 依赖读取的是**请求级**状态，而不是 `app.state`。

这种写法适合整个进程共享、启动时构建、请求期间只读的图快照。它不是每次请求都重新构图。

## 4. 依赖注入：接口函数如何拿到 `graph`

`graph_api.py` 定义依赖函数和类型别名：

```python
def graph_snapshot(request: Request):
    snapshot = getattr(request.state, "graph_snapshot", None)
    if snapshot is None:
        raise ApplicationError(500, "graph_not_initialized", "图谱尚未初始化")
    return snapshot


Graph = Annotated[GraphSnapshot, Depends(graph_snapshot)]
```

随后接口写成：

```python
def concepts(graph: Graph, query: str = "", limit: Annotated[int, Query(ge=1, le=50)] = 10):
    return graph_service.search_concepts(query.strip(), limit, graph=graph)
```

`Graph` 不是 class，而是一个可复用的类型别名。它把两件事组合起来：

- `GraphSnapshot`：依赖函数返回对象的类型。
- `Depends(graph_snapshot)`：告诉 FastAPI 在调用接口前先运行 `graph_snapshot`。

FastAPI 自动把当前 `Request` 传给依赖函数，再把依赖函数的返回值作为 `graph` 参数传给接口。客户端不需要、也不应该在请求里传整个图对象。`search_api.py` 也导入同一个 `Graph`，所以搜索和问答路由共享这项依赖。

依赖函数内部的 `getattr(obj, name, default)` 是 Python 内置函数：读取对象的指定属性；属性不存在时返回默认值。此处默认值是 `None`，随后用于检测图是否初始化。

## 5. 路由函数和参数来源

FastAPI 根据路由路径、Python 类型注解和默认值推断参数从哪里来。当前 API 常见来源如下：

| 参数形式 | HTTP 来源 | 项目示例 |
|---|---|---|
| 路径中出现 `{id}` | 路径参数 | `/documents/{id}` 中的 `id` |
| 简单类型参数，如 `query: str = ""` | 查询字符串 | `GET /concepts?query=python` |
| `Annotated[..., Query(...)]` | 查询字符串，附带约束 | `page_size`、`limit`、`identity` |
| Pydantic `BaseModel` 参数 | JSON 请求体 | `POST /search` 的 `body: SearchRequest` |
| `Request` 或 `Response` | FastAPI/Starlette 提供的对象 | 图依赖中的 `request`、附件路由中的 `Response` |
| `Depends(...)` | 依赖注入结果，不来自客户端 | `graph: Graph` |

例如：

```python
def document(id: str):
    ...
```

对应 `GET /documents/{id}`，`id` 从 URL 路径读取。

```python
def concepts(graph: Graph, query: str = "", limit: Annotated[int, Query(ge=1, le=50)] = 10):
    ...
```

请求可以是 `GET /concepts?query=记忆&limit=5`。`graph` 由依赖注入；`query`、`limit` 是查询参数。省略 `query` 时使用空字符串，省略 `limit` 时使用 10。

### `Annotated` 和 `Query`

`Annotated` 把类型与额外元数据放在一起，`Query` 用来声明查询参数的规则：

```python
PageNumber = Annotated[int, Query(ge=1)]
PageSize = Annotated[int, Query(ge=1, le=100)]
Identity = Annotated[str, Query(min_length=1)]
```

这些别名让多条路由共享规则。FastAPI 会在进入接口函数前解析并校验输入；例如 `page=0`、`page_size=101` 或空 `identity` 会产生请求校验错误。分页参数没有显式 `Query` 的部分也可以通过类型和默认值进行基础解析。

`Literal` 则限制字符串只能取列出的值，例如文档列表的 `sort` 只能是 `"updated"` 或 `"name"`。

## 6. 请求体校验：Pydantic 模型

搜索路由定义 JSON 请求体模型：

```python
class SearchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    query: str = Field(min_length=1, max_length=200)
    top_k: int = Field(strict=True, ge=1, le=5, default=5)
```

这表示：

- 请求体必须是符合字段结构的 JSON 对象。
- `query` 去掉首尾空白后长度必须在 1 到 200 之间。
- `top_k` 必须是严格的整数，范围 1 到 5，默认值为 5。
- `extra="forbid"` 会拒绝未声明的字段。

接口使用 `body: SearchRequest`，因此客户端发送的 JSON 会先被解析、验证并构造成 Python 对象，之后接口可通过 `body.query` 和 `body.top_k` 读取字段。`AnswersRequest` 使用相同约束，但字段名为 `question`。

## 7. 响应模型：校验和 API 契约

路由通过 `response_model` 声明输出模型：

```python
@router.get("/documents", response_model=DocumentListResponse)
def documents(...):
    ...
```

返回值会按 Pydantic 模型结构序列化，并可用于生成 OpenAPI 文档。模型如 `DocumentListResponse`、`ConceptSearchResponse`、`AnswerResponse` 定义了客户端可依赖的字段结构。

列表响应也可以直接使用泛型形式，例如：

```python
@router.post("/search", response_model=list[SearchResult])
```

某些图谱响应路由设置了 `response_model_exclude_none=True`，意味着可选字段值为 `None` 时会从 JSON 响应中省略，而不是输出为 `null`。这会影响实际响应形状，应在读前端或编写客户端时留意。

健康检查使用 `HealthResponse` 限定 `status` 为字面值 `"ok"`。响应模型既是输出校验规则，也是 API 文档的一部分。

## 8. 普通 JSON 响应与二进制响应

大部分路由返回字典、列表或 Pydantic 对象，FastAPI 根据 `response_model` 将其序列化为 JSON。

附件路由是例外：

```python
@router.get("/documents/{id}/assets/{assetId}", response_class=Response, ...)
def asset(id: str, assetId: str):
    content, mime = reader_service.get_asset(id, assetId)
    return Response(
        content, media_type=mime, headers={"X-Content-Type-Options": "nosniff"}
    )
```

这里直接返回 Starlette 的 `Response`，响应体是图片字节，不是 JSON。`media_type` 设置内容类型，`responses` 中列出的 MIME 类型则帮助 OpenAPI 描述可能的图片格式。`X-Content-Type-Options: nosniff` 是此响应附带的 HTTP 安全头。

## 9. 中间件：每个 HTTP 请求共享的处理

`app.py` 用 `@app.middleware("http")` 注册 HTTP 中间件：

```python
@app.middleware("http")
async def request_context(request: Request, call_next):
    request.state.request_id = str(uuid4())
    try:
        response = await call_next(request)
    except Exception:
        logger.exception("API request failed requestId=%s", request.state.request_id)
        response = error_response(request, 500, "internal_error", "服务执行失败，请稍后重试")
    response.headers["X-Request-ID"] = request.state.request_id
    return response
```

中间件在请求进入路由前生成唯一 ID，放到 `request.state`；请求处理结束后，将同一 ID 写入 `X-Request-ID` 响应头。发生未处理的普通异常时记录日志并返回统一的 500 JSON 响应。客户端可把响应头中的 ID 提供给运维人员定位对应日志。

中间件适合放请求日志、追踪 ID、跨请求的通用处理。只影响某一类业务的数据处理应放在路由依赖或 service 中。

## 10. 异常处理：把错误转换成统一 JSON

项目自定义业务异常：

```python
class ApplicationError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
```

服务层遇到业务错误时抛出它，例如资源不存在时抛 404，版本冲突时抛 409。`app.py` 为不同异常注册处理器：

- `ApplicationError`：使用异常中携带的状态码、错误码和消息。
- `RequestValidationError`：把 FastAPI/Pydantic 的输入校验失败映射为统一的 422 `invalid_parameters`。
- `HTTPException`：映射为统一的 `http_error` 响应。

它们都通过 `error_response()` 生成类似下面的 JSON：

```json
{
  "code": "concept_not_found",
  "message": "概念不存在",
  "requestId": "请求追踪 ID"
}
```

`ErrorResponse` 同时作为应用级 OpenAPI 响应模型声明。注意：当前错误处理器没有把校验错误的详细字段路径返回给客户端，统一以“请求参数不合法”表示；详细异常可在开发调试时通过日志或本地复现定位。

## 11. 当前路由速览

[项目接口表](../README.md#http-接口)列出业务路由和参数。[前端接入说明](FRONTEND-API-INTEGRATION-V5.md)按页面列出调用时机。

搜索、问答和图谱路由通过 `Graph` 依赖取得启动快照。文档列表、阅读和健康检查不直接使用图对象，但应用启动仍需完成构图。

## 12. 一次请求的完整流程

以 `GET /concepts?query=记忆&limit=5` 为例：

1. Uvicorn 将 HTTP 请求交给 `app`。
2. 中间件生成 `request_id` 并放入 `request.state`。
3. FastAPI 匹配 `GET /concepts` 路由。
4. FastAPI 通过 `graph_snapshot(request)` 取得 `request.state.graph_snapshot`，同时按声明解析 `query` 和 `limit`。
5. 参数和依赖校验通过后，路由调用 `graph_service.search_concepts(...)`。
6. 返回值按 `ConceptSearchResponse` 校验和序列化为 JSON。
7. 中间件添加 `X-Request-ID` 响应头并返回给客户端。

若 `limit=0`，参数超出 1～50 的允许范围。路由函数不会执行，异常处理器返回统一格式的 422 响应。

## 13. 开发时如何查看接口契约

本地按 README 启动 API 后，可查看 FastAPI 自动生成的 OpenAPI 交互文档：

- Swagger UI：`http://127.0.0.1:8766/docs`
- ReDoc：`http://127.0.0.1:8766/redoc`
- OpenAPI JSON：`http://127.0.0.1:8766/openapi.json`

这些页面根据路由装饰器、参数注解、请求体模型、`response_model` 和 `responses` 声明生成。若代码行为与文档不一致，应以实现和实际响应为准，并修正声明或实现。

## 14. 阅读或新增 API 的建议顺序

读一条 API 时，按这个顺序追踪通常最省力：

1. 在 `*_api.py` 找路由装饰器和函数签名，确认 HTTP 方法、路径和输入来源。
2. 查看依赖（`Depends`）、`Query` 约束、请求体模型及 `response_model`。
3. 顺着路由调用到 `*_service.py`，理解业务入口和异常。
4. 需要知道数据如何读取或组装时，再看 `*_aggregate.py` 和 repository。
5. 出错时回到 `app.py`，确认异常如何变成 HTTP 状态码和 JSON。

新增路由时，优先把 HTTP 解析和校验留在 API 模块，把业务规则放在 service，把输入输出结构定义为 Pydantic 模型。这样依赖、校验、业务和序列化各自清楚，也能由 FastAPI 生成较准确的 API 文档。
