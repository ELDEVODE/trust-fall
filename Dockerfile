# The game client. The sim's WASM is committed, so this stage needs no Rust.
FROM oven/bun:1.4 AS web
WORKDIR /app/web
COPY web/package.json web/bun.lock ./
RUN bun install --frozen-lockfile
COPY web ./
RUN bun run build

FROM rust:1.99-slim AS server
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY contracts contracts
COPY crates crates
COPY server server
RUN cargo build --release --locked -p server

FROM debian:stable-slim
COPY --from=server /app/target/release/server /usr/local/bin/server
COPY --from=web /app/web/dist /srv/web
ENV PORT=8080 WEB_DIR=/srv/web
EXPOSE 8080
USER nobody
CMD ["server"]
