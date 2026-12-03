# v0.28.2

> 0.28.1 未发布，本次跳过，不补发。 / 0.28.1 was not published and will not be backfilled.

## 中文

- **会话 RSI 和团队交付体验（相对 0.27.0）**：浏览器属主可提交体会判决，刷新后恢复既有事件；毕业条件区分不同证据。宽输入区显示会话蓝球与团队红球，窄窗或宽度未知使用角标，并支持减少动态效果。红球仅在能读取有效团队交付台账时显示（#116、#118–#122、#125）。
- **命中诊断与毕业复核**：按实际子调用结果记录，仅关联同会话、同工具、同一非空目标，排除轮询和重复观测；新命中不自动扣分（[#128](https://github.com/NelsonLongxiang/dsh-prompt-templates/pull/128)）。近 14 天内同会话、同一体会的未复核失败命中暂缓毕业，浏览器属主可逐条解除；全部解除后重核原条件，重试不重复发奖（[#130](https://github.com/NelsonLongxiang/dsh-prompt-templates/pull/130)）。
- **成员读取**：团队交付查询优先使用轻量成员读口，读不到或响应不符合预期时回落整队读取（[#131](https://github.com/NelsonLongxiang/dsh-prompt-templates/pull/131)）；补测远端成员行、画布不一致、两条路径的路由员与队号编码（[#132](https://github.com/NelsonLongxiang/dsh-prompt-templates/pull/132)，仅测试）。
- **维护与范围**：初始化锁等待有界，兼容 Bash 3.2 发布参数，固定 shell 脚本 LF 并加入巡检 Windows 入口，巡检规则不变（#111、#112、#114）。侧栏助理 #113 仅设计；不包含未合入的 #117/#127，不升级节点或启用同步。回退仅使用已核实可取得的制品；0.28.0 不作为已核实的 npm 回退包。

## English

- **Session RSI and team delivery since 0.27.0:** Browser owners can record lesson verdicts; refresh restores existing events, and graduation counts distinct evidence. Wide composers show score orbs; narrow or unmeasured composers use badges, with reduced motion supported. The red orb requires a valid team delivery ledger (#116, #118–#122, #125).
- **Recall diagnostics and graduation review:** Diagnostics use actual child-call results, match the same session, tool and nonempty target, and exclude polls and repeated observations. New hits do not deduct points automatically (#128). Unreviewed failed hits for the same session and lesson within 14 days hold graduation. Owners can clear each hold, after which the existing criteria are checked without duplicating rewards (#130).
- **Member lookup:** Team delivery prefers the lightweight members endpoint and falls back to the full roster when unavailable or invalid (#131). Follow-up tests cover remote members, canvas mismatch, both router lookup paths and team ID encoding (#132, tests only).
- **Maintenance and scope:** Bounded initialization lock waits, Bash 3.2 release argument compatibility, LF shell scripts and a Windows patrol entry point (#111, #112, #114). Sidebar assistant #113 is design only. Unmerged #117/#127 are excluded; no node upgrade or sync activation. Use only a verified available rollback artifact; 0.28.0 is not a verified npm rollback target.
