// 詳細な地図データ(z18)を使うかの切り替え
// Leaflet はズームレベルを四捨五入した段階の地図(タイル)を使うため、z17.5 以上では z18 の地図を取りに行く。
// オフラインで z18 が端末に無いと、取れなかった地図は描かれないうえ、それまで見えていた z17 の地図も
// 消されて白く抜ける。そうならないよう、z18 を表示できないときはタイルレイヤーの maxNativeZoom を
// BASE_TILE_MAX_ZOOM(17)にして、z17 の地図を引き伸ばして表示する(文字や線は少しぼやける)。
//
// z18 を使う条件: (オンライン または z18 を端末に保存済み) かつ 直近に z18 の取得に失敗していない
// - オンラインかは navigator.onLine で見る。電波が弱いと onLine のままでも取れないことがあるため、
//   z18 の地図が1枚でも取れなかったら z17 に切り替える(tileerror)。
// - 取得に失敗した印は、オンラインに戻ったとき(online)と、アプリを前面に戻したときに消して z18 を試し直す。
//   試し直して取れなければ、また z17 に戻る(切り替えの間も見えている地図は残すので、白くはならない)。
// - z18 を端末に保存済みかは tiles.js が知らせる(setDetailTilesSaved)。
import { BASE_TILE_MAX_ZOOM, DETAIL_TILE_ZOOM } from '../common/config.js';

let tileLayer = null;
let detailSaved = false;   // z18 を端末に保存済みか
let detailFailed = false;  // z18 の地図を取れなかったか(試し直すまで z17 を使う)
let refreshAfterZoom = false;

// 地理院タイルのレイヤーを見張り、z18 を使うかを切り替える(map.js の initMap から1回呼ぶ。地図に載せる前でよい)
export function watchDetailTiles(layer) {
  tileLayer = layer;
  layer.on('tileerror', (e) => {
    if (detailFailed || !(e.coords?.z >= DETAIL_TILE_ZOOM)) return;
    detailFailed = true;
    applyNativeZoom();
  });
  window.addEventListener('online', retryDetail);
  window.addEventListener('offline', applyNativeZoom);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') retryDetail();
  });
  applyNativeZoom();
}

// z18 を端末に保存済みかを受け取る(tiles.js から。起動時と、ダウンロード・削除の後)
export function setDetailTilesSaved(saved) {
  detailSaved = !!saved;
  applyNativeZoom();
}

// z18 を使えるか、もう一度試す
function retryDetail() {
  detailFailed = false;
  applyNativeZoom();
}

function shouldUseDetail() {
  return (navigator.onLine || detailSaved) && !detailFailed;
}

// 使う段階の上限(maxNativeZoom)を今の条件に合わせる。今のズームレベルで使う段階が変わるときは描き直す
function applyNativeZoom() {
  if (!tileLayer) return;
  const nativeZoom = shouldUseDetail() ? DETAIL_TILE_ZOOM : BASE_TILE_MAX_ZOOM;
  if (tileLayer.options.maxNativeZoom === nativeZoom) return;
  tileLayer.options.maxNativeZoom = nativeZoom;
  refreshTiles();
}

// 描き直しは、ズームレベルが変わったときと同じ GridLayer の内部処理(_resetView)で行う。
// 公開の redraw() は地図をすべて消してから取り直すため、届くまで白く抜ける。_resetView なら
// 新しい段階の地図が届くまで、今の地図を残す。Leaflet 1.9.4 の内部実装に依存するため、
// Leaflet の版を変えたときはこの切り替えを確かめ直すこと(無ければ redraw() で代える)。
// 拡大・縮小の動きの最中は、終わってから描き直す(途中で描き直すと、動きの後の位置がずれる)
function refreshTiles() {
  const map = tileLayer._map;
  if (!map) return; // 地図に載せる前なら、載せたときに新しい上限で描かれる
  if (map._animatingZoom) {
    if (!refreshAfterZoom) {
      refreshAfterZoom = true;
      map.once('zoomend', () => {
        refreshAfterZoom = false;
        refreshTiles();
      });
    }
    return;
  }
  // z17.5 未満は、上限が 17 でも 18 でも使う段階は同じなので描き直さない
  if (Math.round(map.getZoom()) <= BASE_TILE_MAX_ZOOM) return;
  if (typeof tileLayer._resetView === 'function') tileLayer._resetView();
  else tileLayer.redraw();
}
