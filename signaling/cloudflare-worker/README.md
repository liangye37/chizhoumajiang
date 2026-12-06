# 池州麻将 · Cloudflare Workers 免费公网联机中继

部署后，GitHub Pages 上的安卓、iOS 和电脑浏览器无需电脑开服，直接输入 4 位数字房间码即可跨设备联机。

## 3 步部署（免费套餐即可）

1. 在本目录执行部署（首次会自动打开浏览器登录 Cloudflare 账号）：

```powershell
cd signaling/cloudflare-worker
npx wrangler deploy
```

部署成功后终端会输出类似地址：
`https://chizhou-mahjong-relay.<你的子域>.workers.dev`

2. 在 GitHub 仓库里配置构建变量：
   - 打开 `Settings -> Secrets and variables -> Actions -> Variables`
   - 新建 Repository variable：
     - Name: `VITE_SELF_HOST_SIGNALING`
     - Value: `wss://chizhou-mahjong-relay.<你的子域>.workers.dev/signal`

3. 触发一次 GitHub Pages 重新部署（推送任意提交或在 Actions 手动点 `Run workflow`），GitHub Pages 网页即默认启用全端联机。

> 临时测试（不改 GitHub 变量也可以）：直接在池州麻将 GitHub Pages 的「联机对战」面板里粘贴上述 `wss://.../signal` 地址即可生效。

## 安全与限流配置（`wrangler.toml` `[vars]`）

为防止公网免费中继被第三方滥用或刷爆额度，Worker 默认内置了三项防护（可在 `wrangler.toml` 或 Cloudflare 控制台环境变量中按需调整）：

- `ALLOWED_ORIGINS`：允许建立 `/signal` WebSocket 连接的页面来源白名单（逗号分隔，支持 `https://*.example.com` 通配子域与 `http://localhost:*` 通配端口）。如果你 fork 后部署到了自己的 GitHub Pages 或自定义域名，请先将自己的域名加入该白名单再执行 `npx wrangler deploy`。
- `MAX_PEERS_PER_ROOM`：单房间最大同时在线成员数，默认 `8`（同一 `peerId` 静默重连会自动接管旧连接，不受误拦）。
- `MAX_MESSAGE_BYTES`：单条 WebSocket 帧最大字节数，默认 `131072`（128 KiB）；超限将返回错误并主动以状态码 `1009` 断开。
