// アプリ設定の既定値・共有定数。永続化(localStorage)は各モジュール側で行う。

// ===== localStorage キー(全モジュール共通) =====
export const MARKER_SETTINGS_KEY = 'minoh-hiking.marker-settings';
// マーカー設定の保存値に、既定値の変更に合わせた置き換えをどこまで行ったか(整数。無ければ 0)。
// 置き換えは各段階1回だけ行う(marker-settings.js の migrateMarkerSettings)
export const MARKER_SETTINGS_REV_KEY = 'minoh-hiking.marker-settings-rev';
export const VERSION_STORAGE_KEY = 'minoh-hiking.tile-manifest-version';
export const MESSAGE_LOG_KEY = 'minoh-hiking.message-log';
// 移動記録の実行中フラグ。記録開始で立て、停止操作で降ろす。起動時に立ったまま残っていれば、
// 前回は停止操作を経ずに終わった(再読み込み・破棄・強制終了)ため、その旨を履歴に残す。
export const TRACK_RECORDING_FLAG_KEY = 'minoh-hiking.track-recording';
// 表示言語。'ja'(日本語・既定) / 'en'(English)。読み書きは i18n.js が担う。
export const LANGUAGE_KEY = 'minoh-hiking.language';
// 移動経路のGPX出力で使った連番。{ date: 'yyyymmdd', seq: n } の JSON(同日の次回は +1 を提示)。
export const TRACK_EXPORT_SEQ_KEY = 'minoh-hiking.track-export-seq';
// 写真のKMZ出力で使った連番(形式は TRACK_EXPORT_SEQ_KEY と同じ)。経路とは別に数えるため、
// 同じ日に GPX と KMZ を1回ずつ出力すると、既定の名前が yyyymmdd-01.gpx / yyyymmdd-01.kmz にそろう。
export const PHOTO_EXPORT_SEQ_KEY = 'minoh-hiking.photo-export-seq';
// 表示中の移動経路を出力(GPX)したか。'0' = 出力済み、'1' または無し = 未出力。
// 記録点が増えたら '1'、出力・クリア・置き換えの読み込みで '0' にする。経路ごとには持たず、
// 1本でも未出力があれば全部を未出力として扱う。キーが無いとき未出力とみなすのは、
// この印を入れる前から端末に残っている経路を、念のため未出力として扱うため。
export const TRACK_UNEXPORTED_KEY = 'minoh-hiking.track-unexported';
// 「使い方」ガイドを一度でも開いたかどうか(初回起動時だけ自動表示するために使う)。
// ガイドの内容を変えても、キー名は変えないこと(変えると、アプリを更新した全端末で
// 再び自動表示される。自動表示は初回の1度だけで、更新では出さない決まり)。
export const GUIDE_SEEN_KEY = 'minoh-hiking.guide-seen';
// マップのメニュー(表示設定パネル)のトグルの状態。{ <トグルの id>: true/false, _rev: 保存値の段階 } の JSON。
// 保存が無い・読めないトグルは HTML の初期値で始める(_rev は初期値の変更の反映に使う。map/layer-panel.js)。
export const MAP_TOGGLES_KEY = 'minoh-hiking.map-toggles';
// 場所を検索で選んだ場所の履歴(新しい順・20 件まで。place-search.js。写真が消えても残す)。各要素は
// { key, kind, id, name, englishName, latlngs: [[lat, lng], ...], photoId, timeMs } の JSON(選んだときの写し。
// timeMs は写真の撮影日時(不明なら null。2026-12-02 より前に保存した履歴には無い))
export const EXPLORE_HISTORY_KEY = 'minoh-hiking.explore-history';

// ===== sessionStorage キー =====
// アプリ更新による再読み込みの前に控える更新先の版。SW の切替が未完了で版が不一致に
// 見えても、再読み込み後の最初の更新確認で同じ版の confirm を二重に出さないために使う。
export const APP_UPDATED_FLAG_KEY = 'minoh-hiking.app-updated';

// 言語の変更による再読み込み直後であることを示すフラグ。そのままでは起動画面に戻って
// しまうため、起動時に読み取って情報・言語モーダルを開き直す(読んだら即削除する)。
export const REOPEN_APP_SETTINGS_KEY = 'minoh-hiking.reopen-app-settings';

// アプリ更新による再読み込みの前に控える、その時の画面(JSON)。そのままでは起動画面に戻って
// しまうため、起動時に読み取って同じ画面に戻す(読んだら即削除する)。
// { view: 'home' | 'map', modal: 開いていたモーダルの id | null, guide: 使い方を開いていたか,
//   map: { lat, lng, zoom } }
export const RESTORE_SCREEN_KEY = 'minoh-hiking.restore-screen';

