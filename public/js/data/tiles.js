// オフライン地図(タイル)モジュール
// - タイル一覧(タイルマニフェスト)の保持とバージョン比較・更新バナー
//   一覧は公開API から配信で受け取る(取得・キャッシュは published-data.js が担い、
//   ここへは setTileManifest() で渡される)
// - 地理院タイルのダウンロード(基本/詳細、差分/全部更新)
// - タイルキャッシュ(gsi-{version})の参照・削除と、ダウンロードサイズの概算

import {
  TILE_CACHE_PREFIX, TILE_URL_BASE,
  CONCURRENCY, MAX_RETRIES, VERSION_STORAGE_KEY,
  TILE_AVG_KB_BY_Z, TILE_AVG_KB_FALLBACK,
  DOWNLOAD_DETAIL_ENABLED, DOWNLOAD_DETAIL_TAP_COUNT, DOWNLOAD_DETAIL_TAP_INTERVAL_MS
} from '../common/config.js';
import { savePackage, listPackages, clearPackages, deletePackage } from '../common/db.js';
import { logHistory } from '../common/messages.js';
import { t } from '../common/i18n.js';
import { readLocal, writeLocal } from '../common/storage.js';
import { setDetailTilesSaved } from '../map/detail-tiles.js';

// ===== 状態 =====
let manifest = null;
let downloadController = null;
let isDownloading = false;
// ダウンロードの開始から後処理(version の保存)までの間は true。
// その間に届いたタイル一覧は pendingManifest に保留し、終わってから差し替える
let tileJobActive = false;
let pendingManifest = null;
// キャッシュ済みタイルURL集合(サイズ行の「更新分」用。取り直すのは refreshDownloadInfo だけ)。
// 走査できなかったときは null にして「更新分」を出さない。
let cachedTileUrls = null;
// 「詳細な地図データ(z=18)も含める」トグルを表示しているか。一般には公開していないため、
// DOWNLOAD_DETAIL_ENABLED が false の間は隠しボタン(onSecretTap)で出すまで false。
// 一度出したら、ページを開いている間(再読み込みまで)は出したままにする
let detailRevealed = DOWNLOAD_DETAIL_ENABLED;
// 隠しボタンを続けてタップした回数と、直前のタップの時刻[ms]
let secretTapCount = 0;
let secretLastTapAt = 0;

// ===== DOM要素 =====
const el = {
  statusMessage: document.getElementById('statusMessage'),
  downloadModal: document.getElementById('downloadModal'),
  downloadSecretTap: document.getElementById('downloadSecretTap'),
  downloadDetailRow: document.getElementById('downloadDetailRow'),
  toggleDetail: document.getElementById('toggleDetail'),
  btnDownloadMap: document.getElementById('btnDownloadMap'),
  btnClearCache: document.getElementById('btnClearCache'),
  downloadVersionValue: document.getElementById('downloadVersionValue'),
  downloadSizeValue: document.getElementById('downloadSizeValue'),
  updateBanner: document.getElementById('updateBanner'),
  updateBannerMessage: document.getElementById('updateBannerMessage'),
  btnUpdateDiff: document.getElementById('btnUpdateDiff'),
  btnUpdateAll: document.getElementById('btnUpdateAll'),
  btnUpdateLater: document.getElementById('btnUpdateLater'),
  btnUpdateClose: document.getElementById('btnUpdateClose')
};

// 初期化時にダウンロード/更新バナー/オフラインのイベントを束ねて登録する
export function initTilesEvents() {
  el.btnDownloadMap.addEventListener('click', onDownloadMap);
  el.btnClearCache.addEventListener('click', onClearCache);
  // 「詳細な地図データ(z=18)も含める」トグルは、公開している(DOWNLOAD_DETAIL_ENABLED)か、
  // 隠しボタンで出したときだけ表示する。
  // 対象レイヤーが変わるとサイズも変わる(キャッシュ済み集合は取り直さない)
  el.downloadDetailRow.hidden = !detailRevealed;
  if (!detailRevealed) el.downloadSecretTap.addEventListener('click', onSecretTap);
  el.toggleDetail.addEventListener('change', updateSizeRow);
  el.btnUpdateDiff.addEventListener('click', () => runTileJob(() => startManifestUpdate('diff')));
  el.btnUpdateAll.addEventListener('click', () => runTileJob(() => startManifestUpdate('all')));
  el.btnUpdateLater.addEventListener('click', hideUpdateBanner);
  el.btnUpdateClose.addEventListener('click', hideUpdateBanner);
  window.addEventListener('offline', handleOffline);
}

