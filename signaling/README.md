# 池州麻将 · 联机中继说明

本目录仅维护 **Cloudflare Workers 公网中继**（`signaling/cloudflare-worker/`）。局域网联机请直接使用仓库根目录下的零依赖一体服 `scripts/lan-server.mjs`。

## Cloudflare Workers 公网中继

详见 [cloudflare-worker/README.md](./cloudflare-worker/README.md)：

```bash
cd signaling/cloudflare-worker
npx wrangler deploy
```

- 端点：`/signal`（WebSocket 升级，自动携带 `?room=<4位数字房号>`），`/health`（健康检查）。
- 防护：支持 `ALLOWED_ORIGINS` 来源白名单、房间人数上限（`MAX_PEERS_PER_ROOM`）、单帧字节上限（`MAX_MESSAGE_BYTES`）以及 Durable Object Storage 持久化房间元数据。
- 业务协议与心跳：前端维持 15s 应用层 `ping`/`pong` 保活与静默重连，对局引擎运行在房主浏览器内（房主权威架构）。
