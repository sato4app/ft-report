// 写真モジュール(「写真を撮影」で撮った写真の保持・地図への表示・端末への保存)
// - 写真はアプリの中(IndexedDB の photos ストア)にだけ保存する。端末の写真アプリには残らない。
// - 写真は移動経路とは別に扱う。経路の記録・読み込み・クリアでは触らず、写真の「クリア」でだけ消す。
//   ただし移動経路の記録中に撮った写真は、撮影地点の記録点に写真の名前を付ける(photo-ui.js)ため、
//   名前の変更・1枚の削除はその記録点の名前にも反映する(track.js の renameTrackPoint)。
// - 地図には撮影地点にカメラの印を出し、押すと写真の表示(photo-view.js。名前の変更)を開く。
// 撮影は camera.js、KMZ の出力・読み込みは kmz.js、画面の操作は photo-ui.js / photo-view.js が担う。
import * as L from 'leaflet';
import { getMap, fitMapToLatLngs } from '../map/map.js';
import { buildMarkerIcon } from '../map/marker-icons.js';
import { savePhotoRecord, listPhotoRecords, clearPhotoRecords, deletePhotoRecord } from '../common/db.js';
import { PHOTO_MAX_COUNT, PHOTO_MAX_EDGE_PX, PHOTO_JPEG_QUALITY, PHOTOS_UNEXPORTED_KEY } from '../common/config.js';
import { requestPersistentStorage } from '../data/tiles.js';
import { readLocal, writeLocal } from '../common/storage.js';
import { drawToJpeg } from '../common/utils.js';
import { renameTrackPoint } from '../track/track.js';

// 写真の一覧(撮影・読み込みの順)。各要素は次の形: {
//   id:               保存のキー(撮影時刻 + 乱数)
//   name:             名前(既定は「写真n」。写真の表示で変更できる)
//   timeMs:           撮影日時(ms。他のアプリの KMZ から読んだもので不明なら null)
//   lat, lng:         撮影位置
//   blob:             画像(JPEG)
//   trackPointTimeMs: 移動経路の記録中に撮ったとき、撮影地点として経路に入れた記録点の記録時刻
//                     (それ以外は null)。名前の変更・削除で、その記録点を探すのに使う
//   marker:           地図上のカメラの印(保存はしない)
// }
let photos = [];
let onPhotoClick = null;    // 印が押されたとき(写真の表示を開く)
let onPhotosChanged = null; // 枚数・出力済みかどうかが変わったとき(パネルの表示を更新する)
const removedListeners = new Set();   // 写真が消えたときの受け手(addPhotosRemovedListener)
const addedListeners = new Set();     // 写真が増えたときの受け手(addPhotosAddedListener)

export function setPhotoHandlers({ onClick, onChanged } = {}) {
  onPhotoClick = onClick || null;
  onPhotosChanged = onChanged || null;
}

// 写真が消えたとき(1枚の削除・クリア)に知らせる。受け手は何個でも登録できる。登録を外す関数を返す。
// 受け手 fn(ids, removed) の ids は消えた写真の id の配列、removed は消えた写真の写し
// ({ id, name, timeMs, lat, lng } の配列。消す直前の名前)。写真の一覧から外した後に呼ぶ(getPhoto(id) は null を返す)。
// 場所を検索(map/place-search.js)が、検索結果から外し、選んだ場所の履歴に消す前の名前を残すのに使う
export function addPhotosRemovedListener(fn) {
  removedListeners.add(fn);
  return () => removedListeners.delete(fn);
}

// 写真が増えたとき(撮影・KMZ の読み込み)に知らせる。受け手 fn() は、一覧と地図に加えた後に呼ぶ。
// 場所を検索が、選んだ場所の履歴の写真があるかを調べ直すのに使う(KMZ で同じ写真を読み込み直したとき)
export function addPhotosAddedListener(fn) {
  addedListeners.add(fn);
  return () => addedListeners.delete(fn);
}

function emitToListeners(listeners, args, what) {
  for (const fn of [...listeners]) {
    try {
      fn(...args);
    } catch (err) {
      console.error(`[photos] 写真が${what}ときの受け手の処理で問題が発生しました:`, err);
    }
  }
}

function emitPhotosRemoved(removedPhotos) {
  if (removedPhotos.length === 0) return;
  const removed = removedPhotos.map(({ id, name, timeMs, lat, lng }) => ({ id, name, timeMs, lat, lng }));
  emitToListeners(removedListeners, [removed.map((p) => p.id), removed], '消えた');
}

function emitPhotosAdded() {
  emitToListeners(addedListeners, [], '増えた');
}

export function getPhotos() {
  return photos.slice();
}

export function getPhotoCount() {
  return photos.length;
}

export function getPhoto(id) {
  return photos.find((p) => p.id === id) || null;
}

// 写真の全体が収まるよう地図を合わせる(読み込み直後に使う)
export function fitMapToPhotos() {
  fitMapToLatLngs(photos.map((p) => [p.lat, p.lng]));
}

