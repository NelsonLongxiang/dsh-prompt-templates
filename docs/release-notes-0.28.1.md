# v0.28.1

## 中文

- **输入区红蓝球**（[#125](https://github.com/NelsonLongxiang/dsh-prompt-templates/pull/125)）：宽输入区左侧显示团队交付体验红球，右侧显示本会话 RSI 蓝球。球心显示分数，液面随分值升降；分值变化时浮出实际加减值（如「+3」「−5」），约一秒后消失。开启「减少动态效果」时不播放过渡和浮字。
- 窄窗退回原有小角标，宽度未知也使用小角标。RSI 无数据时显示灰色「—」；红球只在读到有效团队台账时出现。计分规则与后端接口不变。
- **回滚**：装回 `@nelsonlongxiang/dsh-prompt-templates@0.28.0`（`file:` 节点恢复已备份的 0.28.0 包及其安装引用），按节点部署流程重启并确认版本回到 0.28.0。无需更改 a2a 版本。

## English

- On wide composers, the red team-delivery score orb sits on the left and the blue session RSI orb on the right. The liquid level follows the score; changes show a signed delta for about a second. Reduced-motion mode disables the animation and floating delta.
- Narrow or unmeasured composers use the compact badges. Unavailable RSI shows a gray dash; the red orb requires a valid delivery ledger. Scoring rules and server APIs are unchanged.
- **Rollback:** reinstall `@nelsonlongxiang/dsh-prompt-templates@0.28.0` (restore the backed-up local package and its reference for `file:` installs), restart using the node's deployment procedure, and verify 0.28.0 is loaded. The a2a version does not need to change.
