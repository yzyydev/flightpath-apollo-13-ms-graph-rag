// Release checks with no Node dependencies. Run from the repository root.
import { readFileSync, statSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { fps, seconds, captions, subtitleFile } from "./edit.mjs";

const directory = process.argv[2] ?? "docs/social";
const read = (tool, args) =>
  execFileSync(tool, args, { encoding: "utf8" }).trim();
const metadata = (path) =>
  JSON.parse(
    read("ffprobe", [
      "-v",
      "error",
      "-show_format",
      "-show_streams",
      "-of",
      "json",
      path,
    ]),
  );
const srt = readFileSync(directory + "/nine-seconds.en.srt", "utf8");
assert.equal(srt, subtitleFile(), "Caption text or timing is out of sync");
let previous = 0;
for (const [inTime, outTime, words] of captions) {
  const lines = words.split("\n");
  assert(inTime >= previous && outTime > inTime && outTime <= seconds, words);
  assert(
    lines.length <= 2 && lines.every((s) => s.length > 0 && s.length <= 42),
    words,
  );
  assert(words.length / (outTime - inTime) <= 18, words);
  previous = outTime;
}
const transcript = readFileSync(directory + "/transcript.txt", "utf8");
const narration = Array.from(
  transcript.matchAll(/^Narrator\n([^\n]+)/gm),
  (m) => m[1],
).join(" ");
assert.equal(
  narration,
  captions.map((c) => c[2].replaceAll("\n", " ")).join(" "),
  "Narrated words differ from cues",
);
console.log(captions.length, "English captions match the edit and transcript");

let sound;
for (const [name, width, height] of [
  ["x", 1920, 1080],
  ["linkedin", 1080, 1350],
]) {
  const root = directory + "/flightpath-" + name,
    file = root + ".mp4";
  const { streams, format } = metadata(file);
  const [cover] = metadata(root + ".jpg").streams;
  assert.deepEqual(
    [cover.codec_name, cover.width, cover.height],
    ["mjpeg", width, height],
  );
  assert.equal(streams.length, 2);
  assert.equal(+format.duration, seconds);
  assert.match(format.format_name, /\bmp4\b/);
  const [video, audio] = streams;
  for (const s of streams) {
    assert.equal(+s.start_time, 0);
    assert(Math.abs(+s.duration - seconds) < 1 / fps);
    assert(!(s.side_data_list ?? []).some((e) => e.rotation));
  }
  assert.deepEqual(
    [
      video.codec_name,
      video.profile,
      video.level,
      video.width,
      video.height,
      video.field_order,
      video.sample_aspect_ratio,
    ],
    ["h264", "High", 41, width, height, "progressive", "1:1"],
  );
  assert.deepEqual(
    [
      video.color_range,
      video.pix_fmt,
      video.color_space,
      video.color_primaries,
      video.color_transfer,
    ],
    ["tv", "yuv420p", "bt709", "bt709", "bt709"],
  );
  assert.equal(video.avg_frame_rate, fps + "/1");
  assert.equal(video.r_frame_rate, fps + "/1");
  assert.equal(+video.nb_frames, seconds * fps);
  assert.deepEqual(
    [audio.codec_name, audio.profile, +audio.sample_rate, audio.channel_layout],
    ["aac", "LC", 48000, "stereo"],
  );

  const bytes = statSync(file).size;
  assert(bytes < 99e6, file + " exceeds the repository file size budget");
  const content = readFileSync(file);
  const header = content.indexOf("moov");
  assert(
    header > 0 && header < content.indexOf("mdat"),
    "Missing MP4 fast start",
  );

  // Test presentation timestamps independently of the average in the header.
  const packets = read("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "packet=pts_time",
    "-of",
    "csv=p=0",
    file,
  ]);
  const times = packets
    .split(/\r?\n/)
    .map(Number)
    .sort((a, b) => a - b);
  assert.equal(times.length, seconds * fps);
  times.forEach((v, i) =>
    assert(Math.abs(v - i / fps) < 0.00001, "Bad timestamp on frame " + i),
  );

  // Decode the entire stream, including video beyond the final subtitle.
  const { status, stderr: log } = spawnSync(
    "ffmpeg",
    [
      "-hide_banner",
      "-nostdin",
      "-nostats",
      "-xerror",
      "-threads",
      "2",
      "-filter_threads",
      "1",
      "-i",
      file,
      "-vf",
      "scale=320:-2,blackdetect=d=0.1:pic_th=0.998:pix_th=0.11,freezedetect=n=-57dB:d=0.87",
      "-af",
      "ebur128=peak=true:framelog=verbose",
      "-f",
      "null",
      "-",
    ],
    { encoding: "utf8" },
  );
  assert.equal(status, 0, log);
  assert.doesNotMatch(log, /black_start:|freeze_start[:=]/);
  assert.equal(Number(log.match(/frame=\s*(\d+)/)?.[1]), times.length);
  const integrated = Number(log.match(/I:\s+(-?[\d.]+) LUFS/)?.[1]);
  const peak = Number(log.match(/Peak:\s+(-?[\d.]+) dBFS/)?.[1]);
  assert(
    integrated >= -17 && integrated <= -15,
    "Narration mix outside target",
  );
  assert(peak <= -1, "Check audio peaks");
  const hash = read("ffmpeg", [
    "-v",
    "error",
    "-i",
    file,
    "-map",
    "0:a",
    "-c",
    "copy",
    "-f",
    "hash",
    "-",
  ]);
  sound ??= hash;
  assert.equal(hash, sound, "Different audio in the two edits");
  console.log(
    name,
    width + "×" + height,
    (bytes / 1e6).toFixed(2) + " MB",
    times.length + " frames",
    integrated + " LUFS",
    peak + " dBTP",
  );
}
console.log(
  "Matching audio and cover dimensions. No black or frozen intervals detected.",
);
