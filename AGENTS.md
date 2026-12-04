# AGENTS.md

池州麻将（枞阳有钻麻将）：可在浏览器游玩的 3D 四人池州麻将（Vue 3 + Three.js 前端）。支持四局场 / 半庄场、翻钻癞子、红中替代、发财摸尾、跑风、跟庄，提供单机对战（本地 AI / 自定义 LLM AI）与多人联机（Cloudflare Workers 公网中继 / 局域网一体服 / 自托管信令）。

## 视觉与命名边界

源码内部仍保留部分历史目录与兼容标识（如 `src/game/variants/lotus/`、本地存储与 IndexedDB 键名 `lianhua-guangma-*`），修改时需遵守：

- 不擅自改动既有 `localStorage` / `IndexedDB` 键名，避免已游玩用户的本地配置与回放丢失。
- 面向用户的文案、标题、规则说明统一使用「池州麻将」「翻钻」「钻牌」「四局场 / 半庄场」，不再引入「莲花广麻」「莲花麻将」「翻精」等旧玩法文案。
- 不从历史内部命名（`lotus` / 莲花）或地名推导花卉符号（莲花、荷花、荷叶、花瓣等）或未经产品决策确认的地域视觉。
- 五套牌桌主题的视觉来源必须来自各自的主题概念。

## 单主分支开发与包管理

`master` 是唯一主开发分支；仓库统一使用 **`pnpm`**（`pnpm-lock.yaml` 为唯一锁文件，CI 与 GitHub Pages 部署工作流均使用 pnpm）。

- UI、规则、牌桌、AI、素材、房间、传输与重连均直接在 `master` 修改、验证和提交。
- 主联机链路采用自托管中继 / 局域网信令（`selfHost`，如 Cloudflare Workers 中继 `relay.liangye.asia` 或本地 `scripts/lan-server.mjs`）；外部 VibeHub 平台 SDK 与部署链路已移除。
- 联机房主权威由 `src/game/online/useVibeRemoteGame.ts` + `src/game/online/host/` + `src/game/online/transport/selfHost/` 驱动；本地 dev 默认使用 `mockVibeHub`（BroadcastChannel）方便双窗口联调与单测。

## 历史兼容模块（`ws/` 与 `wakudemo/`）

- `src/game/online/ws/`（REST/WebSocket 房间服务）与 `src/account/wakudemo/`（独立站 `guoguo-labs.online` 及其子域名的 WakuDemo 账号登录）目前作为独立站兼容模块**保留**，并受单元/E2E 测试覆盖；除非明确决定彻底退役独立站接入，否则不得擅自删除。
- 本仓库为纯前端及信令仓库，不包含 `backend/` 后端源码目录（仅在本地显式挂载独立后端仓库运行 `E2E_WS=1` 时使用）。

## 测试与验证

- 类型检查：`pnpm typecheck`
- 前端单测：`pnpm test`（Vitest，`src/` 下）
- 生产构建：`pnpm build`
- 端到端测试：`pnpm test:e2e`（Playwright，`tests/e2e/`）
- 自托管中继联机：`E2E_SELFHOST=1` 下运行 `tests/e2e/selfhost-*.spec.ts`
- 原后端联机（可选，需独立后端）：`E2E_WS=1` 下运行 `tests/e2e/ws-online.spec.ts`

## 长任务轮询（避免触发上游循环拦截）

dsh 通过阿里云百炼 Qwen Token Plan 网关（`qwen-token-plan-cn`）访问模型，该网关**在服务端**检测「同一 tool call（同名 + 同参数）在多轮里重复」，命中即整轮拒绝：`Repetitive tool calls detected in the conversation history...`（dsh 只把它透传为 `PI_AI_ERROR`）。由于重复调用已经留在会话历史里，**之后每个请求都会被拒**——补发新消息、让模型换参数、压缩历史都救不回来，会话说死。

**必须遵守（长时间训练/评测监控时尤其重要）：**

1. 任何等待/轮询类命令（sleep + 查状态）**每次都必须唯一**：命令里带一行注释 `# poll <序号/总数> <时间戳>`，并让 description 也带序号；**禁止发出与历史逐字相同的命令**（command、description、timeoutMs 全都一致才算重复）。
2. 同一模式的轮询在**一个会话里最多出现 2 次**；第 3 次必须换策略：换命令形态、换检查内容，或改用 job 通知机制。
3. 等长任务结束优先用 dsh 的 job/通知机制（job 完成会主动通知），不要用 sleep 轮询空等；必须 sleep 时单轮 ≤10 分钟，且第 1 条仍然适用。
4. 一旦看到 `Repetitive tool calls detected`：**不要在该会话里重试**（重试必然同样失败）。停下该会话，改开新会话接手，或先修复会话日志再继续（修复脚本与流程见 `~/.dsh/_dedup_loop_calls.mjs`）。
