import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';

/** Small seeded generator so the marble looks the same on every load. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Tileable value noise on a `period`-sized lattice. */
function valueNoise(random: () => number, period: number): (x: number, y: number) => number {
  const lattice = Float32Array.from({ length: period * period }, random);
  const at = (x: number, y: number): number => lattice[(y % period) * period + (x % period)];
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const top = at(xi, yi) * (1 - u) + at(xi + 1, yi) * u;
    const bottom = at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u;
    return top * (1 - v) + bottom * v;
  };
}

type Rgb = readonly [number, number, number];

export interface MarbleStyle {
  base: Rgb;
  shade: Rgb;
  vein: Rgb;
  /** 0 to 1: how strongly veins show. */
  veins: number;
  seed: number;
}

/** Paints a tileable marble with cloudy depth and thin ridged veins. */
export function marble(style: MarbleStyle, size = 512): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const image = ctx.createImageData(size, size);
  const random = seeded(style.seed);
  const octaves = [4, 8, 16, 32, 64].map((period) => ({ period, noise: valueNoise(random, period) }));
  const fbm = (x: number, y: number): number => {
    let sum = 0;
    let amp = 0.5;
    for (const { period, noise } of octaves) {
      sum += amp * noise((((x % 1) + 1) % 1) * period, (((y % 1) + 1) % 1) * period);
      amp *= 0.5;
    }
    return sum;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const warp = fbm(u, v);
      const cloud = fbm(u + warp * 0.35, v + warp * 0.2);
      const ridge = 1 - Math.abs(fbm(u + cloud * 0.3, v + warp * 0.4) - 0.48) * 14;
      const vein = Math.max(0, ridge) ** 3 * style.veins;
      const shade = Math.min(1, Math.max(0, (cloud - 0.25) * 1.9));
      const i = (y * size + x) * 4;
      for (let c = 0; c < 3; c++) {
        const ground = style.shade[c] + (style.base[c] - style.shade[c]) * shade;
        image.data[i + c] = ground + (style.vein[c] - ground) * vein;
      }
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Soft round sprite, bright in the middle. */
export function glow(size = 128, inner = 0): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const half = size / 2;
  const gradient = ctx.createRadialGradient(half, half, half * inner, half, half, half);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.45, 'rgba(255,255,255,0.35)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return new CanvasTexture(canvas);
}

/** A magic circle: rings, two crossed triangles and invented runes. */
export function runes(size = 1024): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const random = seeded(5);
  const half = size / 2;
  ctx.translate(half, half);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = size / 300;
  for (const r of [0.97, 0.94, 0.82, 0.8]) {
    ctx.beginPath();
    ctx.arc(0, 0, half * r, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (const turn of [0, Math.PI]) {
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = turn + (i / 3) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * half * 0.8, Math.sin(a) * half * 0.8);
    }
    ctx.closePath();
    ctx.stroke();
  }
  const unit = half * 0.032;
  for (let i = 0; i < 44; i++) {
    ctx.save();
    ctx.rotate((i / 44) * Math.PI * 2);
    ctx.translate(0, -half * 0.88);
    ctx.beginPath();
    ctx.moveTo(0, -unit);
    ctx.lineTo(0, unit);
    for (let stroke = 0; stroke < 3; stroke++) {
      const y = (random() * 2 - 1) * unit;
      ctx.moveTo(0, y);
      ctx.lineTo((random() < 0.5 ? -1 : 1) * unit * 0.7, y + (random() - 0.5) * unit * 1.4);
    }
    ctx.stroke();
    ctx.restore();
  }
  return new CanvasTexture(canvas);
}

/** Rows of overlapping scales, as heights for a bump map. Repeats in both directions. */
export function scales(size = 128): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);
  const step = size / 4;
  // Later rows cover the roots of earlier ones, like tiles on a roof.
  for (let row = -1; row <= 9; row++) {
    for (let column = -1; column <= 4; column++) {
      const x = (row * step) / 2;
      const y = (column + (row & 1 ? 0.5 : 0)) * step + step / 2;
      const shade = ctx.createRadialGradient(x, y, 0, x, y, step * 0.62);
      shade.addColorStop(0, '#ffffff');
      shade.addColorStop(0.75, '#9a9a9a');
      shade.addColorStop(1, '#101010');
      ctx.fillStyle = shade;
      ctx.beginPath();
      ctx.arc(x, y, step * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(14, 3);
  texture.anisotropy = 4;
  return texture;
}

/** File letters and rank numbers for the frame, drawn once for each side. */
export function coordinates(span: number, inset: number, color: string, size = 2048): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const unit = size / span;
  ctx.fillStyle = color;
  ctx.font = `${unit * 0.27}px Marcellus, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const middle = size / 2;
  for (const turned of [false, true]) {
    ctx.save();
    ctx.translate(middle, middle);
    if (turned) ctx.rotate(Math.PI);
    for (let i = 0; i < 8; i++) {
      const offset = (i - 3.5) * unit;
      ctx.fillText('abcdefgh'[turned ? 7 - i : i], offset, inset * unit);
      ctx.fillText(String(turned ? i + 1 : 8 - i), -inset * unit, offset);
    }
    ctx.restore();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
