// 画面右下のズームレベル(「z=15.3」のボタン)と、ズームレベルを変えるスライドバー
// - ズームレベルは ZOOM_SNAP の桁数(0.1 なら小数1桁)で出す。整数のときは小数を付けない(z=15)
// - ボタンを押すと、その左にスライドバーを開く(もう一度押すか Esc で閉じる)。ボタンは開け閉めで動かない
// - スライドバーは地図の最小〜最大のズームレベルを ZOOM_SNAP 刻みで動かし、地図の中心を保ったまま
//   拡大・縮小する(現在地に追従中なら、現在地を中央にしたまま)
// - スライドバーで値を変えたら、操作が無いまま ZOOM_SLIDER_AUTO_CLOSE_SEC 秒たったところで閉じる。
//   ボタンで開いただけ(値を変えていない)のときは自動では閉じない。開いている間にピンチ・＋/−などで
//   拡大・縮小したときも、同じく秒数がたったら閉じる
// - 地図を拡大・縮小しただけでは開かない(狭い画面でスライドバーが地図に重なるため)
// 表示設定パネルの「ズームレベルを表示」をオフにすると、ボタンもスライドバーも隠す(setZoomDisplayVisible)。
// 作りは trail-album の map-view.js(addZoomControl)を元にしている
import * as L from 'leaflet';
import { t } from '../common/i18n.js';
import { ZOOM_SNAP, ZOOM_SLIDER_AUTO_CLOSE_SEC } from '../common/config.js';

const SLIDER_ID = 'mapZoomSlider';

let controlEl = null;
let closeSlider = () => {};

// 表示する小数の桁数(ZOOM_SNAP が 0.1 なら1桁)
const ZOOM_DIGITS = (String(ZOOM_SNAP).split('.')[1] || '').length;

// ズームレベルの文字(小数の誤差を落とし、整数なら小数を付けない)
function formatZoom(zoom) {
  return String(Number(zoom.toFixed(ZOOM_DIGITS)));
}

// ズームレベルのボタンとスライドバーを地図の右下に置く(map.js の initMap から1回呼ぶ)。
// 右下の欄は後から加えたものほど上に積まれるため、縮尺の後・ズーム(＋/−)の前に呼ぶ
export function addZoomControl(map) {
  const control = L.control({ position: 'bottomright' });
  control.onAdd = () => buildZoomControl(map);
  control.addTo(map);
}

// ズームレベル表示の ON/OFF(表示設定パネルの「ズームレベルを表示」から呼ぶ)。隠すときはスライドバーも閉じる
export function setZoomDisplayVisible(on) {
  if (!controlEl) return;
  controlEl.hidden = !on;
  if (!on) closeSlider();
}