// ===== 出力していない写真の有無 =====
// 写真ごとには持たず、1つの印で全体を表す(1枚でも未出力があれば全部を未出力として扱う。
// 出力は常に全部の写真をまとめて書き出すため、それで足りる)。
// 撮影・名前の変更で立て、KMZ を出力したら降ろす。読み込んだ写真はファイルが手元にあるため立てない
// (未出力の写真に追加で読み込んだときは立ったまま)。
// パネルの「未出力/出力済み」の表示と、クリアの確認で写真が消えることを強めに知らせるのに使う。
export function hasUnexportedPhotos() {
  if (photos.length === 0) return false;
  return readLocal(PHOTOS_UNEXPORTED_KEY) === '1';
}

function setUnexported(on) {
  writeLocal(PHOTOS_UNEXPORTED_KEY, on ? '1' : null);
}

export function markPhotosExported() {
  setUnexported(false);
  onPhotosChanged?.();
}

// ===== 地図上の印 =====
// 撮影地点の印(色の丸に白の縁と白抜きのカメラ)。色・大きさは「マーカーの設定」の「写真撮影地点」に従う(形は固定)
// (既定値は config.js の MARKER_TYPES。起動時と設定の変更時に setPhotoStyle で受け取る)
let photoStyle = null;

function buildPhotoIcon() {
  return buildMarkerIcon(photoStyle, {
    fallbackShape: 'camera',
    fallbackColor: '#F97316',
    fallbackSize: 20,
    className: 'custom-marker photo-marker'
  });
}

// 撮影地点の印の見た目を変え、表示中の印にも反映する
export function setPhotoStyle(style) {
  photoStyle = style;
  for (const photo of photos) photo.marker?.setIcon(buildPhotoIcon());
}

function addMarker(photo) {
  const map = getMap();
  if (!map) return;
  photo.marker = L.marker([photo.lat, photo.lng], { icon: buildPhotoIcon(), title: photo.name })
    .addTo(map)
    .on('click', () => onPhotoClick?.(photo.id));
}

function removeMarker(photo) {
  if (photo.marker) getMap()?.removeLayer(photo.marker);
  photo.marker = null;
}

