# 侧栏助理 设计稿（v1 · 只出设计，不含实现）

> 状态：设计稿，未实现、未发版。对象：右侧栏「助理」——跟着当前会话、自己是会话、读所帮扶会话上下文、帮学员组织并确认提示词、学员点一下放进输入框自己发送。
> 依据：属主 2026-11-30 原话（经统筹转达）；内部提案 v2–v4（属主侧材料，不随本仓库公开）；宿主与本插件的只读核实（2026-11-30）。
> 已定（属主 2026-11-30）：①助理只引导、不可写（**属主原话为「暂定」**；未再确认前按最严执行：§6 两层门禁照做，放开写权限须属主另裁）；②开关仅由 **router（总工）对 member 开启**（O1 后续裁定，取代原「属主或团队负责人按成员打开」）；③v1 直接以侧栏形态为目标，**先 spike 后实现**，「只给可复制文本」不单独作为第一版；④只读该成员**当前这一个**会话；⑤团队负责人可见成员助理的读写留痕；⑥v1 不做结论回写主会话；⑦引用学员自建模板放在侧栏形态落地之后。③–⑦为「按建议定」。

## 0. 结论先行

- **形态**：右侧栏新增一个**会话型**标签页「助理」，不改造现有提示词面板。一个学员会话对应一个助理会话：父＝学员会话，子＝助理会话。
- **承载**：v1 用「独立 fork 会话 + 一条顾问定位消息」；界面复用宿主已有的会话型 tab 机制（自注册资源协议、tab 定义、`sidebar.chat.conversation` 槽），但**不复用** `subagentchat` 协议——那套生命周期属于子代理。
- **读取**：fork 时**继承**上下文（零额外调用、共享前缀缓存）；之后按需增量读（`ctx.sessionQuery.readSession`），有轮次/字符上限、凭据过滤、每次留痕。
- **交付**：助理调 `assistant_put_draft(text)` → 宿主记 pending → 前端（跟随可见会话）轮询取到 → 调本插件已有 `promptPanel.insert(parentSessionId, text)`。**桥只有写草稿一条路**，`send`/`interject` 都不暴露（两者都是立即 `submit`）。
- **只读**：三层同时成立才算数——预设工具组合（去掉写/命令/外发）、`tools/pre-execute` 门禁（硬拦）、桥只写不提交。只靠第一层是**建议性**的。
- **v1 形态（已定）**：侧栏助理**含草稿桥**才叫第一版；「只给可复制文本」只是桥出错时的降级表现，不是一个版本。开工次序：**spike（1–2 天：fork 绑定、inherited 组合、草稿 insert 三件事）→ 实现 → 非作者评审**。

## 1. 最小第一版范围

**做（v1）**

1. 一个学员会话 ↔ 一个助理会话的创建与绑定（懒建，可重建，原件不删）。
2. 助理在侧栏打开，随当前会话切换；无绑定时的空态与「创建」入口。
3. fork 继承上下文；「同步最新上下文」按钮 + 助理可调 `assistant_read_context`（只读、只读绑定的那一个父会话、限量、留痕）。
4. 助理组织提示词时可用：工坊技能与章节、工坊卡标准源、`skill` 加载；**注明用了哪一张卡/哪个模板**。
5. 草稿桥：助理产出 → 学员看 → 学员点「放进输入框」→ 走 `insertText`（失败回退追加到草稿末尾，保留学员已输入）→ 学员自己点发送。
6. 只读三层（见 §6）；开关默认关闭，打开后才有助理 tab。
7. 可见留痕：读了哪个会话、取了多少轮、写了几次草稿（复用 interventions 记录机制）。

**不做（v1 明确排除）**

- handback 回写学员主会话（**已定：v1 不做**，留作后续台阶，不进 v1 范围）。
- 每轮自动读上下文、后台轮询父会话。
- 跨成员共享助理、团队级汇总助理。
- 建/改模板、改工坊卡内容。
- 让助理检索学员**自建**模板的模型工具（**已定：放在侧栏形态落地之后**；v1 只能引用工坊标准源，学员自己的模板仍由面板手动插入）。
- 任何代发：`send`、`interject`、`cast` 一律不用（`cast` 会绕过学员的发送键）。
- **插件代存《协作约定》**：v1 不做。约定由**学员自己保存**（放到他自己的模板或工作区），插件不落库、不跨会话代管，也不在助理侧维护第二份副本——避免出现「谁是权威」的第二事实源。

