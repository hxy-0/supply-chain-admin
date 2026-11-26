# 管理端生产部署

公开仓库 `hxy-0/supply-chain-admin` 的 `main` 推送或手动触发 Production deployment 工作流。
GitHub 托管 runner 使用 Node 24 和 pnpm 12.9.1 构建，镜像推送至 GHCR。
Nginx 提供静态文件和 API 代理。
前端构建只包含浏览器资源，禁止在 VITE_* 变量、源代码或镜像中存放公众号/小程序 AppSecret。

宿主机应用目录：`/opt/1panel/apps/supply-chain-admin/supply-chain-admin/`。
目录中的 docker-compose.yml 和 .env 由 GitHub Actions 通过 SSH 发布，.env 记录已部署的镜像 digest。
内网监听 `192.168.9.102:18082`，OpenResty 的 scm.hanxuyang.top 站点转发到此地址。
API 代理匹配 vite.config.ts：产品、微信、小程序等模块保留 /api 前缀，其余业务接口去掉 /api。

公开入口：https://scm.hanxuyang.top:8443/ 。
GitHub/飞书后台需登记 `/oauth/github/callback`、`/oauth/feishu/callback` 的完整 HTTPS 地址。
高德地图如需上线，使用生产 Web JS API 凭据配置构建环境的 VITE_AMAP_WEB_KEY、VITE_AMAP_SECURITY_JS_CODE；本地 .env.local 不会进入 Docker 构建。
部署账号须可写应用目录并可运行 Docker Compose。仓库 Actions 变量、SSH 凭据和 GHCR 配置见后端仓库 deploy/README.md。

验收：GitHub Actions 成功、容器 healthy、主页返回 HTML、JS/CSS 200、API 返回后端 JSON、OAuth 回调路径返回前端页面。
单实例替换会短暂中断请求；完整业务登录和地图权限需要相应生产账号配置后验证。
