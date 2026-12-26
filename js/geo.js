const RAD = Math.PI / 180;
const norm = (d) => ((d % 360) + 360) % 360;

/** 兩點距離（公尺）與方位角（正北為 0，順時針）。 */
export function vector(a, b) {
  const p1 = a.lat * RAD, p2 = b.lat * RAD, dl = (b.lng - a.lng) * RAD;
  const h = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  const dist = 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return { dist, bearing: norm(Math.atan2(y, x) / RAD) };
}

export function formatDistance(m) {
  if (m < 1000) return `${Math.round(m)} 公尺`;
  return `${+(m / 1000).toFixed(m < 10000 ? 1 : 0)} 公里`;
}

/** 相對於手機正前方的方向，轉成人話。 */
export function sideOf(rel) {
  return ['正前方', '右前方', '右方', '右後方', '正後方', '左後方', '左方', '左前方'][Math.round(norm(rel) / 45) % 8];
}
export function compassOf(deg) {
  return ['北方', '東北方', '東方', '東南方', '南方', '西南方', '西方', '西北方'][Math.round(norm(deg) / 45) % 8];
}

/** 由裝置姿態算出手機朝向。平放時看頂端，直立時看背面，中間平滑過渡。 */
export function headingFrom(alpha, beta, gamma) {
  const a = alpha * RAD, b = beta * RAD, g = gamma * RAD;
  const cA = Math.cos(a), sA = Math.sin(a), cB = Math.cos(b), sB = Math.sin(b), cG = Math.cos(g), sG = Math.sin(g);
  const w = Math.max(0, sB);
  const east = -sA * cB + w * (-cA * sG - sA * sB * cG);
  const north = cA * cB + w * (-sA * sG + cA * sB * cG);
  return norm(Math.atan2(east, north) / RAD);
}

const screenAngle = () => screen.orientation?.angle ?? (typeof window.orientation === 'number' ? window.orientation : 0);

export class Compass {
  constructor() {
    this.heading = null;
    this.on = this.on.bind(this);
  }

  /** iPhone 規定必須在使用者點擊的當下呼叫。 */
  static async permit() {
    const D = window.DeviceOrientationEvent;
    if (!D?.requestPermission) return !!D;
    try { return (await D.requestPermission()) === 'granted'; } catch { return false; }
  }

  start() {
    window.addEventListener('deviceorientationabsolute', this.on);
    window.addEventListener('deviceorientation', this.on);
  }

  stop() {
    window.removeEventListener('deviceorientationabsolute', this.on);
    window.removeEventListener('deviceorientation', this.on);
    this.heading = null;
  }

  on(e) {
    let h;
    if (typeof e.webkitCompassHeading === 'number') {
      if (e.webkitCompassAccuracy < 0) return;
      h = e.webkitCompassHeading;
    } else if (e.absolute && e.alpha !== null) h = headingFrom(e.alpha, e.beta ?? 0, e.gamma ?? 0);
    else return;
    this.heading = norm(h + screenAngle());
  }
}

/** 持續定位。stop() 之後，遲到的回報一律丟棄。 */
export class Locator {
  constructor(onPos, onError) { Object.assign(this, { onPos, onError, watch: null }); }

  start() {
    if (this.watch) return;
    const token = this.watch = {};
    token.id = navigator.geolocation.watchPosition(
      ({ coords: c }) => {
        if (this.watch !== token) return;
        this.onPos({ lat: c.latitude, lng: c.longitude, acc: c.accuracy, course: c.speed > 1 && Number.isFinite(c.heading) ? c.heading : null });
      },
      (e) => { if (this.watch === token) this.onError(e); },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
    );
  }

  stop() {
    if (this.watch) navigator.geolocation.clearWatch(this.watch.id);
    this.watch = null;
  }
}