function buildZoomControl(map) {
  // 左にスライドバー、右にボタンを置く(見た目の並びと、Tab キーで移る順をそろえる)
  const div = L.DomUtil.create('div', 'zoom-control');
  const slider = L.DomUtil.create('input', 'zoom-slider', div);
  slider.type = 'range';
  slider.id = SLIDER_ID;
  slider.min = String(map.getMinZoom());
  slider.max = String(map.getMaxZoom());
  slider.step = String(ZOOM_SNAP);
  slider.hidden = true;
  slider.setAttribute('aria-label', t('map.zoomLevel'));
  const button = L.DomUtil.create('button', 'zoom-level-button', div);
  button.type = 'button';
  button.setAttribute('aria-controls', SLIDER_ID);

  // ボタンの文字(スライドバーを動かしている間は、選んでいる値を先に出す)
  const showZoom = (zoom) => {
    const text = formatZoom(zoom);
    button.textContent = `z=${text}`;
    slider.setAttribute('aria-valuetext', text);
  };

  // スライドバーで選んだズームレベル(地図が追いつくまで持っておく。追いついたら null)。
  // 地図は拡大・縮小の動きを見せながら変える(一気に変えると地図をすべて読み直し、ちらつくため)。
  // 動いている間に選んだ値は Leaflet が受け付けないので、動き終えるたび(zoomend)に、選んだ値へ向けて動かし直す
  let target = null;
  let zoomingBySlider = false; // 今の拡大・縮小は、スライドバーで選んだ値へ向けたものか
  const follow = () => {
    if (target === null) return;
    if (Math.abs(target - map.getZoom()) < 1e-6) {
      target = null;
      return;
    }
    zoomingBySlider = true;
    map.setZoom(target);
  };

  // スライドバーをどう開いたか: null(閉じている)・'button'(ボタンで開き、まだズームレベルを変えていない。自動では閉じない)・
  // 'zoom'(ズームレベルを変えた。操作が無いまま ZOOM_SLIDER_AUTO_CLOSE_SEC 秒たったら閉じる)
  let openedBy = null;
  let closeTimer = 0;
  let pointerInside = false; // ボタン・スライドバーに触れている(マウスなら乗っている)間は閉じない
  let pressing = false;      // スライドバーを押さえている(ドラッグしている)間は閉じない

  const setOpen = (by) => {
    openedBy = by;
    const open = by !== null;
    slider.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    button.title = t(open ? 'map.zoomSliderClose' : 'map.zoomSliderOpen');
    restartCloseTimer();
  };
  // 値を変えた後は、操作が無いまま ZOOM_SLIDER_AUTO_CLOSE_SEC 秒たったら閉じる(操作するたびに数え直す)
  const restartCloseTimer = () => {
    clearTimeout(closeTimer);
    if (openedBy !== 'zoom' || pointerInside || pressing) return;
    closeTimer = setTimeout(() => {
      // キーボードでスライドバーを操作していた人が、フォーカスを失わないように
      if (document.activeElement === slider) button.focus();
      setOpen(null);
    }, ZOOM_SLIDER_AUTO_CLOSE_SEC * 1000);
  };
  closeSlider = () => {
    if (openedBy !== null) setOpen(null);
  };

  // 地図のズームレベルが変わったら(スライドバー・＋/−・ピンチ・ホイール・地図を合わせたとき)、表示を合わせる。
  // 開いている間に利用者が拡大・縮小したときは、自動で閉じる開き方に変える(閉じていれば開かない)
  map.on('zoomend', () => {
    const bySlider = zoomingBySlider;
    zoomingBySlider = false;
    follow();
    if (target === null) {
      showZoom(map.getZoom());
      slider.value = formatZoom(map.getZoom());
    }
    if (openedBy === null) return;
    if (bySlider) restartCloseTimer();
    else setOpen('zoom');
  });
  L.DomEvent.on(slider, 'input', () => {
    target = Number(slider.value);
    showZoom(target);
    follow();
    setOpen('zoom'); // ボタンで開いていたときも、スライドバーで変えたら自動で閉じる開き方に変える
  });

  L.DomEvent.on(button, 'click', () => setOpen(openedBy === null ? 'button' : null));
  L.DomEvent.on(div, 'keydown', (e) => {
    L.DomEvent.stopPropagation(e); // 地図のキー操作(矢印キーで地図を動かすなど)に渡さない
    if (e.key === 'Escape' && openedBy !== null) {
      setOpen(null);
      button.focus();
    } else {
      restartCloseTimer();
    }
  });
  L.DomEvent.on(div, 'pointerenter', () => {
    pointerInside = true;
    restartCloseTimer();
  });
  L.DomEvent.on(div, 'pointerleave', () => {
    pointerInside = false;
    restartCloseTimer();
  });
  L.DomEvent.on(slider, 'pointerdown', () => {
    pressing = true;
    restartCloseTimer();
    const release = () => {
      pressing = false;
      document.removeEventListener('pointerup', release);
      document.removeEventListener('pointercancel', release);
      restartCloseTimer();
    };
    document.addEventListener('pointerup', release);
    document.addEventListener('pointercancel', release);
  });
  // ボタン・スライドバーの操作で、地図がドラッグ・拡大されないように
  L.DomEvent.disableClickPropagation(div);
  L.DomEvent.disableScrollPropagation(div);

  setOpen(null);
  showZoom(map.getZoom());
  slider.value = formatZoom(map.getZoom());
  controlEl = div;
  return div;
}
