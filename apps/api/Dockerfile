# syntax=docker/dockerfile:1
# API (NestJS) + công cụ xử lý video (post_process: Python, ffmpeg, OpenCV) trong một image.
# Build từ thư mục gốc repo:  docker build -f apps/api/Dockerfile -t acme-api .
# (docker compose build api làm việc này)

ARG NODE_VERSION=24
ARG PNPM_VERSION=12.16.1

# ---------- build: packages/shared + apps/api (TypeScript → JavaScript) ----------
FROM node:${NODE_VERSION}-alpine AS build
ARG PNPM_VERSION
RUN npm install -g pnpm@${PNPM_VERSION}
WORKDIR /app

COPY packages/shared/package.json packages/shared/pnpm-lock.yaml packages/shared/pnpm-workspace.yaml packages/shared/tsconfig.json packages/shared/
RUN cd packages/shared && pnpm install --frozen-lockfile
COPY packages/shared/src packages/shared/src
RUN cd packages/shared && pnpm build

COPY apps/api/package.json apps/api/pnpm-lock.yaml apps/api/pnpm-workspace.yaml apps/api/
RUN cd apps/api && pnpm install --frozen-lockfile
COPY apps/api/tsconfig.json apps/api/tsconfig.build.json apps/api/
COPY apps/api/src apps/api/src
RUN cd apps/api && pnpm exec tsc -p tsconfig.build.json \
  && pnpm prune --prod --ignore-scripts

# ---------- runtime ----------
FROM node:${NODE_VERSION}-alpine
# OpenCV và numpy lấy từ Alpine: PyPI không có bản dựng sẵn cho musl, cài bằng pip sẽ phải biên dịch.
RUN apk add --no-cache ffmpeg fontconfig font-noto python3 py3-numpy py3-opencv tini
COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /usr/local/bin/uv

ENV UV_PYTHON_DOWNLOADS=never \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    VIRTUAL_ENV=/opt/venv \
    PATH="/opt/venv/bin:${PATH}"

# Thư viện Python đã khoá trong uv.lock, trừ opencv / numpy (đã có từ apk ở trên)
WORKDIR /opt/deps
COPY pyproject.toml uv.lock ./
RUN uv venv --system-site-packages --python /usr/bin/python3 /opt/venv \
  && uv export --frozen --no-hashes --no-emit-project --no-dev \
       --no-emit-package opencv-python --no-emit-package numpy \
       -o /tmp/requirements.txt \
  && uv pip install --no-cache --no-deps -r /tmp/requirements.txt \
  && rm -rf /tmp/requirements.txt /opt/deps \
  && python -c "import cv2, scenedetect, ffmpeg; print('cv2', cv2.__version__, 'scenedetect', scenedetect.__version__)"

# Cùng bố cục thư mục như repo: config.ts tìm post_process/ và certs/ theo REPO_ROOT
WORKDIR /app
COPY --from=build /app/packages/shared/package.json packages/shared/
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/api/package.json apps/api/
COPY --from=build /app/apps/api/node_modules apps/api/node_modules
COPY --from=build /app/apps/api/dist apps/api/dist
COPY post_process post_process
# chỗ lưu video khi chạy không gắn volume (docker compose gắn ./media vào đây)
RUN mkdir -p /data/media/jobs && chown -R node:node /data/media

ENV NODE_ENV=production \
    REPO_ROOT=/app \
    POST_PROCESS_ROOT=/app \
    PYTHON_BIN=/opt/venv/bin/python \
    MEDIA_ROOT=/data/media \
    API_PORT=4000 \
    PYTHONDONTWRITEBYTECODE=1

USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# tini: chuyển SIGTERM cho node (dừng run đang chạy, đưa về hàng đợi) và dọn tiến trình ffmpeg / python con
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "apps/api/dist/main.js"]
