// 對準與被鎖定時的震動、提示音。iPhone 的瀏覽器不支援震動，會直接略過。
const KEY = 'lidi.sound';
let ctx = null;

export const sound = {
  on: (() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } })(),
  /** 瀏覽器規定必須在使用者點擊時啟動音訊。 */
  unlock() {
    if (!this.on) return;
    ctx ??= new (window.AudioContext ?? window.webkitAudioContext)();
    ctx.resume().catch(() => {});
  },
  set(on) {
    this.on = on;
    try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* 無痕模式可能禁止儲存 */ }
    if (on) { this.unlock(); play([[880, 0]]); }
  },
};

function play(notes) {
  if (!sound.on || !ctx) return;
  // 切出去再回來時，iPhone 會把音訊暫停
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  for (const [freq, at] of notes) {
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator(), vol = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = freq;
    vol.gain.setValueAtTime(0.0001, t);
    vol.gain.exponentialRampToValueAtTime(0.12, t + 0.01);
    vol.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    osc.connect(vol).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.15);
  }
}

/** 我對準了目標。 */
export function alertAligned() {
  navigator.vibrate?.([70, 50, 70]);
  play([[880, 0], [1320, 0.12]]);
}

/** 有人對準了我。 */
export function alertHunted() {
  navigator.vibrate?.([180, 80, 180]);
  play([[660, 0], [440, 0.16], [660, 0.32]]);
}
