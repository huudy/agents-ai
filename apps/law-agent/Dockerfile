# Build from the repository root: docker build -f apps/law-agent/Dockerfile -t law-agent .
FROM oven/bun:1.2.6-slim
WORKDIR /app
COPY . .
RUN bun install --frozen-lockfile --ignore-scripts
ENV NODE_ENV=production PORT=8787
EXPOSE 8787
USER bun
CMD ["bun", "run", "apps/law-agent/src/server.ts"]