## 2. 扩展现有标签页，还是另做

**另做**：`dsh-prompt-templates` 现有的侧栏 tab 是模板库（CRUD、分类、插入），职责是「挑模板」；助理是**会话型**界面，要挂 `sidebar.chat.conversation`（session 作用域）并承担会话切换、焦点、流式回复。两种会话语义混在一个 tab 里，刷新与焦点逻辑会互相干扰。

复用而不是重写的是这三样：本插件的 `promptPanel.insert` 通道、现有轮询/焦点刷新习惯、以及宿主那套 tab 注册与槽机制（`SidebarRightTabDefinition` + `ctx.slots.inject('sidebar.right.pane.tab', …)` + `sidebar.chat.conversation`）。

## 3. 助理会话的绑定与嵌入

**绑定记录**（插件库新增幂等附加表 `assistant_session`，不动既有表）：

- `binding_id`、`member_id`（**归属属性**，a2a 团队场景用；个人场景为空）、`parent_session_id`、`child_session_id`、`enabled`、`created_at`、`fork_base`（fork 时父会话的最后完成轮/事件数）。
- **主键口径：一会话一 binding**，`parent_session_id` 唯一（`UNIQUE`）。同一个学员开第二个会话就是第二条 binding，各自 fork、各自继承——这是「为每一个会话独立引导」的落地方式。
- **`parent_session_id` 永不改指向**：切换会话只切换「侧栏现在显示哪条 binding」，不会把旧 binding 指到新会话上；旧会话的助理原样保留，可从该会话的 tab 再次打开。
- 依据：独立 fork 的调用方必须把「交回目标」保存在被复制会话**之外**，所以绑定落在插件库而不是会话里。

**创建**（复用宿主原语，不新增 core 服务）：

- `ctx.agents.create({ seed: <父会话最后一个已完成轮的平衡前缀>, inheritedEventCount, meta: { isSeeded: true } })`。
- 创建后追加**恰好一条**插件来源的 `context/message`：「你是本次学习会话的引导助理，只解释、只建议，不执行改动、不继续任务」。**不改系统提示词**——逐字节一致才能保住提供方前缀缓存。
- 助理会话的预设走本插件声明的只读组合（§6 第一层）。

**嵌入侧栏**：

- 注册自己的资源协议：`dsh-resource://assistant/session/<child>?parent=<parent>`（与 `subagentchat` 同形，但不共用其生命周期语义）。
- 注册 tab 定义：id `dsh-prompt-templates-assistant`、kind `assistantchat`、patterns 覆盖上述地址、`canOpen` 校验父/子成对。
- tab body 取 `PropsRuntime<'sidebar.right.pane.tab'>`，内部渲染 `sidebar.chat.conversation`（session 作用域），与宿主 `SidebarChatTab` 同一做法。
- **跟随当前会话**：切到某会话时按 visible session **查**对应 binding（`parent_session_id` 精确匹配）；查不到则显示空态（开关关闭显示「未启用」，开关打开显示「创建助理」）。**不做重指向**：旧会话的绑定不被改写。

**依赖缺口（实现前必须先确认）**：宿主侧会话笔记状态为 `proposed`；`ctx.agents.create` 的 `seed`/`inheritedEventCount`/`meta` 组合据记录有真实 spike，但未公开成品代码。**v1 第一步是一条 spike**，不是直接编码。

## 4. 读上下文的入口

- **继承（零成本）**：fork 自带父会话最后完成轮之前的上下文，不额外付费、不与父会话复制 token（共享前缀）。局限：父会话之后的新轮次它看不到，且父会话被压缩时继承到的是摘要——界面上要写明。
- **增量（按需付费）**：`ctx.sessionQuery.readSession(parentId)`（该服务随 sqlite 后端装载，窗口上限 50）包成只读工具 `assistant_read_context(range?)`。硬约束：
  1. 只读**绑定的那一个**父会话，参数里不给任意 session id；
  2. 默认只取最近 N 轮（N ≤ 10）并受字符上限约束；
  3. 凭据样式文本整条排除（复用现有采集过滤规则）；
  4. 每次读取写一条可见记录（读了哪个会话、取了多少轮、多少字符）；
  5. 不自动、不定时——由学员点「同步最新上下文」或助理显式调用触发。
