# v0.28.0

> 发布准备材料，不代表已上传 registry、升级节点或启用同步。 / Release preparation does not prove registry publication, node upgrades or synchronization being enabled.

## 中文

- **会话 RSI 蓝球**（#118，合并提交 `9bd947c65b2427aee81c38231a3f01e03ef97573`）：属主在会话输入区右侧看到蓝球「RSI 50」。每个会话从 50 起，按 §5.17 计分规则在 0–100 内变动；蓝球只读。位置有条件：输入区宽度 ≥720px 时在右侧，更窄时落到 dock，宽度未知或隐藏时不显示。宿主旧于计分能力或读不到分数时显示「不可用」，不伪造 50。
- **体会判决卡**（#119，合并提交 `2a2a6beaaca446a92e70f1bc00d6fec7f4225f46`）：在聊天轮尾，属主可对刚唤起的体会记外部结论（判为正确 +3 / 判为错误 −5，带链接或编号）。连点只提交一次；失败保留原请求体供「重试本次判决」；确认后只刷新本会话可见的分数。连续 3 次属主 pass 且 14 天内无复发则毕业 +10，只毕业一次。
- **团队交付体验红球与评分卡**（#120，合并提交 `75363bfe8e0ea0191c14929437f1e7c54c6a0331`）：红球与交付卡同样在聊天轮尾。**红球只在装了 a2a ≥0.8.6 的节点上出现**——它读取 a2a #1012 的同源接口，节点上没有该接口（含 a2a 0.8.4）时读不到数据、红球不显示，不报错、不显示空壳。（a2a 版本口径由统筹给出；本包不声明对 a2a 的依赖，按运行时接口探测。）
- **会话判决事件**（#116，合并提交 `7a4ef39e6a361442124d5bc70bca5a91d89e6a02`）：§5.17 S2，判决记入会话 log 的 `point-event` 行，总分由事件回放得出，无独立计数列。

### 验证与限制

- 本版基线 `master@75363bfe`，含 #116/#118/#119/#120。**未合入、不在本版**：S2b「毕业只数不同 ref 的 pass」（#121）与 S3b「判决卡刷新后锁定」（#122），进 0.28.1。
- 当前版本的「已判」只存内存：整页刷新后同一张卡按钮可再点，会用新 key 给同一次唤起再记一次分。这是已知缺陷，由 #122 修，本版不带。
- 本次发布前在发布席重跑完整守卫（tsc / test:cli / test:package / build），结果见 PR 与发布记录；旧席的 verify 结果不替本版门禁。
- 蓝球、判决卡、红球是三个独立验收面：代码合入、构建、发布、安装与属主实际看到分别验收，本版发布不等于节点已升级。
- 延续既有默认与限制：#96 系统提示词新开关默认 false；#100 只抑制插件侧重复自查，宿主续轮门禁仍未落地；#83、付费缓存收益与生产安装不在本版声明范围内。

### 回滚

- 装回 `@nelsonlongxiang/dsh-prompt-templates@0.27.0`，a2a 插件装回 `0.8.4`。两者分别回滚：只回滚本包即去掉蓝球/判决卡/红球；a2a 版本只影响红球是否有数据源。
- 回滚不丢数据：§5.17 的事件行写在既有的 `lesson_log` 里（kind `point-event`），旧版本不读这些行、也不删；再升回 0.28.0 时分数按原事件回放。升级前按正式流程备份数据库及 WAL/SHM。

## English

- **Session RSI blue ball** (#118, merge `9bd947c65b2427aee81c38231a3f01e03ef97573`): the owner sees "RSI 50" to the right of the session composer. Every session starts at 50 and moves within 0–100 under the §5.17 rules; the ball is read-only. Placement is conditional: right of the composer at ≥720px, in the dock when narrower, hidden when the width is unknown or the composer is hidden. An older host or an unreadable score shows "unavailable", never a made-up 50.
- **Lesson verdict card** (#119, merge `2a2a6beaaca446a92e70f1bc00d6fec7f4225f46`): at the chat turn tail the owner records an external verdict on a recalled lesson (correct +3 / wrong −5, with a link or id). A double click submits once; a failed request keeps its body for "retry"; confirmation refreshes only this session's visible score. Three owner passes in a row with no recurrence in 14 days graduate the lesson (+10, once).
- **Team delivery red ball and score card** (#120, merge `75363bfe8e0ea0191c14929437f1e7c54c6a0331`): the red ball and delivery card also sit at the turn tail. **The red ball appears only on nodes running a2a ≥0.8.6** — it reads a2a #1012's same-origin interface; without it (including a2a 0.8.4) there is no data and no red ball, with no error and no empty shell. (The a2a version figures are the coordinator's; this package declares no a2a dependency and probes the interface at runtime.)
- **Session verdict events** (#116, merge `7a4ef39e6a361442124d5bc70bca5a91d89e6a02`): §5.17 S2, verdicts are `point-event` rows of the session log and the total is replayed from them.

### Verification and limits

- Baseline `master@75363bfe`, containing #116/#118/#119/#120. **Not in this version**: S2b "graduate only on passes over distinct refs" (#121) and S3b "lock the verdict card after refresh" (#122); both go to 0.28.1.
- Known defect in this version: the judged state lives in memory only, so after a full page refresh the same card can be clicked again and scores the same recall twice under a new key. Fixed by #122, not shipped here.
- The publishing seat reruns the full guard (tsc / test:cli / test:package / build) before this release; results are in the PR and release record. Earlier verify results from other seats do not stand in for this version's gate.
- Blue ball, verdict card and red ball are three separate acceptance surfaces: merge, build, publish, install and the owner actually seeing them are accepted separately; publishing is not a node upgrade.
- Existing defaults and limits carry over: #96's new system-prompt switch stays off; #100 only suppresses plugin-side repeated self-checks, the host continuation gate is still outstanding; #83, paid-cache gains and production installs are outside this version's claims.

### Rollback

- Install `@nelsonlongxiang/dsh-prompt-templates@0.27.0` and a2a `0.8.4`. They roll back independently: rolling back only this package removes the blue ball, verdict card and red ball; the a2a version only affects whether the red ball has a data source.
- Rollback keeps data: §5.17 event rows live in the existing `lesson_log` (kind `point-event`); older versions neither read nor delete them, and upgrading again to 0.28.0 replays the score from the original events. Back up the DB and WAL/SHM before upgrading.