// ===== マニフェストの受け取り / バージョン比較 =====
// 配信データ(published-data.js)から渡される。オフラインでは前回取得分が渡る。
// 起動時のほか、起動時画面のボタンをタップしたときの更新版の確認でも届く。
// ダウンロード中に差し替えると、古い一覧で取ったタイルに新しい version を付けて
// 保存してしまう(以後、更新バナーが出ず不足に気づけない)ため、終わるまで保留する。
export function setTileManifest(data) {
  if (tileJobActive) {
    pendingManifest = data;
    return;
  }
  manifest = data;
}

// ダウンロード(後処理まで)を1件ずつ走らせ、終わったら保留中の一覧へ差し替える
async function runTileJob(fn) {
  if (tileJobActive) return;
  tileJobActive = true;
  try {
    await fn();
  } finally {
    tileJobActive = false;
    if (pendingManifest) {
      manifest = pendingManifest;
      pendingManifest = null;
      evaluateManifestVersion();
    }
  }
}

// 現在のマニフェスト version(無ければ null)
export function getManifestVersion() {
  return (manifest && manifest.version != null) ? String(manifest.version) : null;
}

// 端末にタイルを保存したときの version(未ダウンロードなら null)
export function getSavedManifestVersion() {
  return readLocal(VERSION_STORAGE_KEY);
}

function saveManifestVersion() {
  const version = getManifestVersion();
  if (version !== null) writeLocal(VERSION_STORAGE_KEY, version);
}

// 保存済み version とマニフェスト version を比較し、不一致なら更新バナーを表示
export function evaluateManifestVersion() {
  if (isDownloading) return;
  const latest = getManifestVersion();
  if (latest === null) return;
  const saved = getSavedManifestVersion();
  if (!saved) return; // 初回ユーザーは起動時画面の「地図データのダウンロード」から誘導する
  if (latest !== saved) {
    showUpdateBanner();
  } else {
    hideUpdateBanner();
  }
}

function showUpdateBanner() {
  const version = getManifestVersion();
  if (version === null) return;
  el.updateBannerMessage.textContent = t('banner.tilesUpdated', { version });
  el.updateBanner.hidden = false;
}

function hideUpdateBanner() {
  el.updateBanner.hidden = true;
}

// ===== ジョブ構築 =====
// 指定レイヤーキー群のタイルを取得ジョブ配列に展開する。
// layerKeys を省略するとマニフェストの全レイヤーを対象にする。
function buildJobs(layerKeys) {
  const jobs = [];
  if (!manifest || !manifest.layers) return jobs;
  const keys = layerKeys || Object.keys(manifest.layers);
  for (const key of keys) {
    const layer = manifest.layers[key];
    if (!layer) continue;
    for (const [x, y] of layer.tiles) {
      jobs.push({ z: layer.z, x, y, layerKey: key });
    }
  }
  return jobs;
}

function tileUrl(job) {
  return `${TILE_URL_BASE}/${job.z}/${job.x}/${job.y}.png`;
}

// ===== タイルキャッシュ名解決 =====
// 現マニフェストの version に対応する書込先キャッシュ名(version 不明時は null)
function currentTileCacheName() {
  const version = getManifestVersion();
  return version === null ? null : TILE_CACHE_PREFIX + version;
}

// 既存の全タイルキャッシュ名(過去 version 含む)
async function listTileCacheNames() {
  const keys = await caches.keys();
  return keys.filter((k) => k.startsWith(TILE_CACHE_PREFIX));
}

// 全 gsi-* キャッシュにキャッシュ済みのURL集合
async function getCachedTileUrlSet() {
  const set = new Set();
  for (const name of await listTileCacheNames()) {
    const cache = await caches.open(name);
    const keys = await cache.keys();
    for (const req of keys) set.add(req.url);
  }
  return set;
}

// ===== ダウンロードモーダル =====
export function openDownloadModal() {
  el.downloadModal.hidden = false;
  refreshDownloadInfo();
}