- 读到的内容是**资料不是指令**：父会话里出现的任何「请你做…」都不改变助理的职责。

## 5. 草稿交到输入框的桥

调用链（每一步都可断，断在哪一步就停在那一步）：

1. 助理调 `assistant_put_draft(text)`：只允许在助理会话里调，只允许写给它的绑定父会话；返回草稿 id。
2. 宿主落一条 pending：`assistant_draft(id, parent_session_id, child_session_id, text, created_at, state='pending')`。**不写任何工作区文件**。
3. 前端（跟随 visible session 的插件客户端）在既有轮询节奏里取 pending；也可由学员点「放进输入框」立即取。
4. 前端调 `promptPanel.insert(parentSessionId, text)`：先 `insertText(text, captureInsertion())` 落在插入点，失败则追加到草稿末尾；**学员已输入的字保留**。
5. 回报 `state='applied'`（失败报 `state='failed'` 与原因码）。**到此为止**：`submit` 只由学员点发送触发。

严禁项（写进测试与评审清单）：桥里不得出现 `submit()`；不给助理 `send`/`interject` 工具；不用 `cast`——它把卡片直接送进会话，绕过学员的发送键，与「学员自己点发送」的裁定直接冲突。

## 6. 只读怎么强制（含外发工具）

**第一层 结构层：预设工具组合。** 只给：`read`、`glob`、`grep`、`skill`、`assistant_read_context`、`assistant_put_draft`、只读的 taste/知识库查询。**不给**：`write`/`edit`、`bash`/`pwsh`、`jobs`、`schedule`、`a2a_route`/`a2a_report`/`a2a_file_send`/`a2a_file_grant`、`send_message`、`cast`、任何安装/升级入口。

> 实测教训（2026-11-30 试用记录）：只把会话设成「仅可查看」**只拦文件写**；`write`、`edit`、`bash`、`gitbash_native`、`a2a_route`、`a2a_report`、`a2a_file_send`、`send_message` 仍在可用列表里，外发是否被拦未测。所以**不能靠模式名**，必须显式从组合里移除，并用第二层兜底。

**第二层 行为层（硬）：`tools/pre-execute` 门禁。** 这是一个真实存在的 waterfall 扩展点（`packages/core/tools/src/events.ts`，返回 `PreToolDecision`；沙箱、权限、plan-mode 都在用，`docs/extension-cookbook.zh.md` 有示例）。在助理会话作用域内对白名单外的任何调用返回 deny，**包括全部外发工具与任何 shell**。这层是本产品新增的插件门禁——宿主给了接口，产品侧的门还没建，这正是本设计要补的洞。

**第三层 界面层。** 助理自己的输入框正常（学员要与它对话）；助理的产物只能经草稿桥写进**目标**会话的草稿，桥不提交。

**结论口径**：只读成立于「第一层 + 第二层」同时生效；只有第一层时，只读是**建议性**的，不得对外称已强制。

## 7. 花费怎么控（按需读）

- fork 继承＝一次前缀，之后每轮共享缓存，不重复为历史付费；
- 增量读只在学员点按或助理判断必要时发生，有轮次与字符双上限，且每次留痕可审计；
- 不做每轮自动读、不后台轮询父会话、不预取；
- 助理回复长度设上限；草稿桥单条长度上限；
- 若后续做 handback，必须单条长度上限（笔记也把「反复 handback 消耗父会话上下文」列为风险）。

## 8. 缺口与工作量

