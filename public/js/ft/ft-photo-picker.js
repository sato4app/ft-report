// 写真を選ぶタイルの一覧(倒木報告・報告書作成で共通)。
// 押した順に ①、②、… の番号を付け、もう一度押すと外す(後ろの番号は詰まる)。
import { showToast } from '../common/messages.js';
import { FT_REPORT_MAX_PHOTOS, circledNumber, formatPhotoTime } from './ft-report-data.js';

// grid:     タイルを並べる要素
// scroller: 一覧をスクロールする要素(見える位置に近づいたタイルから縮小画像を作る)
// count:    「選んだ写真: n 枚」を出す要素
// photos:   並べる写真({ id, name, timeMs })
// getThumb: 写真の id → 縮小画像の URL(Promise)
// selected: 選んだ写真の id の配列(選んだ順)。呼ぶ側と同じ配列を直接書き換える
// onChange: 選び方が変わったとき(最初に 1 回も呼ぶ)
// 返す値の close で、縮小画像の見張りをやめる
export function createPhotoPicker({ grid, scroller, count, photos, getThumb, selected, onChange }) {
  grid.textContent = '';
  const loadThumb = (tile) => {
    getThumb(tile.dataset.id).then((url) => {
      if (url) tile.querySelector('img').src = url;
    });
  };
  const observer = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        loadThumb(entry.target);
      }
    }, { root: scroller, rootMargin: '200px' })
    : null;

  for (const photo of photos) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'photo-list-tile ft-found-tile';
    tile.dataset.id = photo.id;
    const img = document.createElement('img');
    img.alt = '';
    const meta = document.createElement('span');
    meta.className = 'photo-list-name';
    const name = document.createElement('span');
    name.textContent = photo.name || '';
    const time = document.createElement('span');
    time.textContent = formatPhotoTime(photo.timeMs);
    meta.append(name, time);
    const badge = document.createElement('span');
    badge.className = 'ft-found-badge';
    tile.append(img, meta, badge);
    tile.addEventListener('click', () => toggle(photo.id));
    grid.append(tile);
    if (observer) observer.observe(tile);
    else loadThumb(tile);
  }
  update();

  function toggle(id) {
    const i = selected.indexOf(id);
    if (i >= 0) {
      selected.splice(i, 1);
    } else {
      if (selected.length >= FT_REPORT_MAX_PHOTOS) {
        showToast(`写真は ${FT_REPORT_MAX_PHOTOS} 枚まで選べます`);
        return;
      }
      selected.push(id);
    }
    update();
  }

  function update() {
    for (const tile of grid.children) {
      const idx = selected.indexOf(tile.dataset.id);
      const badge = tile.querySelector('.ft-found-badge');
      badge.hidden = idx < 0;
      badge.textContent = idx < 0 ? '' : circledNumber(idx + 1);
      tile.classList.toggle('is-selected', idx >= 0);
      tile.setAttribute('aria-pressed', String(idx >= 0));
    }
    count.textContent = `選んだ写真: ${selected.length} 枚`;
    onChange();
  }

  return { close() { observer?.disconnect(); } };
}
