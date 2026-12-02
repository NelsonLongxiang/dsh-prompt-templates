# v0.28.0

> 发布准备材料，不代表已上传 registry、升级节点或启用同步。 / Release preparation does not prove registry publication, node upgrades or synchronization being enabled.

## 中文

- **会话 RSI 蓝球**（#118，合并提交 `9bd947c65b2427aee81c38231a3f01e03ef97573`）：属主在会话输入区右侧看到蓝球「RSI 50」。每个会话从 50 起，按 §5.17 计分规则在 0–100 内变动；蓝球只读。位置有条件：输入区宽度 ≥720px 时在右侧，更窄时落到 dock，宽度未知或隐藏时不显示。宿主旧于计分能力或读不到分数时显示「不可用」，不伪造 50。
- **体会判决卡**（#119，合并提交 `2a2a6beaaca446a92e70f1bc00d6fec7f4225f46`）：在聊天轮尾，属主可对刚唤起的体会记外部结论（判为正确 +3 / 判为错误 −5，带链接或编号）。连点只提交一次；失败保留原请求体供「重试本次判决」；确认后只刷新本会话可见的分数。
- **毕业只数不同证据**（S2b，#121，合并提交 `61506d1f02279c28fc96840ea6ea5bbb70bff29d`）：体会毕业需要连续 3 次属主 pass，且**3 次的链接/编号各不相同**。同一链接连判 3 次算一条证据，不累加毕业进度、也不毕业；每次 pass 照常 +3 计分，只是毕业被挡住。不带链接的旧判决各算独立证据，不因此永不毕业。夹一次 fail 仍重置；14 天内复发仍挡住；只毕业一次。
- **判决卡刷新后锁定**（S3b，#122，合并提交 `c3aedddccf044e120ea8818767fecddfb19a8ab2`）：「已判」不再只存内存。卡加载时读本会话的计分事件，若已有事件指向本卡的唤起引用，卡直接以「判决已保存」出现、两个按钮锁住，**整页刷新后同一张卡不能再记一次分**。读到的事件里只有别的引用时不锁；读失败（旧宿主、非 2xx、坏载荷）时**不误锁**，属主仍可判决。
- **团队交付体验红球与评分卡**（#120，合并提交 `75363bfe8e0ea0191c14929437f1e7c54c6a0331`）：红球与交付卡同样在聊天轮尾。**红球只在装了 a2a ≥0.8.6 的节点上出现**——它读取 a2a #1012 的同源接口，节点上没有该接口（含 a2a 0.8.4）时读不到数据、红球不显示，不报错、不显示空壳。（a2a 版本口径由统筹给出；本包不声明对 a2a 的依赖，按运行时接口探测。）
- **会话判决事件**（#116，合并提交 `7a4ef39e6a361442124d5bc70bca5a91d89e6a02`）：§5.17 S2，判决记入会话 log 的 `point-event` 行，总分由事件回放得出，无独立计数列。

### 验证与限制

- 本版基线 `master@c3aedddc`，含 #116/#118/#119/#120/#121/#122。本次发布前在发布席重跑完整守卫（tsc / test:cli / test:package / build），结果见 PR 与发布记录；旧席的 verify 结果不替本版门禁。
- 判决卡锁定依赖 `GET /lessons` 返回的计分事件；它只认 pass/fail 类事件，复发与毕业事件的引用不算判决。
- 蓝球、判决卡、红球是三个独立验收面：代码合入、构建、发布、安装与属主实际看到分别验收，本版发布不等于节点已升级。
- 延续既有默认与限制：#96 系统提示词新开关默认 false；#100 只抑制插件侧重复自查，宿主续轮门禁仍未落地；#83、付费缓存收益与生产安装不在本版声明范围内。

### 回滚