// ===== 追加・変更・消去 =====
function newPhotoId(timeMs) {
  return `${timeMs || Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function toRecord(photo) {
  const { id, name, timeMs, lat, lng, blob, trackPointTimeMs } = photo;
  return { id, name, timeMs, lat, lng, blob, trackPointTimeMs };
}

// 写真を1枚加える。先に端末へ保存し、保存できたときだけ一覧と地図に加える
// (容量不足などで保存できないときは例外を投げる。呼び出し側で知らせる)。
async function addPhotoInternal({ name, timeMs, lat, lng, blob, trackPointTimeMs }) {
  const photo = {
    id: newPhotoId(timeMs),
    name,
    timeMs: Number.isFinite(timeMs) ? timeMs : null,
    lat,
    lng,
    blob,
    trackPointTimeMs: Number.isFinite(trackPointTimeMs) ? trackPointTimeMs : null,
    marker: null
  };
  await savePhotoRecord(toRecord(photo));
  photos.push(photo);
  addMarker(photo);
  return photo;
}

// 撮影した写真を加える(撮影時に photo-ui.js から呼ぶ)
export async function addPhoto(fields) {
  const photo = await addPhotoInternal(fields);
  setUnexported(true);
  onPhotosChanged?.();
  emitPhotosAdded();
  // 写真は端末の中にしか無いため、空き容量が少ないときに消されないよう永続化を依頼する
  requestPersistentStorage({ hasPhotos: true });
  return photo;
}

// 名前を変える(写真の表示から)。端末の保存も書き換える。
// 出力済みの KMZ とは名前が違ってしまうため、未出力に戻す。
// 記録中に撮った写真なら、撮影地点の記録点の名前(GPX の <name>)も変える
export async function renamePhoto(id, name) {
  const photo = getPhoto(id);
  if (!photo) return;
  photo.name = name;
  renameTrackPoint(photo.trackPointTimeMs, name);
  // 印の title は、見た目を変えて作り直したときにも新しい名前になるよう options も直す
  if (photo.marker) photo.marker.options.title = name;
  photo.marker?.getElement()?.setAttribute('title', name);
  setUnexported(true);
  onPhotosChanged?.();
  await savePhotoRecord(toRecord(photo));
}

// 1枚を消す(写真の表示のごみ箱から)。一覧と地図からはすぐ消し、端末の保存はその後で消す
// (消せなかったときは例外を投げる。呼び出し側で知らせる)。
// 残りの写真の出力済みかどうかは変えない(残った写真は消す前と同じ状態のため)。
// 記録中に撮った写真なら、撮影地点の記録点から名前を外す(記録点そのものは経路の一部として残す)
export async function deletePhoto(id) {
  const index = photos.findIndex((p) => p.id === id);
  if (index < 0) return;
  const [photo] = photos.splice(index, 1);
  removeMarker(photo);
  renameTrackPoint(photo.trackPointTimeMs, null);
  releaseThumb(id);
  if (photos.length === 0) setUnexported(false);
  onPhotosChanged?.();
  emitPhotosRemoved([photo]);
  await deletePhotoRecord(id);
}

// 全写真を消す(写真の「クリア」と、クリアを選んだ撮影・読み込みから photo-ui.js が呼ぶ)。
// 撮影地点の記録点の名前は外さない(KMZ を出力してから写真をクリアした後も、経路の GPX に
// 撮影地点の名前が残るように。1枚の削除と違い、写真が要らなくなったことを表すわけではないため)
export async function clearPhotos() {
  const removed = photos;
  for (const photo of photos) {
    removeMarker(photo);
    releaseThumb(photo.id);
  }
  photos = [];
  setUnexported(false);
  onPhotosChanged?.();
  emitPhotosRemoved(removed);
  try { await clearPhotoRecords(); } catch { /* 保存を消せなくても表示は消す */ }
}

// 起動時に1回だけ呼ぶ。端末に保存済みの写真を読み出して地図に出す。読み出した枚数を返す。
export async function restorePhotos() {
  let records = [];
  try {
    records = await listPhotoRecords();
  } catch {
    return 0;
  }
  records.sort((a, b) => (a.timeMs ?? 0) - (b.timeMs ?? 0));
  for (const record of records) {
    if (!(record.blob instanceof Blob) || !Number.isFinite(record.lat) || !Number.isFinite(record.lng)) continue;
    const photo = { ...record, marker: null };
    photos.push(photo);
    addMarker(photo);
  }
  onPhotosChanged?.();
  return photos.length;
}

// ===== 一覧のタイル用の縮小画像 =====
// 写真の一覧は最大 PHOTO_MAX_COUNT 枚を並べるため、元の画像(長辺 1600px)のまま並べると
// 画像の展開にメモリを使いすぎる。タイル用に短辺 THUMB_EDGE_PX へ縮めた JPEG を作り、
// 写真ごとに覚えておく(写真を消したら手放す)。作るのは一覧で見える位置に来たときで、
// 一度に何枚も展開しないよう1枚ずつ順に作る。
const THUMB_EDGE_PX = 240;
const thumbUrls = new Map();   // id → Promise<string|null>(縮小画像の URL)
let thumbQueue = Promise.resolve();

async function makeThumb(blob) {
  if (typeof createImageBitmap !== 'function') return blob;
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, THUMB_EDGE_PX / Math.min(bitmap.width, bitmap.height));
  const jpeg = drawToJpeg(bitmap,
    Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)), 0.7);
  bitmap.close?.();
  return (await jpeg) || blob;
}

// 写真の縮小画像の URL を返す(作れなければ元の画像の URL。写真が無ければ null)
export function getPhotoThumbUrl(id) {
  if (thumbUrls.has(id)) return thumbUrls.get(id);
  const photo = getPhoto(id);
  if (!photo) return Promise.resolve(null);
  const job = thumbQueue.then(() => makeThumb(photo.blob)).catch(() => photo.blob);
  thumbQueue = job;
  const url = job.then((blob) => (blob ? URL.createObjectURL(blob) : null));
  thumbUrls.set(id, url);
  return url;
}

function releaseThumb(id) {
  const url = thumbUrls.get(id);
  if (!url) return;
  thumbUrls.delete(id);
  url.then((u) => { if (u) URL.revokeObjectURL(u); });
}

// 読み込んだ画像が大きすぎるときは、撮影した写真と同じ大きさ(長辺 PHOTO_MAX_EDGE_PX)に縮める。
// 縮められないとき(画像を開けない等)は元のまま使う。
async function shrinkImage(blob) {
  if (blob.size <= 1024 * 1024 || typeof createImageBitmap !== 'function') return blob;
  try {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, PHOTO_MAX_EDGE_PX / Math.max(bitmap.width, bitmap.height));
    const jpeg = drawToJpeg(bitmap,
      Math.round(bitmap.width * scale), Math.round(bitmap.height * scale), PHOTO_JPEG_QUALITY);
    bitmap.close?.();
    return (await jpeg) || blob;
  } catch {
    return blob;
  }
}

// KMZ から読んだ写真を加える(photo-ui.js の読み込みから)。上限(PHOTO_MAX_COUNT)を超える分は加えない。
// items: [{ name, timeMs, lat, lng, blob }]。名前が無いものは defaultName(n) で付ける。
// 加えた枚数と、上限で加えなかった枚数を返す。途中で保存に失敗したらそこで止めて例外を投げる。
export async function importPhotos(items, defaultName) {
  const room = Math.max(0, PHOTO_MAX_COUNT - photos.length);
  const targets = items.slice(0, room);
  let added = 0;
  try {
    for (const item of targets) {
      const blob = await shrinkImage(item.blob);
      const name = item.name || defaultName(photos.length + 1);
      await addPhotoInternal({ ...item, name, blob });
      added++;
    }
  } finally {
    onPhotosChanged?.();
    if (added > 0) emitPhotosAdded();
  }
  if (added > 0) requestPersistentStorage({ hasPhotos: true });
  return { added, skipped: items.length - targets.length };
}