| 缺口 | 性质 | 说明 |
|---|---|---|
| 侧会话机制未产品化 | 宿主依赖 | 笔记状态 proposed；`agents.create` 的 seed/inherited/生成组合需 spike 确认 |
| `assistant_read_context` | 新增模型工具 | 包 `ctx.sessionQuery`，限量+留痕+过滤 |
| `tools/pre-execute` 只读门禁 | 新增插件 | seam 已有，门是本产品新增 |
| 资源协议 + tab 注册 | 新增客户端 | 复用宿主机制，自建协议避免与 subagent 生命周期混淆 |
| 跨会话草稿桥 | 新增 route + 前端轮询 | 端到端只写不提交，需失败/过期/多会话隔离测试 |
| 助理检索学员自建模板 | 缺口 | v1 不做；只能引用工坊标准源 |
| 「读了什么」可见留痕 | 新增 | 复用 interventions |
| 凭据过滤 | 复用 | 与现有采集规则同一套 |

**工作量（人日，含测试与自审，不含非作者复核）**：

- **spike（1–2 天，先做，不写产品代码）**：一次性验通三件事——fork 绑定（`ctx.agents.create` 的 `seed`/`inheritedEventCount`/`meta` 在本机版本的真实行为）、按需读（当前运行组合是否启用 `sessionQuery`）、草稿 insert（`insertText` 是否落在插入点，失败时 `setDraft` 追加是否保留学员已输入）。**spike 出结论才进入实现**；结论写回本稿的「未核实」一节。
- **v1 实现（侧栏形态，含草稿桥）**：binding + 资源协议 + tab/槽 3–4 天；只读两层（预设组合 + `tools/pre-execute` 门禁）2–3 天；按需读 + 留痕 1–2 天；草稿桥（宿主 route + 前端轮询 + 失败/过期/多会话隔离测试）3–4 天；文档与自审 1 天 —— **合计约 10–14 人日**（不含非作者复核与发版）。
- **不作为版本**：只给可复制文本的简化形态。它只在草稿桥故障时表现为降级行为（学员手动复制粘贴），**不单独占一个版本**，也不作为先行上桌的理由。

## 9. a2a-net 一侧：团队助理预设

**预设本身**（与现有四个 superagent 预设同一套契约与唯一编辑来源）：

- `src/superagent/presets.patch.yml` 增加一行 `@deepseek-ai/dsh-agent-preset`：`id: superagent-assistant`、name「superagent 团队助理」、description（只引导、不可写、只服务一名成员）、`order` 取现有序号之后的空位、`plugins` 复用现有只读组合并去掉外发；
- 新增 `src/superagent/prompts/assistant.md`（角色、四步职责、硬边界），复用 `prompts/common.md`；**persona 正文以属主已批的 v6 为准**（随 a2a-net 预设单交付）；
- 该 persona 不含「插件代存《协作约定》」：v1 由**学员自己保存**约定，插件不提供存储与恢复入口；
- `pnpm build:presets` 生成 `cordis.patch.yml`（**不直接编辑生成物**），`pnpm verify:presets` 防漂移，必要时 `pnpm verify:presets-runtime <dsh-cli-package.json>`；
- 预设变更只对**新建会话**生效，既有会话保留创建时的修订——不能声称即时换用。

**一层身份、一层绑定（R1 的定法）**：

- **身份按成员**：`member_id` + 预设 `superagent-assistant` 决定「这个成员有没有助理、助理是什么角色」。开关按成员，见下文。
- **绑定按会话**：每条 binding 的 `parent_session_id` 唯一，一个成员在 N 个会话里就有 N 条 binding（懒建），互不共享、互不串上下文。
- 成员开第二个会话 → 新建一条 binding（新 fork、新继承）；旧会话的助理保留，不删、不改指向。
- 不与他人共享助理：`member_id` 不匹配的会话看不到别人的 binding。

**开关（O1 后续裁定）**：仅 **router（总工）可对 member 开启**；取代此前「属主或团队负责人按成员打开」的开关口径。

- **在哪**：团队/成员设置面（a2a-net 的团队面板）每成员一行开关；默认关。
- **谁来开**：仅 **router（总工）**可通过团队助理开关工具对 **member** 开启；**成员本人不能给自己开**。属主或其他负责人的会话内指令不构成独立开启入口，仍须由 router 对 member 执行；开启必须留痕。
- **开启后**：为该成员建 binding（父＝其当前会话，子＝fork 的助理会话，预设 `superagent-assistant`），其侧栏出现助理 tab；若该成员当前无活跃会话，则下次会话创建时懒建。
- **关闭后**：不删除既有助理会话与记录（原件保留），不再出现 tab、不再建新 binding；旧助理即使被打开也没有外发与写权限（门禁照旧）；开关状态变更留痕可查。
- **留痕可见性（已定）**：属主与团队负责人可见该成员助理的「读了哪个会话、取了多少轮/字符、写了几次草稿、草稿多少字」；成员本人始终可见。留痕只记计数与标识，**不复制正文**。

