/**
 * @file offIcons.ts
 * @brief Draft§erve: makes the gray "off" toolbar icons from the normal ones, once per build. The black
 * square becomes #8a8a8a and the white § stays white (the user's choice A, 2026-11-02). The extension
 * only switches between the two sets of files (src/background/siteIcon.ts); nothing is drawn while
 * it runs. Uses only Node's zlib, so no image library is needed.
 */
import { readFileSync } from 'node:fs';
import { deflateSync, inflateSync } from 'node:zlib';
import type { Plugin } from 'vite';

/** @brief The gray the black part of the icon becomes. */
const GRAY = 0x8a;

/** @brief The toolbar sizes that get a gray copy. */
const SIZES = [16, 32];

/** @brief An 8-bit RGBA image. */
type Image = { width: number; height: number; data: Buffer };

/** @brief CRC-32 table for PNG chunks. */
const CRC = Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});

/**
 * @brief CRC-32 of a buffer.
 * @param buf The bytes.
 * @return The checksum.
 */
function crc32(buf: Buffer): number {
	let c = 0xffffffff;
	for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

/**
 * @brief Reads an 8-bit RGBA, non-interlaced PNG (what the icons are).
 * @param file The PNG's path.
 * @return The image.
 */
function readPng(file: string): Image {
	const buf = readFileSync(file);
	let pos = 8;
	let width = 0;
	let height = 0;
	const idat: Buffer[] = [];
	while (pos < buf.length) {
		const len = buf.readUInt32BE(pos);
		const type = buf.toString('ascii', pos + 4, pos + 8);
		const body = buf.subarray(pos + 8, pos + 8 + len);
		if (type === 'IHDR') {
			width = body.readUInt32BE(0);
			height = body.readUInt32BE(4);
			if (body[8] !== 8 || body[9] !== 6 || body[12] !== 0) throw new Error(`${file} isn't an 8-bit RGBA, non-interlaced PNG.`);
		} else if (type === 'IDAT') idat.push(body);
		pos += 12 + len;
	}
	const raw = inflateSync(Buffer.concat(idat));
	const stride = width * 4;
	const data = Buffer.alloc(stride * height);
	for (let y = 0; y < height; y++) {
		const filter = raw[y * (stride + 1)];
		const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
		for (let x = 0; x < stride; x++) {
			const a = x >= 4 ? data[y * stride + x - 4] : 0;
			const b = y > 0 ? data[(y - 1) * stride + x] : 0;
			const c = x >= 4 && y > 0 ? data[(y - 1) * stride + x - 4] : 0;
			const p = a + b - c;
			const pa = Math.abs(p - a);
			const pb = Math.abs(p - b);
			const pc = Math.abs(p - c);
			const predictor = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
			if (predictor === undefined) throw new Error(`${file} has an unknown PNG filter (${filter}).`);
			data[y * stride + x] = (line[x] + predictor) & 0xff;
		}
	}
	return { width, height, data };
}

/**
 * @brief Encodes an 8-bit RGBA PNG (no filtering).
 * @param img The image.
 * @return The PNG file's bytes.
 */
function encodePng({ width, height, data }: Image): Buffer {
	const chunk = (type: string, body: Buffer) => {
		const head = Buffer.alloc(8);
		head.writeUInt32BE(body.length, 0);
		head.write(type, 4, 'ascii');
		const crc = Buffer.alloc(4);
		crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
		return Buffer.concat([head, body, crc]);
	};
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(width, 0);
	ihdr.writeUInt32BE(height, 4);
	ihdr.set([8, 6, 0, 0, 0], 8);
	const raw = Buffer.alloc((width * 4 + 1) * height);
	for (let y = 0; y < height; y++) data.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
	return Buffer.concat([
		Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk('IHDR', ihdr),
		chunk('IDAT', deflateSync(raw)),
		chunk('IEND', Buffer.alloc(0)),
	]);
}

/**
 * @brief The gray copy: each pixel's brightness 0..255 is moved to GRAY..255, so black becomes GRAY,
 * white stays white, and the smoothed edges keep their shading. Transparency is unchanged.
 * @param img The icon.
 * @return The gray icon.
 */
function toGray({ width, height, data }: Image): Image {
	const out = Buffer.from(data);
	for (let i = 0; i < out.length; i += 4) {
		const lum = Math.round(0.299 * out[i] + 0.587 * out[i + 1] + 0.114 * out[i + 2]);
		const v = Math.round(GRAY + (lum / 255) * (255 - GRAY));
		out[i] = out[i + 1] = out[i + 2] = v;
	}
	return { width, height, data: out };
}

/**
 * @brief The Vite plugin: adds icons/icon-off-16.png and icons/icon-off-32.png to the build, made from
 * public/icons/icon-16.png and icon-32.png. A failure stops the build, with the reason.
 * @param iconsDir The folder with the normal icons.
 * @return The plugin.
 */
export function offIcons(iconsDir: string): Plugin {
	return {
		name: 'draftserve-off-icons',
		generateBundle() {
			for (const size of SIZES) {
				try {
					const gray = toGray(readPng(`${iconsDir}/icon-${size}.png`));
					this.emitFile({ type: 'asset', fileName: `icons/icon-off-${size}.png`, source: encodePng(gray) });
				} catch (e) {
					this.error(`Draft§erve couldn't make the gray ${size} px toolbar icon: ${e instanceof Error ? e.message : String(e)}`);
				}
			}
		},
	};
}
