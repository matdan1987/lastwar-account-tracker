/* Last War Account-Tracker – Vanilla JS, Daten im Browser (localStorage) + JSON-Export */
(function () {
  'use strict';

  const STORE_KEY = 'lwat.state.v1';
  const TAB_KEY = 'lwat.tab';
  let GAME = null;       // data/game.json
  let BASE_HEROES = [];  // data/heroes.json
  let state = null;
  let heroFilter = { type: 'all', owned: false, q: '' };
  let saveTimer = null;

  // ---------------------------------------------------------------- utils
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => (v === '' || v == null || isNaN(Number(v))) ? 0 : Number(v);
  const fmt = n => num(n).toLocaleString('de-DE');
  const fmtShort = n => {
    n = num(n);
    if (n >= 1e9) return (n / 1e9).toFixed(2).replace('.', ',') + ' Mrd.';
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace('.', ',') + ' Mio.';
    if (n >= 1e3) return (n / 1e3).toFixed(0) + ' Tsd.';
    return String(n);
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function getPath(obj, path) {
    return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
  }
  function setPath(obj, path, val) {
    const keys = path.split('.');
    let o = obj;
    for (let i = 0; i < keys.length - 1; i++) {
      const k = keys[i];
      const nextIsIndex = /^\d+$/.test(keys[i + 1]);
      if (o[k] == null || typeof o[k] !== 'object') o[k] = nextIsIndex ? [] : {};
      o = o[k];
    }
    o[keys[keys.length - 1]] = val;
  }

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { t.hidden = true; }, 2200);
  }

  // ---------------------------------------------------------------- catalog
  function catalog() {
    return BASE_HEROES.concat(state.customHeroes || []);
  }
  function catMap() {
    const m = {};
    catalog().forEach(h => { m[h.id] = h; });
    return m;
  }

  // ---------------------------------------------------------------- state
  function emptyGear() {
    const g = {};
    GAME.gear.slots.forEach(s => { g[s.id] = { r: 0, l: 0, s: 0 }; });
    return g;
  }
  function defaultHero() {
    return {
      owned: false, rarity: '', level: 1, stars: 0, starStep: 0, power: '',
      skills: Array(GAME.hero.skillCount).fill(1), ew: 0, awaken: 0, gear: emptyGear(), note: ''
    };
  }
  function defaultState() {
    return {
      version: 1,
      updatedAt: null,
      profile: { name: '', server: '', alliance: '', hq: '', power: '', troopTier: '', mainType: 'auto' },
      heroes: {},
      squads: [1, 2, 3, 4].map(i => ({ name: `Squad ${i}`, power: '', heroes: [null, null, null, null, null] })),
      drone: { level: '', boost: '', components: {}, chips: { tank: {}, air: {}, missile: {} } },
      gorilla: { unlocked: false, bond: 0, training: {}, promotion: '', skills: [], squad: '1', power: '' },
      resources: {},
      custom: [],
      history: [],
      customHeroes: []
    };
  }
  function normalize(s) {
    const d = defaultState();
    const out = Object.assign(d, s || {});
    out.profile = Object.assign(defaultState().profile, out.profile || {});
    out.drone = Object.assign(defaultState().drone, out.drone || {});
    out.drone.chips = Object.assign({ tank: {}, air: {}, missile: {} }, out.drone.chips || {});
    out.gorilla = Object.assign(defaultState().gorilla, out.gorilla || {});
    if (!Array.isArray(out.squads)) out.squads = defaultState().squads;
    while (out.squads.length < 4) out.squads.push({ name: `Squad ${out.squads.length + 1}`, power: '', heroes: [null, null, null, null, null] });
    out.squads.forEach(sq => { sq.heroes = (sq.heroes || []).concat([null, null, null, null, null]).slice(0, 5); });
    ['custom', 'history', 'customHeroes'].forEach(k => { if (!Array.isArray(out[k])) out[k] = []; });
    return out;
  }
  function ensureHero(id) {
    if (!state.heroes[id]) state.heroes[id] = defaultHero();
    const h = state.heroes[id];
    if (!h.gear) h.gear = emptyGear();
    GAME.gear.slots.forEach(s => { if (!h.gear[s.id]) h.gear[s.id] = { r: 0, l: 0, s: 0 }; });
    if (!Array.isArray(h.skills)) h.skills = Array(GAME.hero.skillCount).fill(1);
    return h;
  }
  function load() {
    try { state = normalize(JSON.parse(localStorage.getItem(STORE_KEY) || 'null')); }
    catch (e) { state = defaultState(); }
  }
  function save(immediate) {
    state.updatedAt = new Date().toISOString();
    const el = $('#saveState');
    el.textContent = '● speichert …'; el.classList.add('dirty');
    clearTimeout(saveTimer);
    const run = () => {
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(state));
        el.textContent = '● gespeichert'; el.classList.remove('dirty');
      } catch (e) { el.textContent = '● Speichern fehlgeschlagen'; }
    };
    if (immediate) run(); else saveTimer = setTimeout(run, 350);
    save.flush = () => { if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; run(); } };
  }

  // ---------------------------------------------------------------- small render helpers
  const TYPES = () => GAME.types;
  function typeBadge(t) { return `<span class="badge ${t}">${esc(GAME.types[t]?.label || t)}</span>`; }
  function tierBadge(t) { return `<span class="badge tier-${esc(t)}">${esc(t)}</span>`; }
  function rarityBadge(r) { return r ? `<span class="badge ${String(r).toLowerCase()}">${esc(r)}</span>` : ''; }
  function starsHtml(stars, step) {
    let s = '';
    for (let i = 1; i <= GAME.hero.maxStars; i++) s += i <= stars ? '★' : '<span class="off">★</span>';
    return `<span class="stars">${s}${step ? `<span class="step">+${step}</span>` : ''}</span>`;
  }
  function numInput(path, val, opts = {}) {
    const { min = 0, max = '', step = 1, rerender = '', placeholder = '' } = opts;
    return `<input type="number" inputmode="numeric" data-bind="${path}" data-type="num" ${rerender ? `data-rerender="${rerender}"` : ''} value="${val === '' || val == null ? '' : esc(val)}" min="${min}" ${max !== '' ? `max="${max}"` : ''} step="${step}" placeholder="${esc(placeholder)}">`;
  }
  function textInput(path, val, placeholder = '') {
    return `<input type="text" data-bind="${path}" data-type="str" value="${esc(val ?? '')}" placeholder="${esc(placeholder)}">`;
  }
  function select(path, val, options, opts = {}) {
    const { type = 'str', rerender = '' } = opts;
    return `<select data-bind="${path}" data-type="${type}" ${rerender ? `data-rerender="${rerender}"` : ''}>${options.map(o =>
      `<option value="${esc(o.value)}" ${String(o.value) === String(val ?? '') ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`;
  }
  function field(label, inner) { return `<div class="field"><label>${esc(label)}</label>${inner}</div>`; }
  function pct(v) { return clamp(Math.round(v * 100), 0, 100); }
  function progressRow(label, frac) {
    const p = pct(frac);
    return `<div class="progress-row"><span>${esc(label)}</span><div class="bar"><span style="width:${p}%"></span></div><span class="pct">${p} %</span></div>`;
  }

  // ---------------------------------------------------------------- views
  const views = {
    overview: renderOverview,
    heroes: renderHeroes,
    squads: renderSquads,
    drone: renderDrone,
    gorilla: renderGorilla,
    more: renderMore
  };
  let currentTab = 'overview';

  function showTab(tab) {
    if (!views[tab]) tab = 'overview';
    currentTab = tab;
    try { localStorage.setItem(TAB_KEY, tab); } catch (e) { /* egal */ }
    $$('#tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    $$('.view').forEach(v => v.classList.toggle('active', v.dataset.view === tab));
    render(tab);
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  }
  function render(tab = currentTab) {
    const el = $(`.view[data-view="${tab}"]`);
    if (el) el.innerHTML = views[tab]();
    renderHeader();
  }
  function renderHeader() {
    const p = state.profile;
    $('#brandTitle').textContent = p.name || 'Commander';
    $('#brandSub').textContent = [p.server ? `Server #${p.server}` : '', p.alliance ? `[${p.alliance}]` : '', p.hq ? `HQ ${p.hq}` : ''].filter(Boolean).join(' · ') || 'Last War: Survival · Account-Tracker';
    $('#avatar').textContent = (p.name || 'LW').replace(/[^A-Za-zÄÖÜäöü0-9]/g, '').slice(0, 2).toUpperCase() || 'LW';
    $('#powerTop').textContent = p.power ? fmtShort(p.power) : '–';
  }

  // ---------- Overview / Fokus
  function computeRecs() {
    return LWRecommend.compute(state, catalog(), GAME);
  }
  function areaProgress() {
    const cm = catMap();
    const sq1 = state.squads[0].heroes.filter(id => id && cm[id] && state.heroes[id]?.owned);
    const H = id => state.heroes[id] || {};
    const res = {};
    if (sq1.length) {
      res.stars = sq1.reduce((a, id) => a + LWRecommend.effStars(H(id), GAME), 0) / (sq1.length * GAME.hero.maxStars);
      let g = 0, gm = 0;
      sq1.forEach(id => GAME.gear.slots.forEach(s => {
        const x = (H(id).gear || {})[s.id] || {};
        g += Math.min(num(x.r), 3) / 3 * 0.4 + num(x.l) / GAME.gear.maxLevel * 0.3 + num(x.s) / GAME.gear.maxStars * 0.3; gm++;
      }));
      res.gear = gm ? g / gm : 0;
      res.skills = sq1.reduce((a, id) => a + (H(id).skills || []).reduce((x, y) => x + num(y), 0) / (GAME.hero.skillCount * GAME.hero.maxSkill), 0) / sq1.length;
    }
    const comps = GAME.drone.components.map(c => num(state.drone.components[c.id]));
    const cmax = Math.max(1, ...comps);
    res.droneBalance = comps.some(Boolean) ? comps.reduce((a, b) => a + b, 0) / (comps.length * cmax) : 0;
    const tr = GAME.gorilla.trainingTracks.map(t => num(state.gorilla.training[t.id]));
    res.gorilla = state.gorilla.unlocked ? Math.min(1, tr.reduce((a, b) => a + b, 0) / (tr.length * GAME.gorilla.deployTraining)) : 0;
    return res;
  }

  function renderOverview() {
    const cm = catMap();
    const { list, mainType, formation } = computeRecs();
    const top = list.slice(0, 3), rest = list.slice(3, 12);
    const p = state.profile;
    const owned = Object.keys(state.heroes).filter(id => state.heroes[id].owned && cm[id]);
    const urCount = owned.filter(id => (state.heroes[id].rarity || cm[id].rarity) === 'UR').length;
    const squadPower = state.squads.reduce((a, s) => a + num(s.power), 0);
    const prog = areaProgress();

    const recHtml = (r, i, isTop) => `
      <div class="rec ${isTop ? 'top' : ''}">
        <div class="rank">${i + 1}</div>
        <div class="body">
          <div class="cat">${esc(r.cat)}</div>
          <div class="title">${esc(r.title)}</div>
          <div class="why">${esc(r.why)}</div>
          <div class="step">${esc(r.step)}</div>
        </div>
      </div>`;

    const first = top[0];
    return `
      ${first ? `
      <div class="card focus-hero">
        <div class="kicker">Main-Fokus jetzt</div>
        <h2>${esc(first.title)}</h2>
        <p>${esc(first.why)}</p>
      </div>` : ''}

      <div class="stats">
        <div class="stat"><div class="label">Gesamt-Kampfkraft</div><div class="value gold">${p.power ? fmtShort(p.power) : '–'}</div></div>
        <div class="stat"><div class="label">Haupttyp</div><div class="value blue">${esc(GAME.types[mainType].label)}</div></div>
        <div class="stat"><div class="label">Squad 1 Formation</div><div class="value" style="font-size:15px">${esc(formation.label)}</div></div>
        <div class="stat"><div class="label">Helden (UR)</div><div class="value">${owned.length} <span class="muted small">(${urCount})</span></div></div>
      </div>

      <div class="grid grid-2">
        <div class="card">
          <h3>🎯 Deine Top 3</h3>
          ${top.map((r, i) => recHtml(r, i, true)).join('') || '<div class="empty">Keine Empfehlungen – alles im grünen Bereich.</div>'}
        </div>
        <div class="card">
          <h3>📈 Fortschritt Squad 1</h3>
          ${prog.stars != null ? progressRow('Sterne', prog.stars) + progressRow('Ausrüstung', prog.gear) + progressRow('Skills', prog.skills) : '<p class="muted small">Weise Squad 1 Helden zu, um den Fortschritt zu sehen.</p>'}
          ${progressRow('Drohne (Balance)', prog.droneBalance)}
          ${progressRow('Gorilla-Training', prog.gorilla)}
          <hr class="sep">
          <div class="kv">
            <span class="k">Squad-Kampfkraft (Summe)</span><span class="v">${squadPower ? fmtShort(squadPower) : '–'}</span>
            <span class="k">Drohne</span><span class="v">${state.drone.level ? 'Lv. ' + esc(state.drone.level) : '–'}</span>
            <span class="k">Gorilla</span><span class="v">${state.gorilla.unlocked ? esc(GAME.gorilla.bondRanks[num(state.gorilla.bond)] || '–') : 'nicht frei'}</span>
            <span class="k">Truppenstufe</span><span class="v">${p.troopTier ? 'T' + esc(p.troopTier) : '–'}</span>
          </div>
        </div>
      </div>

      ${rest.length ? `
      <div class="card">
        <h3>Danach</h3>
        ${rest.map((r, i) => recHtml(r, i + 3, false)).join('')}
      </div>` : ''}

      <div class="card">
        <h3>👤 Profil</h3>
        <div class="field-row">
          ${field('Spielername', textInput('profile.name', p.name, 'z. B. Commander'))}
          ${field('Server', textInput('profile.server', p.server, 'z. B. 1234'))}
          ${field('Allianz', textInput('profile.alliance', p.alliance, 'Kürzel'))}
        </div>
        <div class="field-row">
          ${field('HQ-Level', numInput('profile.hq', p.hq, { min: 1, max: 40 }))}
          ${field('Gesamt-Kampfkraft', numInput('profile.power', p.power, { placeholder: 'z. B. 85000000' }))}
          ${field('Truppenstufe (T)', numInput('profile.troopTier', p.troopTier, { min: 1, max: 12 }))}
          ${field('Haupttyp', select('profile.mainType', p.mainType, [{ value: 'auto', label: 'Automatisch (Squad 1)' }].concat(Object.keys(GAME.types).map(t => ({ value: t, label: GAME.types[t].label }))), { rerender: 'overview' }))}
        </div>
        <div class="btn-row">
          <button class="btn primary" data-action="snapshot">📸 Stand im Verlauf speichern</button>
        </div>
      </div>

      <p class="note">${esc(GAME.season.name)}: ${esc(GAME.season.note)} Die Empfehlungen sind Faustregeln aus Community-Guides – du kannst die Gewichte in <span class="mono">data/game.json</span> anpassen.</p>
    `;
  }

  // ---------- Heroes
  function renderHeroes() {
    const cm = catalog();
    let list = cm.slice();
    if (heroFilter.type !== 'all') list = list.filter(h => h.type === heroFilter.type);
    if (heroFilter.owned) list = list.filter(h => state.heroes[h.id]?.owned);
    if (heroFilter.q) list = list.filter(h => h.name.toLowerCase().includes(heroFilter.q.toLowerCase()));
    const ts = GAME.tierScore;
    list.sort((a, b) => {
      const oa = state.heroes[a.id]?.owned ? 1 : 0, ob = state.heroes[b.id]?.owned ? 1 : 0;
      if (oa !== ob) return ob - oa;
      return (ts[b.tier] || 0) - (ts[a.tier] || 0) || a.name.localeCompare(b.name);
    });
    const ownedN = Object.values(state.heroes).filter(h => h.owned).length;

    const chip = (val, label) => `<button class="chip ${heroFilter.type === val ? 'active' : ''}" data-action="hfilter" data-val="${val}">${label}</button>`;
    return `
      <div class="section-head">
        <div><h2>Helden</h2><p>${ownedN} von ${cm.length} erfasst · antippen zum Bearbeiten</p></div>
      </div>
      <div class="chips">
        ${chip('all', 'Alle')}
        ${Object.keys(GAME.types).map(t => chip(t, GAME.types[t].label)).join('')}
        <button class="chip ${heroFilter.owned ? 'active' : ''}" data-action="howned">Nur meine</button>
      </div>
      <div class="field"><input type="text" id="heroSearch" placeholder="Held suchen …" value="${esc(heroFilter.q)}"></div>
      <div class="grid grid-hero">
        ${list.map(h => heroCard(h)).join('') || '<div class="empty">Keine Treffer.</div>'}
      </div>
    `;
  }
  function heroCard(c) {
    const h = state.heroes[c.id];
    const owned = h?.owned;
    const rar = (h?.rarity) || c.rarity;
    const inSquad = state.squads.findIndex(s => s.heroes.includes(c.id));
    const gearDots = owned ? GAME.gear.slots.map(s => `<span class="gear-dot r${num(h.gear?.[s.id]?.r)}"></span>`).join('') : '';
    return `
      <button class="hero-card rar-${esc(rar)} ${owned ? '' : 'unowned'}" data-action="hero" data-id="${esc(c.id)}" aria-label="${esc(c.name)}">
        <span class="rays"></span>
        <span class="type-ic" title="${esc(GAME.types[c.type]?.label)}">${typeIcon(c.type)}</span>
        <span class="tier">${tierBadge(c.tier)}</span>
        ${inSquad >= 0 && owned ? `<span class="squad-tag">S${inSquad + 1}</span>` : ''}
        <span class="portrait">${esc(c.name.charAt(0))}</span>
        <span class="foot">
          ${owned ? `<span class="lv">Lv.${num(h.level) || 1}</span>` : ''}
          <span class="name" style="display:block">${esc(c.name)}</span>
          ${owned ? `<span style="display:block">${starsHtml(num(h.stars), num(h.starStep))}</span><span class="gear-dots">${gearDots}</span>`
                  : `<span class="small" style="display:block;color:#ddd">+ erfassen</span>`}
        </span>
      </button>`;
  }
  function typeIcon(t) {
    const icons = {
      tank: '<svg viewBox="0 0 24 24" fill="#7ee8ff"><rect x="2" y="13" width="20" height="6" rx="3"/><rect x="6" y="8" width="10" height="5" rx="1.5"/><rect x="15" y="9.5" width="8" height="2" rx="1"/></svg>',
      air: '<svg viewBox="0 0 24 24" fill="#d4c2ff"><path d="M12 1.5l2 7 8 5v2.5l-8-2.5v4.5l2.5 2V22L12 20.8 7.5 22v-2l2.5-2v-4.5l-8 2.5v-2.5l8-5z"/></svg>',
      missile: '<svg viewBox="0 0 24 24" fill="#ffb0b0"><path d="M12 1c2.5 2 4 5 4 9v7l2.5 3v2h-4l-1-2h-3l-1 2h-4v-2L8 17v-7c0-4 1.5-7 4-9z"/></svg>'
    };
    return icons[t] || '';
  }

  function openHero(id) {
    const c = catMap()[id];
    if (!c) return;
    const h = ensureHero(id);
    const base = `heroes.${id}`;
    const rarOpts = ['', 'SR', 'SSR', 'UR'].map(r => ({ value: r, label: r || `Standard (${c.rarity})` }));
    const gearHtml = GAME.gear.slots.map(s => {
      const g = h.gear[s.id];
      const prioIdx = (GAME.gear.priorityByRole[c.role] || []).indexOf(s.id);
      return `
        <div class="gear-box g${num(g.r)}">
          <div class="gt"><span>${esc(s.label)}</span><span class="muted small">Prio ${prioIdx + 1}</span></div>
          ${field('Seltenheit', select(`${base}.gear.${s.id}.r`, g.r, GAME.gear.rarities.map((r, i) => ({ value: i, label: r })), { type: 'num' }))}
          <div class="field-row">
            ${field('Level', numInput(`${base}.gear.${s.id}.l`, g.l, { max: GAME.gear.maxLevel }))}
            ${field('Sterne', numInput(`${base}.gear.${s.id}.s`, g.s, { max: GAME.gear.maxStars }))}
          </div>
        </div>`;
    }).join('');

    openSheet(`
      <div class="sheet-head rar-${esc(h.rarity || c.rarity)}">
        <div>
          <h2>${esc(c.name)}</h2>
          <div class="badges" style="display:flex;gap:4px;margin-top:6px">${typeBadge(c.type)}${tierBadge(c.tier)}<span class="badge">${esc(GAME.roles[c.role])}</span>${c.awaken ? '<span class="badge tier-S">Erwachen</span>' : ''}</div>
        </div>
        <button class="sheet-close" data-action="close" aria-label="Schließen">×</button>
      </div>

      <label class="check"><input type="checkbox" data-bind="${base}.owned" data-type="bool" ${h.owned ? 'checked' : ''}> Besitze ich</label>

      <h4>Basis</h4>
      <div class="field-row">
        ${field('Seltenheit', select(`${base}.rarity`, h.rarity, rarOpts))}
        ${field('Level', numInput(`${base}.level`, h.level, { min: 1, max: GAME.hero.maxLevel }))}
        ${field('Kampfkraft (optional)', numInput(`${base}.power`, h.power))}
      </div>
      <div class="field"><label>Sterne</label>
        <div class="star-pick" data-star-path="${base}.stars">
          ${Array.from({ length: GAME.hero.maxStars }, (_, i) => `<button type="button" class="${i < num(h.stars) ? 'on' : ''}" data-action="star" data-val="${i + 1}">★</button>`).join('')}
          <button type="button" class="btn small" data-action="star" data-val="0" style="font-size:12px;margin-left:6px">0</button>
        </div>
      </div>
      ${field(`Zwischenstufe (0–${GAME.hero.starSteps})`, numInput(`${base}.starStep`, h.starStep, { max: GAME.hero.starSteps }))}

      <h4>Skills</h4>
      <div class="field-row">
        ${GAME.hero.skillLabels.map((l, i) => field(l, numInput(`${base}.skills.${i}`, h.skills[i], { min: 1, max: GAME.hero.maxSkill }))).join('')}
      </div>

      <h4>Exklusivwaffe${c.awaken ? ' & Erwachen' : ''}</h4>
      <div class="field-row">
        ${field(c.ew ? 'Exklusivwaffe Lv.' : 'Exklusivwaffe Lv. (falls vorhanden)', numInput(`${base}.ew`, h.ew, { max: GAME.hero.maxEw }))}
        ${c.awaken ? field('Erwachen-Sterne', numInput(`${base}.awaken`, h.awaken, { max: GAME.hero.maxAwaken })) : ''}
      </div>
      ${c.awaken ? `<p class="note">Erwachen braucht 5 Sterne + Exklusivwaffe Lv. ${GAME.hero.ewAwakenGate}.</p>` : ''}

      <h4>Ausrüstung</h4>
      <div class="gear-grid">${gearHtml}</div>

      <h4>Notiz</h4>
      <textarea rows="2" data-bind="${base}.note" data-type="str" placeholder="z. B. Splitter-Plan, Event-Termin …">${esc(h.note)}</textarea>

      <div class="btn-row" style="margin-top:14px">
        <button class="btn primary" data-action="close">Fertig</button>
        ${c.custom ? `<button class="btn danger" data-action="delhero" data-id="${esc(id)}">Eigenen Helden löschen</button>` : ''}
      </div>
    `, () => render('heroes'));
  }

  // ---------- Squads
  function renderSquads() {
    const cm = catMap();
    const owned = catalog().filter(c => state.heroes[c.id]?.owned);
    const opts = [{ value: '', label: '— leer —' }].concat(
      Object.keys(GAME.types).flatMap(t => owned.filter(c => c.type === t).map(c => ({ value: c.id, label: `${GAME.types[t].short} · ${c.name}` }))));

    return `
      <div class="section-head">
        <div><h2>Squads</h2><p>Squad 1 ist dein Hauptsquad – darauf basieren die Empfehlungen.</p></div>
      </div>
      ${owned.length ? '' : '<div class="card empty"><div class="big">✦</div>Markiere zuerst im Tab „Helden“, welche Helden du besitzt.</div>'}
      ${state.squads.map((sq, i) => {
        const ids = sq.heroes.filter(Boolean);
        const f = LWRecommend.formationInfo(ids, cm);
        const counts = Object.keys(f.count).filter(t => f.count[t]).map(t => `${f.count[t]}× ${GAME.types[t].label}`).join(', ');
        const gorillaHere = state.gorilla.unlocked && String(state.gorilla.squad) === String(i + 1);
        return `
        <div class="card">
          <h3>${esc(sq.name || 'Squad ' + (i + 1))} ${gorillaHere ? '<span class="badge tier-S">🦍 Gorilla</span>' : ''}</h3>
          <div class="field-row">
            ${field('Name', textInput(`squads.${i}.name`, sq.name))}
            ${field('Kampfkraft', numInput(`squads.${i}.power`, sq.power))}
          </div>
          <div class="field"><label>Helden (5 Plätze)</label>
            <div class="squad-slots">
              ${sq.heroes.map((id, j) => select(`squads.${i}.heroes.${j}`, id || '', opts, { rerender: 'squads' })).join('')}
            </div>
          </div>
          <div class="formation">
            Formation: <span class="${f.bonus >= 20 ? 'ok' : 'warn'}">${esc(f.label)}</span>${counts ? ` <span class="muted">· ${esc(counts)}</span>` : ''}
          </div>
        </div>`;
      }).join('')}
      <p class="note">Formationsbonus: 5 gleiche Typen +20 %, 4 gleiche +15 %, 3+2 +10 %, 3 gleiche +5 %.</p>
    `;
  }

  // ---------- Drone
  function renderDrone() {
    const d = state.drone;
    const chipOpts = GAME.drone.chipRarities.map((r, i) => ({ value: i, label: r }));
    const boost = num(d.boost);
    return `
      <div class="section-head">
        <div><h2>Taktische Drohne</h2><p>Wirkt auf alle Squads – Komponenten möglichst gleichmäßig halten.</p></div>
      </div>
      <div class="card">
        <h3>Basis</h3>
        <div class="field-row">
          ${field('Drohnen-Level', numInput('drone.level', d.level, { min: 1 }))}
          ${field('Kampffortschritt (Combat Boost)', numInput('drone.boost', d.boost))}
          ${field('Drohnen-Kampfkraft', numInput('drone.power', d.power))}
        </div>
        <div class="kv small">
          ${GAME.drone.boostUnlocks.map(u => `<span class="k">${esc(u.label)} ab ${u.at}</span><span class="v" style="color:${boost >= u.at ? 'var(--green)' : 'var(--muted)'}">${boost >= u.at ? '✓ frei' : 'noch ' + (u.at - boost)}</span>`).join('')}
        </div>
      </div>
      <div class="card">
        <h3>Komponenten</h3>
        <div class="field-row">
          ${GAME.drone.components.map(c => field(c.label, numInput(`drone.components.${c.id}`, d.components[c.id]))).join('')}
        </div>
      </div>
      ${Object.keys(GAME.types).map(t => `
        <div class="card">
          <h3>Skill-Chips ${typeBadge(t)}</h3>
          <div class="gear-grid">
            ${GAME.drone.chipSlots.map(s => {
              const v = (d.chips[t] || {})[s.id] || {};
              return `<div class="gear-box">
                <div class="gt"><span>${esc(s.label)}</span></div>
                ${field('Chip', select(`drone.chips.${t}.${s.id}.r`, v.r || 0, chipOpts, { type: 'num' }))}
                ${field('Level', numInput(`drone.chips.${t}.${s.id}.l`, v.l))}
              </div>`;
            }).join('')}
          </div>
        </div>`).join('')}
    `;
  }

  // ---------- Gorilla
  function renderGorilla() {
    const g = state.gorilla;
    const bondOpts = GAME.gorilla.bondRanks.map((r, i) => ({ value: i, label: r }));
    const sqOpts = [{ value: '', label: 'kein Einsatz' }].concat(state.squads.map((s, i) => ({ value: String(i + 1), label: s.name || `Squad ${i + 1}` })));
    const pc = GAME.gorilla.promotionCost;
    const R = state.resources;
    const deployable = num(g.bond) >= GAME.gorilla.deployRank;
    return `
      <div class="section-head">
        <div><h2>Overlord-Gorilla</h2><p>Einsatzbereit ab „${esc(GAME.gorilla.bondRanks[GAME.gorilla.deployRank])}“.</p></div>
      </div>
      <div class="card">
        <label class="check"><input type="checkbox" data-bind="gorilla.unlocked" data-type="bool" data-rerender="gorilla" ${g.unlocked ? 'checked' : ''}> Gorilla freigeschaltet</label>
      </div>
      <div class="${g.unlocked ? '' : 'hidden'}">
        <div class="card">
          <h3>Bindung & Einsatz ${deployable ? '<span class="badge ok">einsatzbereit</span>' : '<span class="badge">noch nicht einsatzbereit</span>'}</h3>
          <div class="field-row">
            ${field('Bindungsrang', select('gorilla.bond', g.bond, bondOpts, { type: 'num', rerender: 'gorilla' }))}
            ${field('Beförderungsstufe', numInput('gorilla.promotion', g.promotion))}
            ${field('Einsatz in', select('gorilla.squad', g.squad, sqOpts))}
            ${field('Gorilla-Kampfkraft', numInput('gorilla.power', g.power))}
          </div>
        </div>
        <div class="card">
          <h3>Spezialtraining</h3>
          <div class="card-sub">Für den Einsatz: jeder Zweig Lv. ${GAME.gorilla.deployTraining}.</div>
          <div class="field-row">
            ${GAME.gorilla.trainingTracks.map(t => field(t.label, numInput(`gorilla.training.${t.id}`, g.training[t.id]))).join('')}
          </div>
          ${GAME.gorilla.trainingTracks.map(t => progressRow(t.label, num(g.training[t.id]) / GAME.gorilla.deployTraining)).join('')}
        </div>
        <div class="card">
          <h3>Skills</h3>
          <div class="field-row">
            ${Array.from({ length: GAME.gorilla.skillCount }, (_, i) => field(`Skill ${i + 1}`, numInput(`gorilla.skills.${i}`, (g.skills || [])[i]))).join('')}
          </div>
        </div>
        <div class="card">
          <h3>Material für die Beförderung</h3>
          <div class="kv">
            <span class="k">Trainingszertifikate</span><span class="v">${fmt(R.certificates)} / ${fmt(pc.certificates)}</span>
            <span class="k">Trainingsbücher</span><span class="v">${fmt(R.guidebooks)} / ${fmt(pc.guidebooks)}</span>
            <span class="k">Bindungsabzeichen</span><span class="v">${fmt(R.bondBadges)} / ${fmt(pc.bondBadges)}</span>
          </div>
          <p class="note">Vorräte trägst du unter „Mehr → Ressourcen“ ein.</p>
        </div>
      </div>
    `;
  }

  // ---------- More
  function renderMore() {
    const R = state.resources;
    const hist = state.history.slice().sort((a, b) => a.date.localeCompare(b.date));
    return `
      <div class="section-head"><div><h2>Mehr</h2><p>Ressourcen, eigene Ziele, Verlauf und Datensicherung.</p></div></div>

      <div class="card">
        <h3>📦 Ressourcen-Vorrat</h3>
        <div class="card-sub">Optional – macht die Empfehlungen genauer (z. B. „Blaupausen reichen, jetzt befördern“).</div>
        <div class="field-row">
          ${GAME.resources.map(r => field(r.label, numInput(`resources.${r.id}`, R[r.id]))).join('')}
        </div>
      </div>

      <div class="card">
        <h3>🎯 Eigene Bereiche & Ziele</h3>
        <div class="card-sub">Für alles, was oben fehlt: Forschung, Dekorationen, Gebäude, Taktikkarten …</div>
        ${state.custom.map((c, i) => `
          <div class="gear-box" style="margin-bottom:8px">
            <div class="field-row">
              ${field('Bereich', textInput(`custom.${i}.name`, c.name, 'z. B. Forschung: Spezialtraining'))}
              ${field('Aktuell', numInput(`custom.${i}.value`, c.value))}
              ${field('Ziel', numInput(`custom.${i}.target`, c.target))}
            </div>
            ${field('Notiz / nächster Schritt', textInput(`custom.${i}.note`, c.note))}
            <div class="btn-row">
              <label class="check small"><input type="checkbox" data-bind="custom.${i}.priority" data-type="bool" ${c.priority ? 'checked' : ''}> Priorität</label>
              <button class="btn small danger" data-action="delcustom" data-i="${i}">Entfernen</button>
            </div>
          </div>`).join('')}
        <button class="btn green" data-action="addcustom">+ Bereich hinzufügen</button>
      </div>

      <div class="card chart">
        <h3>📸 Verlauf</h3>
        ${hist.length >= 2 ? historyChart(hist) : '<p class="muted small">Speichere auf der Fokus-Seite regelmäßig deinen Stand – ab zwei Einträgen siehst du hier die Kurve.</p>'}
        ${hist.length ? `<div class="kv" style="margin-top:10px">${hist.slice().reverse().slice(0, 12).map(h =>
          `<span class="k">${new Date(h.date).toLocaleDateString('de-DE')}</span><span class="v">${h.power ? fmtShort(h.power) : '–'} · S1 ${h.squads?.[0] ? fmtShort(h.squads[0]) : '–'}</span>`).join('')}</div>
          <div class="btn-row" style="margin-top:10px"><button class="btn small danger" data-action="clearhist">Verlauf leeren</button></div>` : ''}
      </div>

      <div class="card">
        <h3>➕ Eigener Held</h3>
        <div class="card-sub">Neuer Held im Spiel, der noch nicht im Katalog steht?</div>
        <div class="field-row">
          <div class="field"><label>Name</label><input type="text" id="nhName" placeholder="Name"></div>
          <div class="field"><label>Typ</label><select id="nhType">${Object.keys(GAME.types).map(t => `<option value="${t}">${GAME.types[t].label}</option>`).join('')}</select></div>
          <div class="field"><label>Rolle</label><select id="nhRole">${Object.keys(GAME.roles).map(r => `<option value="${r}">${GAME.roles[r]}</option>`).join('')}</select></div>
          <div class="field"><label>Seltenheit</label><select id="nhRar"><option>UR</option><option>SSR</option><option>SR</option></select></div>
          <div class="field"><label>Meta-Stufe</label><select id="nhTier">${Object.keys(GAME.tierScore).map(t => `<option ${t === 'A' ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        </div>
        <label class="check small" style="margin-bottom:10px"><input type="checkbox" id="nhAwaken"> Hat Erwachen</label>
        <button class="btn green" data-action="addhero">Held anlegen</button>
      </div>

      <div class="card">
        <h3>💾 Daten</h3>
        <div class="card-sub">Alles liegt nur in diesem Browser. Für Handy ↔ PC: exportieren und auf dem anderen Gerät importieren.</div>
        <div class="btn-row">
          <button class="btn primary" data-action="export">Export (JSON)</button>
          <button class="btn" data-action="import">Import (JSON)</button>
          <button class="btn" data-action="demo">Demo-Daten laden</button>
          <button class="btn danger" data-action="reset">Alles löschen</button>
        </div>
        <p class="muted small" style="margin-top:10px">Letzte Änderung: ${state.updatedAt ? new Date(state.updatedAt).toLocaleString('de-DE') : '–'}</p>
      </div>

      <p class="note">Inoffizielles Fan-Tool, nicht mit dem Spielentwickler verbunden. Heldenkatalog: <span class="mono">data/heroes.json</span>, Regeln & Gewichte: <span class="mono">data/game.json</span>.</p>
    `;
  }

  function historyChart(hist) {
    const W = 600, Hh = 180, pad = 30;
    const pts = hist.map(h => ({ t: new Date(h.date).getTime(), v: num(h.power) || num((h.squads || [])[0]) }));
    const tmin = pts[0].t, tmax = pts[pts.length - 1].t || tmin + 1;
    const vmin = Math.min(...pts.map(p => p.v)), vmax = Math.max(...pts.map(p => p.v));
    const vr = (vmax - vmin) || 1, tr = (tmax - tmin) || 1;
    const x = t => pad + (t - tmin) / tr * (W - pad * 2);
    const y = v => Hh - pad + 6 - (v - vmin) / vr * (Hh - pad * 1.6);
    const line = pts.map(p => `${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
    return `<svg viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" role="img" aria-label="Kampfkraft-Verlauf">
      <defs><linearGradient id="lg" x1="0" x2="1"><stop offset="0" stop-color="#22d3ee"/><stop offset="1" stop-color="#a78bfa"/></linearGradient></defs>
      <line class="axis" x1="${pad}" y1="${Hh - pad + 6}" x2="${W - pad}" y2="${Hh - pad + 6}"/>
      <polyline points="${line}" fill="none" stroke="url(#lg)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
      ${pts.map(p => `<circle cx="${x(p.t).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="3.5" fill="#a78bfa"/>`).join('')}
      <text x="${pad}" y="14">${fmtShort(vmax)}</text>
      <text x="${pad}" y="${Hh - 4}">${new Date(tmin).toLocaleDateString('de-DE')}</text>
      <text x="${W - pad}" y="${Hh - 4}" text-anchor="end">${new Date(tmax).toLocaleDateString('de-DE')}</text>
    </svg>`;
  }

  // ---------------------------------------------------------------- sheet
  let sheetOnClose = null;
  function openSheet(html, onClose) {
    const sh = $('#sheet');
    sh.innerHTML = html;
    sh.hidden = false; $('#sheetBackdrop').hidden = false;
    document.body.style.overflow = 'hidden';
    sheetOnClose = onClose || null;
    sh.scrollTop = 0;
  }
  function closeSheet() {
    $('#sheet').hidden = true; $('#sheetBackdrop').hidden = true;
    document.body.style.overflow = '';
    if (sheetOnClose) { const f = sheetOnClose; sheetOnClose = null; f(); }
  }

  // ---------------------------------------------------------------- actions
  function snapshot() {
    const today = new Date().toISOString().slice(0, 10);
    const entry = { date: new Date().toISOString(), power: num(state.profile.power), squads: state.squads.map(s => num(s.power)), heroes: Object.values(state.heroes).filter(h => h.owned).length };
    const idx = state.history.findIndex(h => h.date.slice(0, 10) === today);
    if (idx >= 0) state.history[idx] = entry; else state.history.push(entry);
    save(true);
    toast(idx >= 0 ? 'Heutiger Stand aktualisiert' : 'Stand im Verlauf gespeichert');
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `lastwar-tracker-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Export erstellt');
  }

  function importJson(file) {
    const r = new FileReader();
    r.onload = () => {
      try {
        const data = JSON.parse(r.result);
        if (!data || typeof data !== 'object' || !data.heroes) throw new Error('kein Tracker-Export');
        state = normalize(data);
        save(true); render(); toast('Import erfolgreich');
      } catch (e) { toast('Import fehlgeschlagen: ' + e.message); }
    };
    r.readAsText(file);
  }

  function slug(s) {
    return 'x-' + String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }

  // Demo mit frei erfundenen Werten
  function demoState() {
    const s = defaultState();
    s.profile = { name: 'Commander Demo', server: '0815', alliance: 'DEMO', hq: 30, power: 78400000, troopTier: 10, mainType: 'tank' };
    const H = (id, o) => { s.heroes[id] = Object.assign(defaultHero(), { owned: true }, o); };
    const gear = (a, b, c, d) => {
      const mk = x => ({ r: x[0], l: x[1], s: x[2] });
      return { gun: mk(a), chip: mk(b), armor: mk(c), radar: mk(d) };
    };
    H('kimberly', { level: 140, stars: 5, starStep: 0, skills: [30, 28, 26, 25], ew: 17, gear: gear([3, 40, 2], [3, 40, 1], [3, 30, 0], [3, 40, 0]) });
    H('murphy', { level: 140, stars: 4, starStep: 2, skills: [25, 22, 22, 20], ew: 10, gear: gear([3, 20, 0], [2, 20, 0], [3, 40, 2], [3, 40, 1]) });
    H('marshall', { level: 135, stars: 4, starStep: 0, skills: [24, 20, 20, 18], ew: 5, gear: gear([3, 40, 0], [2, 30, 0], [3, 25, 0], [3, 30, 0]) });
    H('williams', { level: 120, stars: 3, starStep: 3, skills: [20, 18, 15, 15], gear: gear([2, 30, 0], [2, 20, 0], [3, 35, 0], [3, 20, 0]) });
    H('stetmann', { level: 130, stars: 4, starStep: 1, skills: [22, 22, 20, 18], ew: 0, gear: gear([3, 40, 0], [3, 30, 0], [2, 20, 0], [2, 20, 0]) });
    H('dva', { level: 110, stars: 3, starStep: 0, skills: [15, 15, 12, 10], gear: gear([3, 20, 0], [3, 10, 0], [2, 10, 0], [2, 10, 0]) });
    H('carlie', { level: 100, stars: 2, starStep: 2, skills: [10, 10, 8, 8], gear: gear([2, 10, 0], [1, 10, 0], [3, 10, 0], [2, 10, 0]) });
    H('tesla', { level: 95, stars: 2, starStep: 0, skills: [10, 8, 8, 6], gear: gear([2, 10, 0], [2, 10, 0], [1, 5, 0], [1, 5, 0]) });
    H('swift', { level: 90, stars: 2, starStep: 1, skills: [9, 8, 7, 6] });
    H('mason', { level: 100, stars: 3, rarity: 'UR', skills: [12, 12, 10, 10], gear: gear([3, 15, 0], [2, 10, 0], [2, 5, 0], [1, 5, 0]) });
    s.squads[0] = { name: 'Main Panzer', power: 31200000, heroes: ['kimberly', 'murphy', 'marshall', 'williams', 'stetmann'] };
    s.squads[1] = { name: 'Flieger', power: 17600000, heroes: ['dva', 'carlie', 'mason', null, null] };
    s.squads[2] = { name: 'Raketen', power: 9800000, heroes: ['tesla', 'swift', null, null, null] };
    s.drone = { level: 86, boost: 132, power: 4200000,
      components: { radar: 7, turbo: 7, armor: 6, scope: 4, fuel: 7, missile: 6 },
      chips: { tank: { initial: { r: 3, l: 5 }, attack: { r: 2, l: 4 }, interference: { r: 2, l: 3 }, defense: { r: 0, l: 0 } }, air: {}, missile: {} } };
    s.gorilla = { unlocked: true, bond: 8, training: { attack: 100, defense: 74, survival: 88 }, promotion: 2, skills: [5, 4, 3, 1], squad: '1', power: 2100000 };
    s.resources = { urShards: 40, skillMedals: 18500, legBlueprints: 12, mythBlueprints: 2, ore: 64000, ewMaterial: 30, droneParts: 900, combatData: 52000, chipPremium: 120, guidebooks: 41000, certificates: 600, bondBadges: 9 };
    s.custom = [{ name: 'Forschung: Spezialtraining', value: 14, target: 20, note: 'Nach Kasernen-Upgrade fortsetzen', priority: false }];
    const now = Date.now();
    s.history = [
      { date: new Date(now - 42 * 864e5).toISOString(), power: 61200000, squads: [25400000] },
      { date: new Date(now - 28 * 864e5).toISOString(), power: 67000000, squads: [27100000] },
      { date: new Date(now - 14 * 864e5).toISOString(), power: 72900000, squads: [29300000] },
      { date: new Date(now - 1 * 864e5).toISOString(), power: 78400000, squads: [31200000] }
    ];
    return s;
  }

  // ---------------------------------------------------------------- events
  function onInput(e) {
    const t = e.target;
    if (t.id === 'heroSearch') {
      heroFilter.q = t.value;
      const pos = t.selectionStart;
      render('heroes');
      const n = $('#heroSearch'); n.focus(); try { n.setSelectionRange(pos, pos); } catch (er) { /* egal */ }
      return;
    }
    const path = t.dataset.bind;
    if (!path) return;
    let val;
    switch (t.dataset.type) {
      case 'num': val = t.value === '' ? '' : Number(t.value); break;
      case 'bool': val = t.checked; break;
      default: val = t.value;
    }
    if (path.startsWith('squads.') && path.includes('.heroes.') && val === '') val = null;
    // Ein Held darf nur in einem Squad stehen
    if (path.startsWith('squads.') && path.includes('.heroes.') && val) {
      state.squads.forEach((sq, i) => sq.heroes.forEach((id, j) => {
        if (id === val && path !== `squads.${i}.heroes.${j}`) { sq.heroes[j] = null; toast(`${catMap()[val]?.name} aus ${sq.name} entfernt`); }
      }));
    }
    if (path.startsWith('heroes.')) ensureHero(path.split('.')[1]);
    setPath(state, path, val);
    save();
    if (path.startsWith('profile.')) renderHeader();
    if (e.type === 'change' && t.dataset.rerender) render(t.dataset.rerender);
  }

  function onClick(e) {
    const b = e.target.closest('[data-action], [data-tab]');
    if (!b) return;
    if (b.dataset.tab) { showTab(b.dataset.tab); return; }
    const a = b.dataset.action;
    switch (a) {
      case 'hfilter': heroFilter.type = b.dataset.val; render('heroes'); break;
      case 'howned': heroFilter.owned = !heroFilter.owned; render('heroes'); break;
      case 'hero': openHero(b.dataset.id); break;
      case 'close': closeSheet(); break;
      case 'star': {
        const wrap = b.closest('[data-star-path]');
        const path = wrap.dataset.starPath;
        const v = Number(b.dataset.val);
        setPath(state, path, v);
        if (v > 0) setPath(state, path.replace(/\.stars$/, '.owned'), true);
        $$('button[data-val]', wrap).forEach(x => { const n = Number(x.dataset.val); if (n > 0) x.classList.toggle('on', n <= v); });
        const own = $(`#sheet input[data-bind="${path.replace(/\.stars$/, '.owned')}"]`); if (own) own.checked = getPath(state, path.replace(/\.stars$/, '.owned'));
        save();
        break;
      }
      case 'snapshot': snapshot(); break;
      case 'export': exportJson(); break;
      case 'import': $('#importFile').click(); break;
      case 'demo':
        if (confirmReplace()) { state = normalize(demoState()); save(true); showTab('overview'); toast('Demo-Daten geladen (erfundene Werte)'); }
        break;
      case 'reset':
        if (window.confirm('Wirklich alle Daten in diesem Browser löschen? Vorher exportieren!')) { state = defaultState(); save(true); showTab('overview'); toast('Alles gelöscht'); }
        break;
      case 'addcustom': state.custom.push({ name: '', value: '', target: '', note: '', priority: false }); save(); render('more'); break;
      case 'delcustom': state.custom.splice(Number(b.dataset.i), 1); save(); render('more'); break;
      case 'clearhist': if (window.confirm('Verlauf wirklich leeren?')) { state.history = []; save(); render('more'); } break;
      case 'addhero': {
        const name = $('#nhName').value.trim();
        if (!name) { toast('Bitte einen Namen eingeben'); return; }
        const id = slug(name);
        if (catMap()[id]) { toast('Den Helden gibt es schon'); return; }
        state.customHeroes.push({ id, name, type: $('#nhType').value, role: $('#nhRole').value, rarity: $('#nhRar').value, tier: $('#nhTier').value, ew: true, awaken: $('#nhAwaken').checked, custom: true });
        save(); toast(`${name} angelegt`); render('more');
        break;
      }
      case 'delhero': {
        const id = b.dataset.id;
        state.customHeroes = state.customHeroes.filter(h => h.id !== id);
        delete state.heroes[id];
        state.squads.forEach(sq => { sq.heroes = sq.heroes.map(x => x === id ? null : x); });
        save(); closeSheet(); toast('Held gelöscht');
        break;
      }
    }
  }
  function confirmReplace() {
    const hasData = Object.keys(state.heroes).length || state.profile.name;
    return !hasData || window.confirm('Deine aktuellen Daten werden durch Demo-Daten ersetzt. Vorher exportieren? (OK = trotzdem ersetzen)');
  }

  // ---------------------------------------------------------------- init
  async function init() {
    try {
      const [g, h] = await Promise.all([
        fetch('data/game.json', { cache: 'no-cache' }).then(r => r.json()),
        fetch('data/heroes.json', { cache: 'no-cache' }).then(r => r.json())
      ]);
      GAME = g; BASE_HEROES = h.heroes;
    } catch (e) {
      $('#app').innerHTML = `<div class="card empty"><div class="big">⚠</div>Spieldaten konnten nicht geladen werden.<br><span class="small">Die App muss über einen Webserver laufen (z. B. GitHub Pages), nicht als lokale Datei.</span></div>`;
      return;
    }
    load();
    document.addEventListener('input', onInput);
    document.addEventListener('change', onInput);
    document.addEventListener('click', onClick);
    $('#sheetBackdrop').addEventListener('click', closeSheet);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });
    $('#importFile').addEventListener('change', e => { if (e.target.files[0]) importJson(e.target.files[0]); e.target.value = ''; });
    const flush = () => { if (save.flush) save.flush(); };
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
    let start = 'overview';
    try { start = localStorage.getItem(TAB_KEY) || 'overview'; } catch (e) { /* egal */ }
    if (location.hash.length > 1) start = location.hash.slice(1);
    showTab(start);
  }
  init();
})();
