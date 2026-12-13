import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { WebSocket, WebSocketServer } from "ws";

const port = Number(process.env.MOCK_BACKEND_PORT ?? 8091);
const maxMessages = 50;

let down = false;
let history = seedHistory();
const clients = new Set();
const sessions = new Map();

function seedHistory() {
  return [
    {
      id: "seed-message",
      timestamp: "2026-01-01T00:00:00Z",
      sender: "seed",
      content: "hello from history",
    },
  ];
}

function sendJson(response, status, body) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "cache-control": "no-store",
    "content-type": "application/json",
    "content-length": Buffer.byteLength(payload),
  });
  response.end(payload);
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", `http://${request.headers.host}`);

  if (url.pathname === "/api/history") {
    if (down) {
      response.writeHead(503);
      response.end();
      return;
    }
    sendJson(response, 200, history);
    return;
  }

  if (url.pathname === "/__test__/health") {
    sendJson(response, 200, { ok: true, down });
    return;
  }

  if (request.method === "POST" && url.pathname === "/__test__/reset") {
    down = false;
    history = seedHistory();
    closeAll();
    sendJson(response, 200, { ok: true });
    return;
  }

  if (request.method === "POST" && url.pathname === "/__test__/down") {
    down = true;
    closeAll();
    sendJson(response, 200, { ok: true });
    return;
  }

  if (request.method === "POST" && url.pathname === "/__test__/up") {
    down = false;
    sendJson(response, 200, { ok: true });
    return;
  }

  response.writeHead(404);
  response.end();
});

const websocketServer = new WebSocketServer({
  noServer: true,
  handleProtocols(protocols) {
    if (protocols.has("v12.stomp")) {
      return "v12.stomp";
    }
    return protocols.values().next().value ?? false;
  },
});

server.on("upgrade", (request, socket, head) => {
  // Refuse the handshake while down; Vite's dev proxy logs these expected
  // "socket hang up" errors during the reconnect tests.
  if (down || request.url !== "/ws") {
    socket.destroy();
    return;
  }

  websocketServer.handleUpgrade(request, socket, head, (websocket) => {
    websocketServer.emit("connection", websocket, request);
  });
});

websocketServer.on("connection", (websocket) => {
  clients.add(websocket);
  const session = { buffer: "", subscriptionId: "" };
  sessions.set(websocket, session);

  websocket.on("message", (data) => {
    session.buffer += data.toString();

    let terminator = session.buffer.indexOf("\0");
    while (terminator !== -1) {
      const rawFrame = session.buffer.slice(0, terminator);
      session.buffer = session.buffer.slice(terminator + 1);
      handleFrame(websocket, session, rawFrame);
      terminator = session.buffer.indexOf("\0");
    }
  });

  const cleanup = () => {
    clients.delete(websocket);
    sessions.delete(websocket);
  };

  websocket.on("close", cleanup);
  websocket.on("error", cleanup);
});

function handleFrame(websocket, session, rawFrame) {
  if (!rawFrame.trim()) {
    return;
  }

  const separator = rawFrame.indexOf("\n\n");
  const head = separator === -1 ? rawFrame : rawFrame.slice(0, separator);
  const body = separator === -1 ? "" : rawFrame.slice(separator + 2);
  const lines = head.split(/\r?\n/);
  const command = lines.shift();
  const headers = {};

  for (const line of lines) {
    const colon = line.indexOf(":");
    if (colon > 0) {
      headers[line.slice(0, colon)] = line.slice(colon + 1).trim();
    }
  }

  if (command === "CONNECT" || command === "STOMP") {
    websocket.send("CONNECTED\nversion:1.2\nheart-beat:0,0\n\n\0");
    return;
  }

  if (command === "SUBSCRIBE") {
    session.subscriptionId = headers.id ?? "";
    return;
  }

  if (command === "UNSUBSCRIBE") {
    if (!headers.id || headers.id === session.subscriptionId) {
      session.subscriptionId = "";
    }
    return;
  }

  if (command === "DISCONNECT") {
    if (headers.receipt) {
      websocket.send(`RECEIPT\nreceipt-id:${headers.receipt}\n\n\0`);
    }
    websocket.close();
    return;
  }

  if (command === "SEND" && headers.destination === "/app/send") {
    let payload;
    try {
      payload = JSON.parse(body);
    } catch {
      return;
    }

    const sender =
      typeof payload.sender === "string" ? payload.sender.trim() : "";
    const content =
      typeof payload.content === "string" ? payload.content.trim() : "";
    if (!sender || !content) {
      return;
    }

    const message = {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      sender,
      content,
    };

    history.push(message);
    if (history.length > maxMessages) {
      history = history.slice(-maxMessages);
    }

    broadcast(message);
  }
}

function broadcast(message) {
  const body = JSON.stringify(message);
  const contentLength = Buffer.byteLength(body);

  for (const [websocket, session] of sessions) {
    if (websocket.readyState !== WebSocket.OPEN || !session.subscriptionId) {
      continue;
    }

    websocket.send(
      `MESSAGE\n` +
        `subscription:${session.subscriptionId}\n` +
        `message-id:${message.id}\n` +
        `destination:/topic/messages\n` +
        `content-type:application/json\n` +
        `content-length:${contentLength}\n\n` +
        `${body}\0`,
    );
  }
}

function closeAll() {
  for (const websocket of clients) {
    websocket.close(1001, "backend down");
  }
  clients.clear();
  sessions.clear();
}

server.listen(port, "127.0.0.1", () => {
  console.log(`Mock backend listening on http://127.0.0.1:${port}`);
});
