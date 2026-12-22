// 確認用のローカルサーバー(公開せずに、まだ公開していないデータで minoh-hiking の動作を PC で確かめる)
//
// 使い方:
//   npm run dev:local -- --mapdata <MapPublisher の「公開せずに出力」で保存したファイル>
//   node scripts/dev-server.mjs [--port 8123] [--mapdata <file>] [--closures <file>] [--tiles <file>]
//
// - public/ を http://localhost:<port>/ で配信する。待ち受けるのはこの PC の中(127.0.0.1)だけで、
//   Wi-Fi でつながった他の機器からは開けない。
// - アプリは localhost で開くと、公開データを同じオリジンの /api から読む(public/js/common/config.js の
//   PUBLISH_API_BASE)。このサーバーは /api を次のように返すため、指定したファイルの内容がそのまま画面に出る。
//   - ファイルを指定したデータセット: そのファイル。公開API と同じ検証(api/_lib/validate.js)をかけて結果を
//     表示し、公開API が保存するのと同じ形(version・updatedAt を付けた本体)で返す
//   - 指定しなかったデータセット: 本番の公開API から GET で中継する(読むだけ)
// - POST(公開)は受け付けず、本番へも送らない(405)。本番の公開データには何も書き込まない。
//
// 手元のファイルの version には「-dev.<内容のハッシュ>」を付けて返す。アプリは version が変わったときだけ
// 本体を取り直すため、公開予定の同じ番号のまま出力し直したファイルにも気づけるようにする
// (アプリの「バージョン情報」にもこの値が出るので、手元のデータを表示していることが分かる)。
//
// ⚠ vercel dev や Preview デプロイに向けて MapPublisher から公開してはいけない。公開API の保存先
//   (Vercel Blob。BLOB_READ_WRITE_TOKEN)は本番と共通のことが多く、本番の公開データを書き換えてしまう。

import http from 'node:http';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseArgs } from 'node:util';
import { DATASETS } from '../api/_lib/datasets.js';
import { validateGeoJSON } from '../api/_lib/validate.js';
import { isValidVersion } from '../api/_lib/version.js';

// 本番の公開API(public/js/common/config.js の PUBLISH_API_ORIGIN と同じ)。GET でしか使わない
const PRODUCTION_API = 'https://minoh-hiking.vercel.app/api';
const PROXY_TIMEOUT_MS = 15 * 1000;
const HOST = '127.0.0.1';
const DEFAULT_PORT = 8123;
const publicDir = path.resolve(import.meta.dirname, '..', 'public');

const USAGE = `使い方: node scripts/dev-server.mjs [--port <番号>] [--mapdata <file>] [--closures <file>] [--tiles <file>]
  --port      待ち受けるポート(既定 ${DEFAULT_PORT})
  --mapdata   地図データ(緊急ポイント・ルート・スポット)として返すファイル
  --closures  通行止め・通行困難地点として返すファイル
  --tiles     地図タイルのダウンロード領域として返すファイル
  ファイルを指定しなかったデータは、本番の公開API から読んで返します(読むだけ)。`;

// ===== 引数 =====
let args;
try {
  ({ values: args } = parseArgs({
    options: {
      port: { type: 'string' },
      mapdata: { type: 'string' },
      closures: { type: 'string' },
      tiles: { type: 'string' },
      help: { type: 'boolean', short: 'h' }
    }
  }));
} catch (err) {
  console.error(`引数が正しくありません: ${err.message}`);
  console.error(USAGE);
  process.exit(1);
}
if (args.help) {
  console.log(USAGE);
  process.exit(0);
}

const port = args.port === undefined ? DEFAULT_PORT : Number(args.port);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`--port には 1〜65535 の番号を指定してください: ${args.port}`);
  process.exit(1);
}

// データセット名 → 手元のファイルの絶対パス(指定したものだけ)
const localFiles = {};
for (const key of Object.keys(DATASETS)) {
  if (args[key] !== undefined) localFiles[key] = path.resolve(args[key]);
}

// ===== 手元のファイル =====
// publish.js と同じ組み立て・数え方(publish.js は @vercel/blob を読み込むため、ここでは取り込まない)
function buildBody(dataset, input, version, updatedAt) {
  if (dataset.buildBody) return dataset.buildBody(input, version, updatedAt);
  return { type: 'FeatureCollection', version, updatedAt, features: input.features };
}

