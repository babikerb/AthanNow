#!/usr/bin/env node
/**
 * Fetches sherpa-onnx (Apache-2.0) for iOS: the runtime the recitation-mic module hears recitation with.
 * The xcframework is 88 MB unzipped, so it isn't kept in git; it is downloaded from sherpa-onnx's own
 * GitHub release, checked against its published SHA-256, and unpacked into
 * modules/recitation-mic/ios/Frameworks, where RecitationMic.podspec picks it up.
 *
 * Runs on npm install (postinstall), but only where iOS is built: on EAS Build, or on a Mac. Anywhere
 * else it does nothing. `node scripts/fetch-sherpa-onnx.mjs --force` fetches it regardless.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = '2.0.3';
const URL = `https://github.com/k2-fsa/sherpa-onnx/releases/download/xcframework/sherpa-onnx-v${VERSION}-ios-shared-onnxruntime-static.xcframework.zip`;
const SHA256 = '6e35088e42c7ccbacea6377d198cca5e0e05262b11f17c9225af445a5bbb5c5e';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'modules', 'recitation-mic', 'ios', 'Frameworks');
const framework = join(dir, 'SherpaOnnxC.xcframework');
const stamp = join(dir, `.sherpa-onnx-${VERSION}`);

const force = process.argv.includes('--force');
const buildsIos = process.env.EAS_BUILD === 'true' || process.platform === 'darwin';
if (!force && !buildsIos) process.exit(0);
if (existsSync(framework) && existsSync(stamp)) process.exit(0);

console.log(`sherpa-onnx ${VERSION} for iOS: downloading`);
const res = await fetch(URL);
if (!res.ok) throw new Error(`sherpa-onnx download failed: HTTP ${res.status}`);
const zip = Buffer.from(await res.arrayBuffer());
const got = createHash('sha256').update(zip).digest('hex');
if (got !== SHA256) throw new Error(`sherpa-onnx download doesn't match its checksum (${got})`);

rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const file = join(dir, 'sherpa-onnx.zip');
writeFileSync(file, zip);
// unzip on macOS (EAS); tar (bsdtar) reads zips on Windows 10 and later.
if (process.platform === 'win32') execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', file, '-C', dir], { stdio: 'inherit' });
else execFileSync('unzip', ['-q', file, '-d', dir], { stdio: 'inherit' });
rmSync(file);
if (!existsSync(framework)) throw new Error('sherpa-onnx zip did not contain SherpaOnnxC.xcframework');
writeFileSync(stamp, URL + '\n');
console.log(`sherpa-onnx ${VERSION} for iOS: ready`);
