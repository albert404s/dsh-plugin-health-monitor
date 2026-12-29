# 固定版本复核

目标是让不同机器用同一批公开数据回答两个问题。当前代码能否重算发布结果？用户改变输入形式，或目录扩大时，页面显示会怎样变化？

## 取回固定输入

使用 Node 24，从含本说明的项目根目录执行。脚本依赖的业务文件以 [5e946ae](https://github.com/albert404s/dsh-plugin-health-monitor/tree/5e946ae0bb5603b0ecb9ebe964389e6592879c64) 为准。复核工具随本说明引入，旧提交本身不含工具。请使用新目录，已有同名目录时另选路径。

```bash
git fetch origin data
git worktree add --detach ../orbit-data-929e567 929e5674f330cc94aef84e68779e8aee2346ee98
node scripts/verify-baseline.mjs ../orbit-data-929e567
node scripts/verify-baseline.mjs ../orbit-data-929e567 --details
```

也可解压[固定数据树](https://github.com/albert404s/dsh-plugin-health-monitor/tree/929e5674f330cc94aef84e68779e8aee2346ee98)的完整副本，将参数指向能直接看到 `latest.json` 的目录。`npm run data:pull` 只取展示所需文件，缺少目录与历史快照，不能用来恢复这个实验。

脚本只读本地文件，将 JSON 输出到标准输出。它以 LF 统一文本换行后核验[指定文件散列](baselines/2026-10-23.json)，校验采集批次、身份、历史点和重算结果。清单记录基准提交，脚本只核对列出的文件。若不一致，回到原版独立副本核对，新的实验另建记录。详细模式包含每条查询的结果 ID、目标名次、分类交集和每个共同插件的两次重算。脚本无须安装依赖或提供令牌。

## 应用验收与历史报告

在干净的工作副本中执行。确保没有其他 `data-store/` 或 `DATA_SOURCE` 覆盖下列输入。首次安装依赖和浏览器需要网络。Windows PowerShell 若限制脚本执行，可用 `npm.cmd` 和 `npx.cmd`。

```bash
npm ci
npm run prepare:data -- --source ../orbit-data-929e567 --dest public/data
npm run typecheck
npm test
npm run build
npm run check:dist
npx playwright install chromium
npm run test:e2e
```

执行 `npm run preview -- --host 127.0.0.1`，按终端给出的本地地址复查生产构建。依次验证查询、筛选、翻页、详情、双插件比较和刷新。确认时间与插件数一致。浏览器回归在开发服务器运行，生产预览需要单独验收。

重放[评分修订报告](SCORING-V2.md)需要含 1.1.0 原始分数的输入。使用独立输出路径，避免覆盖已有报告。

```bash
npm run assess:model -- ../orbit-data-929e567/snapshots/2026-10-20T10-57-19-453Z.json .tmp/replay-v2.md
```

## 复核参照值

数据生成于 2026-10-23 08:49:35 UTC。该轮[采集](https://github.com/albert404s/dsh-plugin-health-monitor/actions/runs/39927341684)使用较早的代码，随后修订了采集中途更新的时间边界。这里以新代码读取已有快照，未重新请求外部数据。[原应用 CI](https://github.com/albert404s/dsh-plugin-health-monitor/actions/runs/39929997863)与[部署记录](https://github.com/albert404s/dsh-plugin-health-monitor/actions/runs/39929997919)可追溯至同一对基准提交。

| 检查 | 固定输入下的观察 | 解释边界 |
|---|---|---|
| 目录与发布 | 20 个种子，检查 71 个候选，新增 30 个，目录 50 个，发布 49 个 | 1 个因时间窗口异常缺席，批次为 partial。目录按有界搜索获得，不能外推至全部插件 |
| 身份与覆盖 | 42 条 npm 映射，42 次精确版本 OSV 检查，0 条有命中 | 未检查的 7 条单列。未命中不构成安全保证 |
| 数据质量 | 42 条达到覆盖率 85% 的展示门槛，其中七域齐全 41 条 | 10 月 6、13、14、15 日出现疑似平台缺数，周变化可用 0 条。30 日下载统计仍需标注局限 |
| 评分与对比 | 49 条评分及汇总一致。1,176 对中，关注度可比 882 对，维护可比 790 对 | 相同输入可重算，不足以证明指标有效或检索质量 |
| 已知目标检索 | 49 个原名均首位命中。48 个带分隔符的名称改为空格后 7 个首位命中，40 个无结果，1 个返回了别的插件 | 保持文档和默认排序不变，只替换查询中的连字符与下划线。人工构造的名称扰动单独报告 |
| 分类名称 | 按显示名称搜索并限定本类，15 个已用分类中有 12 个交集为空 | 自动发现的 29 个有效记录使用 other，分类字段不能直接作为相关性真值 |
| 参照范围 | 固定 20 个插件，两次快照关注度最大相差 0.1 分。固定后一次原始数据，将参照集从 20 扩至 49，14 个原插件变化至少 3 分，最大 13.8 分 | 关注度使用样本内对数归一化。解释变化时需同时说明原始指标和参照范围 |

例如，`dsh-usage-stats` 的 183 个 Star 与 7,398 次下载均未改变，关注度从 14.1 到 27.9。可在详细输出中查看 `details.changes` 的 `before`、`fixed` 和 `expanded`。后两列使用同一时点，差值只反映样本池变化。完整的检索评测另见[方案](RETRIEVAL-EVALUATION.md)。