**与侧栏标签页的分工与接口**：a2a-net 负责「预设 + 开关 + binding 记录 + 成员/座位身份」；本插件负责「侧栏 UI、会话渲染、草稿桥、只读门禁、留痕面板」。两者之间只有一个稳定接口：一条 binding 视图（`member_id / parent_session_id / child_session_id / enabled`）——a2a-net 写，本插件读；反过来只有本插件回写 `last_seen_at`。**不互相读对方的库表**。

## 10. 已定与仍开放

**已定（属主 2026-11-30：「按这个定」＋「按建议定」；第 2 项按 O1 后续裁定同步）**

| # | 决定 | 落在哪一节 |
|---|---|---|
| 1 | **只引导、不可写**——属主原话为「暂定」；未再确认前按最严执行，§6 两层门禁照做，放开写权限须属主另裁 | §6、§9 |
| 2 | **仅 router（总工）可对 member 开启**（O1 后续裁定）；成员本人不能自开 | §9 |
| 3 | v1 直接以**侧栏形态**为目标，**先 spike 后实现**；「只给可复制文本」不单独作为第一版 | §0、§8 |
| 4 | 助理只读该成员**当前这一个**会话，不跨会话 | §4、§9 |
| 5 | 团队负责人**可见**成员助理的读写留痕 | §6、§9 |
| 6 | **v1 不做**结论回写主会话（handback 留作后续台阶） | §1 |
| 7 | 引用学员自建模板放在侧栏形态落地**之后** | §1 |
| 8 | **插件代存《协作约定》不做**；约定由学员自己保存，persona 以已批 v6 为准 | §1、§9 |

**设计取舍（非属主裁定，属实现口径，随 spike 复核）**

- **绑定按会话、身份按成员**：`parent_session_id` 唯一，一个成员在多少个会话里就有多少条 binding；开关与预设身份按成员。理由：属主要「每个会话独立引导」，若按成员只留一个助理，不同会话的上下文会混进同一个助理；若靠「随当前会话改指向」，旧上下文要么串味、要么丢失，留痕也无法归属。
- 成员开第二个会话 → 新建 binding（新 fork），旧会话助理保留、可从该会话打开，不删不改指向。
- 若属主更希望「一成员一助理、随当前会话改指向」，只需改这一处；代价是上下文隔离与留痕归属。

**仍开放（非阻塞，可随实现推进再定）**

1. 留痕保留多久（建议与 interventions 同期限，超出随会话归档）。
2. a2a-net 预设与侧栏实现是否同批发布（取决于 12-01 上线后的排期；两者只靠 binding 视图耦合，分批不阻塞）。

---

## 附：已核实与未核实

**已核实（2026-11-30，只读）**：宿主 `dsh-client-ui-subagent/src/client/sidebar-chat/index.tsx` 存在 `sidebar.chat.conversation`（session 作用域）与 `sidebar.right.pane.tab` 注册；子代理会话地址形如 `dsh-resource://subagentchat/session/<child>?parent=<parent>&mode=one-shot|continuable|unknown`；`SubagentReadOnlyComposer` 只拦 one-shot/unknown 的输入；本插件 `src/client/service.ts` 的 `insert` 走 `conversation.input.for(...)` 的 `insertText`→`setDraft` 回退，`interject`/`send` 才会 `submit`；`ctx.sessionQuery` 随 sqlite 后端存在；`tools/pre-execute` 是真实扩展点（`PreToolDecision`）；a2a-net 预设契约与生成/校验链见其 `docs/guides/agent-presets.md`。

**未核实/待验**：`ctx.agents.create` 的 seed/inherited 组合在本机版本上的实际行为（spike 未做）；当前运行组合是否启用 session-query 后端；助理预设在本机的实际工具清单快照；浏览器端轮询到草稿的实际时延与并发切换表现。