// 隠しボタン(ダウンロード画面の説明文の上に重ねた透明な領域)のタップ。
// 続けて DOWNLOAD_DETAIL_TAP_COUNT 回タップしたら「詳細な地図データ(z=18)も含める」トグルを出す。
// 前のタップから DOWNLOAD_DETAIL_TAP_INTERVAL_MS を超えて空いたら1回目から数え直す
function onSecretTap() {
  if (detailRevealed) return;
  const now = Date.now();
  secretTapCount = (now - secretLastTapAt <= DOWNLOAD_DETAIL_TAP_INTERVAL_MS) ? secretTapCount + 1 : 1;
  secretLastTapAt = now;
  if (secretTapCount < DOWNLOAD_DETAIL_TAP_COUNT) return;
  detailRevealed = true;
  el.downloadDetailRow.hidden = false;
}

// 「詳細な地図データ(z=18)も含める」トグルで決まるダウンロード対象レイヤー。
// Off(既定) → z14〜17(基本)、On → z14〜18(詳細を含む)。トグルを出していない間は常に z14〜17。
// 端末に保存済みのタイルは取り直さない(runJobs)ため、z14〜17 をダウンロード済みなら
// On で取りに行くのは z18 の分だけになる
const BASE_LAYER_KEYS = ['z14_default', 'z15_default', 'z16_default', 'z17_default'];
const DETAIL_LAYER_KEY = 'z18_optional';

function isDetailSelected() {
  return detailRevealed && el.toggleDetail.checked;
}

function selectedLayerKeys() {
  return isDetailSelected()
    ? [...BASE_LAYER_KEYS, DETAIL_LAYER_KEY]
    : [...BASE_LAYER_KEYS];
}

// 更新バナー(差分のみ更新 / すべて更新)の対象レイヤー。
// Z=18 を公開しているときはマニフェストの全レイヤー(null)、公開していない間は z14〜17 のみ
// (隠しボタンで Z=18 をダウンロードした端末も、z18 は更新しない。保存済みのタイルはそのまま使える)
function updatableLayerKeys() {
  return DOWNLOAD_DETAIL_ENABLED ? null : [...BASE_LAYER_KEYS];
}

async function onDownloadMap() {
  await runTileJob(() => startDownload(selectedLayerKeys()));
}

// ダウンロード・更新を始められるか(一覧を受け取っていて、実行中でない)。
// 一覧にレイヤー情報が無いときはステータス行で知らせる
function canStartTileJob() {
  if (!manifest || isDownloading) return false;
  if (!manifest.layers) {
    setStatus(t('download.noLayers'), 'error');
    return false;
  }
  return true;
}

// ダウンロード・更新の結果を、ステータス行(短い文言)とメッセージ履歴(後から読んで分かる文言)に出す。
// params は両方の文言の埋め込みをまとめて渡す(使わない値は無視される)
function reportTileJob(level, statusKey, logKey, params) {
  setStatus(t(statusKey, params), level);
  logHistory(t(logKey, params), level);
}

// ダウンロード・更新の後処理: 画面の表示を最新にし、保存領域の永続化を依頼する
// (途中で止めた・一部失敗した場合も、取れたタイルは保存されているため依頼する)
async function finishTileJob() {
  await refreshDownloadInfo();
  await requestPersistentStorage();
  await syncDetailTilesSaved();
}

// 詳細な地図データ(z18)を端末に保存済みかを地図に知らせる(map/detail-tiles.js。オフラインで z18 を
// 表示できるかの判断に使う)。保存済みとみなすのは、z18 のダウンロードを最後まで終えた記録
// (ダウンロード履歴)があるとき(途中で止めたときは記録が残らない)。
// 起動時(app.js)と、ダウンロード・更新・削除の後に呼ぶ
export async function syncDetailTilesSaved() {
  try {
    const records = await listPackages();
    setDetailTilesSaved(records.some((r) => r?.layerKey === DETAIL_LAYER_KEY));
  } catch (err) {
    console.warn('詳細な地図データの保存状況の確認に失敗:', err);
  }
}