// ===== 公開API(Vercel Function + Blob) =====
// 地図データと通行止めは、外部の運用アプリ MapPublisher が公開したものを受け取る(GET のみ)。
// 仕様は docs/publish-api-202609.md。公開ストアは Vercel 側にあるため、GitHub Pages 版からは
// Vercel 本番の絶対 URL を参照する(API 側で CORS 許可済み)。
const PUBLISH_API_ORIGIN = 'https://minoh-hiking.vercel.app';
// ft-report: 公開API は minoh-hiking の本番にしか無いため、配信先(GitHub Pages・Vercel・ローカル)によらず常に参照する
const PUBLISH_API_BASE = `${PUBLISH_API_ORIGIN}/api`;
// 起動時にまず読む version 一覧(数百バイト)。相違があるときだけ本体を取りに行く
export const PUBLISH_MANIFEST_URL = `${PUBLISH_API_BASE}/manifest`;
export const MAPDATA_API_URL = `${PUBLISH_API_BASE}/mapdata`;
export const CLOSURE_API_URL = `${PUBLISH_API_BASE}/closures`;
// オフライン地図のダウンロード対象タイル一覧。GeoJSON ではないが、取得・キャッシュ・
// version 判定は他の2つとまったく同じ仕組みに乗せる(published-data.js)
export const TILES_API_URL = `${PUBLISH_API_BASE}/tiles`;

// 公開データの保存先(Cache API。SW ではなく published-data.js が管理)と、表示済み version のキー。
export const MAPDATA_CACHE = 'mapdata-cache';
export const CLOSURE_CACHE = 'closures-cache';
export const TILES_CACHE = 'tiles-cache';
export const MAPDATA_VERSION_KEY = 'minoh-hiking.mapdata-version';
export const CLOSURES_VERSION_KEY = 'minoh-hiking.closures-version';
// 配信で受け取ったタイル一覧の version。「ダウンロード済みの version」
// (VERSION_STORAGE_KEY)とは別物なので混同しないこと。
// - TILES_VERSION_KEY      … 配信元から受け取った最新の一覧の版
// - VERSION_STORAGE_KEY    … その端末が実際にタイルを保存したときの版
export const TILES_VERSION_KEY = 'minoh-hiking.tiles-version';

// ===== 地理院タイル =====
// タイルキャッシュ名は `gsi-{version}`。旧 version のキャッシュも保持し、全 gsi-* を横断参照する。
export const TILE_CACHE_PREFIX = 'gsi-';
export const TILE_URL_BASE = 'https://cyberjapandata.gsi.go.jp/xyz/std';
// 端末に保存する基本の地図データ(z14〜17)の一番細かいズームレベルと、詳細な地図データのズームレベル(z18)。
// Leaflet はズームレベルを四捨五入した段階の地図を使うため、z17.5 以上が詳細な地図データの範囲になる。
// 詳細な地図データを表示できないとき(オフラインで端末に無い・取得に失敗した)は、
// BASE_TILE_MAX_ZOOM の地図を引き伸ばして表示する(map/detail-tiles.js)
export const BASE_TILE_MAX_ZOOM = 17;
export const DETAIL_TILE_ZOOM = 18;

// ===== 地図のズームレベル(map/map.js・map/zoom-control.js) =====
// ズームレベルの刻み。ピンチ・ホイール・1本指ズーム・スライドバーで変えたズームレベルは、この刻みにそろう
// (＋/−ボタンは 1 ずつ変わる)。画面右下のズームレベルも、この刻みの桁数(0.1 なら小数1桁)で表示する
export const ZOOM_SNAP = 0.1;
// ズームレベルのスライドバーで値を変えてから、操作が無いまま閉じるまでの秒数。
// ズームレベルのボタンで開いただけ(まだ値を変えていない)のときは、自動では閉じない
export const ZOOM_SLIDER_AUTO_CLOSE_SEC = 5;

// ===== ダウンロード制御 =====
export const CONCURRENCY = 4;      // タイル取得の同時実行数
export const MAX_RETRIES = 3;      // 取得失敗時のリトライ回数

// ===== ダウンロードサイズの概算 =====
// ズームレベル別の1タイルあたり平均サイズ(KB)。配信中のタイル一覧(version 2026.01・
// 全1405枚)へ HEAD を送り Content-Length を集計した実測値(2026-08-25)。
// 一律の平均値では大きく外れるため z 別に持つ: 低ズームは1枚に等高線・注記が詰まって
// 重く(z15=64.2KB)、z18 は軽い(6.1KB)。枚数の67%を占める z18 に平均が引きずられ、
// 一律12KB だと基本レイヤーのみの合計が実測 8.5MB に対し 5.4MB と4割近く過小になる。
// 配信範囲が変わると平均も動くため、範囲を拡張したときは実測し直すこと。
export const TILE_AVG_KB_BY_Z = {
  14: 53.9,
  15: 64.2,
  16: 24.8,
  17: 13.1,
  18: 6.1
};
// 上表に無いズームレベル用のフォールバック(全1405枚の実測平均)
export const TILE_AVG_KB_FALLBACK = 10.3;

