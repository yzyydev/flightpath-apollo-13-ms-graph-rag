import fs from "node:fs";
import assert from "node:assert/strict";
// Run against an explicit HTTPS origin. Read the password from stdin, never
// from arguments, URL parameters, or a browser trace. Do not follow redirects.
const url = process.argv[2];
if (
  !url ||
  !url.startsWith("https://") ||
  new URL(url).origin !== url ||
  process.stdin.isTTY
) {
  throw new Error(
    "Usage: node scripts/check-hosted.mjs https://your-host < password-file",
  );
}
const pass = fs.readFileSync(0, "utf8").trim();
assert(pass.length >= 20, "Missing demo password");
let cookie;
const send = async (path, status, opts = {}, auth = false) => {
  const res = await fetch(url + path, {
    redirect: "manual",
    signal: AbortSignal.timeout(160000),
    ...opts,
    headers: { ...(auth ? { cookie } : {}), ...opts.headers },
  });
  if (res.status !== status) {
    console.log(
      path,
      "unexpected",
      res.status,
      res.headers.get("x-vercel-error"),
      res.headers.get("x-vercel-id"),
    );
    throw Error("status mismatch");
  }
  const cache = res.headers.get("cache-control") || "";
  assert(cache.includes("no-store"), "no-store missing on " + path);
  return res;
};
const get = async (path, status = 200, opts = {}) =>
  send(path, status, opts, true);
const post = async (path, json, status = 200) =>
  get(path, status, {
    method: "POST",
    headers: { "content-type": "application/json", origin: url },
    body: JSON.stringify(json),
  });
const login = (p) =>
  send("/session", p === pass ? 303 : 401, {
    method: "POST",
    body: new URLSearchParams({ password: p }),
    headers: { origin: url },
  });
const internalPaths = [
  "/artifacts/warm/examples.json",
  "/artifacts/foundry/benchmark.json",
  "/data/foundry/manifest.json",
  "/data/foundry/examples.json",
  "/data/foundry/vectors.npz",
];
const paths = [
  "/index.html",
  "/graph.json",
  ...internalPaths,
  "/archive.json",
  "/phrases.json",
  "/model-methods.json",
  "/standard-indexes.zip",
  "/api/health",
  "/openapi.json",
  "/telemetry.json",
  "/third-party.txt",
];
const landing = await (await send("/", 200)).text();
assert(
  landing.includes("Enter demo") &&
    landing.includes("Flightpath") &&
    landing.includes('action="/session"'),
);
for (const path of paths) await (await send(path, 401)).text();
for (const path of [
  "ask",
  "compare",
  "radio",
  "study",
  "model-method",
  "draft",
])
  await (
    await send("/api/" + path, 401, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    })
  ).text();
assert(
  !(await login("incorrect")).headers
    .get("set-cookie")
    ?.includes("__Host-flightpath"),
);
console.log("anonymous gate", paths.length + 6, "paths and wrong password OK");
const signed = await login(pass);
assert.equal(signed.headers.get("location"), "/");
const field = signed.headers
  .getSetCookie()
  .find((c) => c.startsWith("__Host-flightpath="));
assert(
  !!field &&
    ["secure", "httponly", "samesite=lax", "path=/", "max-age=43200"].every(
      (c) => field.toLowerCase().includes(c),
    ),
);
cookie = field.split(";")[0];
const home = await (await get("/")).text();
assert(!home.includes(pass) && !home.includes("github.com/yzyydev/"));
const mainjs = home.match(/src="(\/assets\/[^"]+\.js)"/)[1];
await send(mainjs, 401);
const js = await (await get(mainjs)).text();
assert(
  !js.includes(pass) &&
    !js.includes("github.com/yzyydev/") &&
    js.includes("Sign out"),
);
const movie = js.match(/\/assets\/flightpath-[a-zA-Z0-9_-]+\.mp4/)[0];
assert(home.includes(movie));
const range = { headers: { Range: "bytes=200-399" } };
await send(movie, 401, range);
const clip = await get(movie, 206, range);
assert.equal((await clip.arrayBuffer()).byteLength, 200);
console.log("protected JS and video range OK");
const q = "How did duct tape save lives?";
let start = Date.now();
const guided = await post("/api/ask", { question: q, mode: "local" });
const answer = await guided.json();
assert(answer.blocks.some((b) => b.edge === "R115"));
const timing = guided.headers.get("server-timing") || "";
if (answer.example) assert.match(timing, /Saved GraphRAG run/);
else {
  const startup = /startup;dur=([0-9.]+)/.exec(timing);
  assert(
    startup && Number(startup[1]) < 1000,
    "The guided answer waited for index startup",
  );
}
console.log(
  "Guided",
  Date.now() - start,
  "ms",
  guided.headers.get("server-timing"),
);