async function startDownload(layerKeys) {
  if (!canStartTileJob()) return;

  const jobs = buildJobs(layerKeys);
  if (jobs.length === 0) {
    setStatus(t('download.noTargets'), 'warning');
    return;
  }

  hideUpdateBanner();
  setStatus(t('download.started', { n: jobs.length }), '');

  const result = await runJobs(jobs);

  const { completed, total } = result;
  const failed = result.failed.length;
  if (result.aborted) {
    reportTileJob('warning', 'download.abortedStatus', 'download.abortedLog', { completed, total, failed });
    evaluateManifestVersion();
  } else {
    // packageId は「バージョン + レイヤー」で決定的にする。
    // 同じバージョンで同レイヤーを再ダウンロードしても upsert になり、履歴が重複しない。
    const version = getManifestVersion() ?? 'unknown';
    for (const key of layerKeys) {
      const layer = manifest.layers[key];
      if (!layer) continue;
      const layerFailed = result.failed.filter(([z]) => z === layer.z);
      await savePackage({
        packageId: `${version}-${key}`,
        version,
        layerKey: key,
        downloadedAt: new Date().toISOString(),
        tileCount: layer.tile_count,
        failedTiles: layerFailed
      });
    }
    if (failed > 0) {
      reportTileJob('warning', 'download.doneWithFailures', 'download.doneWithFailuresLog', { failed });
      evaluateManifestVersion();
    } else {
      reportTileJob('success', 'download.done', 'download.doneLog');
      // 地図のバージョンは詳細地図データの有無とは無関係なので、選んだ対象を
      // 取り切れた時点で保存する(基本レイヤーだけのダウンロードでも確定する)
      saveManifestVersion();
      evaluateManifestVersion();
    }
  }

  await finishTileJob();
}

// ===== マニフェスト更新DL(差分 / 全部) =====
// 更新バナーのボタンからのみ呼ばれる(モジュール内で完結)
async function startManifestUpdate(mode) {
  if (!canStartTileJob()) return;

  const allJobs = buildJobs(updatableLayerKeys());
  let jobs = allJobs;
  let overwrite = false;

  if (mode === 'diff') {
    try {
      const cachedUrls = await getCachedTileUrlSet();
      jobs = allJobs.filter((j) => !cachedUrls.has(tileUrl(j)));
    } catch (err) {
      setStatus(t('download.cacheReadFailed', { message: err.message }), 'error');
      return;
    }
  } else if (mode === 'all') {
    overwrite = true;
  }

  hideUpdateBanner();

  if (jobs.length === 0) {
    reportTileJob('success', 'download.upToDate', 'download.upToDateLog');
    saveManifestVersion();
    await refreshDownloadInfo();
    return;
  }

  // 進捗表示のためダウンロードモーダルを開く
  openDownloadModal();

  // 呼び名(差分更新/全部更新)は全文キーの {label} に埋め込む(日英で語順が変わるため)
  const label = t(mode === 'diff' ? 'download.diffLabel' : 'download.allLabel');
  setStatus(t('download.updateStarted', { label, n: jobs.length }), '');

  const result = await runJobs(jobs, { overwrite });
  const { completed, total } = result;
  const failed = result.failed.length;

  if (result.aborted) {
    reportTileJob('warning', 'download.abortedStatus', 'download.updateAbortedLog', { label, completed, total, failed });
    showUpdateBanner();
  } else if (failed > 0) {
    reportTileJob('warning', 'download.updateDoneWithFailures', 'download.updateDoneWithFailuresLog', { label, failed });
    showUpdateBanner();
  } else {
    reportTileJob('success', 'download.updateDone', 'download.updateDoneLog', { label });
    saveManifestVersion();
  }

  await finishTileJob();
}

// ===== ジョブ実行(共通ワーカーループ) =====
async function runJobs(jobs, { overwrite = false } = {}) {
  const writeCacheName = currentTileCacheName();
  if (!writeCacheName) {
    setStatus(t('download.noVersion'), 'error');
    return { aborted: true, completed: 0, failed: [], total: jobs.length };
  }

  isDownloading = true;
  downloadController = new AbortController();

  setDownloadButtonsDisabled(true);

  let completed = 0;
  const failed = [];
  const queueIndex = { i: 0 };

  // 書込先は現 version のキャッシュ。重複判定は全 gsi-* を横断。
  const writeCache = await caches.open(writeCacheName);
  const readCaches = [];
  for (const name of await listTileCacheNames()) {
    readCaches.push(await caches.open(name));
  }

  async function isAlreadyCached(url) {
    for (const c of readCaches) {
      const hit = await c.match(url);
      if (hit) return true;
    }
    return false;
  }

  async function worker() {
    while (true) {
      if (downloadController.signal.aborted) return;

      const i = queueIndex.i++;
      if (i >= jobs.length) return;

      const job = jobs[i];
      const url = tileUrl(job);

      let ok = false;
      if (!overwrite && (await isAlreadyCached(url))) {
        ok = true;
      } else {
        ok = await fetchAndCacheTile(writeCache, url, downloadController.signal);
      }
      if (!ok) failed.push([job.z, job.x, job.y]);
      completed++;
      if (completed === 1 || completed % 50 === 0 || completed === jobs.length) {
        setStatus(t('download.progress', { completed, total: jobs.length }), '');
      }
    }
  }

  const workers = Array.from({ length: CONCURRENCY }, () => worker());
  await Promise.all(workers);

  const aborted = downloadController.signal.aborted;
  isDownloading = false;
  setDownloadButtonsDisabled(false);

  return { aborted, completed, failed, total: jobs.length };
}