// ===== アプリ更新制御(update.js) =====
// アプリの更新版のダウンロード完了を待つ上限(ミリ秒)。待つ間は全画面オーバーレイで操作を
// 受け付けないため、通信が途切れても待ち続けないよう上限を設ける(超えたら再読み込みする)。
export const APP_UPDATE_DOWNLOAD_TIMEOUT_MS = 90000;
// 更新要求後に新しい Service Worker(ダウンロードの実行役)が現れるのを待つ上限。
export const APP_UPDATE_WORKER_WAIT_MS = 5000;

// ===== メッセージ履歴 =====
export const MESSAGE_LOG_MAX = 100;

// トースト(一時メッセージ)の表示秒数
export const TOAST_DURATION_SEC = 3;
// 「移動経路を記録」をオンにしたときに出す、電池の注意(ご利用の注意と同じ文言)の表示秒数。
// 通常のトーストより長い文なので、読み切れるよう長めに出す
export const TRACK_BATTERY_NOTICE_SEC = 5;

// ===== 現在地への追従(「現在地点は中央に表示」。geolocation.js) =====
// 地図を自分で操作したら(触れる・ホイール)、操作を終えてからこの秒数のあいだは現在地へ寄せない。
// 何も操作しないままこの秒数が経ったら現在地を中央へ寄せ、追従を再開する
// (位置の更新のたびにすぐ引き戻すと、地図を動かして周りを見ることができないため)。
// 使い方ガイドの文言(i18n.js の guide.mapLocationBody)にも秒数を書いているため、変えるときは合わせて直す。
export const FOLLOW_RESUME_IDLE_SEC = 5;

// ===== 場所を検索(place-search.js) =====
// 開いたときに現在地が分からなければ(30 秒以内の位置も、地図の現在地マーカーも無い)、位置を 1 回取り直す。
// この秒数のうちに届かなければ「現在地を調べています…」をやめ、「現在地を取得できませんでした。」と出す
// (監視は続くので、その後に位置が届けば方角と距離を出す)。
export const EXPLORE_LOCATE_TIMEOUT_SEC = 15;
// 案内の矢印は、表示してから(場所を選んだ・地図を操作した後も)この秒数のあいだ地図の操作が無ければ、
// 線を細くする(地図の記載を隠しにくくする)。地図に触れる・ホイールを回すと太く戻し、数え直す。
export const EXPLORE_ARROW_THIN_SEC = 5;

// ===== 移動記録の停止(track-ui.js) =====
// 記録停止ボタン(■)は、この時間(ミリ秒)押し続けるか、続けて複数回タップしたときだけ
// 停止の確認を出す。記録中は画面が消えないため、ポケットの中で布越しに触れた1回のタップで
// 確認が出ないようにする。
export const TRACK_STOP_HOLD_MS = 1000;
// 前のタップからこの時間(ミリ秒)以内にもう一度タップしたら、続けてのタップとみなして
// 停止の確認を出す(停止の前に確認があるため、回数は問わない)
export const TRACK_STOP_TAP_INTERVAL_MS = 2000;
// 続けてのタップで停止の確認を出した直後、この時間(ミリ秒)は確認への click を捨てる
// (勢いで続いた余分なタップで確認が閉じないように)。この間は確認のボタンも効かない
export const TRACK_STOP_TAP_GUARD_MS = 700;
// 停止の確認は、操作が無ければこの秒数で閉じて記録を続ける(誤って開いた確認を残さない)。
export const TRACK_STOP_CONFIRM_SEC = 10;

// ===== 写真(「写真を撮影」。移動経路とは別の機能。camera.js / photos.js) =====
// 端末に保存できる写真の上限枚数。写真は端末の中(IndexedDB)だけに置くため、容量を圧迫しないよう抑える。
export const PHOTO_MAX_COUNT = 200;
// 写真がこの割合(上限枚数に対して)に達したら、保存の後にメッセージで警告する(上限 200 枚なら 160 枚)。
export const PHOTO_WARN_RATIO = 0.8;
// 保存する写真の長辺[px]と JPEG の品質。1枚あたりおよそ 300〜500KB に収まる。
export const PHOTO_MAX_EDGE_PX = 1600;
export const PHOTO_JPEG_QUALITY = 0.8;
// 撮影時に位置を取り直すときの待ち時間の上限[ms]。取れなければ直近の位置(30秒以内)を使う。
export const PHOTO_POSITION_TIMEOUT_MS = 10000;
// カメラ画面は、この秒数操作が無ければ閉じる(ポケットの中で開いたままになり電池を使い続けないように)。
export const CAMERA_IDLE_CLOSE_SEC = 60;
// 出力(KMZ)していない写真があるか('1' / 無し)。写真ごとには持たず、1枚でも未出力があれば
// 全部を未出力として扱う。撮影・名前の変更で立て、出力・クリアで降ろす。
export const PHOTOS_UNEXPORTED_KEY = 'minoh-hiking.photos-unexported';
// 表示中の写真について「クリア/追加」を確認した日(yyyymmdd)。写真が残っているとき、その日の
// 最初の撮影(カメラボタン)で確認を出し、同じ日の2回目以降は聞かない(山行の途中でアプリが
// 再起動しても聞き直さないため)。「写真を撮影」を OFF から ON にしたら消し、次の撮影で聞き直す。
export const PHOTO_SHOOT_CONFIRMED_KEY = 'minoh-hiking.photo-shoot-confirmed';