async function compare(question, modes) {
  start = Date.now();
  const response = await post("/api/compare", { question, modes });
  assert(response.headers.get("content-type").startsWith("text/event-stream"));
  const events = (await response.text())
    .trim()
    .split("\n\n")
    .map((line) => JSON.parse(line.slice(5)));
  assert.deepEqual(events.map((e) => e.mode).sort(), [...modes].sort());
  for (const { mode, answer } of events) {
    assert.equal(answer.mode, mode);
    assert.equal(answer.question, question);
    assert(answer.blocks.length > 0);
  }
  console.log(
    "Compare",
    events.length,
    "methods",
    Date.now() - start,
    "ms",
    response.headers.get("server-timing"),
  );
  return events;
}
await compare(q, ["basic", "drift", "global"]);
const live = await compare(
  "How did the astronauts deal with broken oxygen equipment?",
  ["local", "global", "drift", "basic"],
);
assert(live.every(({ answer }) => !answer.example));
await post("/api/compare", { question: q, modes: ["local", "local"] }, 422);
const health = await (await get("/api/health")).json();
assert.equal(health.graphrag, "3.3.0");
assert.equal(health.passages, 2545);
assert.equal(health.entities, 65);
assert.equal(health.relationships, 144);
assert.equal(health.languageModel, null);
assert.equal(health.savedQuestions, 29, "Incomplete hosted examples");
for (const path of internalPaths) await get(path, 404);
const graph = await get("/graph.json");
const foundry = graph.headers.get("x-flightpath-search") === "foundry";
assert.equal(health.completion, foundry ? "gpt-6.1-luna" : "extractive");
assert.equal(
  health.embedding,
  foundry ? "text-embedding-3-large" : "all-MiniLM-L6-v2",
);
if (foundry) {
  assert.equal(answer.synthesis.status, "ready");
  assert(answer.synthesis.claims.length > 0);
  for (const { answer: item } of live) {
    assert.equal(item.embedding, health.embedding);
    assert.equal(item.synthesis.model, health.completion);
    assert(["ready", "abstained"].includes(item.synthesis.status));
  }
}
console.log(
  "Microsoft GraphRAG",
  health.graphrag,
  health.passages,
  "passages",
  health.entities,
  "entities",
  health.relationships,
  "links",
);
for (const mode of ["local", "global", "basic", "drift"]) {
  const data = await (await post("/api/ask", { question: q, mode })).json();
  assert(data.blocks.length > 0 && data.engine === mode);
  if (mode === "local") assert.deepEqual(data.blocks, answer.blocks);
}
for (const run of [1, 2]) {
  const data = await (
    await post("/api/study", { question: "What caused the explosion?", run })
  ).json();
  assert(data.run === run);
}
const radio = await (
  await post("/api/radio", { question: "Which tank failed?", until: 58 * 3600 })
).json();
assert.equal(radio.results.length, 3);
await post("/api/draft", { question: q }, 404);
await post("/api/model-method", { question: q }, 404);
await post("/api/ask", { question: "" }, 422);
assert.equal((await (await get("/archive.json")).json()).length, 2545);
assert.equal((await graph.json()).nodes.length, 65);
for (const path of [
  ...paths.filter((p) => p !== "/openapi.json"),
  mainjs,
  movie,
])
  await (await send(path, 401)).text();
const logout = await get("/sign-out", 303, {
  method: "POST",
  headers: { origin: url },
});
assert(logout.headers.get("set-cookie").includes("Max-Age=0"));
console.log("Both studies, radio, API validation, no shared cache, logout OK");
