# PackIt

![CI](https://github.com/Jsbro98/packit/actions/workflows/ci.yml/badge.svg)

PackIt is a real-time chat application built collaboratively.

## Goals

- Learn and practice collaborative software development
- Explore networking and concurrency
- Build a layered Java application
- Practice professional Git workflows

## Tech Stack

### Backend

- Java 26
- Spring Boot 4.2
- WebSockets (STOMP)

### Frontend

- Vite
- TypeScript
- Biome (lint and format)

## Architecture

Frontend → Spring Boot → Chat Engine → Networking Layer

## Prerequisites

- JDK 26
- Node.js 22.12+ (developed on Node 26)
- pnpm 11 (`corepack enable` will provision the pinned version)

## Running the Project

### Backend

```bash
./mvnw spring-boot:run
```

The server starts on `http://localhost:8080`.

### Frontend (dev)

Run the backend first, then:

```bash
cd frontend
pnpm install
pnpm dev
```

Vite serves the app on its own port and proxies `/api` and `/ws` to the backend
on `:8080`.

### Production build

```bash
cd frontend
pnpm build
```

This compiles the app into `src/main/resources/static`, which Spring Boot serves
at `/`. Start the backend (or package it with `./mvnw package`) to use the built
frontend.

## Tests

```bash
# Backend: unit tests
./mvnw test

# Backend: unit + integration tests (STOMP/WebSocket)
./mvnw verify

# Frontend: lint, typecheck, unit + integration tests, production build
cd frontend
pnpm lint
pnpm typecheck
pnpm test          # all Vitest unit + integration tests
pnpm test:unit
pnpm test:integration
pnpm build

# Frontend: browser E2E (starts Vite plus a mock STOMP/HTTP backend)
pnpm exec playwright install chromium
pnpm test:e2e      # or pnpm test:all for Vitest + Playwright
```

Frontend unit and integration tests live in `frontend/test/` and run with
Vitest (integration tests use jsdom and the real app markup). Browser E2E tests
live in `frontend/e2e/` and run with Playwright against a deterministic mock
backend, so they do not require the Java server.

## Notes

- Chat history is held in memory and capped at the most recent 50 messages. It
  is not persisted, so it resets when the backend restarts. The client mirrors
  that window (`MAX_RENDERED_MESSAGES` in `frontend/src/config.ts`) and is ready
  to grow when history is backed by a database.
- Sends are confirmed by the server's `/topic/messages` echo, since Spring's
  simple broker does not support STOMP receipts. History also confirms a pending
  send after a reconnect, but only unseen messages can; confirmation timers
  pause while reconnecting. Unconfirmed sends eventually time out and restore
  the draft.
- Reconnects use capped exponential backoff and stop after a few failed
  attempts. The connection status then shows `Disconnected` with a Retry
  button; the browser `online` event also retries when connectivity returns.
  The attempt budget and delays are configurable in `frontend/src/config.ts`
  (and via `VITE_MAX_RECONNECT_ATTEMPTS`, `VITE_RECONNECT_BASE_DELAY_MS`,
  `VITE_RECONNECT_MAX_DELAY_MS`, and `VITE_CONNECTION_TIMEOUT_MS`).
- The WebSocket endpoint currently allows all origins for local/ngrok testing;
  this should be restricted before any real deployment.
