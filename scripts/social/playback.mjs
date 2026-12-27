// Check the actual H.264 decoder, range requests, seeking and end-of-stream.
// Bind only to loopback and serve just the two MP4s and optional English track.
import { chromium } from "@playwright/test";
import { createServer } from "node:http";
import { existsSync, createReadStream, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { once } from "node:events";
import { join } from "node:path";
import { seconds, captions } from "./edit.mjs";

const args = process.argv.slice(2);
const dir = args.find((arg) => !arg.startsWith("--")) ?? "docs/social";
// Browsers consume WebVTT. Test the exported SRT via a real conversion.
const vtt = args.includes("--captions")
  ? execFileSync("ffmpeg", [
      "-v",
      "error",
      "-i",
      join(dir, "nine-seconds.en.srt"),
      "-f",
      "webvtt",
      "pipe:1",
    ])
  : null;
const files = new Map(
  ["x", "linkedin"].map((name) => {
    const filename = "flightpath-" + name + ".mp4",
      path = join(dir, filename);
    return ["/" + filename, { path, size: statSync(path).size, ranges: 0 }];
  }),
);
const server = createServer((req, res) => {
  if (req.url === "/") {
    res.setHeader("Content-type", "text/html");
    return res.end(
      '<html lang="en"><title>Video QA</title><video controls playsinline muted></video></html>',
    );
  }
  if (req.url === "/captions.vtt" && vtt) {
    res.setHeader("Content-Type", "text/vtt");
    return res.end(vtt);
  }
  const file = files.get(req.url);
  if (!file) return res.writeHead(404).end();
  const { size, path } = file;
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
  const start = Number(range?.[1] || 0),
    end = Number(range?.[2] || size - 1);
  if (end >= size || start > end)
    return res.writeHead(416, { "Content-Range": "bytes */" + size }).end();
  if (range) file.ranges++;
  res.writeHead(range ? 206 : 200, {
    "Content-Type": "video/mp4",
    "Accept-Ranges": "bytes",
    "Content-Length": end - start + 1,
    ...(range
      ? { "Content-Range": "bytes " + start + "-" + end + "/" + size }
      : {}),
  });
  const stream = createReadStream(path, { start, end });
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  stream.pipe(res);
});
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ||
    (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
});
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  for (const [name, w, h, viewport] of [
    ["x", 1920, 1080, { width: 1440, height: 900 }],
    ["linkedin", 1080, 1350, { width: 390, height: 844 }],
  ]) {
    const page = await browser.newPage({ viewport });
    await page.goto("http://127.0.0.1:" + server.address().port);
    const url = "/flightpath-" + name + ".mp4";
    const measured = await page.evaluate(
      async ({ url, w, h, duration, expected }) => {
        const player = document.querySelector("video");
        player.style.width = "100%";
        const event = (type, el = player) =>
          new Promise((resolve, reject) => {
            function clean() {
              clearTimeout(timer);
              el.removeEventListener(type, done);
              el.removeEventListener("error", fail);
            }
            function done() {
              clean();
              resolve();
            }
            function fail() {
              clean();
              reject(
                Error(
                  type + " " + (player.error?.message || "failed or timed out"),
                ),
              );
            }
            const timer = setTimeout(fail, 15000);
            el.addEventListener(type, done);
            el.addEventListener("error", fail);
          });
        const meta = event("loadedmetadata");
        player.src = url;
        await meta;
        if (
          player.duration !== duration ||
          player.videoWidth !== w ||
          player.videoHeight !== h
        )
          throw Error("Playback geometry");
        let checked = 0;
        if (expected) {
          const track = document.createElement("track");
          track.kind = "captions";
          track.srclang = "en";
          track.label = "English";
          track.default = true;
          const loaded = event("load", track);
          track.src = "/captions.vtt";
          player.append(track);
          track.track.mode = "showing";
          await loaded;
          const cues = track.track.cues;
          if (cues.length !== expected.length)
            throw Error("Missing browser cues");
          for (const cue of cues) {
            const [a, b, text] = expected[checked++];
            if (cue.startTime !== a || cue.endTime !== b || cue.text !== text)
              throw Error("Cue " + checked + " in browser differs");
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = 288;
        canvas.height = (288 * h) / w;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        const times = [
          0.02,
          6.83,
          9.33,
          20.07,
          24.81,
          30.96,
          36.37,
          45.68,
          54.24,
          62.93,
          69.34,
          74.18,
          77.13,
          duration - 0.02,
          1.27,
        ];
        for (const time of times) {
          const seek = event("seeked");
          player.currentTime = time;
          await seek;
          ctx.drawImage(player, 0, 0, canvas.width, canvas.height);
          const bytes = ctx.getImageData(
            0,
            0,
            canvas.width,
            canvas.height,
          ).data;
          let bright = 0;
          for (let i = 0; i < bytes.length; i += 4) if (bytes[i] > 88) bright++;
          if (bright < 30) throw Error("Blank frame " + time);
          if (expected) {
            const cue = expected.find(([a, b]) => time >= a && time < b);
            const active = player.textTracks[0].activeCues[0];
            if (cue?.[2] !== active?.text)
              throw Error("Incorrect active caption after seeking to " + time);
          }
        }
        player.currentTime = duration - 0.79;
        const finished = event("ended");
        await player.play();
        await finished;
        return {
          duration: player.duration,
          seeks: times.length,
          cues: checked,
          ended: player.ended,
        };
      },
      { url, w, h, duration: seconds, expected: vtt ? captions : null },
    );
    const ranges = files.get(url).ranges;
    assert(measured.ended && ranges > 0);
    console.log(name, { ...measured, ranges });
    await page.close();
  }
} finally {
  server.closeAllConnections();
  server.close();
  await browser.close();
}
