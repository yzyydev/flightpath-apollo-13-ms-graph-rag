// An original monochrome sky and moving Pacific for the final shot.
// Use a fixed periodic field so adjacent frames sample the same atmosphere.
export function pacific(createCanvas, w, h, isFeed) {
  const size = 512;
  const field = new Float32Array(size * size);
  let seed = 19700417;
  for (let i = 0; i < field.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    field[i] = seed / 4294967296;
  }
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (x) => Math.min(1, Math.max(0, x));
  function fade(x) {
    x = clamp(x);
    return x * x * (3 - 2 * x);
  }
  function noise(x, y) {
    let u = Math.floor(x),
      v = Math.floor(y);
    let s = x - u,
      t = y - v;
    s = s * s * (3 - 2 * s);
    t = t * t * (3 - 2 * t);
    const j = (v & 511) * size,
      k = ((v + 1) & 511) * size,
      i = u & 511,
      l = (u + 1) & 511;
    return lerp(
      lerp(field[j + i], field[j + l], s),
      lerp(field[k + i], field[k + l], s),
      t,
    );
  }
  const top = Math.round(h * 0.753);
  const sky = createCanvas(w + 104, top);
  const sc = sky.getContext("2d");
  const pixels = sc.createImageData(sky.width, top);
  const sunX = isFeed ? 0.635 : 0.659;
  for (let j = 0; j < top; j++) {
    const v = j / top,
      y = v - 0.72;
    for (let i = 0; i < sky.width; i++) {
      const u = (i - 46) / w,
        x = ((u - sunX) * w) / h;
      const r2 = x * x + y * y,
        flare = Math.exp(-r2 * 5.7);
      let X = x * 2.9 + 21,
        Y = (y - 0.037) * 8 + 28;
      // Foreshortening and progressively finer structure towards the horizon.
      Y += 1.34 / (1.23 - v);
      let cloud = 0,
        amplitude = 0.57;
      const warp = noise(X * 0.41, Y * 0.84) - 0.5;
      X += warp * 0.38 + 71;
      Y += warp * 0.94 - X * 0.069;
      for (let octave = 0; octave < 9; octave++) {
        cloud += amplitude * (noise(X, Y) - 0.5);
        const old = X;
        X = 1.914 * X + 0.758 * Y + 17.9;
        Y = 1.914 * Y - 0.758 * old + 7.13;
        amplitude *= 0.54;
      }
      const occlusion = fade((cloud + 0.08 + warp * 0.121) * 3.58);
      const core = fade((cloud - 0.025) * 3.6);
      const halo = flare * 0.6 + Math.exp(-r2 * 39) * 0.55;
      const thickness = 1 - Math.exp((v - 1) * 15.9);
      const veil = fade((v - 0.93) * 15.8);
      const light =
        9 + 159 * v + 50 * flare + 38 * halo + Math.exp(-r2 * 289) * 35;
      const rim = 26 * halo * occlusion * (1 - core);
      let l =
        light * (1 - (0.24 * occlusion + 0.58 * core) * thickness) +
        rim * (1 - veil);
      l *= 1 - 0.121 * Math.pow(2 * u - 1, 2);
      l += 1.95 * (field[(i + 177 * j) & 262143] - 0.5);
      const n = (j * sky.width + i) * 4;
      pixels.data[n] = l * 0.975;
      pixels.data[n + 1] = l * 0.986;
      pixels.data[n + 2] = l;
      pixels.data[n + 3] = 255;
    }
  }
  sc.putImageData(pixels, 0, 0);
  const sea = createCanvas(w, h - top),
    s = sea.getContext("2d");
  const water = s.createImageData(w, h - top);
  // Sample wind-driven ripples from a low-angle perspective. Higher spatial
  // frequencies fade into haze as the surface approaches the horizon.
  function draw(ctx, time) {
    for (let j = 0; j < sea.height; j++) {
      const v = (j + 0.75) / sea.height;
      const haze = Math.exp(-v * 7.9);
      const z = 1 / (v + 0.046);
      const freq = (z * w) / h;
      const a = (1 - haze) * 0.95;
      const y = z * 11 - 0.74 * time,
        y2 = z * 57 - 2.37 * time,
        y3 = z * 88 + 0.86 * time;
      for (let i = 0; i < w; i++) {
        const u = (i + 0.5) / w,
          x = (u - 0.5) * freq;
        const base = noise(x * 8.6 + time * 0.13, y + x * 0.75);
        const chop = noise(x * 38 - time * 0.47, y2 + x * 0.7 + base * 2.81);
        const small = noise(x * 91 + time * 0.79, y3 - x * 4.64 + 2.03 * chop);
        const micro = noise(x * 243 - time * 1.72, y3 * 1.85 + 1.93 * small);
        const slope =
          base * 0.234 + chop * 0.334 + small * 0.258 + micro * 0.174;
        const dx = ((u - sunX) * w) / h;
        const reflected = Math.exp((-dx * dx) / (0.009 + v * 0.046));
        const sparkle = fade((slope - 0.666 + reflected * 0.14) * 11.5);
        let l = 14 + 47 * slope + 36 * sparkle + 48 * reflected * slope;
        l += reflected * (sparkle * 111 + 67 * fade((slope - 0.651) * 17));
        l *= 1.11 - 0.32 * v;
        l = lerp(104 + 29 * reflected, l, a);
        l += 3 * (field[(197 * j + i) & 262143] - 0.5);
        const n = (j * w + i) * 4;
        water.data[n] = l * 0.98;
        water.data[n + 1] = l * 0.99;
        water.data[n + 2] = l;
        water.data[n + 3] = 255;
      }
    }
    s.putImageData(water, 0, 0);
    ctx.drawImage(sky, -33 - time * 6, 0);
    ctx.drawImage(sea, 0, top);
    // A narrow haze layer softens the transition at the horizon.
    const band = ctx.createLinearGradient(
      0,
      top - h * 0.032,
      0,
      top + h * 0.036,
    );
    band.addColorStop(0, "#ced0d300");
    band.addColorStop(0.38, "#ced0d356");
    band.addColorStop(0.52, "#ced0d372");
    band.addColorStop(1, "#ced0d300");
    ctx.fillStyle = band;
    ctx.fillRect(0, top - h * 0.032, w, h * 0.068);
  }
  return draw;
}