// マーカー設定の対象種別と既定値。
// 表示名は i18n.js の辞書で管理する(キーは markerType.<key> で導出)。
// locked: 設定UIで変更不可とする属性(常に既定値を使用)。
//   note は設定画面のラベルに付ける注記番号((*1) / (*2))で、注記の本文は
//   i18n.js の markerSettings.noteText<番号> で管理する。
export const MARKER_TYPES = [
  { key: 'emergency', color: '#00AA00', shape: 'circle', size: 16 },      // 緊急ポイント
  { key: 'hikingRoute', color: '#007d00', shape: 'line', size: 4,         // ハイキングルート
    locked: ['shape'], note: 2 },
  { key: 'spot', color: '#1E90FF', shape: 'square', size: 14 },           // スポット
  // 通行止め・通行困難地点(closures)。kind=closed / difficult に対応
  // 通行止め=赤の輪と斜線に歩く人(歩行者通行止め風)、通行困難=警戒(黄色のひし形に黒の「!」)
  { key: 'closureClosed', color: '#DC2626', shape: 'noThoroughfare', size: 20,
    locked: ['color', 'shape'], note: 1 },
  { key: 'closureDifficult', color: '#FACC15', shape: 'warning', size: 20,
    locked: ['color', 'shape'], note: 1 },
  // 使用禁止施設(closures に同居する type=facility。スポットの位置に置かれる)。kind=prohibited に対応
  // 形は MapPublisher・MapEditor の施設マーカーと同じ角の丸い正方形に記号: 使用禁止=黄に黒の鍵。
  // 区分「その他」(kind=other)は当面運用しないため、設定の行を設けない(2026-12-21 の利用者の決定)。
  // 誤って公開されたときに気づけるよう地図には描く(橙に白の「!」。大きさはこの行のサイズ。map-overlays.js)
  { key: 'facilityProhibited', color: '#FACC15', shape: 'facilityLock', size: 20,
    locked: ['color', 'shape'], note: 1 },
  // 現在地点(「現在地点をマーカー表示」で出す青丸)。
  // 既定値はマーカー設定に入れる前の見た目(青の丸・白の縁を含む直径16px)に合わせる
  { key: 'currentLocation', color: '#1D4ED8', shape: 'circle', size: 16 },
  // 移動記録関連(表示順は移動記録経路の上)。色は移動記録経路と同じ既定値。
  { key: 'trackStart', color: '#000080', shape: 'square', size: 16 },     // 移動記録開始点
  { key: 'trackCurrent', color: '#000080', shape: 'triangle', size: 20 }, // 移動記録現在地点
  { key: 'track', color: '#000080', shape: 'line', size: 5,               // 移動記録経路
    locked: ['shape'], note: 2 },
  // 写真撮影地点(「写真を撮影」で撮った写真の位置。押すと写真の表示を開く)。
  // 色の丸に白の縁と白抜きのカメラ(形状は変更不可)。大きさは通行止め・通行困難地点と同程度。
  { key: 'photo', color: '#000080', shape: 'camera', size: 20,
    locked: ['shape'], note: 2 }
];

// マーカー形状の選択肢(設定UIのドロップダウン)。
// 表示名は i18n.js の辞書で管理する(キーは markerShape.<value> で導出)。
// 形状を変更できない種別だけが使う形状(line / noThoroughfare / warning / facilityLock / camera)と、
// 設定の行が無い使用禁止施設(その他)の形状(facilityExclamation)は選択肢に含めない。
export const MARKER_SHAPES = ['circle', 'square', 'triangle', 'diamond', 'star'];

// 設定UIのドロップダウンを開いたときに、名称の前に付ける記号(例: ● 円)。
// 閉じた状態の形状欄は記号ではなく SVG の見本を表示する(marker-settings.js)
export const MARKER_SHAPE_SYMBOLS = {
  circle: '●',
  square: '■',
  triangle: '▲',
  diamond: '◆',
  star: '★'
};
