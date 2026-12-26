// 在畫面出現前就套用上次選的風格，避免閃一下。兩套樣式都已載入，所以切換是瞬間的。
(() => {
  const KEY = 'lidi.skin';
  const COLORS = { pixel: '#ff942a', ninja: '#f3e9d2' };
  window.setSkin = (name) => {
    if (!COLORS[name]) name = 'pixel';
    document.documentElement.dataset.skin = name;
    for (const id of Object.keys(COLORS)) document.getElementById(`css-${id}`).media = id === name ? 'all' : 'not all';
    document.querySelector('meta[name=theme-color]').content = COLORS[name];
    try { localStorage.setItem(KEY, name); } catch { /* 無痕模式可能禁止儲存 */ }
  };
  let saved;
  try { saved = localStorage.getItem(KEY); } catch { /* 同上 */ }
  window.setSkin(saved);
})();