- 装回 `@nelsonlongxiang/dsh-prompt-templates@0.27.0`，a2a 插件装回 `0.8.4`。两者分别回滚：只回滚本包即去掉蓝球/判决卡/红球；a2a 版本只影响红球是否有数据源。
- 回滚不丢数据：§5.17 的事件行写在既有的 `lesson_log` 里（kind `point-event`），旧版本不读这些行、也不删；再升回 0.28.0 时分数按原事件回放，毕业与判决卡锁定也按原事件判定。升级前按正式流程备份数据库及 WAL/SHM。

## English

- **Session RSI blue ball** (#118, merge `9bd947c65b2427aee81c38231a3f01e03ef97573`): the owner sees "RSI 50" to the right of the session composer. Every session starts at 50 and moves within 0–100 under the §5.17 rules; the ball is read-only. Placement is conditional: right of the composer at ≥720px, in the dock when narrower, hidden when the width is unknown or the composer is hidden. An older host or an unreadable score shows "unavailable", never a made-up 50.
- **Lesson verdict card** (#119, merge `2a2a6beaaca446a92e70f1bc00d6fec7f4225f46`): at the chat turn tail the owner records an external verdict on a recalled lesson (correct +3 / wrong −5, with a link or id). A double click submits once; a failed request keeps its body for "retry"; confirmation refreshes only this session's visible score.
- **Graduation counts distinct evidence** (S2b, #121, merge `61506d1f02279c28fc96840ea6ea5bbb70bff29d`): a lesson graduates on three owner passes in a row **on three different links/ids**. The same link passed three times is one piece of evidence: it neither adds to the streak nor graduates, while each pass still scores +3. Older verdicts without a link are each their own evidence and are not held back. A fail in between still resets; a recurrence within 14 days still holds graduation back; a lesson graduates once.
- **Verdict card stays locked after refresh** (S3b, #122, merge `c3aedddccf044e120ea8818767fecddfb19a8ab2`): the judged state no longer lives in memory only. On load the card reads the session's point events; if an event already points at this card's recall reference, the card comes back as "verdict saved" with both buttons locked, so **a full page refresh can no longer score the same recall twice**. Events on other references do not lock it; a failed read (older host, non-2xx, malformed payload) **never locks by mistake**, and the owner can still judge.
- **Team delivery red ball and score card** (#120, merge `75363bfe8e0ea0191c14929437f1e7c54c6a0331`): the red ball and delivery card also sit at the turn tail. **The red ball appears only on nodes running a2a ≥0.8.6** — it reads a2a #1012's same-origin interface; without it (including a2a 0.8.4) there is no data and no red ball, with no error and no empty shell. (The a2a version figures are the coordinator's; this package declares no a2a dependency and probes the interface at runtime.)
- **Session verdict events** (#116, merge `7a4ef39e6a361442124d5bc70bca5a91d89e6a02`): §5.17 S2, verdicts are `point-event` rows of the session log and the total is replayed from them.

### Verification and limits

- Baseline `master@c3aedddc`, containing #116/#118/#119/#120/#121/#122. The publishing seat reruns the full guard (tsc / test:cli / test:package / build) before this release; results are in the PR and release record. Earlier verify results from other seats do not stand in for this version's gate.
- The verdict-card lock relies on the point events returned by `GET /lessons`; it counts pass/fail events only, and the references of recurrence and graduate events are not verdicts.
- Blue ball, verdict card and red ball are three separate acceptance surfaces: merge, build, publish, install and the owner actually seeing them are accepted separately; publishing is not a node upgrade.
- Existing defaults and limits carry over: #96's new system-prompt switch stays off; #100 only suppresses plugin-side repeated self-checks, the host continuation gate is still outstanding; #83, paid-cache gains and production installs are outside this version's claims.

### Rollback

- Install `@nelsonlongxiang/dsh-prompt-templates@0.27.0` and a2a `0.8.4`. They roll back independently: rolling back only this package removes the blue ball, verdict card and red ball; the a2a version only affects whether the red ball has a data source.
- Rollback keeps data: §5.17 event rows live in the existing `lesson_log` (kind `point-event`); older versions neither read nor delete them, and upgrading again to 0.28.0 replays the score, graduation and the verdict-card lock from the original events. Back up the DB and WAL/SHM before upgrading.
