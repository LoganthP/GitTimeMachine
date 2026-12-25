# syntax=docker/dockerfile:1

# ---------- interface ----------
FROM node:22-bookworm-slim AS web
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# ---------- server ----------
FROM rust:1-bookworm AS server
WORKDIR /src
COPY backend/Cargo.toml backend/Cargo.lock ./
# Build the dependencies on their own first, so source changes rebuild quickly.
RUN mkdir src && echo 'fn main(){}' > src/main.rs && touch src/lib.rs && cargo build --release --locked && rm -rf src
COPY backend/src ./src
RUN touch src/main.rs src/lib.rs && cargo build --release --locked

# ---------- runtime ----------
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libssl3 tzdata && rm -rf /var/lib/apt/lists/*
COPY --from=server /src/target/release/gittimemachine /usr/local/bin/gittimemachine
COPY --from=web /src/dist /app/web
COPY sample/orrery-sample.bundle /app/sample/orrery-sample.bundle
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
# Works even if a Windows checkout changed the line endings or dropped the executable bit.
RUN sed -i 's/\r$//' /usr/local/bin/entrypoint.sh && chmod 755 /usr/local/bin/entrypoint.sh && mkdir -p /repos /data /recovered
ENV GTM_BIND=0.0.0.0:8083 GTM_REPOS_DIR=/repos GTM_DATA_DIR=/data GTM_RECOVERED_DIR=/recovered GTM_WEB_DIR=/app/web GTM_SAMPLE_BUNDLE=/app/sample/orrery-sample.bundle
EXPOSE 8083
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=4 CMD ["gittimemachine", "healthcheck"]
ENTRYPOINT ["entrypoint.sh"]
CMD ["gittimemachine"]
