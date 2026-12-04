# 池州麻将

[![GitHub Stars](https://img.shields.io/github/stars/liangye37/chizhoumajiang?style=flat&logo=github)](https://github.com/liangye37/chizhoumajiang/stargazers)
[![License](https://img.shields.io/github/license/liangye37/chizhoumajiang)](./LICENSE)
![Node.js](https://img.shields.io/badge/Node.js-%5E20.19.0%20%7C%7C%20%3E%3D22.12.0-339933?logo=nodedotjs&logoColor=white)
![Vue](https://img.shields.io/badge/Vue-3.5-42b883?logo=vuedotjs&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-0.185-000000?logo=threedotjs&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646cff?logo=vite&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white)

一款使用 Vue 3 和 Three.js 实现的 3D 四人**池州麻将（枞阳有钻麻将）**网页游戏，支持在电脑与手机浏览器中直接游玩。提供**单机对战**（与本地 AI 或自定义大模型 AI 同桌）以及**联机对战**（公网中继 / 局域网热点 / 自托管信令，创建房间或输入 6 位房间码加入）。

> 玩法按池州/枞阳有钻麻将规则实现，部分计分细节可能与其他地区或牌馆习惯存在差异，实际行为以本项目代码和游戏内「玩法」面板为准。

## 声明

本游戏为纯娱乐棋牌游戏，游戏内所有积分、道具仅为本游戏内部虚拟娱乐数值，不具备任何现金价值，不可兑换人民币、实物、有价资产，不支持任何形式回购、变现、折现、线下结算。用户确认知晓：本游戏不提供赌博相关任何功能。

用户承诺，不得利用本游戏平台、游戏房间、对局功能、聊天功能实施赌博、变相赌博行为，包括但不限于：

1. 以本游戏对局结果为依据，在线下通过微信、支付宝或其他任何渠道进行现金、财物赌注、结算输赢；
2. 在游戏聊天、房间名称、昵称、签名中发布赌博邀约、赌资结算联系方式、赌博黑话等信息；
3. 组织、招揽他人利用本游戏开展线下赌局；
4. 协助他人进行赌博、传递赌博联络信息。

平台严禁一切赌博及变相赌博行为。一经平台通过系统风控、用户举报、人工核查发现用户存在上述违规行为，平台有权视情节采取警告、禁言、限制创建房间、冻结账号、永久封禁账号等处置措施，并留存相关记录。

用户如实施赌博违法行为，一切法律责任由该用户本人自行承担。如有关国家机关依法调查，平台将依法向司法、公安部门提交用户登录日志、房间记录、聊天记录等留存数据，配合调查取证。

用户如发现其他用户存在赌博、违规邀约行为，请使用游戏内举报功能提交线索，平台将对举报信息进行核查处理。

### 免责提示

平台仅提供游戏娱乐技术服务，无法监控用户游戏之外的线下私下转账、私下财物交易行为。若用户之间私下在游戏外进行赌博财物往来，该行为与本平台无关，由此产生的全部纠纷、法律后果均由参与该行为的用户自行承担。

### 部署与运营免责声明

本项目为开源娱乐软件，作者仅提供源代码与必要的技术支持，不参与、不组织、不授权任何个人或机构的部署与运营行为。部署者（含服务器所有者、运维人员、房间运营者）使用本项目时，应自行确保：

1. 部署与运营行为符合部署所在地的法律法规，仅在合法合规的场景下运行本软件；
2. 不得利用本项目从事赌博、变相赌博或任何其它违法违规活动；
3. 若本软件被用于任何违法违规用途，由此产生的全部法律责任由实际部署者、运营者自行承担，与作者无关。

作者无法监控任何第三方部署实例的实际用途，亦不对任何未经作者控制的部署实例及其产生的行为负责。

## 游戏截图

![池州麻将对局界面](./docs/QQ20260801-222700.png)

## 功能特性

- **单机对战**：本家与三名本地 AI 四人对局，支持四局场 / 半庄场；可按座位接入自定义大模型（LLM）AI 对手与吐槽语音（TTS）。
- **多方式联机**（房主权威架构，创建 4 人房间或输入 6 位房间码加入，空位与掉线由 AI 代打，支持 15 秒心跳保活与断网静默重连）：
  - **公网中继联机**：基于 Cloudflare Workers 的免费 WebSocket 中继，GitHub Pages 部署后电脑、Android、iOS 跨设备直接输入房间码即可联机，也可在大厅直接填写自定义中继地址。
  - **局域网 / 热点联机**：内置零依赖 Node 一体服（`scripts/lan-server.mjs`），同端口同时托管页面与 `/signal` 信令，同一 Wi-Fi 或手机热点下即开即玩。
  - **自托管信令 + TURN**：`signaling/` 提供 Python 信令服务与 coturn 配置，支持私有部署。
- **3D 牌桌与多套主题**：Three.js 实时渲染牌墙、手牌、副露、弃牌、掷骰与胡牌演出；内置 **默认墨玉、欢乐麻将、红木金丝、大模型专属、大模型二次元** 五套主题。
- **实用辅助**：右上角常驻听牌提示开关（显示听口与剩余可见张数）、回合倒计时、积分变动与局末结算面板。
- **本地对局回放**：使用浏览器 IndexedDB 自动记录对局，支持回放列表查看、时间轴回看以及导出/导入。
- **移动端适配**：竖屏自动提示切换横屏并尝试进入横屏全屏；电脑端单击出牌，移动端双击或上滑出牌。

## 池州麻将规则概览

- **牌具与场制**：四人使用 136 张牌（万、筒、索 1–9，东、南、西、北、中、发、白各 4 张）。庄家起手 14 张先打，闲家各 13 张；每位玩家起始 2000 分，基础结算单位 100 分。庄家胡牌或流局时庄家听牌则连庄，否则下家坐庄。
- **翻钻癞子**：开局掷骰翻出指示牌，其同序下一张为**钻牌**（万能牌），可代替任意牌完成对子、刻子或顺子。
- **红中替代**：红中作为本局替代牌（非真钻时），可当作本局钻牌面参与成牌。
- **发财摸尾**：发财（非钻牌时）摸到或打出后直接放置在手牌旁，并从牌墙另一端补摸一张。
- **碰杠与响应**：仅可碰牌、明杠、暗杠与补杠，**不能吃牌**；东南西北风不可成顺，也不可风杠放倒。操作优先级：`胡 > 杠 > 碰 > 过`。
- **杠牌加倍**：杠牌成立时不即时收取积分，仅记录并在本人胡牌时叠加最终得分倍数（明杠/补杠每次 `+1` 倍，暗杠每次 `+2` 倍；未胡牌不计分），并从牌尾补摸。补杠可被抢杠胡，被抢时保留原碰且不计入杠牌加倍。
- **胡牌限制与牌型**：仅支持**自摸胡**与**抢杠胡**，不支持普通弃牌点炮；听任意（单吊钻牌）时只能自摸，不可抢杠胡。支持平胡、七对子、十三烂、七星十三烂、十三幺等牌型。
- **跑风**：完成 `3+3+3+3+2` 标准牌型且将牌对子中至少含有一张真钻牌（红中非钻时不计）时，可选择发动「跑风」：将对子亮出摆在手牌前方（不进牌河），轮到下家摸打并轮转一圈。轮转期间他家可正常碰、杠，跑风者本人不可碰、杠。顺利轮回跑风者则跑风成功（双倍结算）；期间他家自摸或抢杠胡称为「捉」，由跑风者一人包赔三倍积分给捉胡者；摸空流局按正常流局处理。
- **跟庄**：第一圈三位闲家的首张弃牌均与庄家首弃相同时，庄家向三家各付 100 分；第一圈被碰、杠或胡打断则跟庄窗口结束。

## 技术栈

| 分类 | 技术 |
| --- | --- |
| 前端框架 | Vue 3（Composition API、单文件组件） |
| 开发语言 | TypeScript 5.9 |
| 3D 渲染 | Three.js |
| 构建工具 | Vite 8 |
| 类型检查 | vue-tsc |
| 测试 | Vitest（单元/契约测试）、Playwright（端到端测试） |
| 联机中继 | Cloudflare Workers（公网中继）、Node.js 内置模块（局域网一体服）、Python + coturn（自托管信令） |

## 快速开始

### 前置条件

- Node.js `^20.19.0 || >=22.12.0`
- `pnpm`（推荐，CI 与工作流使用 pnpm）或 `npm >=9.0.0`

### 安装依赖

```bash
pnpm install --frozen-lockfile
# 或使用 npm：
# npm install
```

### 本地开发运行

```bash
pnpm dev
```

默认监听 `0.0.0.0:5173`（Playwright 测试使用 `4173`），在浏览器打开终端输出的地址（通常为 `http://localhost:5173`）即可进入大厅。

### 局域网 / 热点联机（零额外依赖）

先构建生产产物，再启动内置局域网一体服：

```bash
pnpm build
node scripts/lan-server.mjs
```

- 服务默认监听 `0.0.0.0:5173`，同时提供静态页面与 `/signal` WebSocket 信令。
- Windows 用户也可以直接运行 `scripts/start-local-game.ps1`（或双击 `scripts/start-local-game.vbs`）一键拉起服务并打开浏览器。
- 同一 Wi-Fi 或手机热点下的电脑/手机，直接访问终端或大厅中显示的局域网地址（如 `http://192.168.x.x:5173/`）即可建房与加房。

### 公网联机（Cloudflare Workers 中继）

项目已内置 Cloudflare Workers 免费公网中继（位于 `signaling/cloudflare-worker/`），3 步即可完成部署并接入 GitHub Pages：

1. 进入 `signaling/cloudflare-worker/` 执行 `npx wrangler deploy`，获取 `wss://<worker-domain>/signal` 地址。
2. 在 GitHub 仓库的 `Settings -> Secrets and variables -> Actions -> Variables` 中设置 `VITE_SELF_HOST_SIGNALING`。
3. 触发 GitHub Pages 部署后，所有访问该页面的设备即可直接通过 6 位房间码跨网联机（也可在页面大厅的「联机对战」面板直接粘贴中继地址即时生效）。

详细步骤见 [signaling/cloudflare-worker/README.md](./signaling/cloudflare-worker/README.md)；自托管 Python 信令与 TURN 服务器配置见 [signaling/README.md](./signaling/README.md)。

## 操作方式

- **电脑端**：鼠标单击手牌出牌。
- **移动端**：双击手牌或上滑手牌出牌（建议横屏游玩）。

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `pnpm dev` | 启动 Vite 开发服务器（监听 `0.0.0.0:5173`） |
| `pnpm typecheck` | 使用 `vue-tsc` 执行 TypeScript 类型检查 |
| `pnpm test` | 使用 Vitest 运行 `src/` 下的单元、规则与契约测试 |
| `pnpm test:e2e` | 使用 Playwright 运行端到端浏览器测试 |
| `pnpm build` | 先执行类型检查，再构建生产产物到 `dist/` |
| `pnpm preview` | 本地预览 `dist/` 生产构建 |

提交变更前建议至少运行：

```bash
pnpm test
pnpm build
```

## 环境变量

客户端环境变量均以 `VITE_` 前缀声明（URL 查询参数优先级高于环境变量）：

- `VITE_SELF_HOST_SIGNALING`（可选）：公网或自托管 WebSocket 信令地址，例如 `wss://relay.example.com/signal`（也可通过 URL 参数 `?selfHost=...` 或大厅输入框设置）。
- `VITE_TURN_SERVER` / `VITE_STUN_SERVER`（可选）：自定义 TURN / STUN 服务器地址（如 `turn:user:pass@host:3478`），用于 NAT 穿透兜底。
- `VITE_API_BASE`（可选）：独立站账号或共享 TTS / LLM 中转网关的服务基址。
- `VITE_API_TARGET`（可选）：本地 Vite `/api`、`/ws` 代理目标，默认 `http://127.0.0.1:8000`。
- `VITE_LOCAL_TTS_BASE_URL`（可选）：单机大模型吐槽的独立 TTS 网关基址。

> 不要将任何 API Key 或密钥写入前端环境变量或提交到仓库。无浏览器 CORS 的大模型供应商端点可通过后端白名单中转网关访问，详见 [docs/llm-relay-gateway.md](./docs/llm-relay-gateway.md)。

## 前端架构与目录结构

前端以统一的 `GamePort` 作为 UI 与对局实现之间的边界。`App.vue` 负责装配大厅、3D 牌桌、HUD、结算层、回放层与声明弹窗；视图组件只消费 `GamePort`，不直接区分本地与联机分支。

```text
.
├─ public/                     # 静态资源（音频、头像、牌面、主题图片、图标）
├─ scripts/                    # 局域网一体服 (lan-server.mjs)、一键启动脚本与资源清单脚本
├─ signaling/                  # 联机信令与中继
│  ├─ cloudflare-worker/       # Cloudflare Workers 公网联机中继
│  ├─ coturn/                  # TURN/STUN 配置
│  └─ server.py                # Python 自托管信令服务
├─ src/
│  ├─ components/
│  │  ├─ lobby/                # 大厅、房间面板、联机地址配置
│  │  ├─ table/                # 牌桌 HUD、交互控制与 Three.js 渲染子模块 (three/)
│  │  ├─ settlement/           # 局末与比赛结算覆盖层
│  │  ├─ replay/               # 本地对局回放列表与播放器
│  │  ├─ llm/                  # 大模型 AI 设置与二次元角色选择
│  │  ├─ legal/ / shell/       # 纯娱乐声明弹窗、应用外壳与横屏门禁
│  │  └─ RulesPanel.vue        # 池州麻将玩法说明面板
│  ├─ content/                 # 规则文案 (gameRules.ts) 与声明文案 (disclaimer.ts)
│  ├─ game/
│  │  ├─ core/                 # GamePort 契约、基础规则、AI 控制器、本地状态与表现层
│  │  ├─ variants/lotus/       # 池州麻将核心规则、发牌/翻钻、跑风、计分与对局编排
│  │  ├─ shared/               # 共享 AI 辅助、牌桌交互、回合与结算运行时
│  │  ├─ online/               # 房主权威、协议/防作弊校验、WebSocket/P2P 传输与重连
│  │  ├─ llm/                  # 大模型对接、提示词与吐槽语音队列
│  │  └─ replay/               # 回放录制、IndexedDB 存储与导入/导出
│  ├─ theme/                   # 五套牌桌主题定义与演出配置
│  └─ App.vue                  # 应用组合根
├─ tests/e2e/                  # Playwright 端到端测试
├─ .github/workflows/          # CI 与 GitHub Pages 自动部署工作流
└─ docs/                       # 设计文档、规则记录与截图
```

## 构建与部署

执行 `pnpm build` 生成 `dist/` 静态产物。`vite.config.ts` 使用相对路径 `base: './'`，可直接托管在 GitHub Pages、静态文件服务器或任意子目录（子目录访问请保留末尾斜杠 `/`）。

仓库已配置 `.github/workflows/deploy-pages.yml`，推送到 `master` 分支时会自动构建并发布到 GitHub Pages。

## 常见问题

### 页面有画面但没有声音

浏览器要求用户先进行一次页面交互后才允许播放音频。请点击进入对局，并确认游戏内与浏览器标签页均未静音。

### 手机一直提示切换横屏

游戏在触屏小屏竖屏状态下会弹出横屏提示。点击提示可尝试进入横屏全屏；若当前浏览器不支持方向锁定，请手动旋转设备横屏游玩。

### 局域网联机时手机打不开电脑地址

1. 确认手机与电脑连接在**同一个 Wi-Fi 或热点**下。
2. 确认 Windows 防火墙已放行 Node.js 的 `5173` 端口（局域网访问）。
3. 若电脑有多个虚拟网卡（如 WSL、VPN、Clash），在大厅局域网地址栏切换选择真实的 `192.168.x.x` 或热点网段地址。

### HTTPS 页面填写 `ws://` 信令地址失败

浏览器安全策略禁止在 `https://` 页面中建立明文 `ws://` 连接。公网部署请使用 `wss://` 加密中继地址；局域网联机请直接通过 `http://<电脑局域网IP>:5173/` 访问。

## 资源与许可

- 示例头像由 [DiceBear Adventurer](https://www.dicebear.com/styles/adventurer/) 生成，原始设计作者为 Lisa Wischofsky，采用 CC BY 4.0 许可。
- 本项目源代码许可见 [LICENSE](./LICENSE)。
