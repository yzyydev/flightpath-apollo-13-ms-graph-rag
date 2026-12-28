import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { imagetools, type TransformFactory } from "vite-imagetools";
import { sourcePoints } from "./src/graph/layout.ts";

// Extract each existing SVG portrait's square at build time. Sending just
// the visible area keeps the first reveal usable on a slow connection.
const squareCrop: TransformFactory = ({ square }, { useParam }) => {
  if (!square) return;
  useParam("square");
  const [left, top, size] = square.split(",").map(Number);
  return (state, image) => {
    const dimensions = { width: size, height: size };
    state.info = { ...dimensions, autoOriented: dimensions };
    return image.extract({ left, top, ...dimensions });
  };
};

// The protected site keeps the walkthrough on the same origin, including
// the fallback for visitors without JavaScript.
const hostedWalkthrough: Plugin = {
  name: "hosted-walkthrough",
  apply: (_, env) => env.command === "build" && env.mode === "hosted",
  transformIndexHtml(html, { bundle }) {
    const film = Object.keys(bundle ?? {}).find((path) =>
      path.endsWith(".mp4"),
    );
    if (!film) throw new Error("Missing Flightpath walkthrough");
    return html
      .replace(/https:\/\/github.com\/[^"]+\/docs\/walkthrough\.md/, "/" + film)
      .replace(
        "read the illustrated walkthrough",
        "watch the two-minute walkthrough",
      );
  },
};

// The production server serves dist/ itself. Dev and preview use a private
// loopback port and the same API with no separate terminal or CORS settings.
function nativeApi(): Plugin {
  async function attach(
    server: import("vite").ViteDevServer | import("vite").PreviewServer,
  ) {
    const port = await new Promise<number>((resolve, reject) => {
      const socket = createServer();
      socket.on("error", reject).listen(0, "127.0.0.1", () => {
        const address = socket.address();
        if (typeof address === "object" && address)
          socket.close(() => resolve(address.port));
      });
    });
    const python =
      process.platform === "win32"
        ? ".venv/Scripts/python.exe"
        : ".venv/bin/python";
    const command = existsSync(python)
      ? [python]
      : ["uv", "run", "--locked", "python"];
    const api = spawn(
      command[0],
      [...command.slice(1), "-m", "atlas.server", "--port", String(port)],
      { stdio: "inherit" },
    );
    let stopped = false;
    const shutdown = () => {
      stopped = true;
      api.kill();
    };
    api.on("error", () => {
      stopped = true;
      console.warn("Install uv to enable live GraphRAG searches.");
    });
    api.on("exit", () => {
      stopped = true;
    });
    process.once("exit", shutdown);
    server.httpServer?.once("close", () => {
      shutdown();
      process.removeListener("exit", shutdown);
    });
    const base = "http://127.0.0.1:" + port;
    server.middlewares.use("/api", async (req, res) => {
      if (
        !["/ask", "/compare", "/health", "/study", "/radio"].includes(
          req.url ?? "",
        )
      ) {
        res.writeHead(404).end();
        return;
      }
      if (req.method !== (req.url === "/health" ? "GET" : "POST")) {
        res.writeHead(405).end();
        return;
      }
      const chunks: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 8000) {
          res.writeHead(413).end();
          return;
        }
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks).toString("utf8");
      const deadline = Date.now() + 25000;
      const stop = new AbortController();
      res.once("close", () => stop.abort());
      do {
        try {
          const reply = await fetch(base + "/api" + req.url, {
            method: req.method,
            signal: stop.signal,
            body: req.method === "POST" ? body : undefined,
            headers: { "Content-Type": req.headers["content-type"] ?? "" },
          });
          const headers: Record<string, string> = {
            "Content-Type":
              reply.headers.get("content-type") ?? "application/json",
          };
          const timing = reply.headers.get("server-timing");
          if (timing) headers["Server-Timing"] = timing;
          res.writeHead(reply.status, headers);
          if (reply.body) {
            const reader = reply.body.getReader();
            while (true) {
              const chunk = await reader.read();
              if (chunk.done) break;
              res.write(chunk.value);
            }
          }
          res.end();
          return;
        } catch {
          if (stop.signal.aborted) return;
          if (res.headersSent) return res.end();
          if (stopped) break;
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
      } while (Date.now() < deadline);
      res
        .writeHead(503, { "Content-Type": "application/json" })
        .end('{"error":"GraphRAG is starting or unavailable."}');
    });
  }
  return {
    name: "flightpath-api",
    configureServer: attach,
    configurePreviewServer: attach,
  };
}

export default defineConfig({
  // The positions of background records are independent of zoom, the
  // viewport and the active search. Compute them once for this index.
  define: {
    __SOURCE_LAYOUT__: sourcePoints(
      JSON.parse(
        readFileSync(new URL("./public/graph.json", import.meta.url), "utf8"),
      ),
    ),
  },
  plugins: [
    react(),
    imagetools({ extendTransforms: (defaults) => [squareCrop, ...defaults] }),
    hostedWalkthrough,
    nativeApi(),
  ],
  server: {
    // A dev server can serve files outside public/. Preserve Vite's denials
    // when extending them to local models, benchmark reports and credentials.
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem,key,p12,pfx,cer,der}",
        ".npmrc",
        ".yarnrc.yml",
        "**/.git/**",
        "*-password.txt",
        "*-foundry-key.txt",
        "*.gguf",
        "**/.venv/**",
        "**/.vercel/**",
        "**/artifacts/**",
        "**/data/foundry/**",
      ],
    },
    watch: {
      ignored: ["**/.venv/**", "**/artifacts/**", "**/test-results/**"],
    },
  },
});