function countOf(dataset, input) {
  if (dataset.countOf) return dataset.countOf(input);
  return Array.isArray(input?.features) ? input.features.length : 0;
}

// 検証結果を表示したファイルの内容(データセット名 → ハッシュ)。同じ内容で何度も表示しない
const reportedHash = {};

// 手元のファイルを読み、公開API が保存するのと同じ形にして返す: { body, entry }。
// 出力し直したファイルをすぐ反映するため、要求のたびに読み直す。
// 公開API の検証で不合格になる内容でも、形が組み立てられる限りは返す(表示の確認はできるため)。
// 読めない・JSON でない・形が違う(features が無い等)ときは例外を投げる
async function loadLocal(key) {
  const dataset = DATASETS[key];
  const file = localFiles[key];
  const [text, stat] = await Promise.all([fsp.readFile(file, 'utf8'), fsp.stat(file)]);
  let input;
  try {
    input = JSON.parse(text.replace(/^﻿/, ''));
  } catch (err) {
    throw new Error(`${file} を JSON として読めません: ${err.message}`);
  }

  const problems = [];
  if (!isValidVersion(input?.version)) {
    problems.push(`version が yyyy.nn 形式ではありません(${input?.version ?? '未設定'})`);
  }
  const invalid = (dataset.validate ?? validateGeoJSON)(input, dataset);
  if (invalid) problems.push(invalid);

  const shapeOk = dataset.buildBody
    ? !!input && typeof input.layers === 'object' && input.layers !== null
    : Array.isArray(input?.features);
  if (!shapeOk) throw new Error(`${file} は配信できる形ではありません: ${invalid || '形式が違います'}`);

  const hash = crypto.createHash('sha1').update(text).digest('hex').slice(0, 8);
  const baseVersion = isValidVersion(input.version) ? input.version : 'local';
  const version = `${baseVersion}-dev.${hash}`;
  const updatedAt = stat.mtime.toISOString();
  const count = countOf(dataset, input);

  if (reportedHash[key] !== hash) {
    const isUpdate = key in reportedHash;
    reportedHash[key] = hash;
    reportLocal(key, file, input.version, version, count, problems, isUpdate);
  }
  return { body: buildBody(dataset, input, version, updatedAt), entry: { version, updatedAt, count } };
}

function reportLocal(key, file, fileVersion, version, count, problems, isUpdate) {
  const head = isUpdate ? `  ${key}: 手元のファイルが変わりました` : `  ${key}: 手元のファイル`;
  console.log(`${head} ${file}`);
  console.log(`      version ${fileVersion ?? '(なし)'} → アプリには ${version} として返します(${count} 件)`);
  if (problems.length === 0) {
    console.log('      公開API と同じ検証: 合格');
  } else {
    for (const p of problems) console.warn(`      ⚠ 公開API と同じ検証で不合格になります: ${p}`);
  }
}

// ===== 応答 =====
function send(res, req, status, body, contentType, headers = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
    ...headers
  });
  res.end(req.method === 'HEAD' ? undefined : buf);
}

function sendJson(res, req, status, obj) {
  send(res, req, status, JSON.stringify(obj), 'application/json; charset=utf-8');
}

// ===== 公開API(/api/*) =====
function fetchProduction(name) {
  return fetch(`${PRODUCTION_API}/${name}`, { signal: AbortSignal.timeout(PROXY_TIMEOUT_MS) });
}

async function handleApi(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    console.warn(`[api] ${req.method} ${pathname} は受け付けません(本番へも送りません)`);
    sendJson(res, req, 405, { error: '確認用サーバーでは公開できません(GET だけを受け付けます)' });
    return;
  }
  const name = pathname.slice('/api/'.length);
  if (name === 'manifest') {
    sendJson(res, req, 200, await buildManifest());
    return;
  }
  const dataset = DATASETS[name];
  if (!dataset) {
    sendJson(res, req, 404, { error: 'Not Found' });
    return;
  }
  if (localFiles[name]) {
    const { body } = await loadLocal(name);
    send(res, req, 200, JSON.stringify(body), dataset.contentType ?? 'application/geo+json; charset=utf-8');
    return;
  }
  await proxyProduction(req, res, name);
}

