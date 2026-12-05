# 梦幻小镇服务端：账号、会话、权威存档（Fastify + node:sqlite）。
# 构建阶段把服务端编译成 JS，并把 game/ 的静态产物一起做好；运行阶段只装运行时依赖。
FROM node:24.22-bookworm-slim AS build
WORKDIR /app

# 服务端
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci
COPY shared ./shared
COPY server/tsconfig.json server/tsconfig.build.json ./server/
COPY server/src ./server/src
RUN cd server && npm run build

# 游戏静态文件（类型检查 + vite build + 生成 sw.js）
COPY game/package.json game/package-lock.json ./game/
RUN cd game && npm ci
COPY game ./game
RUN cd game && npm run build

FROM node:24.22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/server/dist /app/server/dist
COPY --from=build /app/game/dist /app/game/dist

# 容器里监听所有网卡才能被端口映射到；宿主机只映射到 127.0.0.1（见 compose.yaml），对外由反向代理终止 HTTPS
ENV HOST=0.0.0.0 \
    PORT=4180 \
    DATA_DIR=/data \
    STATIC_DIR=/app/game/dist \
    BASE_PATH=/xiaowang \
    COOKIE_SECURE=auto \
    TRUST_PROXY=loopback
VOLUME ["/data"]
EXPOSE 4180
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4180) + '/healthz').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "dist/server/src/main.js"]
