import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, 'render.html');
const target = join(here, 'entry.png');
const MAX_BYTES = 1048576;
const MAX_SIDE = 1024;

if (existsSync(target)) rmSync(target);

const chrome = spawnSync(
  '/usr/bin/google-chrome',
  [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--hide-scrollbars',
    '--window-size=1024,1024',
    `--screenshot=${target}`,
    `file://${source}`,
  ],
  { cwd: here, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
);
if (chrome.error) throw chrome.error;
if (chrome.status !== 0) {
  throw new Error(`google-chrome exited ${chrome.status}: ${chrome.stderr || chrome.stdout}`);
}
if (!existsSync(target)) throw new Error('google-chrome did not create entry.png');

const data = readFileSync(target);
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const isPng = data.length >= 8 && data.subarray(0, 8).equals(pngSignature);
const isJpeg = data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
if (!isPng && !isJpeg) throw new Error('entry.png is neither PNG nor JPEG');
if (data.length > MAX_BYTES) throw new Error(`entry.png is ${data.length} bytes, over ${MAX_BYTES}`);

function pngSize(buf) {
  if (buf.length < 33 || buf.toString('latin1', 12, 16) !== 'IHDR') {
    throw new Error('PNG has no valid IHDR chunk');
  }
  if (buf.toString('latin1', buf.length - 8, buf.length - 4) !== 'IEND') {
    throw new Error('PNG is truncated: no IEND chunk');
  }
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

function jpegSize(buf) {
  let pos = 2;
  while (pos + 9 < buf.length) {
    if (buf[pos] !== 0xff) { pos += 1; continue; }
    const marker = buf[pos + 1];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return [buf.readUInt16BE(pos + 7), buf.readUInt16BE(pos + 5)];
    }
    const len = buf.readUInt16BE(pos + 2);
    if (len < 2) break;
    pos += len + 2;
  }
  throw new Error('JPEG has no readable SOF dimensions');
}

const [width, height] = isPng ? pngSize(data) : jpegSize(data);
if (width > MAX_SIDE || height > MAX_SIDE) {
  throw new Error(`entry.png is ${width}x${height}, over ${MAX_SIDE}x${MAX_SIDE}`);
}

console.log(`entry.png: ${isPng ? 'PNG' : 'JPEG'} ${width}x${height}, ${data.length} bytes`);
