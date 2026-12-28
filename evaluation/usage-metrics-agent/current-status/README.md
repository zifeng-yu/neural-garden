# 指标 Agent 现状

[指标 Agent](../../../src/usage_metrics_agent_cli.py) 使用 `query_popular_queries`、`query_zero_result_queries`、`query_popular_documents` 三个独立工具。日期区间按上海时间计算，含起始日、不含结束日。每个工具最多返回五组。点击按事件次数统计，网页当前没有自动写入点击反馈。

[合成数据](../datasets/fixture.json)含 11 条搜索记录和 13 条反馈事件。[工具测试](../../../tests/test_feedback_tools.py)和 [SQL 测试](../../../tests/test_feedback_analytics.py)覆盖日期边界、排序、参数限制、空结果和缺库缺表等情况。

## 历史证据与待验证项

三份历史模型日志使用旧版 query_usage_summary 单工具。热门词首问及零结果追问的数值和日期继承符合预期；缺参场景会澄清；真实库点击查询得到空结果。原自述“没接入”的说法由真实库日志补充纠正。零结果回答将 3 个词分组说成“记录共3项”，存在把分组数与搜索次数混淆的表达风险。

当前缺少重构后真实模型的选工具、多轮追问、缺参澄清复测，以及真实库非空数据核验。后续应使用已有三个场景调用当前入口，保存独立日志，逐项对照工具名、日期、次数和回答措辞；旧日志继续作为历史证据。

详见 [方法论](../methodology/README.md)、[数据集](../datasets/README.md)、[实际结果](../results/README.md)。
