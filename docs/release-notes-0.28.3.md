# v0.28.3

## 中文

- **交付体验（聊天内已评交付）**：已评分的会话交付判据不再反复出现在聊天里；待评项折叠为一行显示；提交评分后只收起当前那一张卡，其余不受影响（[#136](https://github.com/NelsonLongxiang/dsh-prompt-templates/pull/136)）。
- **证据就绪对账**：重启前已准备但已过期的排队行，会在空闲回读时与既有准备行一并核对并清理，避免遗留陈旧排队项（[#135](https://github.com/NelsonLongxiang/dsh-prompt-templates/pull/135)）。
- **按席位体会汇总**：新增最小化的逐席位体会汇总路由与属主代理接缝，供属主委托的读取方按席位取体会摘要（[#134](https://github.com/NelsonLongxiang/dsh-prompt-templates/pull/134)）。
- **文档**：侧栏助理的 O1 裁定同步为「只有路由员可打开成员助理」（[#117](https://github.com/NelsonLongxiang/dsh-prompt-templates/pull/117)）。

本版仅含上述已合入 master 的改动；**不包含未合入的 #127**（该 PR 仍为草稿、未合并），未升级或同步任何节点，生产宿主安装另行决定。

## English

- **Delivery experience (scored deliveries in chat):** Scored session delivery cards no longer reappear in the chat; pending deliveries collapse to a single line; submitting a score dismisses only that one card and leaves the rest untouched ([#136](https://github.com/NelsonLongxiang/dsh-prompt-templates/pull/136)).
- **Evidence-ready reconcile:** Rows that were prepared before a restart but have since expired are reconciled and cleared together with existing prepared rows on idle readback, so no stale queued items linger ([#135](https://github.com/NelsonLongxiang/dsh-prompt-templates/pull/135)).
- **Per-seat lesson summary:** A minimal per-seat lesson summary route and owner-delegate seam let an owner-delegated reader fetch a seat's lesson summary ([#134](https://github.com/NelsonLongxiang/dsh-prompt-templates/pull/134)).
- **Docs:** The sidebar-assistant O1 ruling now states that only the router opens member assistants ([#117](https://github.com/NelsonLongxiang/dsh-prompt-templates/pull/117)).

This release contains only the changes already merged to master; it **does not include the unmerged #127** (still a draft). No node was upgraded or synced, and installation on any production host is decided separately.
