# AnZhi 游戏发布

正式地址为 `https://cloud.f-li.cn:6400/game/wx/`。GitHub Actions 从 `main` 打包原版 `game/` 的公开构建和 `server/` 的账号存档服务，经 `f-li.cn:5913` 上传到 AnZhi。公开构建带全部三套声音，默认朗读声音是 `maisie`（微软女童声）。

## 日常发布

每次推送到 `main` 都会自动运行 [Deploy game to AnZhi](https://github.com/RockyLOMO/xiaowang/actions/workflows/deploy-anzhi.yml)，不需要手动触发；只改文档的推送同样会部署。工作流依次运行单测、构建、校验并上传产物、启动任务，然后通过公网核对接口、版本、首页和 Service Worker。单测或构建失败时不上传，线上保持上一版。

连续推送时，正在进行的部署不会被中断，排队中的旧部署会被最新的一次取代。需要不换代码重新部署（例如 AnZhi 离线导致上传失败）时，在 GitHub Actions 打开这个工作流，选择 `main` 和 **Run workflow**。

`release.json` 同时记录发布提交、网页版本和音频版本。网页版本按 HTML、JS、CSS 和游戏内容计算，音频版本按实际音频文件计算。前台页面每分钟检查更新，后台准备完成后提示刷新。刷新后按单个音频的内容版本复用缓存。

仓库只需一个 Actions Secret `ANZHI_DEPLOY`。JSON 字段如下。

| 字段 | 用途 |
| --- | --- |
| `endpoint` | `ssh://AnZhi@f-li.cn:5913` |
| `hostKey` | 固定的 AnZhi SSH 主机公钥，格式为算法加 Base64 公钥 |
| `privateKey` | xiaowang 专用 Ed25519 部署私钥 |
| `inviteCode` | 首次部署生成服务端配置所用的注册邀请码 |

首次部署后，当前邀请码以 AnZhi 上的 `D:\xiaowang\production.env` 为准。修改 GitHub Secret 中的邀请码字段只影响从空目录重建；已有实例换邀请码时需同时更新服务端配置并重启游戏任务。

## AnZhi 运行目录

| 位置 | 用途 |
| --- | --- |
| `D:\xiaowang\incoming` | SSH 上传中转目录 |
| `D:\xiaowang\releases` | 按提交及上传批次保留的发布版本 |
| `D:\xiaowang\runtime` | 按 SHA-256 缓存的便携 Windows Node.js |
| `D:\xiaowang\data` | 独立的 SQLite 数据与备份目录 |
| `xiaowang-game` | Windows 计划任务，运行账号 API 与静态页面，只监听 `127.0.0.1:4180` |
| `xiaowang-frp-web` | 独立 Windows 计划任务，提供游戏的 STCP 通道 |

切换失败时，部署脚本恢复上一个计划任务入口并检查其版本。数据库由各版共用。服务端将来加入数据库 schema 变更时，发布前要核对旧版本对新数据库的兼容性并做在线备份。

发布端配置在 AnZhi 的 `D:\xiaowang\frpc-web.toml`，参见 [FRP 示例](../../deploy/anzhi/frpc.example.toml)。rssClient 上的 STCP visitor 监听 `127.0.0.1:6021`。Nginx 在现有 HTTPS 6400 入口将 `/game/wx/` 转到 visitor，并将路径改写为游戏内部的 `/xiaowang/`。