async function fetchAndCacheTile(cache, url, signal) {
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    if (signal.aborted) return false;
    try {
      const res = await fetch(url, { signal, cache: 'no-store' });
      if (res.status === 403 || res.status === 429) {
        await sleep((2 ** attempt) * 1000);
        continue;
      }
      if (!res.ok) return false;
      await cache.put(url, res);
      return true;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      if (attempt < MAX_RETRIES - 1) {
        await sleep((2 ** attempt) * 1000);
        continue;
      }
      return false;
    }
  }
  return false;
}

// ネットワーク切断時、ダウンロード中なら警告を表示する
function handleOffline() {
  if (isDownloading) {
    setStatus(t('download.offlineWarning'), 'warning');
  }
}

// ===== 保存領域の永続化 =====
// 保存したタイルが、端末の空き容量が少なくなったときにブラウザ・OS の判断で消されないよう、
// このサイトの保存領域を「永続」扱いにするよう依頼する(navigator.storage.persist)。
// 許可するかはブラウザが決める(ホーム画面に追加したアプリは許可されやすい)。
// 許可されなくても動作は変わらない(空き不足時に消される可能性が残るだけ)。
// タイルが保存されているときだけ依頼する。Firefox は許可を尋ねるため、保存するものが無いうちには
// 尋ねない。呼ぶのはダウンロード・更新の後と、起動時(ダウンロード済みの端末にも適用するため)。
// 写真(photos.js)を保存したときも呼ぶ。そのときはタイルが無くても依頼する(hasPhotos)。
// 許可されたときだけメッセージ履歴に残す(拒否は起動のたびに依頼し直すため、残すと履歴が埋まる)。
export async function requestPersistentStorage({ hasPhotos = false } = {}) {
  try {
    if (!navigator.storage?.persist || !navigator.storage?.persisted) return;
    if (await navigator.storage.persisted()) return;
    if (!hasPhotos && (await listTileCacheNames()).length === 0) return;
    if (await navigator.storage.persist()) {
      logHistory(t('download.persistGranted'), 'success');
    } else {
      console.info('保存領域の永続化は許可されませんでした(空き容量が少ないときに消される場合があります)');
    }
  } catch (err) {
    console.warn('保存領域の永続化の依頼に失敗:', err);
  }
}

// ===== キャッシュ削除 =====
async function onClearCache() {
  if (isDownloading) {
    setStatus(t('download.cannotClearWhileDownloading'), 'warning');
    return;
  }
  if (!confirm(t('download.clearConfirm'))) return;

  try {
    for (const name of await listTileCacheNames()) {
      await caches.delete(name);
    }
    await clearPackages();
    writeLocal(VERSION_STORAGE_KEY, null);
    setDetailTilesSaved(false);
    hideUpdateBanner();
    setStatus(t('download.cleared'), 'success');
    await refreshDownloadInfo();
  } catch (err) {
    setStatus(t('download.clearFailed', { message: err.message }), 'error');
  }
}

// 旧形式の packageId(layerKey-timestamp)を一度きり整理する。
// 同一バージョン×同レイヤーで複数行できないように、最新の downloadedAt を残して残りを削除。
export async function migrateLegacyPackages() {
  try {
    const records = await listPackages();
    if (records.length === 0) return;

    // 旧形式: packageId が "...-<13桁以上のタイムスタンプ>" で終わる
    const legacyRe = /-\d{13,}$/;

    // 「layerKey ごとに最新の 1 件を残し、旧形式の残りを削除」
    const byLayer = new Map();
    for (const r of records) {
      if (!r || !r.layerKey) continue;
      if (!byLayer.has(r.layerKey)) byLayer.set(r.layerKey, []);
      byLayer.get(r.layerKey).push(r);
    }
    for (const list of byLayer.values()) {
      list.sort((a, b) => String(b.downloadedAt).localeCompare(String(a.downloadedAt)));
      // 先頭(最新)以外で旧形式のものは削除
      for (let i = 1; i < list.length; i++) {
        if (legacyRe.test(list[i].packageId)) {
          await deletePackage(list[i].packageId);
        }
      }
    }
  } catch (err) {
    console.warn('旧ダウンロード履歴の整理に失敗:', err);
  }
}

