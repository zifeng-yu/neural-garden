# 项目评估

这里汇总检索、问答和 Agent 的历史评估。先通过“现状总结”区分现行功能与已测范围，再查样本、评价口径和原始输出。日常启动与功能验证见[项目说明](../README.md)。

| 评估类型 | 现状总结 | 方法论（指标） | 数据集 | 实际测试情况与说明 |
|---|---|---|---|---|
| 检索与 RAG | [现状总结](retrieval-rag/current-status/README.md) | [指标与核验口径](<retrieval-rag/methodology/README.md>) | [问题与原始标注](<retrieval-rag/datasets/README.md>) | [结果与结论](<retrieval-rag/results/README.md>) |
| 知识检索 Agent | [现状总结](knowledge-retrieval-agent/current-status/README.md) | [工具与证据核验](<knowledge-retrieval-agent/methodology/README.md>) | [历史场景整理](<knowledge-retrieval-agent/datasets/README.md>) | [运行记录与失败案例](<knowledge-retrieval-agent/results/README.md>) |
| 指标 Agent | [现状总结](usage-metrics-agent/current-status/README.md) | [选参与统计核验](<usage-metrics-agent/methodology/README.md>) | [样本数据与场景](<usage-metrics-agent/datasets/README.md>) | [历史调用与当前工具测试](<usage-metrics-agent/results/README.md>) |

原始报告、JSON、日志和脚本保留运行时的命令与路径。归档脚本有固定路径和写文件操作，不作为现行测试入口。Agent 场景从历史输出中整理，缺少事前冻结的完整证据和语料快照。历史成绩不能外推到当前图增强、网页问答或新版工具选择。
