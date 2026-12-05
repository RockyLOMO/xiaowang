# 梦幻小镇服务端（账号、会话、权威存档）

只负责三件事：账号注册 / 登录 / 单有效会话，角色存档的读写与版本校验，照片图片的按哈希存取。
游戏规则、玩法和素材全部在浏览器本地运行，服务端不运行任何游戏逻辑。

- 运行时：Node.js 24.22.2（内置 `node:sqlite`、内置异步 scrypt）、Fastify 5.12.8、@fastify/cookie 11.1.5、@fastify/static 11.0.0
- 数据：一个 SQLite 文件（WAL），默认在 `server/data/`，这个目录不会进版本库
- 默认只监听 `127.0.0.1:4180`

## 本地一键启动

在仓库根目录：

```powershell
npm run dev:full        # 同时起服务端（4180）和游戏开发服务器（5173，/api 代理到服务端）
```

或者只起服务端（提供接口和 `game/dist` 的静态页面，需要先在 `game/` 里 `npm run build`）：

```powershell
npm run dev:server      # 直接运行 TypeScript 源码
# 或
npm run build:server && npm --prefix server start    # 编译后运行 dist/server/src/main.js
```

双击仓库根目录的 `start-server.bat` 也行：缺依赖就装、缺构建产物就构建，然后启动并打开 `http://127.0.0.1:4180/xiaowang/`。

第一次注册需要邀请码。启动前设置环境变量 `INVITE_CODE`（或在 `server/.env` 里写一行 `INVITE_CODE=你的口令`）；
不设置也不开 `ALLOW_OPEN_REGISTER=1` 时注册是关闭的。

## 环境变量

全部见 [`.env.example`](.env.example)。常用的几个：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `HOST` / `PORT` | `127.0.0.1` / `4180` | 监听地址和端口 |
| `DATA_DIR` | `server/data` | 数据库和备份 |
| `STATIC_DIR` | `../game/dist` | 游戏静态文件；`0` = 不提供页面 |
| `BASE_PATH` | `/xiaowang` | 额外的子路径部署；`/` = 只有根路径 |
| `INVITE_CODE` | 空 | 注册邀请码 |
| `ALLOW_OPEN_REGISTER` | `0` | 没有邀请码也允许注册 |
| `COOKIE_SECURE` | `auto` | `auto` / `true` / `false` |
| `TRUST_PROXY` | 空 | 反代在同机时填 `loopback`，否则不信任任何代理头 |
| `SESSION_TTL_HOURS` / `REMEMBER_TTL_DAYS` | `24` / `30` | 会话有效期 |
| `MAX_CHARACTERS` | `5` | 一个账号最多几个角色 |
| `BACKUP_KEEP` | `5` | 每个角色保留几份历史备份 |

## 管理员命令（只能在本机用）

```powershell
cd server
npm run admin:reset-password -- <用户名> <新密码>    # 重置密码，并吊销这个账号的全部会话
npm run admin:backup                                 # SQLite 在线备份（不停服务），写到 data/backups/
npm run admin:backup -- D:\somewhere\backup.sqlite   # 备份到指定文件
npm run admin:restore -- <备份文件> --overwrite       # 用备份替换数据库：先停掉服务端再执行
```

备份用的是 SQLite 的在线备份接口，得到的是一份一致的快照，不是直接复制正在写入的文件。
恢复会先校验备份（完整性、迁移版本），把现有数据库改名留底（`.replaced`），再放新文件，并删掉旧库留下的 `-wal` / `-shm`。

## 部署（单容器 + HTTPS 反向代理）

```powershell
Copy-Item server\.env.example server\.env     # 填 INVITE_CODE
docker compose -f server/compose.yaml up -d --build
```

- 容器里监听 `0.0.0.0:4180`，但宿主机只映射到 `127.0.0.1:4180`；数据在命名卷 `dreamtown-data`（容器内 `/data`）。
- 对外必须经过 HTTPS 反向代理。Service Worker（离线重开）和 `crypto.subtle`（照片去重）只在 HTTPS 或 localhost 下可用；
  用 HTTP 的局域网地址访问时游戏能玩、能存档，但不能离线重开，照片会内嵌在存档里上传。
- 反代要在同一台机器上（`TRUST_PROXY=loopback`），并透传 `Host`、`X-Forwarded-Proto`。
  这样服务端才知道请求是 HTTPS（Cookie 才会带 `Secure`），CSRF 的 Origin 检查才能对上。

Caddy（自动证书）示例：

```caddyfile
town.example.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:4180
}
```

Nginx 示例（证书路径换成自己的）：

```nginx
server {
    listen 443 ssl http2;
    server_name town.example.com;
    ssl_certificate     /etc/ssl/town/fullchain.pem;
    ssl_certificate_key /etc/ssl/town/privkey.pem;
    client_max_body_size 30m;          # 一个存档包最大 24 MiB
    location / {
        proxy_pass http://127.0.0.1:4180;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

健康检查：`GET /healthz`（以及 `${BASE_PATH}/healthz`、`/api/v1/healthz`）返回 `{"ok":true}`，不暴露任何数据。

## 数据库与存档迁移

- 数据库结构：按 `PRAGMA user_version` 顺序执行迁移（`server/src/db.ts` 里的 `MIGRATIONS`），启动时自动完成；以后只追加，不改旧的。
- 玩家存档：服务端存的是游戏导出的那种存档包（`shared/save-schema.ts` 定义的格式），带 `app.schemaVersion`；
  比服务端支持更新的版本会被拒绝（`SAVE_TOO_NEW`），不会被悄悄截断。
- 还没有账号时的旧存档（浏览器里名为 `dreamtown` 的 IndexedDB 库）：服务端不知道它。
  家长在游戏里登录后，角色选择页会问要不要「认领到当前账号」，认领后作为新角色上传；旧库原样保留在那台设备上。

## 安全边界

- 密码：内置异步 scrypt（随机盐），不存明文；登录失败不区分账号是否存在。
- 会话：随机 token，浏览器拿 HttpOnly + SameSite=Lax 的 Cookie，数据库只存哈希；一个账号同一时刻只有一个有效会话。
- 写请求必须带 `X-Dreamtown-Request: 1`，且 Origin 必须同源；接口响应一律 `Cache-Control: no-store`。
- 日志不记录请求体、Cookie 和密码。`server/data/`、`.env`、数据库和备份都不进版本库。
- 这是家庭自部署的规模：单进程、进程内限流（重启清零）、没有邮箱 / 短信 / 第三方登录。密码忘了由管理员在本机重置。

## 目录

```text
server/
  src/main.ts        入口：配置 → 数据库 → 服务 → 安全关闭
  src/app.ts         Fastify 组装：安全头、统一错误、接口、静态文件、健康检查
  src/auth.ts        账号、会话、接管
  src/saves.ts       存档读写、CAS、幂等、备份、照片
  src/admin.ts       重置密码、备份、恢复（cli.ts 调用）
  src/db.ts          node:sqlite：WAL、外键、迁移、事务
  src/config.ts      环境变量
  src/security.ts    安全头、CSRF、限流
  tests/             Vitest：数据库、接口外壳、账号、存档
shared/              两端共用的线上类型和存档校验（不依赖任何模块）
```
