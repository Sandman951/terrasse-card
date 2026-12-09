/*
 * terrasse-card.js – Kamera-Karte für Reolink-Kameras (z. B. TrackMix) in Home Assistant
 * https://github.com/Sandman951/terrasse-card
 *
 * Livebild (Weitwinkel/Tele) mit Steuerkreuz, Positionen, Zoom und Kamerafahrt,
 * 24-h-Zeitleiste und Aufnahme-Galerie direkt aus der Reolink-Medienquelle.
 * Aufnahmen spielen im großen Bildbereich ab („Zurück zu Live“).
 * Konfiguration und Versionshinweise: siehe README.md
 */

const TC_VERSION = '1.10.0';
const TC_HLSJS = '1.7.4';   // wie im HA-Frontend; nur zusammen mit HA anheben

const TC_TYPES = {
  Person:  { label: 'Person',   color: '#7db3ff', bg: '#1c2a44', rank: 1 },
  Animal:  { label: 'Tier',     color: '#f2a54a', bg: '#3a2a15', rank: 2 },
  Vehicle: { label: 'Fahrzeug', color: '#c9a2ff', bg: '#30244a', rank: 3 },
  Motion:  { label: 'Bewegung', color: '#aab1bd', bg: '#2a2e36', rank: 4 },
  Timer:   { label: 'Dauer',    color: '#8b93a1', bg: '#24272e', rank: 5 },
};
const TC_FILTERS = [
  ['all', 'Alle'], ['Animal', 'Tier'], ['Person', 'Person'], ['Motion', 'Bewegung'],
];
const TC_WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

const TC_I = {
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  cam: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H3z"/><path d="M17 10l4-2v8l-4-2"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
  right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/></svg>',
  live: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M6.3 6.3a8 8 0 0 0 0 11.4M17.7 6.3a8 8 0 0 1 0 11.4"/></svg>',
  full: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  exitfull: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 3v6h-6"/></svg>',
};

function tcEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function tcPad(n) { return (n < 10 ? '0' : '') + n; }
function tcStore(key, val) {
  try {
    if (val === undefined) return window.localStorage.getItem('terrasse-card.' + key);
    window.localStorage.setItem('terrasse-card.' + key, val);
  } catch (e) { /* Speicher nicht verfügbar */ }
  return null;
}

class TerrasseCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._built = false;
    this._lens = tcStore('lens') === '1' ? 1 : 0;
    this._liveHd = tcStore('livehd') === '1';   // Livebild: Standard Schnell (Substream)
    this._autoNext = tcStore('autonext') !== '0'; // Aufnahmen am Stück: Standard an
    this._dayIdx = 0;
    this._filter = 'all';
    this._sel = null;
    this._play = null;          // { clip, loading, error, url, mime }
    this._cache = {};           // key -> { at, clips, error }
    this._loadingKey = null;
    this._signed = {};          // thumb path -> signed url
    this._live = null;
    this._liveEntity = null;
    this._moving = null;
    this._stateSig = '';
  }

  static getStubConfig() { return {}; }

  setConfig(config) {
    if (!config || !config.camera_wide) throw new Error('terrasse-card: „camera_wide“ (Kamera-Entität) fehlt');
    this._config = Object.assign({
      title: 'Kamera',
      subtitle: '',
      camera_wide: null,       // Pflicht: Livebild Weitwinkel (Objektiv 0)
      camera_tele: null,       // optional: Livebild Tele (Objektiv 1)
      camera_wide_hd: null,    // optional: Livebild Weitwinkel in hoher Auflösung
      camera_tele_hd: null,    // optional: Livebild Tele in hoher Auflösung
      camera_wide_hd_query: null, // optional: HD nur, wenn diese CSS-Media-Query passt, z. B. "(pointer: fine)"
      camera_tele_hd_query: null,
      reolink_entry: null,     // optional: wird sonst aus der Medienquelle ermittelt
      preset_select: null,
      presets: [],
      home_option: null,
      ptz_prefix: null,        // z. B. button.kamera_ptz_ (…links/rechts/aufwarts/abwarts)
      ptz_stop: null,
      ptz_speed: 20,
      zoom_entity: null,
      drive_toggle: null,
      drive_script: null,
      record_switch: null,
      back_path: null,
      night_start: 22,
      night_end: 5,
      days: 7,
      refresh_seconds: 180,
    }, config || {});
    this._build();
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (!this._built) return;
    if (this._live) this._live.hass = hass;
    const c = this._config;
    const sig = [c.record_switch, c.drive_script].filter(Boolean).map((e) => (hass.states[e] || {}).state).join('|');
    if (sig !== this._stateSig) { this._stateSig = sig; this._renderStatus(); }
    const z = c.zoom_entity ? (hass.states[c.zoom_entity] || {}).state : null;
    if (z !== this._zoomSig) { this._zoomSig = z; this._renderZoom(); }
    // HD-Livebild kann nachträglich verfügbar/unverfügbar werden
    const hdSig = [0, 1].map((l) => (this._hdEntity(l) ? '1' : '0')).join('');
    if (hdSig !== this._hdSig) {
      this._hdSig = hdSig;
      this._renderBadges();
      if (!first) this._mountLive();
    }
    if (first) { this._mountLive(); this._loadDay(); }
  }

  getCardSize() { return 16; }

  connectedCallback() {
    this._timer = setInterval(() => {
      if (this._dayIdx === 0 && this._hass) this._loadDay(true);
      this._renderNow();
    }, Math.max(60, Number(this._config && this._config.refresh_seconds) || 180) * 1000);
    if (this._hass && this._built && !this._live) this._mountLive();
  }

  disconnectedCallback() {
    clearInterval(this._timer);
    if (this._fs) this._setPseudoFs(false);
    this._stopMove();
  }

  // ---------- Hilfen ----------

  _days() {
    const out = [];
    const n = Math.max(2, Math.min(14, Number(this._config.days) || 7));
    const now = new Date();
    for (let i = 0; i < n; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const label = i === 0 ? 'Heute' : i === 1 ? 'Gestern'
        : `${TC_WD[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}.`;
      out.push({ y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate(), label });
    }
    return out;
  }

  async _resolveSources() {
    if (this._src) return this._src;
    if (this._srcPromise) return this._srcPromise;
    const c = this._config;
    this._srcPromise = (async () => {
      const src = {};
      let kids = [];
      try {
        const res = await this._hass.callWS({ type: 'media_source/browse_media', media_content_id: 'media-source://reolink' });
        kids = res.children || [];
      } catch (e) { /* Medienquelle nicht verfügbar */ }
      [[0, c.camera_wide], [1, c.camera_tele]].forEach(([lens, ent]) => {
        if (!ent) return;
        const hit = kids.find((k) => (k.thumbnail || '').split('?')[0].endsWith('/' + ent));
        const m = hit && /CAM\|([^|]+)\|(\d+)/.exec(hit.media_content_id || '');
        if (m) src[lens] = { entry: c.reolink_entry || m[1], ch: m[2] };
        else if (c.reolink_entry) src[lens] = { entry: c.reolink_entry, ch: String(lens) };
      });
      this._src = src;
      this._srcPromise = null;
      return src;
    })();
    return this._srcPromise;
  }

  // Liste/Zeitleiste/Galerie immer aus dem Unterstream (schnell); 'main' nur für HD auf Wunsch
  _key(stream) {
    const day = this._days()[this._dayIdx];
    return `${this._lens}|${stream || 'sub'}|${day.y}|${day.m}|${day.d}`;
  }

  _parse(item) {
    const m = /^(\d{1,2}):(\d{2}):(\d{2})\s+(\d+):(\d{2}):(\d{2})\s*(.*)$/.exec(item.title || '');
    if (!m) return null;
    const words = (m[7] || '').split(/\s+/).filter(Boolean);
    const types = words.filter((w) => TC_TYPES[w]);
    if (!types.length) types.push('Motion');
    const primary = types.slice().sort((a, b) => TC_TYPES[a].rank - TC_TYPES[b].rank)[0];
    const durSec = (+m[4]) * 3600 + (+m[5]) * 60 + (+m[6]);
    const dm = Math.floor(durSec / 60);
    return {
      id: item.media_content_id,
      sec: (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]),
      time: `${tcPad(+m[1])}:${m[2]}`,
      timeFull: `${tcPad(+m[1])}:${m[2]}:${m[3]}`,
      durSec,
      dur: `${dm}:${tcPad(durSec % 60)}`,
      types,
      primary,
      thumb: item.thumbnail || '',
    };
  }

  async _loadDay(silent) {
    if (!this._hass) return;
    const key = this._key();
    const cached = this._cache[key];
    const maxAge = this._dayIdx === 0 ? 60000 : 600000;
    if (cached && !cached.error && Date.now() - cached.at < maxAge && !silent) { this._renderData(); return; }
    if (this._loadingKey === key) return;
    this._loadingKey = key;
    if (!silent) this._renderData();
    let entry;
    try {
      entry = { at: Date.now(), clips: await this._fetchClips(key) };
    } catch (e) {
      const msg = (e && (e.message || e.code)) || '';
      // Kein Ordner für diesen Tag = keine Aufnahmen
      entry = /not.?found|unknown|no.?media|invalid/i.test(String(msg)) || (e && e.code === 'browse_media_failed')
        ? { at: Date.now(), clips: [] }
        : { at: Date.now(), clips: [], error: msg || 'Aufnahmen konnten nicht geladen werden' };
    }
    this._cache[key] = entry;
    if (this._loadingKey === key) this._loadingKey = null;
    if (key === this._key()) { this._renderData(); this._signThumbs(entry.clips); }
  }

  async _fetchClips(key) {
    const [lens, stream, y, m, d] = key.split('|');
    const src = (await this._resolveSources())[lens];
    if (!src) throw new Error('Keine Reolink-Aufnahmen für diese Kamera gefunden');
    const id = `media-source://reolink/DAY|${src.entry}|${src.ch}|${stream}|${y}|${m}|${d}`;
    const res = await this._hass.callWS({ type: 'media_source/browse_media', media_content_id: id });
    const clips = (res.children || []).filter((c) => c.can_play).map((c) => this._parse(c)).filter(Boolean);
    clips.sort((a, b) => b.sec - a.sec);
    return clips;
  }

  // Passende HD-Aufnahme (Hauptstream) zum Clip: gleicher Tag, gleiches Objektiv,
  // Startzeit auf wenige Sekunden gleich
  async _findHdClip(play) {
    const key = play.key.replace('|sub|', '|main|');
    let clips = this._cache[key] && !this._cache[key].error && Date.now() - this._cache[key].at < 60000 ? this._cache[key].clips : null;
    if (!clips) { clips = await this._fetchClips(key); this._cache[key] = { at: Date.now(), clips }; }
    let best = null;
    clips.forEach((c) => { const d = Math.abs(c.sec - play.clip.sec); if (d <= 5 && (!best || d < best.d)) best = { c, d }; });
    return best ? best.c : null;
  }

  async _signThumbs(clips) {
    const todo = clips.filter((c) => c.thumb && !this._signed[c.thumb]).slice(0, 80);
    if (!todo.length) return;
    await Promise.all(todo.map(async (c) => {
      try {
        const r = await this._hass.callWS({ type: 'auth/sign_path', path: c.thumb, expires: 7200 });
        this._signed[c.thumb] = this._hass.hassUrl(r.path);
      } catch (e) {
        this._signed[c.thumb] = this._hass.hassUrl(c.thumb);
      }
    }));
    this._renderGallery();
  }

  _clips() {
    const e = this._cache[this._key()];
    return e ? e.clips : null;
  }

  _shown() {
    const all = this._clips() || [];
    return this._filter === 'all' ? all : all.filter((c) => c.types.indexOf(this._filter) >= 0);
  }

  _call(domain, service, data) {
    return this._hass.callService(domain, service, data).catch((e) => {
      this._toast(`Fehler: ${(e && e.message) || e}`);
    });
  }

  _toast(msg) {
    this.dispatchEvent(new CustomEvent('hass-notification', { detail: { message: msg }, bubbles: true, composed: true }));
  }

  _navigate(path) {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new CustomEvent('location-changed', { detail: { replace: false } }));
  }

  // ---------- Live ----------

  // HD-Kamera-Entität für ein Objektiv: aus der Konfiguration oder abgeleitet
  // (…standardauflosung… -> …hochauflosung…). Nur, wenn sie in HA verfügbar ist.
  _hdEntity(lens) {
    const c = this._config;
    const base = lens === 1 ? c.camera_tele : c.camera_wide;
    if (!base || !this._hass) return null;
    let ent = lens === 1 ? c.camera_tele_hd : c.camera_wide_hd;
    if (ent === false) return null;   // HD für dieses Objektiv bewusst aus
    // HD nur auf passenden Geräten, z. B. "(pointer: fine)" = mit Maus (PC)
    const q = lens === 1 ? c.camera_tele_hd_query : c.camera_wide_hd_query;
    if (q) { try { if (!window.matchMedia(q).matches) return null; } catch (e) { return null; } }
    if (!ent && /standardauflosung/.test(base)) ent = base.replace('standardauflosung', 'hochauflosung');
    if (!ent || ent === base) return null;
    const st = this._hass.states[ent];
    return st && st.state !== 'unavailable' ? ent : null;
  }

  _liveEntityFor() {
    const base = this._lens === 1 ? this._config.camera_tele : this._config.camera_wide;
    const hd = this._liveHd ? this._hdEntity(this._lens) : null;
    return hd || base;
  }

  _toggleLiveHd() {
    this._liveHd = !this._liveHd;
    tcStore('livehd', this._liveHd ? '1' : '0');
    this._renderBadges();
    this._mountLive();
  }

  async _mountLive() {
    if (!this._hass || !this._built) return;
    const host = this.shadowRoot.querySelector('.livehost');
    const entity = this._liveEntityFor();
    if (this._live && this._liveEntity === entity) {
      if (!this._play && !host.contains(this._live)) host.appendChild(this._live);
      return;
    }
    this._liveEntity = entity;
    const seq = this._mountSeq = (this._mountSeq || 0) + 1;
    let el;
    try {
      const helpers = await window.loadCardHelpers();
      el = await helpers.createCardElement({
        type: 'picture-entity', entity, camera_view: 'live',
        show_name: false, show_state: false, tap_action: { action: 'none' }, hold_action: { action: 'none' },
      });
    } catch (e) {
      if (seq === this._mountSeq) host.innerHTML = '<div class="liveph">Livebild nicht verfügbar</div>';
      return;
    }
    // Inzwischen schon wieder umgeschaltet: diesen Stream gar nicht erst starten
    if (seq !== this._mountSeq) return;
    el.hass = this._hass;
    if (this._live && this._live.parentNode) this._live.parentNode.removeChild(this._live);
    this._live = el;
    host.querySelectorAll('.liveph').forEach((n) => n.remove());
    if (!this._play) host.appendChild(el);
  }

  _setLens(l) {
    if (this._lens === l) return;
    this._lens = l;
    tcStore('lens', String(l));
    this._renderLensQuality();
    this._renderBadges();
    this._mountLive();
    this._loadDay();
  }

  // ---------- Vollbild ----------

  _findVideo(node, depth) {
    if (!node || depth > 12) return null;
    if (node.tagName === 'VIDEO') return node;
    const kids = [];
    if (node.shadowRoot) kids.push(node.shadowRoot);
    if (node.children) kids.push(...node.children);
    for (const k of kids) {
      const v = this._findVideo(k, depth + 1);
      if (v) return v;
    }
    return null;
  }

  _toggleFullscreen() {
    const stage = this.shadowRoot.querySelector('.stage');
    // Pseudo-Vollbild beenden
    if (this._fs) { this._setPseudoFs(false); return; }
    // 1. Echtes Vollbild (iPad, PC, Android)
    const req = stage.requestFullscreen || stage.webkitRequestFullscreen;
    if (req && (document.fullscreenEnabled || document.webkitFullscreenEnabled)) {
      try {
        const r = req.call(stage);
        if (r && r.catch) r.catch(() => this._iosVideoFs());
        return;
      } catch (e) { /* weiter */ }
    }
    this._iosVideoFs();
  }

  _iosVideoFs() {
    // 2. iPhone: nur das Video-Element kann ins System-Vollbild
    const v = this._findVideo(this._live, 0);
    if (v && v.webkitEnterFullscreen) {
      try {
        // iOS pausiert das Video beim Verlassen des Vollbilds -> danach weiterspielen
        // bzw. den Livestream neu aufbauen, falls er hängen bleibt.
        const onEnd = () => {
          v.removeEventListener('webkitendfullscreen', onEnd);
          this._resumeLive(v);
        };
        v.addEventListener('webkitendfullscreen', onEnd);
        v.webkitEnterFullscreen();
        return;
      } catch (e) { /* weiter */ }
    }
    // 3. Notlösung: Livebild füllt den ganzen Bildschirm
    this._setPseudoFs(true);
  }

  _resumeLive(v) {
    setTimeout(() => {
      try { const p = v.play(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* egal */ }
    }, 200);
    setTimeout(() => {
      const stuck = !v.isConnected || v.paused || v.readyState < 2;
      if (stuck && !this._play) this._remountLive();
    }, 1500);
  }

  _remountLive() {
    if (this._live && this._live.parentNode) this._live.parentNode.removeChild(this._live);
    this._live = null;
    this._liveEntity = null;
    this._mountLive();
  }

  _setPseudoFs(on) {
    this._fs = on;
    this.shadowRoot.querySelector('.stage').classList.toggle('pseudofs', on);
    document.documentElement.style.overflow = on ? 'hidden' : '';
    this._renderBadges();
  }

  // ---------- PTZ ----------

  _startMove(dir) {
    this._stopMove(true);
    this._moving = dir;
    this._call('reolink', 'ptz_move', {
      entity_id: this._config.ptz_prefix + dir,
      speed: Number(this._config.ptz_speed) || 20,
    });
  }

  _stopMove(silent) {
    if (!this._moving) return;
    this._moving = null;
    if (this._hass && this._config.ptz_stop) this._call('button', 'press', { entity_id: this._config.ptz_stop });
  }

  _preset(option) {
    if (!this._config.preset_select) return;
    this._call('select', 'select_option', { entity_id: this._config.preset_select, option });
    // Position mit festem Objektiv (z. B. Futterhaus -> Tele): Livebild mitschalten
    const p = (this._config.presets || []).find((x) => x.option === option);
    if (p && (p.lens === 0 || p.lens === 1)) {
      if (this._play) this._stopPlay();
      this._setLens(p.lens);
    }
    this._presetZoom(p);
  }

  // Position mit festem Zoom (presets[].zoom, z. B. 1000 = 1,0×): Die Kamera
  // setzt den Zoom beim Anfahren zurück, meldet HA aber den alten Wert.
  // Darum nach kurzer Pause den Zoom aktiv setzen – Kamera, HA und Regler
  // stimmen dann wieder überein. Der Regler zeigt den Wert sofort.
  _presetZoom(p) {
    if (this._zoomTimer) { clearTimeout(this._zoomTimer); this._zoomTimer = null; }
    const z = p ? Number(p.zoom) : NaN;
    if (!this._config.zoom_entity || !isFinite(z) || p.zoom === null || p.zoom === '') return;
    const zi = this.shadowRoot.querySelector('.zoom');
    if (zi && !this._zoomDrag) { zi.value = z; this._renderZoomLabel(z); }
    this._zoomTimer = setTimeout(() => {
      this._zoomTimer = null;
      if (this._zoomDrag || !this._hass) return;
      this._call('number', 'set_value', { entity_id: this._config.zoom_entity, value: z });
    }, 3000);
  }

  // ---------- Wiedergabe ----------
  //
  // Clips spielen immer zuerst aus dem Unterstream („Schnell“): der startet in
  // wenigen Sekunden. HD gibt es auf Wunsch pro Clip: Der HD-Clip lädt in einem
  // zweiten, unsichtbaren Player, während „Schnell“ weiterläuft, und übernimmt
  // dann an derselben Stelle. Keine festen Fristen, keine automatischen Neustarts.

  // reuse: das vorhandene <video> weiterverwenden (Am-Stück-Wiedergabe). So bleibt
  // ein natives Vollbild erhalten, und der alte Clip wird durch das neue src beendet.
  async _playClip(clip, reuse) {
    if (!clip) return;
    if (this._fs) this._setPseudoFs(false);
    const ph = this.shadowRoot.querySelector('.playhost');
    const video = reuse && this._play && ph ? ph.querySelector('video.cur') : null;
    if (video) this._dropHdVideo();
    this._sel = clip.id;
    // Objektiv, Tag und Qualität gehören zum Clip, nicht zur aktuellen Auswahl
    const meta = { clip, lens: this._lens, key: this._key(), hd: null };
    this._play = Object.assign({ loading: true }, meta);
    if (this._live && this._live.parentNode) this._live.parentNode.removeChild(this._live);
    if (video) this._renderBar(); else this._renderPlayer();
    this._renderTimeline();
    this._renderGallery();
    try {
      const r = await this._hass.callWS({ type: 'media_source/resolve_media', media_content_id: clip.id, expires: 7200 });
      if (!this._play || this._play.clip !== clip) return;
      this._play = Object.assign({ url: this._hass.hassUrl(r.url), mime: r.mime_type || '' }, meta);
    } catch (e) {
      if (!this._play || this._play.clip !== clip) return;
      this._play = Object.assign({ error: (e && e.message) || 'Aufnahme konnte nicht geladen werden' }, meta);
    }
    if (video && video.isConnected && this._play.url) {
      this._renderBar();
      this._attachVideo(video, this._play.url, this._play.mime);
    } else {
      this._renderPlayer();
    }
  }

  // HD für den laufenden Clip: Hauptstream-Clip suchen, im Hintergrund laden,
  // dann an derselben Stelle übernehmen.
  async _upgradeHd() {
    const play = this._play;
    if (!play || !play.url || (play.hd && play.hd !== 'error')) return;
    play.hd = 'loading';
    this._renderBar();
    const fail = (msg) => {
      if (this._play !== play) return;
      this._dropHdVideo();
      play.hd = 'error';
      play.hdError = msg;
      this._renderBar();
    };
    let url, mime;
    try {
      if (!play.hdClip) {
        const hdClip = await this._findHdClip(play);
        if (!hdClip) { fail('keine HD-Aufnahme zu diesem Clip'); return; }
        play.hdClip = hdClip;
        play.hdOffset = play.clip.sec - hdClip.sec;   // Startzeiten können um 1–2 s abweichen
      }
      // Adresse jedes Mal frisch holen: eine HLS-Sitzung von HA endet, sobald
      // ihr Player freigegeben wurde, und lässt sich nicht erneut öffnen
      ({ url, mime } = await this._resolve(play.hdClip.id));
    } catch (e) { fail((e && e.message) || 'HD nicht verfügbar'); return; }
    if (this._play !== play) return;
    this._swapIn(play, url, mime, play.hdOffset || 0, 'on', (code) => fail(`HD-Wiedergabe fehlgeschlagen (${code})`));
  }

  // Zurück auf „Schnell“: im selben Player die Quelle tauschen und an derselben
  // Stelle weiter. Schnell lädt in 1–2 s, ein zweiter Hintergrund-Player ist hier
  // unnötig (auf dem iPhone scheiterte das neben dem laufenden HD-Video).
  async _downgradeSd() {
    const play = this._play;
    const v = this.shadowRoot.querySelector('.playhost .vbox video.cur');
    if (!play || play.hd !== 'on' || !v) return;
    play.hd = 'back';
    play.sdError = null;
    this._renderBar();
    const fail = (why) => {
      if (this._play !== play) return;
      play.hd = 'on';
      play.sdError = why || 'unbekannt';
      this._renderBar();
    };
    let url, mime;
    try { ({ url, mime } = await this._resolve(play.clip.id)); } catch (e) { fail((e && e.message) || 'Adresse'); return; }
    if (this._play !== play || !v.isConnected) return;
    const t = v.ended ? 0 : Math.max(0, v.currentTime - (play.hdOffset || 0));
    const paused = v.paused && !v.ended;
    this._dropHdVideo();
    const onMeta = () => {
      if (this._play !== play) return;
      if (t > 0.5 && isFinite(v.duration) && t < v.duration) { try { v.currentTime = t; } catch (e) { /* egal */ } }
      play.hd = null;
      this._renderBar();
      if (paused) { try { v.pause(); } catch (e) { /* egal */ } }
    };
    v.addEventListener('loadedmetadata', onMeta, { once: true });
    this._attachVideo(v, url, mime);
  }

  async _resolve(id) {
    const r = await this._hass.callWS({ type: 'media_source/resolve_media', media_content_id: id, expires: 7200 });
    return { url: this._hass.hassUrl(r.url), mime: r.mime_type || '' };
  }

  // Lädt url in einem zweiten Player hinter dem sichtbaren und übernimmt,
  // sobald er läuft, an der aktuellen Stelle (+ offset Sekunden).
  // Der Hintergrund-Player spielt stumm mit: iOS puffert nur Videos, die
  // abgespielt werden und nicht ausgeblendet sind.
  _swapIn(play, url, mime, offset, newState, onFail) {
    const box = this.shadowRoot.querySelector('.playhost .vbox');
    const cur = box && box.querySelector('video.cur');
    if (!box || !cur) return;
    this._dropHdVideo();
    const nv = document.createElement('video');
    nv.className = 'hdload';
    nv.muted = true; nv.playsInline = true; nv.preload = 'auto';
    nv.setAttribute('playsinline', ''); nv.setAttribute('muted', '');
    box.appendChild(nv);
    let swapped = false;
    const swap = () => {
      if (swapped || this._play !== play || !nv.isConnected) return;
      swapped = true;
      // an derselben Stelle weiter; war der alte Player schon am Ende, von vorn
      const t = cur.ended ? 0 : Math.max(0, cur.currentTime + offset);
      const paused = cur.paused && !cur.ended;
      const go = () => {
        if (this._play !== play || !nv.isConnected) return;
        nv.controls = true;
        nv.className = 'cur';
        this._wireVideo(nv);
        cur.className = 'old';
        this._releaseOne(cur);
        cur.remove();
        play.hd = newState;
        this._renderBar();
        if (paused) { try { nv.pause(); } catch (e) { /* egal */ } }
        else { const p = nv.play(); if (p && p.catch) p.catch(() => {}); }
      };
      if (t > 0.5 && isFinite(nv.duration) && t < nv.duration) {
        nv.addEventListener('seeked', go, { once: true });
        try { nv.currentTime = t; } catch (e) { go(); }
      } else { go(); }
    };
    nv.addEventListener('playing', swap);
    nv.addEventListener('error', () => onFail(`Code ${nv.error ? nv.error.code : '?'}`));
    this._attachVideo(nv, url, mime);
  }

  _dropHdVideo() {
    const ph = this.shadowRoot.querySelector('.playhost');
    if (!ph) return;
    ph.querySelectorAll('video.hdload').forEach((v) => { this._releaseOne(v); v.remove(); });
  }

  // Nächstneuere Aufnahme; am Tagesende weiter mit der ältesten des nächsten Tages
  // (die Nacht liegt auf zwei Tagen). Nach der neuesten Aufnahme: Ende.
  async _playNext() {
    if (!this._play) return;
    // Objektiv während der Wiedergabe gewechselt: Liste passt nicht mehr -> Ende
    if (this._play.lens !== this._lens) { this._renderBar(true); return; }
    const n = this._neighbour(-1);
    if (n) { this._playClip(n, true); return; }
    const playing = this._play.clip;
    while (this._dayIdx > 0) {
      this._dayIdx -= 1;
      this._renderDays();
      const list = await this._dayClips();
      // Wiedergabe inzwischen beendet oder anderer Clip gewählt -> abbrechen
      if (!this._play || this._play.clip !== playing) return;
      if (list.length) { this._playClip(list[list.length - 1], true); return; }
    }
    this._renderBar(true);
  }

  // Clips des aktuellen Tags (mit Filter), notfalls erst laden
  async _dayClips() {
    for (let i = 0; i < 40; i++) {
      const e = this._cache[this._key()];
      if (e && this._loadingKey !== this._key()) return e.error ? [] : this._shown();
      if (this._loadingKey !== this._key()) await this._loadDay();
      else await new Promise((ok) => setTimeout(ok, 250));
    }
    return [];
  }

  _stopPlay() {
    this._releaseVideo();
    this._play = null;
    this._sel = null;
    this._renderPlayer();
    this._renderTimeline();
    this._renderGallery();
    this._mountLive();
  }

  _releaseOne(v) {
    if (v._tcWatch) { clearTimeout(v._tcWatch); v._tcWatch = null; }
    if (v._hls) { try { v._hls.destroy(); } catch (e) { /* egal */ } v._hls = null; }
    try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) { /* egal */ }
  }

  // Alten Player wirklich beenden: Safari lädt sonst im Hintergrund weiter und
  // belegt Wiedergabeplätze der Kamera (ab dem 3. Clip nur noch Ladekringel).
  _releaseVideo() {
    const r = this.shadowRoot;
    const ph = r && r.querySelector('.playhost');
    if (!ph) return;
    ph.querySelectorAll('video').forEach((v) => this._releaseOne(v));
  }

  // hls.js einmal laden; dieselbe Version wie im HA-Frontend (bewusst fest).
  _loadHlsJs() {
    if (window.Hls) return Promise.resolve(window.Hls);
    if (!TerrasseCard._hlsLoading) {
      TerrasseCard._hlsLoading = new Promise((ok, fail) => {
        const s = document.createElement('script');
        s.src = `https://cdn.jsdelivr.net/npm/hls.js@${TC_HLSJS}/dist/hls.light.min.js`;
        s.onload = () => (window.Hls ? ok(window.Hls) : fail(new Error('hls.js fehlt')));
        s.onerror = () => { TerrasseCard._hlsLoading = null; fail(new Error('hls.js nicht ladbar')); };
        document.head.appendChild(s);
      });
    }
    return TerrasseCard._hlsLoading;
  }

  // Fehler melden wie ein Player-Fehler: dieselben 'error'-Handler greifen.
  _failVideo(video, msg) {
    if (video._tcFailed) return;
    video._tcFailed = msg;
    if (video._tcWatch) { clearTimeout(video._tcWatch); video._tcWatch = null; }
    video.dispatchEvent(new Event('error'));
  }

  // Wiedergabe wie im Medienbrowser von HA: hls.js überall, wo es läuft (auch
  // iPhone/iPad ab iOS 17.1 über ManagedMediaSource), mit langen Fristen und
  // neuen Versuchen. HA liefert ein Stück erst, wenn es von der SD-Karte
  // geladen ist – über die Fernverbindung dauert das; der native iOS-Player gab
  // dabei unterwegs still auf (schwarzes Bild). Nativ nur noch als Ausweichweg.
  async _attachVideo(video, url, mime) {
    if (video._hls) { try { video._hls.destroy(); } catch (e) { /* egal */ } video._hls = null; }
    if (video._tcWatch) { clearTimeout(video._tcWatch); video._tcWatch = null; }
    video._tcFailed = null;
    const isHls = /mpegurl/i.test(mime) || /\.m3u8(\?|$)/.test(url);
    let Hls = null;
    if (isHls) {
      try { Hls = await this._loadHlsJs(); } catch (e) { Hls = null; }
      if (Hls && !Hls.isSupported()) Hls = null;
    }
    if (!video.isConnected) return;
    if (Hls) {
      const hls = new Hls({
        backBufferLength: 60,
        fragLoadingTimeOut: 30000,
        manifestLoadingTimeOut: 30000,
        levelLoadingTimeOut: 30000,
      });
      video._hls = hls;
      let netTries = 0;
      let mediaTries = 0;
      hls.on(Hls.Events.FRAG_LOADED, () => { netTries = 0; });
      hls.on(Hls.Events.ERROR, (_ev, data) => {
        if (!data || !data.fatal || video._hls !== hls) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && netTries < 3) {
          netTries += 1;
          const manifest = /manifest/i.test(data.details || '');
          setTimeout(() => {
            if (video._hls !== hls) return;
            if (manifest) hls.loadSource(url); else hls.startLoad();
          }, 1000 * netTries);
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaTries < 2) {
          mediaTries += 1;
          hls.recoverMediaError();
        } else {
          this._failVideo(video, `Wiedergabe fehlgeschlagen (${data.details || data.type})`);
        }
      });
      hls.loadSource(url);
      hls.attachMedia(video);
    } else {
      video.src = url;
    }
    // Sicherheitsnetz: kommt gar kein Bild, nach 90 s Fehler statt schwarzem Player
    // (HA wartet je Stück bis 25 s auf die SD-Karte, dazu neue Versuche).
    video._tcWatch = setTimeout(() => {
      video._tcWatch = null;
      if (video.isConnected && video.readyState < 2) {
        this._failVideo(video, 'Aufnahme lädt nicht (Zeitüberschreitung)');
      }
    }, 90000);
    video.addEventListener('loadeddata', () => {
      if (video._tcWatch) { clearTimeout(video._tcWatch); video._tcWatch = null; }
    }, { once: true });
    const p = video.play();
    if (p && p.catch) p.catch(() => { /* Autoplay blockiert: Nutzer tippt auf Play */ });
  }

  // Ereignisse des sichtbaren Players
  _wireVideo(v) {
    v.addEventListener('error', () => {
      const pl = this._play;
      if (pl && pl.hd === 'back' && v.classList.contains('cur')) {
        pl.hd = null; pl.sdError = null;
        pl.error = `Schnell-Wiedergabe fehlgeschlagen (Code ${v.error ? v.error.code : '?'})`;
        this._play = Object.assign({}, pl, { url: null });
        this._renderPlayer();
        return;
      }
      if (this._play && this._play.url && v.classList.contains('cur')) {
        this._play = Object.assign({}, this._play, { error: v._tcFailed || 'Wiedergabe in diesem Browser nicht möglich', url: null });
        this._renderPlayer();
      }
    });
    v.addEventListener('ended', () => {
      if (!v.classList.contains('cur') || !this._play) return;
      if (this._play.hd === 'loading' || this._play.hd === 'back') return;   // Wechsel läuft, neuer Player spielt dann von vorn
      if (this._autoNext) this._playNext();
    });
  }

  _neighbour(step) {
    const list = this._shown();
    if (!this._play) return null;
    const i = list.findIndex((c) => c.id === this._play.clip.id);
    return i < 0 ? null : list[i + step] || null;
  }

  // ---------- Aufbau ----------

  _build() {
    if (this._built) return;
    this._built = true;
    const c = this._config;
    if (!c.camera_tele) this._lens = 0;
    this.shadowRoot.innerHTML = `
      <style>${this._css()}</style>
      <div class="wrap">
        <header class="top">
          <div class="tl">
            <button type="button" class="iconbtn" data-act="back" aria-label="Zurück zu SimSan Home">${TC_I.back}</button>
            <div class="titles">
              <span class="title">${tcEsc(c.title)}</span>
              ${c.subtitle ? `<span class="sub">${tcEsc(c.subtitle)}</span>` : ''}
            </div>
          </div>
          <div class="chips status"></div>
        </header>

        <section class="panel livepanel">
          <div class="stage">
            <div class="livehost"><div class="liveph">${TC_I.cam}<span>Livebild wird geladen …</span></div></div>
            <div class="playhost" hidden></div>
            <div class="badges"></div>
          </div>
          <div class="controls">
            <div class="cl">
              <div class="row">
                ${c.camera_tele ? `<div class="seg lensseg">
                  <button type="button" data-lens="0">Weitwinkel</button>
                  <button type="button" data-lens="1">Tele</button>
                </div>` : ''}
                ${c.drive_toggle ? '<button type="button" class="drivebtn" data-act="drive"></button>' : ''}
              </div>
              <div class="row zoomrow" hidden>
                <label class="zlabel" for="tczoom">Zoom</label>
                <input type="range" id="tczoom" class="zoom" min="1000" max="6000" step="100" aria-label="Zoom Tele-Objektiv">
                <span class="zval"></span>
              </div>
              <div class="row presets" ${(c.presets || []).length ? '' : 'hidden'}>
                ${(c.presets || []).map((p) => `<button type="button" class="pill" data-preset="${tcEsc(p.option)}">${tcEsc(p.label)}</button>`).join('')}
              </div>
            </div>
            <div class="dpad" aria-label="Kamera schwenken" ${c.ptz_prefix ? '' : 'hidden'}>
              <button type="button" class="d up" data-move="aufwarts" aria-label="Nach oben">${TC_I.up}</button>
              <button type="button" class="d left" data-move="links" aria-label="Nach links">${TC_I.left}</button>
              ${c.home_option ? `<button type="button" class="d home" data-preset="${tcEsc(c.home_option)}" aria-label="Grundstellung">${TC_I.home}</button>` : ''}
              <button type="button" class="d right" data-move="rechts" aria-label="Nach rechts">${TC_I.right}</button>
              <button type="button" class="d down" data-move="abwarts" aria-label="Nach unten">${TC_I.down}</button>
            </div>
          </div>
        </section>

        <section class="panel">
          <div class="phead">
            <span class="ptitle">Zeitleiste</span>
            <div class="days"></div>
          </div>
          <div class="timeline"></div>
          <div class="hours">${[0, 4, 8, 12, 16, 20, 24].map((h) => `<span>${tcPad(h)}</span>`).join('')}</div>
        </section>

        <section class="panel">
          <div class="phead">
            <div class="ghead">
              <span class="ptitle">Aufnahmen</span>
              <span class="qhint"></span>
            </div>
            <div class="filters"></div>
          </div>
          <div class="gallery"></div>
        </section>
      </div>`;

    const root = this.shadowRoot;
    root.addEventListener('click', (ev) => this._onClick(ev));
    const dpad = root.querySelector('.dpad');
    dpad.addEventListener('pointerdown', (ev) => {
      const b = ev.target.closest('[data-move]');
      if (!b) return;
      ev.preventDefault();
      try { b.setPointerCapture(ev.pointerId); } catch (e) { /* egal */ }
      b.classList.add('on');
      this._startMove(b.dataset.move);
    });
    const end = (ev) => {
      const b = ev.target.closest && ev.target.closest('[data-move]');
      if (b) b.classList.remove('on');
      this._stopMove();
    };
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => dpad.addEventListener(t, end));
    dpad.addEventListener('contextmenu', (ev) => ev.preventDefault());
    dpad.addEventListener('keydown', (ev) => {
      const b = ev.target.closest('[data-move]');
      if (b && (ev.key === 'Enter' || ev.key === ' ') && !ev.repeat) { ev.preventDefault(); this._startMove(b.dataset.move); }
    });
    dpad.addEventListener('keyup', (ev) => {
      if (ev.target.closest('[data-move]') && (ev.key === 'Enter' || ev.key === ' ')) this._stopMove();
    });

    const zi = root.querySelector('.zoom');
    zi.addEventListener('input', () => {
      this._zoomDrag = true;
      if (this._zoomTimer) { clearTimeout(this._zoomTimer); this._zoomTimer = null; }   // Hand schlägt Position
      this._renderZoomLabel(Number(zi.value));
    });
    zi.addEventListener('change', () => {
      this._zoomDrag = false;
      this._call('number', 'set_value', { entity_id: this._config.zoom_entity, value: Number(zi.value) });
    });

    this._renderLensQuality();
    this._renderDays();
    this._renderFilters();
    this._renderData();
    this._renderStatus();
    if (this._hass) { this._mountLive(); this._loadDay(); }
  }

  _onClick(ev) {
    const t = ev.target.closest('button, [data-clip]');
    if (!t) return;
    const d = t.dataset;
    if (d.act === 'back') {
      if (this._config.back_path) this._navigate(this._config.back_path); else window.history.back();
    } else if (d.act === 'drive') {
      this._call('script', 'turn_on', { entity_id: this._config.drive_toggle });
    } else if (d.act === 'fullscreen') {
      this._toggleFullscreen();
    } else if (d.act === 'livehd') {
      this._toggleLiveHd();
    } else if (d.act === 'hd') {
      this._upgradeHd();
    } else if (d.act === 'sd') {
      this._downgradeSd();
    } else if (d.act === 'replay') {
      if (this._play) this._playClip(this._play.clip);
    } else if (d.act === 'autonext') {
      this._autoNext = !this._autoNext;
      tcStore('autonext', this._autoNext ? '1' : '0');
      t.classList.toggle('on', this._autoNext);
      t.setAttribute('aria-pressed', String(this._autoNext));
    } else if (d.act === 'live') {
      this._stopPlay();
    } else if (d.act === 'prev' || d.act === 'next') {
      const n = this._neighbour(d.act === 'next' ? -1 : 1);
      if (n) this._playClip(n);
    } else if (d.act === 'retry') {
      delete this._cache[this._key()];
      this._loadDay();
    } else if (d.lens !== undefined) {
      this._setLens(Number(d.lens));
    } else if (d.preset !== undefined) {
      this._preset(d.preset);
    } else if (d.day !== undefined) {
      this._dayIdx = Number(d.day);
      this._renderDays();
      this._loadDay();
    } else if (d.filter !== undefined) {
      this._filter = d.filter;
      this._renderFilters();
      this._renderTimeline();
      this._renderGallery();
    } else if (d.clip !== undefined) {
      const clip = (this._clips() || []).find((c) => c.id === d.clip);
      if (clip) {
        this._playClip(clip);
        const stage = this.shadowRoot.querySelector('.stage');
        if (stage && stage.getBoundingClientRect().top < 0) stage.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }

  // ---------- Darstellung ----------

  _renderStatus() {
    if (!this._built || !this._hass) return;
    const st = this._hass.states;
    const c = this._config;
    const rec = st[c.record_switch];
    const drive = st[c.drive_script] && st[c.drive_script].state === 'on';
    const chips = [];
    if (rec) {
      chips.push(rec.state === 'on'
        ? '<span class="chip ok"><i class="dot"></i>Aufzeichnung an</span>'
        : '<span class="chip">Aufzeichnung aus</span>');
    }
    if (c.night_start !== null && c.night_start !== undefined) chips.push(`<span class="chip">Nachtfenster ${tcPad(c.night_start)}–${tcPad(c.night_end)} Uhr</span>`);
    this.shadowRoot.querySelector('.status').innerHTML = chips.join('');
    const db = this.shadowRoot.querySelector('.drivebtn');
    if (db) db.textContent = drive ? 'Kamerafahrt stoppen' : 'Kamerafahrt starten';
    if (db) db.classList.toggle('stop', !!drive);
    this._renderBadges();
  }

  _renderBadges() {
    const st = this._hass && this._hass.states;
    const drive = st && st[this._config.drive_script] && st[this._config.drive_script].state === 'on';
    const b = this.shadowRoot.querySelector('.badges');
    if (!b) return;
    const fsBtn = `<button type="button" class="fsbtn" data-act="fullscreen" aria-label="${this._fs ? 'Vollbild beenden' : 'Vollbild'}">${this._fs ? TC_I.exitfull : TC_I.full}</button>`;
    // HD/SD-Umschalter nur, wenn es für das aktuelle Objektiv eine HD-Entität gibt
    const hdOk = !!this._hdEntity(this._lens);
    const hdOn = hdOk && this._liveHd;
    const qBtn = hdOk ? `<button type="button" class="qbtn" data-act="livehd" aria-pressed="${hdOn}"
      aria-label="Livebild: ${hdOn ? 'hohe Auflösung, tippen für Schnell' : 'Schnell, tippen für hohe Auflösung'}">
      <span class="${hdOn ? 'on' : ''}">HD</span><span class="${hdOn ? '' : 'on'}">SD</span></button>` : '';
    b.innerHTML = this._play ? '' : `<span class="badge live">LIVE</span><span class="bright">${drive ? '<span class="badge drive">Kamerafahrt läuft</span>' : ''}${qBtn}${fsBtn}</span>`;
  }

  _renderLensQuality() {
    const r = this.shadowRoot;
    r.querySelectorAll('[data-lens]').forEach((b) => b.classList.toggle('on', Number(b.dataset.lens) === this._lens));
    this._renderZoom();
    r.querySelector('.qhint').textContent = this._lens ? 'Tele' : 'Weitwinkel';
  }

  _renderZoomLabel(v) {
    const el = this.shadowRoot.querySelector('.zval');
    if (el) el.textContent = isFinite(v) ? `${(v / 1000).toFixed(1).replace('.', ',')}×` : '–';
  }

  _renderZoom() {
    if (!this._built || !this._hass) return;
    const row = this.shadowRoot.querySelector('.zoomrow');
    const st = this._config.zoom_entity ? this._hass.states[this._config.zoom_entity] : null;
    row.hidden = this._lens !== 1 || !st || st.state === 'unavailable';
    if (!st || this._zoomDrag) return;
    const zi = row.querySelector('.zoom');
    const a = st.attributes || {};
    if (a.min !== undefined) zi.min = a.min;
    if (a.max !== undefined) zi.max = a.max;
    const v = Number(st.state);
    if (isFinite(v)) zi.value = v;
    this._renderZoomLabel(v);
  }

  _renderDays() {
    this.shadowRoot.querySelector('.days').innerHTML = this._days().map((d, i) =>
      `<button type="button" class="tab ${i === this._dayIdx ? 'on' : ''}" data-day="${i}">${tcEsc(d.label)}</button>`).join('');
  }

  _renderFilters() {
    const all = this._clips() || [];
    this.shadowRoot.querySelector('.filters').innerHTML = TC_FILTERS.map(([k, label]) => {
      const n = k === 'all' ? all.length : all.filter((c) => c.types.indexOf(k) >= 0).length;
      const col = TC_TYPES[k] ? TC_TYPES[k].color : null;
      return `<button type="button" class="fchip ${this._filter === k ? 'on' : ''}" data-filter="${k}">${col ? `<i class="dot" style="background:${col}"></i>` : ''}${label}<span class="cnt">${n}</span></button>`;
    }).join('');
  }

  _renderData() {
    this._renderFilters();
    this._renderTimeline();
    this._renderGallery();
  }

  _renderNow() {
    const n = this.shadowRoot.querySelector('.nowline');
    if (!n) return;
    const d = new Date();
    n.style.left = `${((d.getHours() * 60 + d.getMinutes()) / 1440 * 100).toFixed(2)}%`;
  }

  _renderTimeline() {
    const el = this.shadowRoot.querySelector('.timeline');
    const c = this._config;
    const ns = Number(c.night_start), ne = Number(c.night_end);
    const night = `
      <div class="night" style="left:0;width:${(ne / 24 * 100).toFixed(2)}%"></div>
      <div class="night" style="left:${(ns / 24 * 100).toFixed(2)}%;right:0"></div>`;
    const clips = this._clips();
    let marks = '';
    if (clips) {
      marks = clips.slice().reverse().map((cl) => {
        const t = TC_TYPES[cl.primary];
        const dim = this._filter !== 'all' && cl.types.indexOf(this._filter) < 0;
        const left = (cl.sec / 86400 * 100).toFixed(3);
        const w = Math.max(0.45, cl.durSec / 86400 * 100).toFixed(3);
        const sel = this._sel === cl.id;
        return `<button type="button" class="mark ${dim ? 'dim' : ''} ${sel ? 'sel' : ''}" data-clip="${tcEsc(cl.id)}"
          style="left:${left}%;width:${w}%;background:${t.color}"
          title="${cl.timeFull} · ${t.label}" aria-label="${cl.time} Uhr, ${t.label}, abspielen"></button>`;
      }).join('');
    }
    const now = this._dayIdx === 0 ? '<div class="nowline" aria-hidden="true"></div>' : '';
    const loading = this._loadingKey === this._key() && !clips ? '<div class="tlmsg">Lade …</div>' : '';
    el.innerHTML = night + now + marks + loading;
    this._renderNow();
  }

  _renderGallery() {
    const el = this.shadowRoot.querySelector('.gallery');
    const entry = this._cache[this._key()];
    if (!entry) {
      el.innerHTML = `<div class="grid">${'<div class="tile skel"><div class="thumb"></div><div class="meta"><span class="sk"></span></div></div>'.repeat(6)}</div>`;
      return;
    }
    if (entry.error) {
      el.innerHTML = `<div class="empty">Aufnahmen konnten nicht geladen werden.<br><small>${tcEsc(entry.error)}</small>
        <button type="button" class="pill" data-act="retry">${TC_I.refresh}Nochmal versuchen</button></div>`;
      return;
    }
    const list = this._shown();
    if (!list.length) {
      const day = this._days()[this._dayIdx].label;
      el.innerHTML = `<div class="empty">${this._filter === 'all' ? `Keine Aufnahmen – ${tcEsc(day)}.` : 'Keine Aufnahmen mit diesem Filter.'}</div>`;
      return;
    }
    el.innerHTML = `<div class="grid">${list.map((cl) => {
      const t = TC_TYPES[cl.primary];
      const src = this._signed[cl.thumb];
      const sel = this._sel === cl.id;
      const extra = cl.types.filter((x) => x !== cl.primary && x !== 'Motion').map((x) => TC_TYPES[x].label);
      return `<button type="button" class="tile ${sel ? 'sel' : ''}" data-clip="${tcEsc(cl.id)}" style="--ring:${t.color}" aria-label="${cl.time} Uhr, ${t.label}, ${cl.dur} Minuten, abspielen">
        <div class="thumb">${src ? `<img src="${tcEsc(src)}" alt="" loading="lazy">` : ''}
          <span class="pi">${TC_I.play}</span><span class="dur">${cl.dur}</span></div>
        <div class="meta"><span class="time">${cl.time}</span>
          <span class="tag" style="background:${t.bg};color:${t.color}">${t.label}${extra.length ? ' +' + extra.length : ''}</span></div>
      </button>`;
    }).join('')}</div>`;
  }

  _renderPlayer() {
    const r = this.shadowRoot;
    const ph = r.querySelector('.playhost');
    const lh = r.querySelector('.livehost');
    this._renderBadges();
    this._releaseVideo();
    if (!this._play) {
      ph.hidden = true;
      ph.innerHTML = '';
      lh.hidden = false;
      r.querySelector('.livepanel').classList.remove('playing');
      return;
    }
    lh.hidden = true;
    ph.hidden = false;
    r.querySelector('.livepanel').classList.add('playing');
    const p = this._play;
    let body;
    if (p.error) body = `<div class="liveph">Aufnahme konnte nicht geladen werden.<small>${tcEsc(p.error)}</small>
      <button type="button" class="pill" data-act="replay">${TC_I.refresh}Nochmal versuchen</button></div>`;
    else if (p.loading || !p.url) body = '<div class="liveph"><span class="spin"></span>Aufnahme wird geladen …</div>';
    else body = '<video class="cur" controls playsinline autoplay muted preload="auto"></video>';
    ph.innerHTML = `<div class="vbox">${body}</div><div class="pbar"></div>`;
    this._renderBar();
    const v = ph.querySelector('video');
    if (v) {
      this._wireVideo(v);
      this._attachVideo(v, p.url, p.mime);
    }
  }

  // Leiste unter dem Video; wird ohne das Video neu gezeichnet (Am-Stück-Wiedergabe)
  _renderBar(finished) {
    const el = this.shadowRoot.querySelector('.playhost .pbar');
    if (!el || !this._play) return;
    const p = this._play;
    const t = TC_TYPES[p.clip.primary];
    const day = this._days()[this._dayIdx].label;
    const older = this._neighbour(1), newer = this._neighbour(-1);
    el.innerHTML = `
        <button type="button" class="pill live" data-act="live" aria-label="Zurück zu Live">${TC_I.live}<span class="lfull">Zurück zu Live</span><span class="lshort">Live</span></button>
        <span class="pinfo"><b>${tcEsc(day)} · ${p.clip.timeFull}</b>
          <span class="tag" style="background:${t.bg};color:${t.color}">${t.label}</span>
          <span class="muted">${p.clip.dur} · ${p.hd === 'on' || p.hd === 'back' ? 'HD' : 'Schnell'} · ${p.lens ? 'Tele' : 'Weitwinkel'}${p.loading ? ' · lädt …' : ''}${p.hd === 'error' ? ' · HD: ' + tcEsc(p.hdError || 'nicht verfügbar') : ''}${p.hd === 'on' && p.sdError ? ' · Schnell nicht verfügbar (' + tcEsc(p.sdError) + ')' : ''}${finished ? ' · Ende' : ''}</span></span>
        ${p.url ? (p.hd === 'on' || p.hd === 'back'
          ? `<button type="button" class="pill hdbtn on" data-act="sd" ${p.hd === 'back' ? 'disabled' : ''} aria-label="Zurück zu Schnell">${p.hd === 'back' ? '<span class="spin sm"></span>' : ''}<span class="lfull">Zurück zu Schnell</span><span class="lshort">SD</span></button>`
          : `<button type="button" class="pill hdbtn" data-act="hd" ${p.hd === 'loading' ? 'disabled' : ''} aria-label="Diesen Clip in HD ansehen">${p.hd === 'loading' ? '<span class="spin sm"></span><span class="lfull">HD lädt</span><span class="lshort">HD</span>' : p.hd === 'error' ? '<span class="lfull">HD nochmal</span><span class="lshort">HD ↻</span>' : '<span class="lfull">In HD ansehen</span><span class="lshort">HD</span>'}</button>`) : ''}
        <button type="button" class="pill auto ${this._autoNext ? 'on' : ''}" data-act="autonext" aria-pressed="${this._autoNext}"
          aria-label="Aufnahmen am Stück abspielen">${TC_I.play}Am Stück</button>
        <span class="pnav">
          <button type="button" class="iconbtn" data-act="prev" ${older ? '' : 'disabled'} aria-label="Ältere Aufnahme">${TC_I.left}</button>
          <button type="button" class="iconbtn" data-act="next" ${newer ? '' : 'disabled'} aria-label="Neuere Aufnahme">${TC_I.right}</button>
        </span>`;
  }

  _css() {
    return `
      :host { display:block; --bg:#111317; --panel:var(--tc-panel,#1b1e24); --well:#0b0c0f; --line:#2d323b;
        --tx:#e8e9ec; --mut:#a3a9b3; --sel:#3a4152; --acc:#3f63c9;
        color:var(--tx); font-family: Inter, var(--ha-font-family-body, system-ui), sans-serif; }
      * { box-sizing:border-box; }
      button { font:inherit; color:inherit; cursor:pointer; -webkit-tap-highlight-color:transparent; }
      button:focus-visible { outline:2px solid #9ec3ff; outline-offset:2px; }
      svg { width:20px; height:20px; display:block; flex:none; }
      .wrap { max-width:1180px; margin:0 auto; padding:16px; display:flex; flex-direction:column; gap:20px; }
      .top { display:flex; justify-content:space-between; align-items:center; gap:16px; flex-wrap:wrap; }
      .tl { display:flex; align-items:center; gap:14px; }
      .iconbtn { width:44px; height:44px; border:0; border-radius:12px; background:var(--panel); display:flex; align-items:center; justify-content:center; }
      .iconbtn:disabled { opacity:.35; cursor:default; }
      .titles { display:flex; flex-direction:column; gap:2px; }
      .title { font-size:28px; font-weight:700; line-height:1.1; }
      .sub { font-size:13px; color:var(--mut); }
      .chips { display:flex; gap:8px; flex-wrap:wrap; }
      .chip { padding:8px 12px; border-radius:999px; background:var(--panel); color:#c9ced6; font-size:13px; display:inline-flex; align-items:center; gap:7px; }
      .chip.ok { background:#1d2a20; color:#8fd6a0; font-weight:600; }
      .dot { width:8px; height:8px; border-radius:50%; background:currentColor; display:inline-block; flex:none; }
      .panel { background:var(--panel); border-radius:20px; padding:20px; display:flex; flex-direction:column; gap:16px; }
      .livepanel { padding:16px; gap:14px; }
      .stage { position:relative; border-radius:14px; overflow:hidden; background:var(--well); aspect-ratio:16/9; }
      .livehost, .playhost, .vbox { position:absolute; inset:0; }
      .livehost[hidden], .playhost[hidden] { display:none; }
      .livehost > *:not(.liveph) { display:block; height:100%;
        --ha-card-border-radius:0; --ha-card-box-shadow:none; --ha-card-border-width:0; --ha-card-background:transparent; }
      .liveph { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:10px; color:#6f7682; font-size:15px; text-align:center; padding:16px; }
      .liveph svg { width:56px; height:56px; }
      .liveph small { font-size:12px; color:#6f7682; }
      .badges { position:absolute; top:14px; left:14px; right:14px; display:flex; justify-content:space-between; pointer-events:none; }
      .bright { display:flex; gap:8px; align-items:center; margin-left:auto; }
      .fsbtn { pointer-events:auto; width:40px; height:40px; border:0; border-radius:10px; background:#000000a0; color:#fff; display:flex; align-items:center; justify-content:center; }
      .qbtn { pointer-events:auto; height:40px; border:0; border-radius:10px; background:#000000a0; color:#fff; display:flex; align-items:center; gap:2px; padding:4px; }
      .qbtn span { padding:0 8px; height:32px; display:flex; align-items:center; border-radius:7px; font-size:12px; font-weight:700; letter-spacing:.3px; opacity:.55; }
      .qbtn span.on { background:#ffffff2e; opacity:1; }
      .stage.pseudofs { position:fixed; inset:0; z-index:9999; border-radius:0; aspect-ratio:auto; background:#000;
        padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }
      .stage:fullscreen { aspect-ratio:auto; border-radius:0; background:#000; }
      .stage:-webkit-full-screen { aspect-ratio:auto; border-radius:0; background:#000; }
      .badge { padding:5px 10px; border-radius:8px; font-size:12px; font-weight:700; }
      .badge.live { background:#c23b3b; color:#fff; }
      .badge.drive { background:#2a3550; color:#cfe0ff; font-weight:600; }
      .playhost { display:flex; flex-direction:column; }
      .playhost .vbox { position:relative; flex:1; min-height:0; background:#000; }
      /* Wiedergabe: Video behält 16:9, die Leiste kommt darunter statt hinein
         (auf dem iPhone hat die umgebrochene Leiste das Video sonst auf 0 px gedrückt) */
      .livepanel.playing .stage { aspect-ratio:auto; }
      .livepanel.playing .playhost { position:relative; inset:auto; }
      .livepanel.playing .playhost .vbox { flex:none; aspect-ratio:16/9; }
      .vbox video { position:absolute; inset:0; width:100%; height:100%; display:block; object-fit:contain; background:#000; }
      .vbox video.cur { z-index:2; }
      .vbox video.hdload { z-index:1; pointer-events:none; }
      .vbox .liveph { z-index:3; }
      .pill.hdbtn { min-height:40px; padding:0 12px; font-size:13px; font-weight:600; }
      .pill.hdbtn:disabled { opacity:.75; cursor:default; }
      .pill.hdbtn.on { border-color:#5a4a1f; background:#2e2614; color:#f5d58a; }
      .spin.sm { width:14px; height:14px; border-width:2px; }
      .pbar { display:flex; align-items:center; gap:12px; padding:10px 12px; background:#15171c; flex-wrap:wrap; }
      .pinfo { display:flex; align-items:center; gap:10px; flex:1; min-width:0; flex-wrap:wrap; font-size:14px; }
      .muted { color:var(--mut); font-size:13px; }
      .pnav { display:flex; gap:6px; }
      .pnav .iconbtn { width:40px; height:40px; background:#22262e; }
      .spin { width:28px; height:28px; border-radius:50%; border:3px solid #2d323b; border-top-color:#9ec3ff; animation:sp 0.9s linear infinite; }
      @keyframes sp { to { transform:rotate(360deg); } }
      .controls { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:16px; }
      .cl { display:flex; flex-direction:column; gap:10px; min-width:0; }
      .row { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
      .seg { display:flex; background:var(--bg); border-radius:12px; padding:4px; gap:4px; }
      .seg button { min-height:44px; padding:0 18px; border:0; border-radius:9px; font-size:14px; font-weight:600; background:transparent; }
      .seg button.on { background:var(--sel); }
      .seg.small { border-radius:10px; padding:3px; gap:3px; }
      .seg.small button { min-height:36px; padding:0 12px; border-radius:8px; font-size:13px; }
            .pill { min-height:44px; padding:0 16px; border:1px solid var(--line); border-radius:12px; background:#22262e; font-size:14px; display:inline-flex; align-items:center; gap:8px; }
      .pill:active, .d:active { background:#2c313b; }
      .pill.live { border-color:#5a2a2a; background:#2a1b1b; color:#ffb4b4; font-weight:600; }
      .lshort { display:none; }
      .pill.auto { min-height:40px; padding:0 12px; font-size:13px; color:var(--mut); }
      .pill.auto svg { width:16px; height:16px; }
      .pill.auto.on { border-color:#2f4a86; background:#1c2a44; color:#cfe0ff; font-weight:600; }
      .drivebtn { min-height:44px; padding:0 18px; border:0; border-radius:12px; background:var(--acc); color:#fff; font-size:14px; font-weight:600; }
      .drivebtn.stop { background:#b5462f; }
      .dpad[hidden], .presets[hidden] { display:none; }
      .dpad { display:grid; grid-template-columns:repeat(3,44px); grid-template-rows:repeat(3,44px); gap:4px; touch-action:none; user-select:none; -webkit-user-select:none; }
      .d { border:0; border-radius:12px; background:#22262e; display:flex; align-items:center; justify-content:center; touch-action:none; }
      .d.on { background:var(--acc); color:#fff; }
      .d.up { grid-column:2; grid-row:1; } .d.left { grid-column:1; grid-row:2; } .d.home { grid-column:2; grid-row:2; background:#2a3040; }
      .d.right { grid-column:3; grid-row:2; } .d.down { grid-column:2; grid-row:3; }
      .zoomrow { gap:12px; background:var(--bg); border-radius:12px; padding:6px 14px; min-height:44px; max-width:520px; }
      .zoomrow[hidden] { display:none; }
      .zlabel { font-size:13px; font-weight:600; color:var(--mut); }
      .zval { font-size:14px; font-weight:600; min-width:44px; text-align:right; font-variant-numeric:tabular-nums; }
      .zoom { flex:1; min-width:120px; height:32px; background:transparent; -webkit-appearance:none; appearance:none; }
      .zoom::-webkit-slider-runnable-track { height:6px; border-radius:3px; background:#3a4152; }
      .zoom::-moz-range-track { height:6px; border-radius:3px; background:#3a4152; }
      .zoom::-webkit-slider-thumb { -webkit-appearance:none; width:26px; height:26px; margin-top:-10px; border-radius:50%; background:#e8e9ec; border:0; box-shadow:0 1px 4px #0008; }
      .zoom::-moz-range-thumb { width:26px; height:26px; border-radius:50%; background:#e8e9ec; border:0; }
      .phead { display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; }
      .ghead { display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
      .ptitle { font-size:18px; font-weight:600; }
      .qhint { font-size:12px; color:var(--mut); }
      .days { display:flex; gap:6px; overflow-x:auto; max-width:100%; scrollbar-width:none; }
      .days::-webkit-scrollbar { display:none; }
      .tab { min-height:40px; padding:0 14px; border:0; border-radius:10px; font-size:13px; font-weight:600; background:var(--bg); white-space:nowrap; flex:none; }
      .tab.on { background:var(--sel); }
      .timeline { position:relative; height:56px; border-radius:10px; background:var(--bg); overflow:hidden; }
      .night { position:absolute; top:0; bottom:0; background:#171b26; }
      .nowline { position:absolute; top:4px; bottom:4px; width:2px; margin-left:-1px; background:#c23b3b; border-radius:2px; }
      .mark { position:absolute; top:8px; bottom:8px; min-width:10px; transform:translateX(-50%); border:0; border-radius:4px; padding:0; opacity:.95; }
      .mark.dim { opacity:.2; }
      .mark.sel { top:3px; bottom:3px; box-shadow:0 0 0 2px #fff; opacity:1; z-index:2; }
      .tlmsg { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; font-size:13px; color:var(--mut); }
      .hours { display:flex; justify-content:space-between; font-size:12px; color:var(--mut); margin-top:-8px; }
      .filters { display:flex; gap:6px; flex-wrap:wrap; }
      .fchip { min-height:40px; padding:0 14px; border:0; border-radius:999px; font-size:13px; font-weight:600; background:var(--bg); display:inline-flex; align-items:center; gap:7px; }
      .fchip.on { background:var(--tx); color:#111317; }
      .cnt { font-weight:500; opacity:.6; font-size:12px; }
      .grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(170px, 1fr)); gap:14px; }
      .tile { padding:0; border:2px solid transparent; border-radius:14px; background:var(--bg); text-align:left; overflow:hidden; display:flex; flex-direction:column; }
      .tile.sel { border-color:var(--ring); }
      .thumb { position:relative; aspect-ratio:16/9; width:100%; background:var(--well); display:flex; align-items:center; justify-content:center; color:#6f7682; overflow:hidden; }
      .thumb img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }
      .pi { position:relative; width:38px; height:38px; border-radius:50%; background:#000000a0; color:#fff; display:flex; align-items:center; justify-content:center; opacity:.85; }
      .pi svg { width:20px; height:20px; }
      .dur { position:absolute; bottom:8px; right:8px; padding:2px 7px; border-radius:6px; background:#000000b3; color:var(--tx); font-size:12px; }
      .meta { padding:10px 12px; display:flex; justify-content:space-between; align-items:center; gap:8px; }
      .time { font-size:15px; font-weight:600; }
      .tag { padding:3px 9px; border-radius:999px; font-size:12px; font-weight:600; white-space:nowrap; }
      .skel .thumb { animation:pl 1.4s ease-in-out infinite; }
      .sk { display:block; width:60%; height:14px; border-radius:6px; background:#22262e; }
      @keyframes pl { 50% { opacity:.5; } }
      .empty { padding:28px 12px; text-align:center; color:var(--mut); font-size:14px; display:flex; flex-direction:column; align-items:center; gap:12px; }
      .empty small { color:#6f7682; }
      @media (max-width: 600px) {
        .wrap { padding:8px; gap:14px; }
        .panel { padding:14px; }
        .title { font-size:24px; }
        .grid { grid-template-columns:repeat(2, minmax(0,1fr)); gap:10px; }
        .controls { grid-template-columns:1fr; justify-items:center; } .cl { align-items:center; } .row { justify-content:center; }
        .pbar { gap:8px; padding:10px; }
        /* iPhone: oben Info + Blättern, darunter die Knöpfe */
        .pinfo { order:-3; flex:1 1 0; min-width:0; gap:6px 8px; }
        .pnav { order:-2; align-self:flex-start; }
        .pbar::before { content:''; order:-1; flex-basis:100%; height:0; }
        .pbar .pill.live { padding:0 10px; gap:6px; }
        .pbar .pill.hdbtn, .pbar .pill.auto { padding:0 10px; gap:6px; }
        .pbar .pill { min-height:40px; }
        .pnav { gap:4px; } .pnav .iconbtn { width:38px; height:40px; }
        .lfull { display:none; } .lshort { display:inline; }
      }`;
  }
}

if (!customElements.get('terrasse-card')) {
  customElements.define('terrasse-card', TerrasseCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: 'terrasse-card',
    name: 'Terrasse (Reolink)',
    description: 'Livebild mit Steuerung, Zeitleiste und Aufnahmen der Terrassenkamera',
  });
  console.info('%c TERRASSE-CARD %c ' + TC_VERSION + ' ', 'background:#3f63c9;color:#fff;font-weight:700', 'background:#26262b;color:#f4f4f5');
}
