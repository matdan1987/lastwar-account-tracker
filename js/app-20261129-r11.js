/* Last War Account-Tracker – Vanilla JS, Daten im Browser (localStorage) + JSON-Export */
(function () {
  'use strict';

  const STORE_KEY = 'lwat.state.v1';
  const TAB_KEY = 'lwat.tab';
  let GAME = null;
  let BASE_HEROES = [];
  let state = null;
  let heroFilter = { type: 'all', owned: false };
  let heroTab = 'attr';
  let openHeroId = null;
  let lastRecs = [];
  let saveTimer = null;
  let cloud = null, cloudUser = null, revision = null, dirty = false, saving = null, conflict = false, cloudReady = false;


  // ---------------------------------------------------------------- utils
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const known = v => v !== '' && v !== null && v !== undefined && !isNaN(Number(v));
  const num = v => (known(v) ? Number(v) : 0);
  const fmt = n => num(n).toLocaleString('de-DE');
  const fmtShort = n => {
    n = num(n);
    if (n >= 1e9) return (n / 1e9).toFixed(2).replace('.', ',') + 'B';
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace('.', ',') + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(1).replace('.', ',') + 'K';
    return String(n);
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function setPath(obj, path, val) {
    const keys = path.split('.');
    let o = obj;
    for (let i = 0; i < keys.length - 1; i++) {
      const k = keys[i];
      if (o[k] == null || typeof o[k] !== 'object') o[k] = /^\d+$/.test(keys[i + 1]) ? [] : {};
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

  // ---------------------------------------------------------------- icons (eigene Zeichnungen)
  const uiArt = new Set(["app-icon", "awakening-comparison", "awakening-kimberly", "drone-armor", "drone-fuel", "drone-missile", "drone-radar", "drone-scope", "drone-turbo", "ew-adam", "ew-carlie", "ew-dva", "ew-fiona", "ew-kimberly", "ew-lucius", "ew-marshall", "ew-mcgregor", "ew-morrison", "ew-murphy", "ew-schuyler", "ew-stetmann", "ew-swift", "ew-tesla", "overlord-skill", "resource-bondBadges", "resource-certificates", "resource-chipBasic", "resource-chipPremium", "resource-combatData", "resource-droneParts", "resource-ewMaterial", "resource-guidebooks", "resource-legBlueprints", "resource-ore", "resource-skillMedals", "resource-urShards", "role-attack", "role-defense", "role-support", "skill-adam-1", "skill-adam-2", "skill-adam-3", "skill-adam-4", "skill-carlie-4", "skill-dva-1", "skill-dva-2", "skill-dva-3", "skill-dva-4", "skill-fiona-1", "skill-fiona-2", "skill-fiona-3", "skill-fiona-4", "skill-kimberly-1", "skill-kimberly-2", "skill-kimberly-3", "skill-kimberly-4", "skill-lucius-1", "skill-lucius-2", "skill-lucius-3", "skill-lucius-4", "skill-marshall-2", "skill-marshall-4", "skill-mason-1", "skill-mason-2", "skill-mason-3", "skill-mason-4", "skill-mcgregor-4", "skill-morrison-1", "skill-morrison-2", "skill-morrison-3", "skill-morrison-4", "skill-murphy-1", "skill-murphy-2", "skill-murphy-3", "skill-murphy-4", "skill-schuyler-4", "skill-stetmann-1", "skill-stetmann-2", "skill-stetmann-3", "skill-stetmann-4", "skill-swift-2", "skill-swift-4", "skill-tesla-1", "skill-tesla-2", "skill-tesla-3", "skill-tesla-4", "skill-violet-1", "skill-violet-2", "skill-violet-3", "skill-violet-4", "skill-williams-2", "skill-williams-3", "skill-williams-4", "star-gold", "type-air", "type-missile", "type-tank"]);
  function uiIcon(id, cls='') {
    return uiArt.has(id) ? '<img class="game-ui-icon '+cls+'" src="assets/ui/'+id+'.png" alt="" decoding="async">' : '';
  }
  function typeIcon(t, gold) {
    return uiIcon('type-'+t,'troop-icon'+(gold?' troop-gold':''));
  }
  function roleIcon(role) { return uiIcon('role-'+role,'role-icon'); }
  function bust(letter) {
    return `<svg viewBox="0 0 100 110" preserveAspectRatio="xMidYMax meet"><circle cx="50" cy="38" r="22" fill="rgba(255,255,255,.28)"/><path d="M8 110c2-28 20-44 42-44s40 16 42 44z" fill="rgba(255,255,255,.28)"/><text x="50" y="100" text-anchor="middle" font-family="Lilita One, sans-serif" font-size="30" fill="#fff" stroke="#10142a" stroke-width="3" paint-order="stroke">${esc(letter)}</text></svg>`;
  }
  // ---------------------------------------------------------------- eigene Heldenbilder (nur lokal im Browser)
  const IMG_KEY = 'lwat.images.v1';
  let images = {};
  function loadImages() { try { images = JSON.parse(localStorage.getItem(IMG_KEY) || '{}') || {}; } catch (e) { images = {}; } }
  function saveImages() {
    if (cloudUser) { save(); return true; }
    try { localStorage.setItem(IMG_KEY, JSON.stringify(images)); return true; }
    catch (e) { toast('Speicher voll – Bild nicht gespeichert'); return false; }
  }
  function heroRarity(c,h={}) { return h.rarity || c.rarity; }
  function awakeningAvailable(c) { return LWRecommend.awakeningAvailable(c,GAME,state.profile.season); }
  function skinChoice(c,h={}) {
    if(awakeningAvailable(c) && (h.awakened === true || num(h.awaken)>0)) return {src:c.awakenedPortrait || c.exclusivePortrait || c.standardPortrait || c.portrait, label:c.awakenedPortrait?'Erwacht':'Erwacht · Originalbild fehlt'};
    if(c.promotionSeason && heroRarity(c,h)==='UR') return {src:c.promotedPortrait || c.portrait,label:c.promotedPortrait?'UR-befördert':'UR-befördert · Originalbild fehlt'};
    if(c.exclusivePortrait && num(h.ew)>=c.exclusivePortraitLevel) return {src:c.exclusivePortrait,label:'Exklusivwaffe Lv. '+c.exclusivePortraitLevel};
    return {src:c.standardPortrait || c.portrait,label:'Standard'};
  }
  const portraitUrl = id => {
    const c=catMap()[id];
    if(!c) return '';
    return images[id] || skinChoice(c,state.heroes[id]||{}).src || '';
  };
  const pic = id => {
    const src=portraitUrl(id);
    return src ? '<img class="pic '+(images[id]?'personal-pic':'game-art')+'" src="'+esc(src)+'" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : '';
  };
  const gearArt = {gun:'cannon',chip:'chip',armor:'armor',radar:'radar'};
  const gearCaps = {0:0,5:0,1:15,2:30,3:40,4:40};
  const gearImage = (id, rarity) => [1,2,3,4,5].includes(num(rarity)) ? '<img class="gear-art rarity-art" alt="" src="assets/gear/'+id+'-'+num(rarity)+'.png">' : '<div class="gear-empty" aria-label="Keine Ausrüstung">–</div>';



  const crest = '<svg class="crest" viewBox="0 0 26 22"><path d="M2 3l5 2 6-4 6 4 5-2-2 10c-1 5-5 8-9 9-4-1-8-4-9-9z" fill="#ffb21f" stroke="#7a3e00" stroke-width="1.6"/><path d="M7 7l12 9M19 7L7 16" stroke="#c2410c" stroke-width="2.6" stroke-linecap="round"/></svg>';

  // ---------------------------------------------------------------- catalog & state
  const catalog = () => BASE_HEROES.concat(state.customHeroes || []);
  function catMap() { const m = {}; catalog().forEach(h => { m[h.id] = h; }); return m; }
  function emptyGear() { const g = {}; GAME.gear.slots.forEach(s => { g[s.id] = { r: 0, l: 0, s: 0 }; }); return g; }
  function defaultHero() {
    return {
      owned: false, rarity: '', level: 1, stars: 0, starStep: 0, power: '',
      atk: '', hp: '', def: '', cap: '',
      skills: Array(GAME.hero.skillCount).fill(1),
      ew: 0, ewOwned: false, ewSkills: Array(GAME.hero.ewSkillCount).fill(0), awaken: 0, awakeningShards: 0,
      gear: emptyGear(), note: ''
    };
  }
  function defaultState() {
    return {
      version: 2, updatedAt: null,
      profile: { name: '', server: '', alliance: '', hq: '', power: '', troopTier: '', season: '', mainType: 'auto' },
      heroes: {},
      squads: [1, 2, 3, 4].map(i => ({ name: `Truppe ${i}`, power: '', heroes: [null, null, null, null, null] })),
      drone: { level: '', boost: '', power: '', components: {}, chips: { tank: {}, air: {}, missile: {} } },
      gorilla: { unlocked: false, bond: 0, training: {}, promotion: '', skills: [], squad: '1', power: '' },
      resources: {}, custom: [], history: [], customHeroes: []
    };
  }
  function normalize(s) {
    const out = Object.assign(defaultState(), s || {});
    out.profile = Object.assign(defaultState().profile, out.profile || {});
    out.drone = Object.assign(defaultState().drone, out.drone || {});
    out.drone.chips = Object.assign({ tank: {}, air: {}, missile: {} }, out.drone.chips || {});
    out.gorilla = Object.assign(defaultState().gorilla, out.gorilla || {});
    if (!Array.isArray(out.squads)) out.squads = defaultState().squads;
    while (out.squads.length < 4) out.squads.push({ name: `Truppe ${out.squads.length + 1}`, power: '', heroes: [null, null, null, null, null] });
    out.squads.forEach(sq => { sq.heroes = (sq.heroes || []).concat([null, null, null, null, null]).slice(0, 5); });
    ['custom', 'history', 'customHeroes'].forEach(k => { if (!Array.isArray(out[k])) out[k] = []; });
    if(out.heroes?.braz && !out.heroes.blaz) { out.heroes.blaz=out.heroes.braz; delete out.heroes.braz; out.squads.forEach(sq=>{sq.heroes=sq.heroes.map(id=>id==='braz'?'blaz':id);}); }
    return out;
  }
  function ensureHero(id) {
    if (!state.heroes[id]) state.heroes[id] = defaultHero();
    const h = state.heroes[id];
    if (!h.gear) h.gear = emptyGear();
    GAME.gear.slots.forEach(s => { if (!h.gear[s.id]) h.gear[s.id] = { r: 0, l: 0, s: 0 }; });
    if (!Array.isArray(h.skills)) h.skills = Array(GAME.hero.skillCount).fill(1);
    if (!Array.isArray(h.ewSkills)) h.ewSkills = Array(GAME.hero.ewSkillCount).fill(0);
    if (!known(h.awakeningShards)) h.awakeningShards=0;
    return h;
  }
  function load() {
    try { state = normalize(JSON.parse(localStorage.getItem(STORE_KEY) || 'null')); }
    catch (e) { state = defaultState(); }
  }
  function writeNow() {
    saveTimer = null;
    if (cloudUser) { if (cloudReady) { dirty = true; syncCloud(); } return; }
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { toast('Speichern fehlgeschlagen'); }
  }
  function status(msg) { $('#cloudStatus').textContent = msg; }
  function safeImages(input) {
    return Object.fromEntries(Object.entries(input || {}).filter(([id,v]) =>
      /^[a-zA-Z0-9_-]+$/.test(id) && typeof v === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(v)));
  }
  async function syncCloud() {
    if (!cloudReady || conflict || !cloudUser) return false;
    if (saving) return saving;
    saving = (async () => {
      while (dirty) {
        dirty = false;
        status('Cloud: speichert …');
        const payload = JSON.parse(JSON.stringify({...state, images: safeImages(images)}));
        try {
          let result;
          if (revision === null) {
            result = await cloud.from('tracker_accounts').insert({user_id: cloudUser.id, state: payload}).select('revision').single();
          } else {
            result = await cloud.from('tracker_accounts').update({state: payload}).eq('user_id',cloudUser.id).eq('revision',revision).select('revision').maybeSingle();
          }
          if (result.error) {
            if (result.error.code === '23505') conflict = true;
            throw result.error;
          }
          if (!result.data) { conflict = true; throw Error('Versionskonflikt'); }
          revision = result.data.revision;
          status('Cloud: gespeichert');
        } catch(e) {
          dirty = true;
          status(conflict ? 'Cloud-Konflikt: JSON exportieren und Seite neu laden' : 'Cloud nicht gespeichert. Erneut versuchen oder JSON exportieren.');
          return false;
        }
      }
      return true;
    })();
    try { return await saving; } finally { saving = null; }
  }
  async function initCloud() {
    const email = $('#cloudEmail'), pw = $('#cloudPassword');
    if (!window.supabase) { status('Cloud nicht verfügbar. Lokaler Modus.'); return true; }
    cloud = window.supabase.createClient('https://lkgiczcmrknzfdwhfxqm.supabase.co','sb_publishable_cpNHwAMs2dSuWTBvCWluOA_CBvfOL1e');
    $('#cloudForm').addEventListener('submit',async e => {
      e.preventDefault();
      try {
        flush();
        const r = await cloud.auth.signInWithPassword({email: email.value.trim(),password: pw.value});
        if(r.error) throw r.error;
        location.reload();
      } catch(e) { status(e.message); }
    });
    $('#cloudRegister').addEventListener('click',async () => {
      if (!email.reportValidity() || !pw.reportValidity() || pw.value.length < 10) { status('E-Mail und mindestens 10 Zeichen Passwort eingeben.'); return; }
      try {
        const r = await cloud.auth.signUp({email:email.value.trim(),password:pw.value, options:{emailRedirectTo:location.origin+location.pathname}});
        if(r.error) throw r.error;
        if(r.data.session) { status('Registrierung erfolgreich. Du bist angemeldet.'); location.reload(); }
        else status('Registrierung abgeschlossen. Bitte mit E-Mail und Passwort anmelden.');
      } catch(e) { status(e.message); }
    });
    $('#cloudRetry').addEventListener('click',() => { flush(); syncCloud(); });
    $('#cloudLogout').addEventListener('click',async () => {
      if (cloudReady) {
        flush();
        if (!(await syncCloud())) { status('Abmeldung blockiert: Änderungen zuerst exportieren oder speichern.'); return; }
      }
      const {error}=await cloud.auth.signOut();
      if(error) status(error.message); else location.reload();
    });
    try {
      const sessionResult = await cloud.auth.getSession();
      if(sessionResult.error) throw sessionResult.error;
      if(!sessionResult.data.session) { status('Lokal · Anmelden für zentrale Speicherung'); return true; }
      cloudUser = sessionResult.data.session.user;
      $('#cloudForm').hidden=true; $('#cloudLogout').hidden=false; $('#cloudRetry').hidden=false;
      status('Cloud: lädt …');
      const r=await cloud.from('tracker_accounts').select('state,revision').eq('user_id',cloudUser.id).maybeSingle();
      if(r.error) throw r.error;
      if(r.data) {
        const saved=JSON.parse(JSON.stringify(r.data.state),(k,v)=>['__proto__','constructor','prototype'].includes(k)?undefined:v);
        images=safeImages(saved.images); delete saved.images;
        state=normalize(saved); revision=r.data.revision;
      } else {
        const hasLocal=Boolean(state.updatedAt || state.profile.name || Object.keys(state.heroes).length || Object.keys(images).length);
        if (!hasLocal || !confirm('Noch kein Cloud-Account vorhanden. Vorhandene lokale Daten in diesen Account übernehmen?')) { state=defaultState(); images={}; }
      }
      cloudReady=true;
      status('Cloud: '+cloudUser.email);
      if(!r.data) { dirty=true; await syncCloud(); }
      return true;
    } catch(e) {
      status('Cloud konnte nicht geladen werden: '+e.message+' · Bitte neu laden.');
      return false;
    }
  }
  function save(immediate) {
    state.updatedAt = new Date().toISOString();
    clearTimeout(saveTimer);
    if (immediate) writeNow(); else saveTimer = setTimeout(writeNow, 300);
  }
  const flush = () => { if (saveTimer) { clearTimeout(saveTimer); writeNow(); } };

  // ---------------------------------------------------------------- render helpers
  function starsHtml(stars, step) {
    let s = '';
    for (let i = 1; i <= GAME.hero.maxStars; i++) {
      if (i <= stars) s += uiIcon('star-gold','rank-star');
      else if (i === stars + 1 && step) s += '<span class="half">'+uiIcon('star-gold','rank-star')+'</span>';
      else s += '<span class="off">'+uiIcon('star-gold','rank-star')+'</span>';
    }
    return `<span class="stars">${s}</span>`;
  }
  function numInput(path, val, opts = {}) {
    const { min = 0, max = '', rerender = '', placeholder = '' } = opts;
    return `<input type="number" inputmode="numeric" data-bind="${path}" data-type="num" ${rerender ? `data-rerender="${rerender}"` : ''} value="${known(val) ? esc(val) : ''}" min="${min}" ${max !== '' ? `max="${max}"` : ''} placeholder="${esc(placeholder)}">`;
  }
  const statFactors = {'1':1,K:1000,M:1000000};
  function parseStat(raw, unit) {
    const s = String(raw).trim();
    if (!s) return '';
    if (!/^\d+(?:[.,]\d+)?$/.test(s)) return null;
    const n = Number(s.replace(',', '.')) * statFactors[unit];
    const rounded = Math.round(n);
    return Number.isSafeInteger(rounded) && n >= 0 ? rounded : null;
  }
  function statInput(id, key, label, h) {
    const path = 'heroes.' + id + '.' + key;
    const raw = h[key];
    const unit = Object.hasOwn(statFactors,h.statUnits?.[key]) ? h.statUnits[key] : '1';
    const display = known(raw) ? String(Number(raw) / statFactors[unit]).replace('.', ',') : '';
    return `<div class="stat"><label class="label" for="stat-${esc(id)}-${key}">${esc(label)}</label>
      <div class="stat-entry"><input id="stat-${esc(id)}-${key}" type="text" inputmode="decimal" autocomplete="off" data-stat-path="${esc(path)}" aria-label="${esc(label)}" value="${esc(display)}" placeholder="0">
      <select data-stat-unit aria-label="Einheit für ${esc(label)}">${[['1','1'],['K','K'],['M','M']].map(([v,l])=>`<option value="${v}" ${v===unit?'selected':''}>${l}</option>`).join('')}</select></div>
      <div class="stat-preview" aria-live="polite">${known(raw)?fmt(raw):'–'}</div></div>`;
  }
  function onStatInput(e) {
    const t=e.target, entry=t.closest('.stat-entry');
    if (!entry) return false;
    const input=entry.querySelector('[data-stat-path]'), select=entry.querySelector('[data-stat-unit]');
    if (!input || !select) return false;
    const [,id,key]=input.dataset.statPath.split('.');
    if (!['atk','hp','def','cap'].includes(key) || !Object.hasOwn(statFactors,select.value)) return true;
    const value=parseStat(input.value,select.value);
    const preview=entry.parentElement.querySelector('.stat-preview');
    input.setCustomValidity(value===null?'Bitte eine positive Zahl mit Komma oder Punkt eingeben.':'');
    if(value===null){preview.textContent='Ungültige Zahl';return true;}
    const h=ensureHero(id);
    h.statUnits=h.statUnits||{};
    h.statUnits[key]=select.value;
    h[key]=value;
    preview.textContent=value===''?'–':fmt(value);
    save();
    return true;
  }
  function textInput(path, val, placeholder = '') {
    return `<input type="text" data-bind="${path}" data-type="str" value="${esc(val ?? '')}" placeholder="${esc(placeholder)}">`;
  }
  function select(path, val, options, opts = {}) {
    const { type = 'str', rerender = '' } = opts;
    return `<select data-bind="${path}" data-type="${type}" ${rerender ? `data-rerender="${rerender}"` : ''}>${options.map(o =>
      `<option value="${esc(o.value)}" ${String(o.value) === String(val ?? '') ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`;
  }
  const field = (label, inner) => `<div class="field"><label>${esc(label)}</label>${inner}</div>`;
  function progressRow(label, frac) {
    const p = clamp(Math.round(frac * 100), 0, 100);
    return `<div class="progress-row"><span>${esc(label)}</span><div class="bar"><span style="width:${p}%"></span></div><span class="pct">${p}%</span></div>`;
  }
  const squadOf = id => state.squads.findIndex(s => s.heroes.includes(id));

  // ---------------------------------------------------------------- views
  const views = { overview: renderOverview, heroes: renderHeroes, squads: renderSquads, drone: renderDrone, gorilla: renderGorilla, more: renderMore };
  let currentTab = 'overview';

  function showTab(tab) {
    if (!views[tab]) tab = 'overview';
    currentTab = tab;
    try { localStorage.setItem(TAB_KEY, tab); } catch (e) { /* egal */ }
    $$('#tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    $$('.view').forEach(v => v.classList.toggle('active', v.dataset.view === tab));
    render(tab);
    window.scrollTo(0, 0);
  }
  function render(tab = currentTab) {
    const el = $(`.view[data-view="${tab}"]`);
    if (el) el.innerHTML = views[tab]();
    renderHeader();
  }
  function renderHeader() {
    const p = state.profile;
    $('#brandTitle').textContent = p.name || 'Commander';
    $('#brandSub').textContent = [p.server ? `#${p.server}` : '', p.alliance ? `[${p.alliance}]` : '', p.hq ? `HQ ${p.hq}` : '', p.season ? `Saison ${p.season}` : ''].filter(Boolean).join(' · ') || 'Last War: Survival · Account-Tracker';
    $('#avatar').innerHTML = '<img src="assets/ui/app-icon.png" alt="Last War">';
    $('#powerTop').textContent = p.power ? fmtShort(p.power) : '–';
    const r = LWRecommend.compute(state, catalog(), GAME).list;
    if (currentTab !== 'overview') lastRecs = r;
    $('#ticker').innerHTML = r.length
      ? `Main-Fokus: <b>${esc(r[0].title)}</b>${r[1] ? ` &nbsp;✦&nbsp; Danach: ${esc(r[1].title)}` : ''}${r[2] ? ` &nbsp;✦&nbsp; ${esc(r[2].title)}` : ''}`
      : 'Willkommen, Commander!';
  }

  // ---------- Fokus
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
        if (!known(x.r)) return;
        g += Math.min(num(x.r), 3) / 3 * 0.4 + num(x.l) / GAME.gear.maxLevel * 0.3 + num(x.s) / GAME.gear.maxStars * 0.3; gm++;
      }));
      res.gear = gm ? g / gm : null;
      let sk = 0, sn = 0;
      sq1.forEach(id => (H(id).skills || []).forEach((v,i) => { const cap=LWRecommend.skillCap(H(id),cm[id],i); if (i<LWRecommend.skillCount(H(id),cm[id])-1 && known(v) && cap>1) { sk += Math.min(1,num(v)/cap); sn++; } }));
      res.skills = sn ? sk / sn : null;
    }
    const comps = GAME.drone.components.map(c => num(state.drone.components[c.id]));
    const cmax = Math.max(1, ...comps);
    res.droneBalance = comps.some(Boolean) ? comps.reduce((a, b) => a + b, 0) / (comps.length * cmax) : 0;
    const tr = GAME.gorilla.trainingTracks.map(t => num(state.gorilla.training[t.id]));
    res.gorilla = state.gorilla.unlocked ? Math.min(1, tr.reduce((a, b) => a + b, 0) / (tr.length * GAME.gorilla.deployTraining)) : 0;
    return res;
  }
  function recHtml(r, i, isTop) {
    return `<div class="rec ${isTop ? 'top' : ''}">
      <div class="rank">${i + 1}</div>
      <div class="body"><div class="cat">${esc(r.cat)}</div><div class="title">${esc(r.title)}</div><div class="why">${esc(r.why)}</div><div class="step">▶ ${esc(r.step)}</div></div>
      ${r.go ? `<button class="btn small" data-action="go" data-i="${i}">Los</button>` : ''}
    </div>`;
  }
  function renderOverview() {
    const cm = catMap();
    const { list, mainType, formation } = LWRecommend.compute(state, catalog(), GAME);
    lastRecs = list;
    const top = list.slice(0, 3), rest = list.slice(3, 12);
    const p = state.profile;
    const owned = Object.keys(state.heroes).filter(id => state.heroes[id].owned && cm[id]);
    const prog = areaProgress();
    const first = top[0];
    const seasonOpts = [{ value: '', label: 'unbekannt' }].concat([1, 2, 3, 4, 5, 6, 7, 8].map(n => ({ value: n, label: `Saison ${n}` })));
    const lightHead = t => `<h3 class="center" style="color:#2a3150;text-shadow:none;margin-bottom:10px">${t}</h3>`;

    return `
      ${first ? `
      <div class="focus-hero">
        <div class="kicker">Main-Fokus</div>
        <h2>${esc(first.title)}</h2>
        <p>${esc(first.why)}</p>
        ${first.go ? `<button class="btn wide" data-action="go" data-i="0">Los</button>` : ''}
      </div>` : ''}

      <div class="stats">
        <div class="stat"><div class="label">Kampfkraft</div><div class="value gold">${p.power ? fmtShort(p.power) : '–'}</div></div>
        <div class="stat"><div class="label">Haupttyp</div><div class="value">${esc(GAME.types[mainType].label)}</div></div>
        <div class="stat"><div class="label">Formation T1</div><div class="value" style="font-size:16px">${esc(formation.label)}</div></div>
        <div class="stat"><div class="label">Helden</div><div class="value">${owned.length}/${catalog().length}</div></div>
      </div>

      <div class="sheet-light">
        ${lightHead('Deine Top 3')}
        ${top.map((r, i) => recHtml(r, i, true)).join('') || '<div class="empty">Alles im grünen Bereich.</div>'}
      </div>

      <div class="card">
        <h3>Fortschritt Truppe 1</h3>
        ${prog.stars != null ? progressRow('Sterne', prog.stars) : '<p class="center small">Weise Truppe 1 Helden zu, um den Fortschritt zu sehen.</p>'}
        ${prog.gear != null ? progressRow('Ausrüstung', prog.gear) : ''}
        ${prog.skills != null ? progressRow('Fähigkeiten', prog.skills) : ''}
        ${progressRow('Drohne', prog.droneBalance)}
        ${progressRow('Gorilla', prog.gorilla)}
      </div>

      ${rest.length ? `<div class="sheet-light">${lightHead('Danach')}${rest.map((r, i) => recHtml(r, i + 3, false)).join('')}</div>` : ''}

      <div class="card" id="profileCard">
        <h3>Profil</h3>
        <div class="field-row">
          ${field('Spielername', textInput('profile.name', p.name, 'Commander'))}
          ${field('Server', textInput('profile.server', p.server, 'z. B. 1234'))}
          ${field('Allianz', textInput('profile.alliance', p.alliance, 'Kürzel'))}
        </div>
        <div class="field-row">
          ${field('HQ-Level', numInput('profile.hq', p.hq, { min: 1, max: 40 }))}
          ${field('Gesamt-Kampfkraft', numInput('profile.power', p.power))}
          ${field('Truppenstufe (T)', numInput('profile.troopTier', p.troopTier, { min: 1, max: 12 }))}
          ${field('Saison', select('profile.season', p.season, seasonOpts, { type: 'num', rerender: 'overview' }))}
          ${field('Haupttyp', select('profile.mainType', p.mainType, [{ value: 'auto', label: 'Automatisch' }].concat(Object.keys(GAME.types).map(t => ({ value: t, label: GAME.types[t].label }))), { rerender: 'overview' }))}
        </div>
        <div class="btn-row"><button class="btn green" data-action="snapshot">Stand speichern</button></div>
      </div>
      <p class="note">${esc(GAME.season.note)} Die Empfehlungen sind Faustregeln aus Community-Guides – Gewichte in data/game.json.</p>
    `;
  }

  // ---------- Helden-Liste
  function renderHeroes() {
    let list = catalog().slice();
    if (heroFilter.type !== 'all') list = list.filter(h => h.type === heroFilter.type);
    if (heroFilter.owned) list = list.filter(h => state.heroes[h.id]?.owned);
    const rarScore = { UR: 3, SSR: 2, SR: 1 };
    const sq = id => { const i = squadOf(id); return i < 0 ? 9 : i; };
    list.sort((a, b) => {
      const ha = state.heroes[a.id] || {}, hb = state.heroes[b.id] || {};
      const oa = ha.owned ? 1 : 0, ob = hb.owned ? 1 : 0;
      if (oa !== ob) return ob - oa;
      const ra = rarScore[ha.rarity || a.rarity] || 0, rb = rarScore[hb.rarity || b.rarity] || 0;
      if (ra !== rb) return rb - ra;
      return sq(a.id) - sq(b.id) || num(hb.level) - num(ha.level) || a.name.localeCompare(b.name);
    });
    const ownedN = Object.values(state.heroes).filter(h => h.owned).length;
    const tab = (val, inner, label) => `<button class="tab ${heroFilter.type === val ? 'active' : ''}" data-action="hfilter" data-val="${val}" aria-label="${label}">${inner}</button>`;
    return `
      <div class="section-head"><h2>Helden-Liste</h2><p>${ownedN} von ${catalog().length} erfasst · Karte antippen zum Bearbeiten</p></div>
      <div class="tabs">
        ${tab('all', 'Alles', 'Alles')}${tab('tank', typeIcon('tank'), 'Panzer')}${tab('missile', typeIcon('missile'), 'Rakete')}${tab('air', typeIcon('air'), 'Flugzeug')}
      </div>
      <div class="sheet-light">
        <div class="chips"><button class="chip ${heroFilter.owned ? 'active' : ''}" data-action="howned">Nur meine</button></div>
        <div class="grid-hero">${list.map(heroCard).join('') || '<div class="empty" style="grid-column:1/-1;color:#2a3150">Keine Helden.</div>'}</div>
      </div>`;
  }
  function heroCard(c) {
    const h = state.heroes[c.id] || {};
    const owned = h.owned;
    const rar = heroRarity(c,h);
    const sq = squadOf(c.id);
    return `
      <button class="hero-card rar-${esc(rar)} ${owned ? '' : 'unowned'} ${portraitUrl(c.id) ? 'has-pic' : ''}" data-action="hero" data-id="${esc(c.id)}" aria-label="${esc(c.name)}">
        ${portraitUrl(c.id) ? pic(c.id) : `<span class="bust">${bust(c.name.charAt(0))}</span>`}
        <span class="role-ic" title="${esc(GAME.roles[c.role])}">${roleIcon(c.role)}</span>
        ${owned && sq >= 0 ? `<span class="squad-no">${sq + 1}</span>` : ''}
        <span class="name">${esc(c.name)}</span>${(awakeningAvailable(c) && (h.awakened===true || num(h.awaken)>0)) ? `<span class="awaken-marker" title="Erwacht">✦</span>` : ''}
        <span class="lvl">${typeIcon(c.type, owned && (h.ewOwned || num(h.ew) > 0))}${owned ? `Lv.${num(h.level) || 1}` : ''}</span>
        <span class="foot">${owned ? starsHtml(num(h.stars), num(h.starStep)) : '<span class="add">+ erfassen</span>'}</span>
      </button>`;
  }

  // ---------- Helden-Detail (Attribute | Fähigkeiten | Rang | Exklusive Waffen)
  function openHero(id, tab) {
    if (!catMap()[id]) return;
    ensureHero(id);
    openHeroId = id;
    if (tab) heroTab = tab;
    openSheet(heroSheetHtml(id), () => { openHeroId = null; render(currentTab); });
  }
  function refreshHeroSheet() {
    if (!openHeroId) return;
    const sh = $('#sheet'), y = sh.scrollTop;
    sh.innerHTML = heroSheetHtml(openHeroId);
    sh.scrollTop = y;
  }
  function heroSheetHtml(id) {
    const c = catMap()[id];
    const h = ensureHero(id);
    const base = `heroes.${id}`;
    const rar = heroRarity(c,h);
    const hasEw = h.ewOwned || num(h.ew) > 0;
    const tabs = [['attr', 'Attribute'], ['skills', 'Fähigkeiten'], ['rank', 'Rang'], ['ew', 'Exklusive Waffen']];
    const canAwaken=awakeningAvailable(c);
    if(canAwaken) tabs.push(['awaken','Erwachen']);
    if(heroTab==='awaken' && !canAwaken) heroTab='attr';
    const art = `<div class="hero-stage">${pic(id)}<div class="stage-power ol-gold">${crest}${h.power ? fmt(h.power) : '–'}</div></div>`;
    let body = '';

    if (heroTab === 'attr') {
      const rarOpts = c.promotionSeason ? [{value:'SSR',label:'SSR – vor Beförderung'},{value:'UR',label:'UR – befördert (Saison '+c.promotionSeason+')'}] : [{value:c.rarity,label:c.rarity}];
      const gearOpts = [{ value: '', label: '? unbekannt' }].concat([0,5,1,2,3,4].map(i => ({ value: i, label: GAME.gear.rarities[i] })));
      const tiles = GAME.gear.slots.map(s => {
        const g = h.gear[s.id];
        const pips = Array.from({ length: GAME.gear.maxStars }, (_, i) => `<span class="pip ${i < num(g.s) ? 'on' : ''}"></span>`).join('');
        return `<div class="gear-tile g${known(g.r) ? num(g.r) : 0}">
          <div class="gl">Lv.${known(g.l) ? num(g.l) : '?'}</div>
          ${gearImage(s.id,g.r)}<div class="gn">${esc(s.label)}</div>
          <div class="pips">${pips}</div>
          ${select(`${base}.gear.${s.id}.r`, known(g.r) ? g.r : '', gearOpts, { type: 'num', rerender: 'hero' })}
          <div class="field-row gear-fields">
            ${field('Level (0–'+(gearCaps[num(g.r)] ?? 40)+')', numInput(`${base}.gear.${s.id}.l`, g.l, { max: gearCaps[num(g.r)] ?? 40, rerender: 'hero', placeholder: 'Level' }))}
            ${num(g.r)>=3 && num(g.r)<=4 ? field('Rang (0–5)', select(`${base}.gear.${s.id}.s`, g.s, Array.from({length:GAME.gear.maxStars+1},(_,i)=>({value:i,label:i+' / '+GAME.gear.maxStars})), {type:'num',rerender:'hero'})) : '<div class="field"><label>Rang</label><span class="gear-no-rank">Nicht verfügbar</span></div>'}
          </div>
        </div>`;
      }).join('');
      body = `
        <div class="gear-grid">${tiles}</div>
        <p class="note gear-explain">Level = Ausrüstungslevel im Spiel. Rang = Anzahl der gefüllten Aufwertungssymbole unter dem Gegenstand (0–5). Rang 5 wandelt goldene Ausrüstung in mythische (rot) um. Nur Gold und Rot besitzen Aufwertungsränge.</p>
        <div class="big-lv">LV ${num(h.level) || 1}</div>
        <div class="stats">
          ${statInput(id,'atk','Angriff',h)}
          ${statInput(id,'hp','HP',h)}
          ${statInput(id,'def','Verteidigung',h)}
          ${statInput(id,'cap','Truppenkapazität',h)}
        </div>
        <p class="note stat-explain">1 = einzelne Einheiten · K = Tausend · M = Millionen. Die Einheit bezieht sich auf die eingegebene Zahl. Darunter erscheint der vollständige gespeicherte Wert.</p>
        <div class="card">
          <label class="check" style="justify-content:center;margin-bottom:10px"><input type="checkbox" data-bind="${base}.owned" data-type="bool" data-rerender="hero" ${h.owned ? 'checked' : ''}> Besitze ich</label>
          <div class="field-row">
            ${field('Level', numInput(`${base}.level`, h.level, { min: 1, max: GAME.hero.maxLevel, rerender: 'hero' }))}
            ${field('Kampfkraft', numInput(`${base}.power`, h.power, { rerender: 'hero' }))}
            ${field('Seltenheit', select(`${base}.rarity`, rar, rarOpts, { rerender: 'hero' }))}
          </div>
          ${field('Notiz', `<textarea rows="2" data-bind="${base}.note" data-type="str" placeholder="z. B. Splitter-Plan">${esc(h.note)}</textarea>`)}
        </div>`;
    } else if (heroTab === 'skills') {
      const count = LWRecommend.skillCount(h,c);
      body = art + '<h4>Fähigkeiten</h4>' + Array.from({length:count}, (_,i) => {
        const fixed = i===count-1;
        const cap = LWRecommend.skillCap(h,c,i);
        const v = fixed ? (cap ? 1 : 0) : h.skills[i];
        const max = cap>0 && known(v) && num(v)>=cap;
        const info=LWRecommend.skillInfo(h,c,i,GAME,state.profile.season);
        const name=info.name, confirmed=info.confirmed;
        return `<div class="skill">
          <div class="skill-ic ${max ? 'max' : ''}">${(fixed && canAwaken && (h.awakened===true || num(h.awaken)>0) ? '✦' : uiIcon('skill-'+id+'-'+(i+1),'skill-original')) || i+1}</div>
          <div>
            <div class="sn" title="${esc(info.english)}">${esc(name)} <span class="sl">${cap ? (max ? 'Max · ' : '')+'Lv.'+(known(v)?num(v):'?')+'/'+cap : 'Gesperrt'}</span></div>
            ${fixed ? '<small class="note">'+(cap?'Festes Level 1 · keine Fähigkeitsmedaillen':'Freischaltung: 4 Sterne und Heldenlevel 31')+'</small>' : numInput(`${base}.skills.${i}`,v,{min:1,max:cap,rerender:'hero',placeholder:'Level'})}
            ${!fixed && known(v) && num(v)>cap ? '<small class="note">Gespeicherter Wert liegt über dem aktuellen Limit. Bitte prüfen.</small>' : ''}
            <small class="note">${esc(info.category)}</small><details><summary class="note">${confirmed?'Name bearbeiten':'Namensquelle / bearbeiten'}</summary><small class="note">${esc(info.english)}${confirmed?'':' · Deutsche Bezeichnung nicht im Spiel verifiziert'}</small>${textInput(`${base}.skillNames.${i}`,h.skillNames?.[i] || name)}</details>
          </div>
        </div>`;
      }).join('') + '<div class="btn-row"><button class="btn green" data-action="skillsmax">Alle Medaillen-Fähigkeiten auf aktuelles Max</button></div><p class="note">Grenzen richten sich nach Sternenrang und exklusiver Waffe. Expertenfähigkeit ist nicht mit Medaillen steigerbar.</p>';
    } else if (heroTab === 'rank') {
      const sq = squadOf(id);
      body = `${art}
        <div class="card center">
          <div class="star-pick" data-star-path="${base}.stars">
            ${Array.from({ length: GAME.hero.maxStars }, (_, i) => `<button type="button" class="${i < num(h.stars) ? 'on' : ''}" data-action="star" data-val="${i + 1}" aria-label="${i + 1} Sterne">★</button>`).join('')}
            <button type="button" class="zero" data-action="star" data-val="0" style="background:none;border:0;cursor:pointer">0</button>
          </div>
          <div class="disp" style="font-size:24px;margin:6px 0 10px;text-shadow:var(--outline)">★${num(h.stars)}${num(h.starStep) ? ` +${num(h.starStep)}` : ''}</div>
          ${field(`Zwischenstufe zum nächsten Stern (0–${GAME.hero.starSteps})`, numInput(`${base}.starStep`, h.starStep, { max: GAME.hero.starSteps, rerender: 'hero' }))}
        </div>
        <div class="rows">
          <div class="row"><span>Typ</span><span class="v">${esc(GAME.types[c.type].label)}</span></div>
          <div class="row"><span>Rolle</span><span class="v">${esc(GAME.roles[c.role])}</span></div>
          <div class="row"><span>Meta-Stufe (Saison 6)</span><span class="v">${esc(c.tier)}</span></div>
          <div class="row"><span>Truppe</span><span class="v">${sq < 0 ? '–' : sq + 1}</span></div>
        </div>`;
    } else if (heroTab === 'ew') {
      body = `${art}
        <div class="card">
          <h3 class="icon-heading">${uiIcon('ew-'+id)} Exklusive Waffe</h3>
          <label class="check" style="justify-content:center;margin-bottom:10px"><input type="checkbox" data-bind="${base}.ewOwned" data-type="bool" data-rerender="hero" ${hasEw ? 'checked' : ''}> Exklusivwaffe freigeschaltet</label>
          <div class="big-lv" style="margin:0 0 8px">Lv.${known(h.ew) ? num(h.ew) : '?'}</div>
          ${field(`Waffen-Level (0–${GAME.hero.maxEw})`, numInput(`${base}.ew`, h.ew, { max: GAME.hero.maxEw, rerender: 'hero', placeholder: 'Level' }))}
          <h4>EW-Fähigkeiten</h4>
          <div class="field-row">${Array.from({ length: GAME.hero.ewSkillCount }, (_, i) => field(`Fähigkeit ${i + 1}`, numInput(`${base}.ewSkills.${i}`, h.ewSkills[i], { rerender: 'hero' }))).join('')}</div>
        </div>
        ${canAwaken ? '<div class="btn-row"><button class="btn" data-action="htab" data-val="awaken">Zum Erwachen</button></div>' : ''}`;
    } else if (heroTab === 'awaken' && canAwaken) {
      const seasonGate=c.awakenSeason || GAME.season.awakenFrom;
      const requirements=[
        [num(state.profile.season)>=seasonGate,'Saison '+seasonGate],
        [num(h.stars)>=5,'5 Heldensterne'],
        [num(h.ew)>=GAME.hero.ewAwakenGate,'Exklusivwaffe Lv. '+GAME.hero.ewAwakenGate],
        [num(h.awakeningShards)>=GAME.hero.awakenShardGate,GAME.hero.awakenShardGate+' Erwachen-Splitter']
      ];
      const active=h.awakened===true || num(h.awaken)>0;
      const ready=requirements.every(r=>r[0]);
      body=`${art}<div class="card awakening">
        <h3 class="icon-heading">${uiIcon('awakening-'+id) || '✦'} Helden-Erwachen</h3><label class="check"><input type="checkbox" data-bind="${base}.awakened" data-type="bool" data-rerender="hero" ${active?'checked':''}> Erwachen im Spiel freigeschaltet</label><div class="awaken-state ${active||ready?'ok':'warn'}">${active?'Erwacht':ready?'Voraussetzungen erfasst':'Noch nicht bereit'}</div>
        <div class="rows">${requirements.map(([yes,label])=>`<div class="row"><span>${esc(label)}</span><span class="${yes?'ok':'warn'}">${yes?'✓':'–'}</span></div>`).join('')}</div>
        ${field('Vorhandene Erwachen-Splitter',numInput(`${base}.awakeningShards`,h.awakeningShards,{min:0,rerender:'hero'}))}
        <div class="awaken-progress"><span style="width:${clamp(num(h.awakeningShards)/GAME.hero.awakenShardGate*100,0,100)}%"></span></div>
        ${field('Erwachen-Sterne (0–5)',numInput(`${base}.awaken`,h.awaken,{min:0,max:GAME.hero.maxAwaken,rerender:'hero'}))}
        ${["kimberly","dva","tesla"].includes(id) ? '<figure class="awakening-reference"><img src="assets/ui/awakening-comparison.png" alt="Kimberly, DVA und Tesla vor und nach dem Erwachen" loading="lazy"><figcaption>Spielreferenz: Kimberly, DVA und Tesla vor und nach dem Erwachen</figcaption></figure>' : ''}<p class="note">Erwachen ersetzt die vierte Fähigkeit (Expertise) und übernimmt deren Effekte. Die Freischaltung erfolgt je nach Saisonwoche. Werte werden manuell aus dem Spiel übernommen.</p>
      </div>`;
    } else {
      heroTab='attr'; return heroSheetHtml(id);
    }

    return `
      <button class="sheet-close" data-action="close" aria-label="Schließen">✕</button>
      <div class="hero-head">
        <div>
          <button class="hero-portrait rar-${esc(rar)} ${portraitUrl(id) ? 'has-pic' : ''}" data-action="pickimg" aria-label="Eigenes Bild wählen">${portraitUrl(id) ? pic(id) : bust(c.name.charAt(0))}${portraitUrl(id) ? '' : '<span class="pic-hint">+ Bild</span>'}</button>
          ${images[id] ? `<div class="pic-btns"><button class="btn small" data-action="pickimg">Ändern</button><button class="btn small grey" data-action="delimg">Entfernen</button></div>` : ''}
        </div>
        <div class="hero-meta">
          <div class="ics"><span class="rar-logo ${esc(rar)}">${esc(rar)}</span>${typeIcon(c.type, hasEw)}${roleIcon(c.role)}</div>
          <div class="sub">${id==='kimberly'?'Die Himmelsbrecherin':esc(GAME.roles[c.role])}</div>
          <div class="nm">${esc(c.name)}</div><div class="skin-label">${esc(images[id] ? "Eigenes Bild" : skinChoice(c,h).label)}</div>
          <div class="pw ol-gold">${crest}${h.power ? fmt(h.power) : '–'}</div>
          <div style="margin-top:4px">${starsHtml(num(h.stars), num(h.starStep))}</div>
        </div>
      </div>
      ${body}
      ${c.custom ? `<div class="btn-row" style="margin-top:12px"><button class="btn danger small" data-action="delhero" data-id="${esc(id)}">Eigenen Helden löschen</button></div>` : ''}
      <nav class="sheet-tabs">
        <button class="back-btn" data-action="close" aria-label="Zurück"><svg viewBox="0 0 30 24"><path d="M13 3 3 12l10 9v-5h14V8H13z" fill="#fff" stroke="#10142a" stroke-width="1.6" stroke-linejoin="round"/></svg></button>
        ${tabs.map(([k, l]) => `<button class="${heroTab === k ? 'active' : ''}" data-action="htab" data-val="${k}">${l}</button>`).join('')}
      </nav>`;
  }

  // ---------- Truppen
  function renderSquads() {
    const cm = catMap();
    const owned = catalog().filter(c => state.heroes[c.id]?.owned);
    const opts = [{ value: '', label: '— leer —' }].concat(
      Object.keys(GAME.types).flatMap(t => owned.filter(c => c.type === t).map(c => ({ value: c.id, label: `${GAME.types[t].short} · ${c.name}` }))));
    return `
      <div class="section-head"><h2>Truppen</h2><p>Truppe 1 ist deine Haupttruppe – darauf basieren die Empfehlungen.</p></div>
      ${owned.length ? '' : '<div class="card empty">Markiere zuerst in der Helden-Liste, welche Helden du besitzt.</div>'}
      ${state.squads.map((sq, i) => {
        const ids = sq.heroes.filter(Boolean);
        const f = LWRecommend.formationInfo(ids, cm);
        const counts = Object.keys(f.count).filter(t => f.count[t]).map(t => `${f.count[t]}× ${GAME.types[t].label}`).join(', ');
        const gorillaHere = state.gorilla.unlocked && String(state.gorilla.squad) === String(i + 1);
        return `<div class="card">
          <h3>${esc(sq.name || 'Truppe ' + (i + 1))}${gorillaHere ? ' · Gorilla' : ''}</h3>
          <div class="grid-hero" style="grid-template-columns:repeat(5,1fr);gap:6px;margin-bottom:10px">${sq.heroes.map(id => id && cm[id] ? heroCard(cm[id]) : '<div class="hero-card" style="--c1:#3a4467;--c2:#2c3556;cursor:default"></div>').join('')}</div>
          <div class="squad-slots">${sq.heroes.map((id, j) => select(`squads.${i}.heroes.${j}`, id || '', opts, { rerender: 'squads' })).join('')}</div>
          <div class="field-row" style="margin-top:10px">
            ${field('Name', textInput(`squads.${i}.name`, sq.name))}
            ${field('Kampfkraft', numInput(`squads.${i}.power`, sq.power))}
          </div>
          <div class="formation">Formation: <span class="${f.bonus >= 20 ? 'ok' : 'warn'}">${esc(f.label)}</span>${counts ? ` · ${esc(counts)}` : ''}</div>
        </div>`;
      }).join('')}
      <p class="note">Formationsbonus: 5 gleiche Typen +20 %, 4 gleiche +15 %, 3+2 +10 %, 3 gleiche +5 %.</p>`;
  }

  // ---------- Drohne
  function featureArt(name, cls='feature-icon') {
    return '<img class="'+cls+'" src="assets/ui/'+name+'.webp" alt="" loading="lazy">';
  }
  function featureStage(name, label, value, caption) {
    return '<figure class="feature-stage">'+featureArt(name,'feature-model')+'<figcaption><strong>'+esc(label)+'</strong><span>'+esc(value)+'</span><small>'+esc(caption)+'</small></figcaption></figure>';
  }
  function renderDrone() {
    const d = state.drone;
    const chipOpts = GAME.drone.chipRarities.map((r, i) => ({ value: i, label: r }));
    const boost = num(d.boost);
    return `
      <div class="section-head"><h2>Taktische Drohne</h2><p>Wirkt auf alle Truppen – Komponenten möglichst gleichmäßig halten.</p></div>
      ${featureStage('drone-model','Taktische Drohne',known(d.level)?'Lv. '+d.level:'Level offen','Spielgrafik · beispielhafte Modellansicht')}
      <div class="card">
        <h3 class="icon-heading">${featureArt('drone-system-exp')} Basis & Kampffortschritt</h3>
        <div class="field-row">
          ${field('Drohnen-Level', numInput('drone.level', d.level, { min: 1 }))}
          ${field('Kampffortschritt', numInput('drone.boost', d.boost, { rerender: 'drone' }))}
          ${field('Kampfkraft', numInput('drone.power', d.power))}
        </div>
        <div class="rows">${GAME.drone.boostUnlocks.map(u => `<div class="row"><span>${esc(u.label)} ab ${u.at}</span><span class="v" style="color:${boost >= u.at ? 'var(--green-txt)' : '#fff'}">${boost >= u.at ? 'frei' : 'noch ' + (u.at - boost)}</span></div>`).join('')}</div>
      </div>
      <div class="card">
        <h3>Komponenten</h3>
        <div class="field-row">${GAME.drone.components.map(c => field(c.label, `<div class="resource-input">${uiIcon('drone-'+c.id)}${numInput(`drone.components.${c.id}`, d.components[c.id])}</div>`)).join('')}</div>
      </div>
      <div class="card chip-art-card">
        <h3>Fähigkeits-Chips</h3>
        <div class="chip-quality-legend">${[['blue','Selten'],['purple','Episch'],['gold','Legendär']].map(([key,label])=>`<div>${featureArt('drone-chest-'+key)}<span>${label}</span></div>`).join('')}</div>
        <p class="note">Originale Chip-Truhen der drei Qualitäten.</p>
        <figure class="feature-reference"><img src="assets/ui/drone-chip-reference.webp" alt="Beispiel für originale Fähigkeits-Chips" loading="lazy"><figcaption>Spielreferenz · keine Anzeige deiner ausgerüsteten Chips</figcaption></figure>
      </div>
      ${Object.keys(GAME.types).map(t => `
        <div class="card">
          <h3 class="icon-heading">${typeIcon(t)} Skill-Chips ${esc(GAME.types[t].label)}</h3>
          <div class="gear-grid">
            ${GAME.drone.chipSlots.map(s => {
              const v = (d.chips[t] || {})[s.id] || {};
              return `<div class="gear-tile g${num(v.r)}">
                <div class="gn">${esc(s.label)}</div>
                ${select(`drone.chips.${t}.${s.id}.r`, v.r || 0, chipOpts, { type: 'num', rerender: 'drone' })}
                ${numInput(`drone.chips.${t}.${s.id}.l`, v.l, { placeholder: 'Level' })}
              </div>`;
            }).join('')}
          </div>
        </div>`).join('')}`;
  }

  // ---------- Gorilla
  function renderGorilla() {
    const g = state.gorilla;
    const bondOpts = GAME.gorilla.bondRanks.map((r, i) => ({ value: i, label: r }));
    const sqOpts = [{ value: '', label: 'kein Einsatz' }].concat(state.squads.map((s, i) => ({ value: String(i + 1), label: s.name || `Truppe ${i + 1}` })));
    const pc = GAME.gorilla.promotionCost;
    const R = state.resources;
    const deployable = num(g.bond) >= GAME.gorilla.deployRank;
    return `
      <div class="section-head"><h2>Overlord-Gorilla</h2><p>Einsatzbereit ab „${esc(GAME.gorilla.bondRanks[GAME.gorilla.deployRank])}“.</p></div>
      ${featureStage('gorilla-model','Overlord-Gorilla',g.unlocked?(known(g.power)?fmt(g.power)+' Kampfkraft':'Freigeschaltet'):'Noch nicht freigeschaltet','Spielgrafik · beispielhafte Modellansicht')}
      <div class="card"><label class="check" style="justify-content:center"><input type="checkbox" data-bind="gorilla.unlocked" data-type="bool" data-rerender="gorilla" ${g.unlocked ? 'checked' : ''}> Gorilla freigeschaltet</label></div>
      <div class="${g.unlocked ? '' : 'hidden'}">
        <div class="card">
          <h3>Bindung & Einsatz</h3>
          <p class="center" style="margin:-4px 0 10px">${deployable ? '<span class="badge ok">einsatzbereit</span>' : '<span class="badge">noch nicht einsatzbereit</span>'}</p>
          <div class="field-row">
            ${field('Bindungsrang', select('gorilla.bond', g.bond, bondOpts, { type: 'num', rerender: 'gorilla' }))}
            ${field('Beförderung', numInput('gorilla.promotion', g.promotion))}
            ${field('Einsatz in', select('gorilla.squad', g.squad, sqOpts))}
            ${field('Kampfkraft', numInput('gorilla.power', g.power))}
          </div>
        </div>
        <div class="card">
          <h3>Spezialtraining</h3>
          <div class="card-sub">Für den Einsatz: jeder Zweig Lv. ${GAME.gorilla.deployTraining}.</div>
          <div class="field-row">${GAME.gorilla.trainingTracks.map(t => field(t.label, `<div class="resource-input">${featureArt('gorilla-training-'+t.id)}${numInput(`gorilla.training.${t.id}`, g.training[t.id], { rerender: 'gorilla' })}</div>`)).join('')}</div>
          ${GAME.gorilla.trainingTracks.map(t => progressRow(t.label.split(' ')[0], num(g.training[t.id]) / GAME.gorilla.deployTraining)).join('')}
        </div>
        <div class="card">
          <h3 class="icon-heading">${uiIcon('overlord-skill')} Fähigkeiten</h3>
          <figure class="feature-reference"><img src="assets/ui/gorilla-skill-reference.webp" alt="Originale Gorilla-Fähigkeitssymbole" loading="lazy"><figcaption>Spielreferenz · einzelne Fähigkeiten noch nicht zugeordnet</figcaption></figure><p class="icon-heading note">${featureArt('overlord-universal-shard')} Universelle Overlord-Splitter</p>
          <div class="field-row">${Array.from({ length: GAME.gorilla.skillCount }, (_, i) => field(`Fähigkeit ${i + 1}`, numInput(`gorilla.skills.${i}`, (g.skills || [])[i]))).join('')}</div>
        </div>
        <div class="card">
          <h3>Material für die Beförderung</h3>
          <div class="rows">
            <div class="row"><span class="icon-heading">${uiIcon('resource-certificates')} Trainingszertifikate</span><span class="v">${fmt(R.certificates)}/${fmt(pc.certificates)}</span></div>
            <div class="row"><span class="icon-heading">${uiIcon('resource-guidebooks')} Trainingsbücher</span><span class="v">${fmt(R.guidebooks)}/${fmt(pc.guidebooks)}</span></div>
            <div class="row"><span class="icon-heading">${uiIcon('resource-bondBadges')} Bindungsabzeichen</span><span class="v">${fmt(R.bondBadges)}/${fmt(pc.bondBadges)}</span></div>
          </div>
          <p class="note">Vorräte trägst du unter „Mehr → Ressourcen“ ein.</p>
        </div>
      </div>`;
  }

  // ---------- Mehr
  function renderMore() {
    const R = state.resources;
    const hist = state.history.slice().sort((a, b) => a.date.localeCompare(b.date));
    return `
      <div class="section-head"><h2>Mehr</h2><p>Ressourcen, eigene Ziele, Verlauf und Datensicherung.</p></div>
      <div class="card">
        <h3>Ressourcen-Vorrat</h3>
        <div class="card-sub">Optional – macht die Empfehlungen genauer.</div>
        <div class="field-row">${GAME.resources.map(r => field(r.label, `<div class="resource-input">${uiIcon('resource-'+r.id)}${numInput(`resources.${r.id}`, R[r.id])}</div>`)).join('')}</div>
      </div>
      <div class="card">
        <h3>Eigene Bereiche & Ziele</h3>
        <div class="card-sub">Forschung, Dekorationen, Gebäude, Taktikkarten …</div>
        ${state.custom.map((c, i) => `
          <div class="card" style="background:#26335a">
            <div class="field-row">
              ${field('Bereich', textInput(`custom.${i}.name`, c.name, 'z. B. Forschung'))}
              ${field('Aktuell', numInput(`custom.${i}.value`, c.value))}
              ${field('Ziel', numInput(`custom.${i}.target`, c.target))}
            </div>
            ${field('Notiz / nächster Schritt', textInput(`custom.${i}.note`, c.note))}
            <div class="btn-row" style="justify-content:space-between">
              <label class="check small"><input type="checkbox" data-bind="custom.${i}.priority" data-type="bool" ${c.priority ? 'checked' : ''}> Priorität</label>
              <button class="btn small danger" data-action="delcustom" data-i="${i}">Entfernen</button>
            </div>
          </div>`).join('')}
        <div class="btn-row"><button class="btn green" data-action="addcustom">+ Bereich</button></div>
      </div>
      <div class="card chart">
        <h3>Verlauf</h3>
        ${hist.length >= 2 ? historyChart(hist) : '<p class="center small">Speichere auf der Fokus-Seite regelmäßig deinen Stand – ab zwei Einträgen siehst du die Kurve.</p>'}
        ${hist.length ? `<div class="rows" style="margin-top:10px">${hist.slice().reverse().slice(0, 12).map(h =>
          `<div class="row"><span>${new Date(h.date).toLocaleDateString('de-DE')}</span><span class="v">${h.power ? fmtShort(h.power) : '–'}</span></div>`).join('')}</div>
          <div class="btn-row"><button class="btn small danger" data-action="clearhist">Verlauf leeren</button></div>` : ''}
      </div>
      ${imagesCard()}
      <div class="card">
        <h3>Eigener Held</h3>
        <div class="card-sub">Neuer Held im Spiel, der noch nicht im Katalog steht?</div>
        <div class="field-row">
          <div class="field"><label>Name</label><input type="text" id="nhName" placeholder="Name"></div>
          <div class="field"><label>Typ</label><select id="nhType">${Object.keys(GAME.types).map(t => `<option value="${t}">${GAME.types[t].label}</option>`).join('')}</select></div>
          <div class="field"><label>Rolle</label><select id="nhRole">${Object.keys(GAME.roles).map(r => `<option value="${r}">${GAME.roles[r]}</option>`).join('')}</select></div>
          <div class="field"><label>Seltenheit</label><select id="nhRar"><option>UR</option><option>SSR</option><option>SR</option></select></div>
          <div class="field"><label>Meta-Stufe</label><select id="nhTier">${Object.keys(GAME.tierScore).map(t => `<option ${t === 'A' ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        </div>
        ${num(state.profile.season)>=GAME.season.awakenFrom ? '<label class="check small" style="margin-bottom:10px"><input type="checkbox" id="nhAwaken"> Hat Erwachen</label>' : ''}
        <div class="btn-row"><button class="btn green" data-action="addhero">Held anlegen</button></div>
      </div>
      <div class="card">
        <h3>Daten</h3>
        <div class="card-sub">Mit Anmeldung werden Account-Daten zentral gespeichert. Ohne Anmeldung bleiben sie lokal. JSON-Export als Sicherung verwenden.</div>
        <div class="btn-row">
          <button class="btn green" data-action="export">Export</button>
          <button class="btn" data-action="import">Import</button>
          <button class="btn grey" data-action="demo">Demo</button>
          <button class="btn danger" data-action="reset">Löschen</button>
        </div>
        <p class="center small" style="margin-top:12px">Letzte Änderung: ${state.updatedAt ? new Date(state.updatedAt).toLocaleString('de-DE') : '–'}</p>
      </div>
      <p class="note">Inoffizielles Fan-Tool, nicht mit dem Spielentwickler verbunden. Heldenkatalog: data/heroes.json, Regeln & Gewichte: data/game.json.</p>`;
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
      <line class="axis" x1="${pad}" y1="${Hh - pad + 6}" x2="${W - pad}" y2="${Hh - pad + 6}"/>
      <polyline points="${line}" fill="none" stroke="#ffd23a" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round"/>
      ${pts.map(p => `<circle cx="${x(p.t).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="4.5" fill="#35c23a" stroke="#fff" stroke-width="1.5"/>`).join('')}
      <text x="${pad}" y="16">${fmtShort(vmax)}</text>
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

  // ---------------------------------------------------------------- Zuschneiden (3:4 wie die Heldenkarten)
  const crop = { img: null, x: 0, y: 0, s: 1, min: 1, W: 270, H: 360, drag: null };
  function openCropper(file) {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      crop.img = img;
      crop.min = Math.max(crop.W / img.naturalWidth, crop.H / img.naturalHeight);
      crop.s = crop.min; crop.x = (crop.W - img.naturalWidth * crop.s) / 2; crop.y = (crop.H - img.naturalHeight * crop.s) / 2;
      const el = $('#cropper');
      el.innerHTML = `
        <div class="crop-box">
          <h3 class="center">Porträt zuschneiden</h3>
          <p class="center small" style="margin:4px 0 10px">Bild ziehen zum Verschieben, Regler zum Zoomen.</p>
          <div class="crop-stage" id="cropStage"><img id="cropImg" src="${url}" alt="" draggable="false"></div>
          <input type="range" id="cropZoom" min="1" max="8" step="0.01" value="1" aria-label="Zoom">
          <div class="btn-row"><button class="btn grey" data-action="cropcancel">Abbrechen</button><button class="btn green" data-action="cropok">Übernehmen</button></div>
        </div>`;
      el.hidden = false;
      drawCrop();
      const st = $('#cropStage');
      st.addEventListener('pointerdown', ev => { crop.drag = { px: ev.clientX, py: ev.clientY, x: crop.x, y: crop.y }; st.setPointerCapture(ev.pointerId); });
      st.addEventListener('pointermove', ev => {
        if (!crop.drag) return;
        crop.x = crop.drag.x + (ev.clientX - crop.drag.px); crop.y = crop.drag.y + (ev.clientY - crop.drag.py); drawCrop();
      });
      const end = () => { crop.drag = null; };
      st.addEventListener('pointerup', end); st.addEventListener('pointercancel', end);
      $('#cropZoom').addEventListener('input', ev => {
        const cx = crop.W / 2, cy = crop.H / 2;
        const ns = crop.min * Number(ev.target.value);
        crop.x = cx - (cx - crop.x) * ns / crop.s; crop.y = cy - (cy - crop.y) * ns / crop.s; crop.s = ns; drawCrop();
      });
    };
    img.onerror = () => toast('Bild konnte nicht geladen werden');
    img.src = url;
  }
  function drawCrop() {
    const w = crop.img.naturalWidth * crop.s, h = crop.img.naturalHeight * crop.s;
    crop.x = Math.min(0, Math.max(crop.W - w, crop.x));
    crop.y = Math.min(0, Math.max(crop.H - h, crop.y));
    const im = $('#cropImg');
    im.style.width = w + 'px'; im.style.height = h + 'px';
    im.style.transform = `translate(${crop.x}px, ${crop.y}px)`;
  }
  function applyCrop() {
    if (!crop.img || !openHeroId) return closeCropper();
    const OW = 300, OH = 400, k = OW / crop.W;
    const cv = document.createElement('canvas'); cv.width = OW; cv.height = OH;
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(crop.img, crop.x * k, crop.y * k, crop.img.naturalWidth * crop.s * k, crop.img.naturalHeight * crop.s * k);
    images[openHeroId] = cv.toDataURL('image/jpeg', 0.82);
    if (saveImages()) toast('Bild übernommen');
    closeCropper(); refreshHeroSheet();
  }
  // ---------------------------------------------------------------- Heldenbilder für alle Helden
  const OUT_W = 240, OUT_H = 320;
  const normName = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
  let pending = [];          // nicht zugeordnete Uploads: { url, data }
  const shot = { img: null, url: '', cx: 0, cy: 0, w: 0.2, set: false };

  function imagesCard() {
    const all = catalog();
    const withPic = all.filter(c => images[c.id]).length;
    return `<div class="card">
      <h3>Heldenbilder</h3>
      <div class="card-sub">${withPic} von ${all.length} Helden haben ein Bild. Bilder werden im angemeldeten Modus zentral gespeichert und kommen beim Export mit.</div>
      <div class="btn-row">
        <button class="btn green" data-action="bulkimg">Mehrere Bilder hochladen</button>
        <button class="btn" data-action="shotimg">Aus Screenshot ausschneiden</button>
      </div>
      <p class="note">Tipp: Dateien wie den Helden benennen (z. B. <b>kimberly.png</b>, <b>dva.jpg</b>) – dann werden sie automatisch zugeordnet.</p>
      ${pending.length ? `<h4>Noch zuordnen (${pending.length})</h4>
        <div class="assign-grid">${pending.map((p, i) => `<div class="assign">
          <img src="${p.data}" alt="">
          <select data-pending="${i}"><option value="">Held wählen …</option>${heroOptions(true)}</select>
          <button class="btn small grey" data-action="droppending" data-i="${i}">Verwerfen</button>
        </div>`).join('')}</div>` : ''}
      ${withPic ? `<div class="thumbs">${all.filter(c => images[c.id]).map(c => `<button class="thumb" data-action="hero" data-id="${esc(c.id)}" title="${esc(c.name)}"><img src="${images[c.id]}" alt=""><span>${esc(c.name)}</span></button>`).join('')}</div>
        <div class="btn-row"><button class="btn small danger" data-action="clearimgs">Alle Bilder entfernen</button></div>` : ''}
    </div>`;
  }
  function heroOptions(markMissing, selected) {
    return catalog().slice().sort((a, b) => a.name.localeCompare(b.name))
      .map(c => `<option value="${esc(c.id)}" ${c.id === selected ? 'selected' : ''}>${esc(c.name)}${markMissing && !images[c.id] ? '' : ' ✓'}</option>`).join('');
  }
  function loadImg(src) {
    return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; });
  }
  function cropTo(img, sx, sy, sw, sh) {
    const cv = document.createElement('canvas'); cv.width = OUT_W; cv.height = OUT_H;
    const ctx = cv.getContext('2d'); ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, OUT_W, OUT_H);
    return cv.toDataURL('image/jpeg', 0.82);
  }
  function coverCrop(img) {   // 3:4, oben ausgerichtet (Gesichter sitzen meist oben)
    const W = img.naturalWidth, H = img.naturalHeight, r = OUT_W / OUT_H;
    let sw = W, sh = W / r;
    if (sh > H) { sh = H; sw = H * r; }
    return cropTo(img, (W - sw) / 2, 0, sw, sh);
  }
  function matchHero(fileName) {
    const base = normName(fileName.replace(/\.[^.]+$/, ''));
    if (!base) return null;
    const all = catalog();
    const exact = all.find(c => normName(c.id) === base || normName(c.name) === base);
    if (exact) return exact.id;
    const hits = all.filter(c => base.includes(normName(c.name))).sort((a, b) => b.name.length - a.name.length);
    return hits.length ? hits[0].id : null;
  }
  async function bulkUpload(files) {
    let auto = 0;
    for (const f of files) {
      const url = URL.createObjectURL(f);
      try {
        const data = coverCrop(await loadImg(url));
        const id = matchHero(f.name);
        if (id) { images[id] = data; auto++; } else pending.push({ data });
      } catch (e) { toast(`${f.name} konnte nicht gelesen werden`); }
      URL.revokeObjectURL(url);
    }
    saveImages();
    toast(`${auto} automatisch zugeordnet${pending.length ? `, ${pending.length} offen` : ''}`);
    render('more');
  }

  // Screenshot-Ausschneider: auf Karte tippen → Rahmen → Held wählen → zuweisen
  async function openShot(file) {
    if (shot.url) URL.revokeObjectURL(shot.url);
    shot.url = URL.createObjectURL(file);
    try { shot.img = await loadImg(shot.url); } catch (e) { toast('Screenshot konnte nicht geladen werden'); return; }
    shot.set = false;
    const el = $('#cropper');
    el.innerHTML = `
      <div class="crop-box shot-box">
        <h3 class="center">Aus Screenshot ausschneiden</h3>
        <p class="center small" style="margin:4px 0 8px">Auf eine Heldenkarte tippen, Held wählen, „Zuweisen“.</p>
        <div class="shot-stage" id="shotStage"><img src="${shot.url}" alt="" draggable="false"><div class="shot-frame" id="shotFrame" hidden></div></div>
        <label class="small">Rahmengröße</label>
        <input type="range" id="shotSize" min="0.08" max="0.6" step="0.005" value="${shot.w}">
        <select id="shotHero">${heroOptions(true, nextMissing())}</select>
        <div class="btn-row"><button class="btn grey" data-action="shotdone">Fertig</button><button class="btn green" data-action="shotassign">Zuweisen</button></div>
      </div>`;
    el.hidden = false;
    $('#shotStage').addEventListener('click', ev => {
      const r = ev.currentTarget.getBoundingClientRect();
      shot.cx = (ev.clientX - r.left) / r.width; shot.cy = (ev.clientY - r.top) / r.height; shot.set = true; drawShot();
    });
    $('#shotSize').addEventListener('input', ev => { shot.w = Number(ev.target.value); drawShot(); });
  }
  function shotRect() {   // in Bild-Pixeln, 3:4, im Bild gehalten
    const W = shot.img.naturalWidth, H = shot.img.naturalHeight;
    const sw = shot.w * W, sh = sw * OUT_H / OUT_W;
    const sx = clamp(shot.cx * W - sw / 2, 0, Math.max(0, W - sw)), sy = clamp(shot.cy * H - sh / 2, 0, Math.max(0, H - sh));
    return { sx, sy, sw, sh, W, H };
  }
  function drawShot() {
    if (!shot.set) return;
    const { sx, sy, sw, sh, W, H } = shotRect();
    const f = $('#shotFrame');
    f.hidden = false;
    f.style.left = (sx / W * 100) + '%'; f.style.top = (sy / H * 100) + '%';
    f.style.width = (sw / W * 100) + '%'; f.style.height = (sh / H * 100) + '%';
  }
  function nextMissing() {
    const owned = catalog().filter(c => state.heroes[c.id]?.owned && !images[c.id]);
    const any = catalog().filter(c => !images[c.id]);
    return (owned[0] || any[0] || {}).id;
  }
  function shotAssign() {
    if (!shot.set) { toast('Erst auf eine Karte tippen'); return; }
    const id = $('#shotHero').value;
    if (!id) { toast('Held wählen'); return; }
    const { sx, sy, sw, sh } = shotRect();
    images[id] = cropTo(shot.img, sx, sy, sw, sh);
    if (saveImages()) toast(`${catMap()[id].name} gespeichert`);
    shot.set = false; $('#shotFrame').hidden = true;
    $('#shotHero').innerHTML = heroOptions(true, nextMissing());
  }
  function closeShot() {
    if (shot.url) URL.revokeObjectURL(shot.url);
    shot.url = ''; shot.img = null;
    $('#cropper').hidden = true; $('#cropper').innerHTML = '';
    render(currentTab);
  }

  function closeCropper() {
    const im = $('#cropImg'); if (im) URL.revokeObjectURL(im.src);
    $('#cropper').hidden = true; $('#cropper').innerHTML = ''; crop.img = null;
  }

  // ---------------------------------------------------------------- actions
  function goTo(go) {
    if (!go) return;
    if (go.hero) { openHero(go.hero, go.tab || 'attr'); return; }
    showTab(go.view || 'overview');
    if (go.focus) {
      const el = $(`[data-bind="${go.focus}"]`);
      if (el) { el.scrollIntoView({ block: 'center' }); setTimeout(() => el.focus(), 250); }
    }
  }
  function snapshot() {
    const today = new Date().toISOString().slice(0, 10);
    const entry = { date: new Date().toISOString(), power: num(state.profile.power), squads: state.squads.map(s => num(s.power)), heroes: Object.values(state.heroes).filter(h => h.owned).length };
    const idx = state.history.findIndex(h => h.date.slice(0, 10) === today);
    if (idx >= 0) state.history[idx] = entry; else state.history.push(entry);
    save(true);
    toast(idx >= 0 ? 'Heutiger Stand aktualisiert' : 'Stand gespeichert');
  }
  function exportJson() {
    const blob = new Blob([JSON.stringify(Object.assign({}, state, { images }), null, 2)], { type: 'application/json' });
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
        const data = JSON.parse(r.result,(k,v)=>['__proto__','constructor','prototype'].includes(k)?undefined:v);
        if (!data || typeof data !== 'object' || !data.heroes) throw new Error('kein Tracker-Export');
        if (data.images && typeof data.images === 'object') { images = Object.assign(images, safeImages(data.images)); saveImages(); }
        delete data.images;
        state = normalize(data);
        save(true); showTab('overview'); toast('Import erfolgreich');
      } catch (e) { toast('Import fehlgeschlagen: ' + e.message); }
    };
    r.readAsText(file);
  }
  const slug = s => 'x-' + String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  // Demo mit frei erfundenen Werten
  function demoState() {
    const s = defaultState();
    s.profile = { name: 'Commander Demo', server: '0815', alliance: 'DEMO', hq: 30, power: 78400000, troopTier: 10, season: 6, mainType: 'tank' };
    const H = (id, o) => { s.heroes[id] = Object.assign(defaultHero(), { owned: true }, o); };
    const gear = (a, b, c, d) => { const mk = x => ({ r: x[0], l: x[1], s: x[2] }); return { gun: mk(a), chip: mk(b), armor: mk(c), radar: mk(d) }; };
    H('kimberly', { level: 140, stars: 5, skills: [30, 28, 26, 25], ew: 17, ewOwned: true, power: 5120000, gear: gear([3, 40, 2], [3, 40, 1], [3, 30, 0], [3, 40, 0]) });
    H('murphy', { level: 140, stars: 4, starStep: 2, skills: [25, 22, 22, 20], ew: 10, ewOwned: true, gear: gear([3, 20, 0], [2, 20, 0], [3, 40, 2], [3, 40, 1]) });
    H('marshall', { level: 135, stars: 4, skills: [24, 20, 20, 18], ew: 5, ewOwned: true, gear: gear([3, 40, 0], [2, 30, 0], [3, 25, 0], [3, 30, 0]) });
    H('williams', { level: 120, stars: 3, starStep: 3, skills: [20, 18, 15, 15], gear: gear([2, 30, 0], [2, 20, 0], [3, 35, 0], [3, 20, 0]) });
    H('stetmann', { level: 130, stars: 4, starStep: 1, skills: [22, 22, 20, 18], gear: gear([3, 40, 0], [3, 30, 0], [2, 20, 0], [2, 20, 0]) });
    H('dva', { level: 110, stars: 3, skills: [15, 15, 12, 10], gear: gear([3, 20, 0], [3, 10, 0], [2, 10, 0], [2, 10, 0]) });
    H('carlie', { level: 100, stars: 2, starStep: 2, skills: [10, 10, 8, 8], gear: gear([2, 10, 0], [1, 10, 0], [3, 10, 0], [2, 10, 0]) });
    H('tesla', { level: 95, stars: 2, skills: [10, 8, 8, 6], gear: gear([2, 10, 0], [2, 10, 0], [1, 5, 0], [1, 5, 0]) });
    H('swift', { level: 90, stars: 2, starStep: 1, skills: [9, 8, 7, 6] });
    H('mason', { level: 100, stars: 3, skills: [12, 12, 10, 10], gear: gear([3, 15, 0], [2, 10, 0], [2, 5, 0], [1, 5, 0]) });
    H('monica', { level: 80, stars: 2, skills: [6, 6, 5, 5] });
    H('gump', { level: 60, stars: 1, skills: [3, 3, 2, 2] });
    s.squads[0] = { name: 'Truppe 1', power: 31200000, heroes: ['kimberly', 'murphy', 'marshall', 'williams', 'stetmann'] };
    s.squads[1] = { name: 'Truppe 2', power: 17600000, heroes: ['dva', 'carlie', 'mason', null, null] };
    s.squads[2] = { name: 'Truppe 3', power: 9800000, heroes: ['tesla', 'swift', null, null, null] };
    s.drone = { level: 86, boost: 132, power: 4200000,
      components: { radar: 7, turbo: 7, armor: 6, scope: 4, fuel: 7, missile: 6 },
      chips: { tank: { initial: { r: 3, l: 5 }, attack: { r: 2, l: 4 }, interference: { r: 2, l: 3 }, defense: { r: 0, l: 0 } }, air: {}, missile: {} } };
    s.gorilla = { unlocked: true, bond: 8, training: { attack: 100, defense: 74, survival: 88 }, promotion: 2, skills: [5, 4, 3, 1], squad: '1', power: 2100000 };
    s.resources = { urShards: 40, skillMedals: 18500, legBlueprints: 12, mythBlueprints: 2, ore: 64000, ewMaterial: 30, droneParts: 900, combatData: 52000, chipPremium: 120, guidebooks: 41000, certificates: 600, bondBadges: 9 };
    s.custom = [{ name: 'Forschung: Spezialtraining', value: 14, target: 20, note: 'Nach Kasernen-Upgrade fortsetzen', priority: false }];
    const now = Date.now();
    s.history = [42, 28, 14, 1].map((d, i) => ({ date: new Date(now - d * 864e5).toISOString(), power: [61200000, 67000000, 72900000, 78400000][i] }));
    return s;
  }

  // ---------------------------------------------------------------- events
  function onInput(e) {
    const t = e.target;
    if (t.dataset.statPath !== undefined || t.dataset.statUnit !== undefined) { onStatInput(e); return; }
    const path = t.dataset.bind;
    if (!path) return;
    let val;
    switch (t.dataset.type) {
      case 'num': val = t.value === '' ? '' : Number(t.value); break;
      case 'bool': val = t.checked; break;
      default: val = t.value;
    }
    const isSlot = path.startsWith('squads.') && path.includes('.heroes.');
    if (isSlot && val === '') val = null;
    if (isSlot && val && e.type === 'change') {
      state.squads.forEach((sq, i) => sq.heroes.forEach((id, j) => {
        if (id === val && path !== `squads.${i}.heroes.${j}`) { sq.heroes[j] = null; toast(`${catMap()[val]?.name} aus ${sq.name} entfernt`); }
      }));
    }
    if (path.startsWith('heroes.')) ensureHero(path.split('.')[1]);
    if (/^heroes\.[^.]+\.ew$/.test(path) && num(val) > 0) setPath(state, path.replace(/\.ew$/, '.ewOwned'), true);
    const skillMatch=/^heroes\.([^.]+)\.skills\.(\d+)$/.exec(path);
    if(skillMatch) {
      const [,id,index]=skillMatch, h=ensureHero(id), c=catMap()[id]||{}, i=Number(index);
      if(i>=LWRecommend.skillCount(h,c)-1) return;
      if(val!=='') val=clamp(Math.round(num(val)),1,LWRecommend.skillCap(h,c,i));
    }
    const gearMatch = /^heroes\.([^.]+)\.gear\.(gun|armor|chip|radar)\.([rls])$/.exec(path);
    if (gearMatch) {
      const [,id,slot,key]=gearMatch, g=ensureHero(id).gear[slot];
      if (key==='r' && val!=='') {
        const previous=num(g.r);
        if (num(val)===4) { g.l=40; g.s=5; }
        else if (num(val)===3) { if(previous===4 || num(g.s)>4) g.s=4; }
        else { g.s=0; }
        if (known(g.l)) g.l=clamp(num(g.l),0,gearCaps[num(val)] ?? 40);
      }
      if (key==='l' && val!=='') val=clamp(Math.round(num(val)),0,gearCaps[num(g.r)] ?? 40);
      if (key==='s' && val!=='') {
        if (num(g.r)===3 && num(val)===5) { g.r=4; g.l=40; }
        else if (num(g.r)===4 && num(val)<5) { g.r=3; }
        else if (![3,4].includes(num(g.r))) val=0;
      }
    }
    if (/^heroes\.[^.]+\.awakened$/.test(path) && val===false) setPath(state,path.replace(/\.awakened$/,'.awaken'),0);
    if (/^heroes\.[^.]+\.awaken$/.test(path) && num(val)>0) setPath(state,path.replace(/\.awaken$/,'.awakened'),true);
    setPath(state, path, val);
    save();
    if (path.startsWith('profile.')) renderHeader();
    if (e.type === 'change' && t.dataset.rerender) {
      if (t.dataset.rerender === 'hero') refreshHeroSheet(); else render(t.dataset.rerender);
    }
  }
  function onClick(e) {
    const b = e.target.closest('[data-action], [data-tab]');
    if (!b) return;
    if (b.dataset.tab) { showTab(b.dataset.tab); return; }
    switch (b.dataset.action) {
      case 'hfilter': heroFilter.type = b.dataset.val; render('heroes'); break;
      case 'howned': heroFilter.owned = !heroFilter.owned; render('heroes'); break;
      case 'hero': if (!b.closest('#sheet')) openHero(b.dataset.id); break;
      case 'htab': heroTab = b.dataset.val; refreshHeroSheet(); $('#sheet').scrollTop = 0; break;
      case 'close': closeSheet(); break;
      case 'go': goTo((lastRecs[Number(b.dataset.i)] || {}).go); break;
      case 'star': {
        const path = b.closest('[data-star-path]').dataset.starPath;
        const v = Number(b.dataset.val);
        setPath(state, path, v);
        if (v > 0) setPath(state, path.replace(/\.stars$/, '.owned'), true);
        save(); refreshHeroSheet();
        break;
      }
      case 'pickimg': $('#imgFile').click(); break;
      case 'delimg': if (openHeroId && window.confirm('Bild dieses Helden entfernen?')) { delete images[openHeroId]; saveImages(); refreshHeroSheet(); } break;
      case 'cropcancel': closeCropper(); break;
      case 'cropok': applyCrop(); break;
      case 'bulkimg': $('#bulkFile').click(); break;
      case 'shotimg': $('#shotFile').click(); break;
      case 'shotassign': shotAssign(); break;
      case 'shotdone': closeShot(); break;
      case 'droppending': pending.splice(Number(b.dataset.i), 1); render('more'); break;
      case 'clearimgs': if (window.confirm('Alle eigenen Heldenbilder entfernen?')) { images = {}; saveImages(); render('more'); } break;
      case 'skillsmax':
        if (openHeroId) { const h=ensureHero(openHeroId), c=catMap()[openHeroId]; h.skills=Array.from({length:LWRecommend.skillCount(h,c)},(_,i)=>LWRecommend.skillCap(h,c,i)); save(); refreshHeroSheet(); }
        break;
      case 'snapshot': snapshot(); break;
      case 'export': exportJson(); break;
      case 'import': $('#importFile').click(); break;
      case 'demo':
        if (confirmReplace()) { state = normalize(demoState()); save(true); showTab('overview'); toast('Demo-Daten geladen (erfundene Werte)'); }
        break;
      case 'reset':
        if (window.confirm('Wirklich alle Daten des aktuellen Accounts löschen? Vorher exportieren!')) { state = defaultState(); images = {}; saveImages(); save(true); showTab('overview'); toast('Alles gelöscht'); }
        break;
      case 'addcustom': state.custom.push({ name: '', value: '', target: '', note: '', priority: false }); save(); render('more'); break;
      case 'delcustom': state.custom.splice(Number(b.dataset.i), 1); save(); render('more'); break;
      case 'clearhist': if (window.confirm('Verlauf wirklich leeren?')) { state.history = []; save(); render('more'); } break;
      case 'addhero': {
        const name = $('#nhName').value.trim();
        if (!name) { toast('Bitte einen Namen eingeben'); return; }
        const id = slug(name);
        if (catMap()[id]) { toast('Den Helden gibt es schon'); return; }
        state.customHeroes.push({ id, name, type: $('#nhType').value, role: $('#nhRole').value, rarity: $('#nhRar').value, tier: $('#nhTier').value, ew: true, awaken: !!$('#nhAwaken')?.checked, custom: true });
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
        fetch('data/game-20261129-r11.json', { cache: 'no-cache' }).then(r => r.json()),
        fetch('data/heroes-20261129-r11.json', { cache: 'no-cache' }).then(r => r.json())
      ]);
      GAME = g; BASE_HEROES = h.heroes;
    } catch (e) {
      $('#app').innerHTML = '<div class="card empty">Spieldaten konnten nicht geladen werden.<br><span class="small">Die App muss über einen Webserver laufen (z. B. GitHub Pages), nicht als lokale Datei.</span></div>';
      return;
    }
    load();
    loadImages();
    document.addEventListener('error', e => { if(e.target instanceof HTMLImageElement && (e.target.classList.contains('pic') || e.target.classList.contains('gear-art'))) { e.target.style.display='none'; if(e.target.classList.contains('pic') && e.target.parentElement?.classList.contains('hero-card')) { const fallback=document.createElement('span'); fallback.className='bust'; fallback.textContent=e.target.parentElement.getAttribute('aria-label')||''; e.target.parentElement.prepend(fallback); } } },true);
    images = safeImages(images);
    if (!(await initCloud())) { $('#app').textContent = 'Cloud-Daten konnten nicht geladen werden. Bitte Seite neu laden oder abmelden.'; return; }
    $('#bulkFile').addEventListener('change', e => { const f = Array.from(e.target.files || []); e.target.value = ''; if (f.length) bulkUpload(f); });
    $('#shotFile').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) openShot(f); });
    document.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset && t.dataset.pending !== undefined && t.value) {
        const i = Number(t.dataset.pending);
        if (images[t.value] && !window.confirm(`${catMap()[t.value].name} hat schon ein Bild. Ersetzen?`)) { t.value = ''; return; }
        images[t.value] = pending[i].data; pending.splice(i, 1); saveImages();
        toast(`${catMap()[t.value].name} zugeordnet`); render('more');
      }
    });
    $('#imgFile').addEventListener('change', e => { if (e.target.files[0]) openCropper(e.target.files[0]); e.target.value = ''; });
    document.addEventListener('input', onInput);
    document.addEventListener('change', onInput);
    document.addEventListener('click', onClick);
    $('#sheetBackdrop').addEventListener('click', closeSheet);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });
    $('#importFile').addEventListener('change', e => { if (e.target.files[0]) importJson(e.target.files[0]); e.target.value = ''; });
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', e => { flush(); if (cloudUser && (dirty || saving)) { e.preventDefault(); e.returnValue = ''; } });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
    let start = 'overview';
    try { start = localStorage.getItem(TAB_KEY) || 'overview'; } catch (e) { /* egal */ }
    if (location.hash.length > 1) start = location.hash.slice(1);
    showTab(start);
  }
  init();
})();