// version 一覧: 本番の一覧に、手元のファイルのものを上書きして返す。
// 本番に届かないときは手元のファイルの分だけ返す(他のデータはアプリがキャッシュのまま表示する)
async function buildManifest() {
  let manifest = {};
  try {
    const upstream = await fetchProduction('manifest');
    if (upstream.ok) manifest = await upstream.json();
  } catch (err) {
    console.warn('[api] 本番の /api/manifest を取得できませんでした:', err.message);
  }
  if (!manifest || typeof manifest !== 'object') manifest = {};
  for (const key of Object.keys(localFiles)) {
    manifest[key] = (await loadLocal(key)).entry;
  }
  return manifest;
}

async function proxyProduction(req, res, name) {
  let upstream;
  try {
    upstream = await fetchProduction(name);
  } catch (err) {
    console.warn(`[api] 本番の /api/${name} を取得できませんでした:`, err.message);
    sendJson(res, req, 502, { error: '本番の公開API に接続できませんでした' });
    return;
  }
  const body = Buffer.from(await upstream.arrayBuffer());
  send(res, req, upstream.status, body, upstream.headers.get('content-type') || 'application/json; charset=utf-8');
}

// ===== public/ の配信 =====
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

async function isFile(p) {
  try {
    return (await fsp.stat(p)).isFile();
  } catch {
    return false;
  }
}

// URL のパスを public/ のファイルに対応させる。フォルダは index.html を、拡張子の無いパスは .html も探す
// (vercel.json の cleanUrls と同じ)。public/ の外を指すパス(.. など)は扱わない
async function resolveStatic(pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const target = path.resolve(publicDir, `.${rel}`);
  if (target !== publicDir && !target.startsWith(publicDir + path.sep)) return null;
  const candidates = [target, path.join(target, 'index.html')];
  if (!path.extname(target)) candidates.push(`${target}.html`);
  for (const candidate of candidates) {
    if (await isFile(candidate)) return candidate;
  }
  return null;
}

async function handleStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    send(res, req, 405, 'Method Not Allowed', 'text/plain; charset=utf-8');
    return;
  }
  const file = await resolveStatic(pathname);
  if (!file) {
    // shell-revisions.json(デプロイ時に生成)もここに来る。Service Worker は無くても動く
    send(res, req, 404, 'Not Found', 'text/plain; charset=utf-8');
    return;
  }
  // 書き換えたファイルがすぐ反映されるよう、ブラウザには毎回確かめさせる
  const headers = { 'Cache-Control': 'no-cache' };
  if (path.basename(file) === 'service-worker.js') {
    // vercel.json と同じ
    headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
    headers['Service-Worker-Allowed'] = '/';
  }
  send(res, req, 200, await fsp.readFile(file), MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', headers);
}

// ===== 起動 =====
const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const handler = pathname === '/api' || pathname.startsWith('/api/') ? handleApi : handleStatic;
  handler(req, res, pathname).catch((err) => {
    console.error(`[dev-server] ${req.method} ${pathname} の応答を作れませんでした:`, err.message);
    if (!res.headersSent) sendJson(res, req, 500, { error: err.message });
    else res.end();
  });
});

console.log('公開データ:');
for (const key of Object.keys(DATASETS)) {
  if (!localFiles[key]) {
    console.log(`  ${key}: 本番の公開API から読んで返します(読むだけ)`);
    continue;
  }
  try {
    await loadLocal(key);
  } catch (err) {
    console.error(`  ${key}: ${err.code === 'ENOENT' ? `ファイルがありません: ${localFiles[key]}` : err.message}`);
    process.exit(1);
  }
}

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`ポート ${port} は使用中です。--port で別の番号を指定してください`);
  } else {
    console.error(err);
  }
  process.exit(1);
});

server.listen(port, HOST, () => {
  console.log('');
  console.log(`確認用サーバーを起動しました: http://localhost:${port}/`);
  console.log('  この PC の中からだけ開けます。止めるときは Ctrl+C');
  console.log('  公開(POST)は受け付けません。本番の公開データには何も書き込みません');
  console.log('  ファイルを出力し直したら、アプリを再読み込みするか、起動時画面のボタンを押してください');
});