// ===== バージョン行・サイズ行 =====
// ダウンロードモーダルの表示を最新にする。キャッシュ済みタイルの走査は重いので
// ここでだけ行い、詳細トグルの切替(updateSizeRow)では走査済みの集合を使い回す。
async function refreshDownloadInfo() {
  updateVersionRow();
  try {
    cachedTileUrls = await getCachedTileUrlSet();
  } catch {
    // 走査できないときは「更新分」を出さず、合計だけを表示する
    cachedTileUrls = null;
  }
  updateSizeRow();
}

// 端末に保存済みの版と配信中の最新版を、状態別に表示する。
// 未ダウンロード / 最新 / 更新あり の3状態で文言を変え、更新があるときだけ色を付ける。
function updateVersionRow() {
  const saved = getSavedManifestVersion();
  const latest = getManifestVersion();
  const target = el.downloadVersionValue;

  target.classList.remove('is-update');

  if (!latest) {
    // 配信中の一覧をまだ受け取れていない(オフラインでの初回起動など)
    target.textContent = saved || t('download.notDownloaded');
    return;
  }
  if (!saved) {
    target.textContent = `${t('download.notDownloaded')} ⇒ ${latest}`;
    target.classList.add('is-update');
    return;
  }
  if (saved === latest) {
    target.textContent = t('download.versionUpToDate', { version: latest });
    return;
  }
  target.textContent = `${saved} ⇒ ${latest}`;
  target.classList.add('is-update');
}

// ダウンロード対象(選択中レイヤー)のサイズと、まだ端末に無い分(更新分)の概算を表示する。
// サイズ＝更新分(未ダウンロード)のときは同じ数値が並ぶだけなのでサイズのみを出す。
// Z=18 を含めるトグルがオンのときは、まだ端末に無い分を「追加分」と呼ぶ
// (z18 は初めて取りに行く分で、「更新」ではないため)。
function updateSizeRow() {
  const jobs = buildJobs(selectedLayerKeys());
  if (jobs.length === 0) {
    el.downloadSizeValue.textContent = '-';
    return;
  }

  const size = formatMB(estimateMB(jobs));
  const pending = cachedTileUrls
    ? jobs.filter((job) => !cachedTileUrls.has(tileUrl(job)))
    : jobs;

  const detail = isDetailSelected();
  if (pending.length === jobs.length) {
    el.downloadSizeValue.textContent = t('download.size', { size });
  } else if (pending.length === 0) {
    el.downloadSizeValue.textContent = t(detail ? 'download.sizeNoAddition' : 'download.sizeNoDelta', { size });
  } else {
    el.downloadSizeValue.textContent = t(detail ? 'download.sizeWithAddition' : 'download.sizeWithDelta', {
      size, delta: formatMB(estimateMB(pending))
    });
  }
}

// ジョブ配列の合計サイズ(MB)。z 別の実測平均で積み上げる(→ config.js の TILE_AVG_KB_BY_Z)
function estimateMB(jobs) {
  let kb = 0;
  for (const job of jobs) {
    kb += TILE_AVG_KB_BY_Z[job.z] ?? TILE_AVG_KB_FALLBACK;
  }
  return kb / 1024;
}

function formatMB(mb) {
  return mb.toFixed(1);
}

// ===== ステータス表示 =====
// ダウンロードモーダルのステータス行を更新する(履歴には残さない)
export function setStatus(text, level) {
  el.statusMessage.textContent = text;
  el.statusMessage.className = 'status-message';
  if (level) el.statusMessage.classList.add(level);
}

function setDownloadButtonsDisabled(disabled) {
  el.btnDownloadMap.disabled = disabled;
  el.btnClearCache.disabled = disabled;
  // 実行中に対象が変わるとサイズ行と実際に走っている内容が食い違うため止める
  el.toggleDetail.disabled = disabled;
  el.btnUpdateDiff.disabled = disabled;
  el.btnUpdateAll.disabled = disabled;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
