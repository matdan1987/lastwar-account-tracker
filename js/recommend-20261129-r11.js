/*
 * Empfehlungs-Engine – rein regelbasiert, läuft komplett im Browser.
 * Jede Regel liefert { cat, title, why, step, score, go }.
 * go = Sprungziel für den „Los“-Button: { hero, tab } oder { view }.
 * Unbekannte Werte (leer/null) werden übersprungen statt als 0 gewertet.
 * Gewichte: data/game.json → weights.
 */
(function (global) {
  'use strict';

  const TYPE_LABEL = { tank: 'Panzer', air: 'Flugzeug', missile: 'Rakete' };
  const known = v => v !== '' && v !== null && v !== undefined && !isNaN(Number(v));
  const N = v => (known(v) ? Number(v) : 0);

  function effStars(h, game) {
    const steps = (game.hero.starSteps || 4) + 1;
    return N(h.stars) + Math.min(N(h.starStep), steps - 1) / steps;
  }

  function mainTypeOf(state, cat) {
    if (state.profile.mainType && state.profile.mainType !== 'auto') return state.profile.mainType;
    const sq = (state.squads[0] || { heroes: [] }).heroes.filter(Boolean);
    const count = { tank: 0, air: 0, missile: 0 };
    sq.forEach(id => { if (cat[id]) count[cat[id].type]++; });
    let best = null, n = 0;
    for (const t in count) if (count[t] > n) { best = t; n = count[t]; }
    if (best) return best;
    const owned = Object.keys(state.heroes).filter(id => state.heroes[id].owned && cat[id]);
    owned.sort((a, b) => N(state.heroes[b].level) - N(state.heroes[a].level));
    return owned.length ? cat[owned[0]].type : 'tank';
  }

  function formationInfo(ids, cat) {
    const count = { tank: 0, air: 0, missile: 0 };
    ids.forEach(id => { if (cat[id]) count[cat[id].type]++; });
    const v = Object.values(count).sort((a, b) => b - a);
    let bonus = 0, label = 'kein Bonus';
    if (v[0] >= 5) { bonus = 20; label = '5 gleich (+20 %)'; }
    else if (v[0] === 4) { bonus = 15; label = '4 gleich (+15 %)'; }
    else if (v[0] === 3 && v[1] === 2) { bonus = 10; label = '3 + 2 (+10 %)'; }
    else if (v[0] === 3) { bonus = 5; label = '3 gleich (+5 %)'; }
    return { count, bonus, label };
  }

  function hasEw(h) { return !!h.ewOwned || N(h.ew) > 0; }

  // Skill rules: medal skills vs fixed expertise, including SR's shorter skill list.
  function skillCount(h,c={}) { return (h.rarity || c.rarity)==='SR' ? 3 : 4; }
  function skillCap(h,c={},i) {
    const count=skillCount(h,c);
    if(i<0 || i>=count) return 0;
    const stars=Math.max(0,Math.min(5,Math.floor(N(h.stars))));
    if(i===count-1) return stars>=4 && N(h.level)>=31 ? 1 : 0;
    const base=[1,1,5,10,20,30][stars];
    return base===30 && (h.rarity||c.rarity)==='UR' ? 30+Math.floor(Math.min(30,Math.max(0,N(h.ew)))/3) : base;
  }
  function awakeningAvailable(c,game,season) {
    return !!c?.awaken && N(season)>=Math.max(N(game.season.awakenFrom)||6,N(c.awakenSeason)||0);
  }
  function skillInfo(h,c={},i,game,season) {
    const rarity=h.rarity||c.rarity;
    const fixed=i===skillCount(h,c)-1;
    const catalog=c.skillCatalog?.[rarity]||c.skillCatalog?.[c.rarity];
    let name=catalog?.de?.[i], english=catalog?.en?.[i];
    if(fixed && awakeningAvailable(c,game,season) && (h.awakened===true || N(h.awaken)>0) && c.awakenSkillName) {
      name=c.awakenSkillName.de; english=c.awakenSkillName.en;
    }
    const upgrade=(c.weaponSkillNames||[]).filter(s=>s.slot===i && N(h.ew)>=s.level).sort((a,b)=>b.level-a.level)[0];
    if(upgrade && rarity==='UR'){name=upgrade.de;english=upgrade.en;}
    const observed=i===0 && rarity===c.observedAutoSkillRarity && name===c.observedAutoSkill;
    const manual=typeof h.skillNames?.[i]==='string' && h.skillNames[i].trim();
    return {name:manual||name||english||('Fähigkeit '+(i+1)),english:english||'',confirmed:!!(manual||observed),category:fixed?'Expertenfähigkeit':game.hero.skillLabels[i]};
  }
  function skillName(h,c,i,game,season){return skillInfo(h,c,i,game,season).name;}

  function compute(state, catalogList, game) {
    const W = game.weights;
    const cat = {};
    catalogList.forEach(h => { cat[h.id] = h; });
    const tierScore = id => (game.tierScore[(cat[id] || {}).tier] || 1);
    const H = id => state.heroes[id] || {};
    const R = state.resources || {};
    const out = [];
    const push = o => out.push(o);
    const fmt = n => N(n).toLocaleString('de-DE');

    const mainType = mainTypeOf(state, cat);
    const squad1 = ((state.squads[0] || {}).heroes || []).filter(id => id && cat[id] && H(id).owned);
    const ownedIds = Object.keys(state.heroes).filter(id => cat[id] && state.heroes[id].owned);
    const season = N(state.profile.season);
    const awakenOpen = season >= (game.season.awakenFrom || 6);

    if (!ownedIds.length) {
      push({ cat: 'Start', title: 'Erfasse zuerst deine Helden', why: 'Ohne Helden kann ich keine sinnvolle Empfehlung berechnen.', step: 'Helden-Liste öffnen, Held antippen und „Besitze ich“ setzen.', score: 999, go: { view: 'heroes' } });
      return { mainType, list: out, formation: formationInfo([], cat) };
    }

    // ---------- 1. Hauptsquad vollständig? ----------
    if (squad1.length < 5) {
      const free = ownedIds.filter(id => !squad1.includes(id) && cat[id].type === mainType).sort((a, b) => tierScore(b) - tierScore(a));
      push({ cat: 'Truppe', score: W.squadIncomplete, go: { view: 'squads' },
        title: `Truppe 1 vervollständigen (${squad1.length}/5)`,
        why: 'Ein leerer Platz kostet mehr Kampfkraft als jedes Upgrade.',
        step: free.length ? `Setze ${free.slice(0, 5 - squad1.length).map(id => cat[id].name).join(', ')} in Truppe 1.` : 'Im Reiter „Truppen“ Helden zuweisen.' });
    }

    // ---------- 2. Formations-Reinheit ----------
    const form = formationInfo(squad1, cat);
    const sameMain = form.count[mainType] || 0;
    if (squad1.length >= 3 && sameMain < 5) {
      const cands = ownedIds.filter(id => cat[id].type === mainType && !squad1.includes(id)).sort((a, b) => tierScore(b) - tierScore(a));
      const off = squad1.filter(id => cat[id].type !== mainType);
      if (cands.length) {
        push({ cat: 'Truppe', score: W.formationPurity + (5 - sameMain) * 3, go: { view: 'squads' },
          title: `Truppe 1 auf reine ${TYPE_LABEL[mainType]}-Formation umstellen`,
          why: `Aktuell: ${form.label}. Fünf gleiche Typen geben +20 % auf Angriff, Verteidigung und HP.`,
          step: `Tausche ${off.map(id => cat[id].name).join(', ') || 'die Fremdtypen'} gegen ${cands.slice(0, Math.max(1, off.length)).map(id => cat[id].name).join(', ')}.` });
      }
    }

    // ---------- 3. Saison / Erwachen / Exklusivwaffen ----------
    if (!season && ownedIds.some(id => cat[id].awaken)) {
      push({ cat: 'Profil', score: W.seasonMissing, go: { view: 'overview', focus: 'profile.season' },
        title: 'Deine aktuelle Saison eintragen',
        why: `Erwachen gibt es erst ab Saison ${game.season.awakenFrom}. Ohne Saison kann ich nicht sagen, ob du schon erwachen lassen kannst.`,
        step: 'Unten im Profil die Saison auswählen.' });
    }
    const gate = game.hero.ewAwakenGate, maxEw = game.hero.maxEw;
    const ewCands = [];
    ownedIds.forEach(id => {
      const c = cat[id], h = H(id);
      const inMain = squad1.includes(id);
      const s = effStars(h, game);
      const ewKnown = known(h.ew);
      if (awakeningAvailable(c,game,season) && !h.awakened && N(h.awaken) === 0 && (inMain || c.type === mainType)) {
        if (s >= 5 && ewKnown && N(h.ew) >= gate) {
          push({ cat: 'Erwachen', score: W.awakenReady + (inMain ? 10 : 0), go: { hero: id, tab: 'awaken' },
            title: N(h.awakeningShards) >= (game.hero.awakenShardGate || 50) ? `${c.name} erwachen lassen` : `${c.name}: Erwachen-Splitter sammeln`,
            why: `5 Sterne und Exklusivwaffe Lv. ${gate} sind erreicht. Splitter: ${N(h.awakeningShards)}/${game.hero.awakenShardGate || 50}. Freischaltung je nach Saisonwoche.`,
            step: N(h.awakeningShards) >= (game.hero.awakenShardGate || 50) ? 'Im Spiel freischalten, wenn verfügbar.' : 'Fehlende Erwachen-Splitter sammeln und Bestand im Tracker erfassen.' });
          return;
        }
        if (ewKnown || s < 5) {
          const missing = [];
          if (s < 5) missing.push(`${(5 - s).toFixed(1).replace('.', ',')} Sterne`);
          if (ewKnown && N(h.ew) < gate) missing.push(`Exklusivwaffe +${gate - N(h.ew)} Stufen`);
          const close = s >= 5 && ewKnown && gate - N(h.ew) <= 5;
          push({ cat: 'Erwachen', score: W.ewToGate + (inMain ? 12 : 0) + tierScore(id) + (close ? 10 : 0), go: { hero: id, tab: N(h.ew) < gate ? 'ew' : 'rank' },
            title: `${c.name} fürs Erwachen vorbereiten`,
            why: `Erwachen braucht 5 Sterne und Exklusivwaffe Lv. ${gate}. Es fehlen: ${missing.join(' und ')}.`,
            step: N(h.ew) < gate ? `Exklusivwaffen-Material zuerst in ${c.name} stecken.` : `Splitter für ${c.name} sammeln, bis 5 Sterne erreicht sind.` });
          return;
        }
      }
      if (!c.ew || !inMain) return;
      if (!hasEw(h)) {
        ewCands.push({ cat: 'Exklusivwaffe', score: W.ewUnlock + tierScore(id), go: { hero: id, tab: 'ew' },
          title: `Exklusivwaffe für ${c.name} freischalten`,
          why: `${c.name} steht in Truppe 1, hat aber noch keine Exklusivwaffe.`,
          step: 'Sobald sie im Spiel verfügbar ist: EW-Splitter aus Events sammeln.' });
      } else if (ewKnown && N(h.ew) < maxEw) {
        const target = N(h.ew) < gate ? gate : maxEw;
        ewCands.push({ cat: 'Exklusivwaffe', score: W.ewToGate - 10 + tierScore(id) + s + (N(h.ew) < gate ? 6 : 0), go: { hero: id, tab: 'ew' },
          title: `Exklusivwaffe von ${c.name} ausbauen (Lv. ${N(h.ew)} → ${target})`,
          why: N(h.ew) < gate ? 'Bis Lv. 20 kommen die größten Sprünge – und das ist die Schwelle fürs Erwachen.' : 'Höhere EW-Stufen schalten weitere EW-Fähigkeiten und Buffs frei.',
          step: `Exklusivwaffen-Material${R.ewMaterial ? ` (${fmt(R.ewMaterial)} vorrätig)` : ''} in ${c.name} investieren.` });
      }
    });
    ewCands.sort((a, b) => b.score - a.score).slice(0, 1).forEach(push);

    // ---------- 4. Helden im Hauptsquad ----------
    if (squad1.length) {
      const starCand = squad1.map(id => ({ id, s: effStars(H(id), game) })).filter(x => known(H(x.id).stars) && x.s < 5)
        .sort((a, b) => (a.s - tierScore(a.id) * 0.4) - (b.s - tierScore(b.id) * 0.4));
      if (starCand.length) {
        const x = starCand[0];
        const urHint = N(R.urShards) > 0 && (H(x.id).rarity || cat[x.id].rarity) === 'UR' ? ` Du hast ${fmt(R.urShards)} Universal-UR-Splitter – hier einsetzen.` : '';
        push({ cat: 'Rang', score: W.heroStars + (5 - x.s) * 4 + tierScore(x.id), go: { hero: x.id, tab: 'rank' },
          title: `Sterne von ${cat[x.id].name} erhöhen (${x.s.toFixed(1).replace('.', ',')} ★)`,
          why: 'Sterne skalieren alle Werte prozentual – beim schwächsten Kernhelden bringen sie am meisten.' + urHint,
          step: `Splitter gezielt für ${cat[x.id].name} sammeln.` });
      }

      // Level / HQ-Deckel
      const lv = squad1.map(id => N(H(id).level)).filter(Boolean);
      if (lv.length) {
        const avg = lv.reduce((a, b) => a + b, 0) / lv.length;
        const maxOwned = Math.max(...ownedIds.map(id => N(H(id).level)));
        const lagging = squad1.filter(id => N(H(id).level) && N(H(id).level) < avg - 5).sort((a, b) => N(H(a).level) - N(H(b).level));
        if (lagging.length) {
          push({ cat: 'Attribute', score: W.heroLevel + Math.min(20, Math.round(avg - N(H(lagging[0]).level))), go: { hero: lagging[0], tab: 'attr' },
            title: `${cat[lagging[0]].name} hochleveln (Lv. ${N(H(lagging[0]).level)})`,
            why: `Liegt deutlich unter dem Truppen-Schnitt von Lv. ${Math.round(avg)}.`,
            step: 'Helden-EXP zuerst hier einsetzen.' });
        } else if (lv.length >= 5 && Math.min(...lv) === Math.max(...lv) && lv[0] >= 100 && lv[0] >= maxOwned) {
          push({ cat: 'Basis', score: W.hqCap, go: { view: 'overview', focus: 'profile.hq' },
            title: `Hauptquartier ausbauen – Helden hängen bei Lv. ${lv[0]} fest`,
            why: 'Alle Kernhelden stehen auf demselben Level. Das Spiel deckelt das Heldenlevel über das HQ-Level („Unzureichendes Hauptquartier-Level“).',
            step: 'HQ-Voraussetzungen (Gebäude) priorisieren, dann geht Helden-EXP wieder in Kampfkraft.' });
        }
      }

      // Skills
      let worst = null;
      squad1.forEach(id => {
        (H(id).skills || []).forEach((v, idx) => {
          if (!known(v) || idx >= skillCount(H(id),cat[id])-1) return;
          const min = N(v), cap=skillCap(H(id),cat[id],idx);
          const val = min - tierScore(id) * 2;
          if (min < cap && (!worst || val < worst.val)) worst = { id, min, idx, val, cap };
        });
      });
      if (worst) {
        push({ cat: 'Fähigkeiten', score: W.heroSkills + Math.max(0, 20 - worst.min) / 2, go: { hero: worst.id, tab: 'skills' },
          title: `${skillName(H(worst.id),cat[worst.id],worst.idx,game,season)} von ${cat[worst.id].name} steigern (Lv. ${worst.min}/${worst.cap})`,
          why: 'Niedrigste Fähigkeit eines Kernhelden.' + (N(R.skillMedals) ? ` ${fmt(R.skillMedals)} Fähigkeitsmedaillen liegen bereit.` : ''),
          step: 'Medaillen hier investieren statt auf Bank-Helden.' });
      }

      // Ausrüstung
      const gearCands = [];
      squad1.forEach(id => {
        const role = cat[id].role;
        const prio = game.gear.priorityByRole[role] || game.gear.priorityByRole.attack;
        const gear = H(id).gear || {};
        prio.forEach((slot, pIdx) => {
          const g = gear[slot] || {};
          if (!known(g.r)) return;
          const r = N(g.r), l = N(g.l), s = N(g.s);
          const base = tierScore(id) * 2 - pIdx * 4;
          const label = (game.gear.slots.find(x => x.id === slot) || {}).label || slot;
          const go = { hero: id, tab: 'attr' };
          if (r < 3 || r === 5) {
            gearCands.push({ cat: 'Ausrüstung', score: W.gearRarity + base + (3 - (r === 5 ? 0.5 : r)) * 3, go,
              title: `${cat[id].name}: ${label} auf Gold bringen`,
              why: `Aktuell ${game.gear.rarities[r]}. Für ${game.roles[role]}-Helden ist ${label} Priorität ${pIdx + 1}.`,
              step: 'Legendäre Ausrüstung bauen bzw. zusammensetzen und ausrüsten.' });
          } else if (l < game.gear.maxLevel) {
            gearCands.push({ cat: 'Ausrüstung', score: W.gearLevel + base + (game.gear.maxLevel - l) / 4, go,
              title: `${cat[id].name}: ${label} leveln (Lv. ${l} → ${game.gear.maxLevel})`,
              why: `Priorität ${pIdx + 1} für ${game.roles[role]}-Helden. Erst ab Lv. ${game.gear.maxLevel} geht die Sterne-Beförderung los.`,
              step: `Aufwertungs-Erz${R.ore ? ` (${fmt(R.ore)} vorrätig)` : ''} in dieses Teil stecken.` });
          } else if (r === 3 && s < game.gear.maxStars) {
            const p = game.gear.promotion.find(x => x.to === s + 1) || {};
            const needMyth = p.mythic || 0, need = needMyth || p.legendary || 0;
            const have = needMyth ? N(R.mythBlueprints) : N(R.legBlueprints);
            const enough = have >= need;
            gearCands.push({ cat: 'Ausrüstung', score: W.gearPromote + base + (enough ? 10 : -15), go,
              title: `${cat[id].name}: ${label} befördern (${s} → ${s + 1} ★)`,
              why: `Braucht ${need} ${needMyth ? 'mythische' : 'legendäre'} Blaupausen – du hast ${fmt(have)}.`,
              step: enough ? 'Jetzt befördern.' : 'Blaupausen sammeln, nicht auf Nebenhelden verteilen.' });
          }
        });
      });
      gearCands.sort((a, b) => b.score - a.score).slice(0, 2).forEach(push);
    }

    // ---------- 5. Drohne ----------
    const d = state.drone || {};
    const comps = game.drone.components.map(c => ({ ...c, lv: (d.components || {})[c.id] })).filter(c => known(c.lv) && N(c.lv) > 0);
    if (comps.length >= 2) {
      const min = Math.min(...comps.map(c => N(c.lv))), max = Math.max(...comps.map(c => N(c.lv)));
      if (max - min >= 2) {
        const weak = comps.filter(c => N(c.lv) === min).map(c => c.label);
        push({ cat: 'Drohne', score: W.droneComponents + (max - min) * 2, go: { view: 'drone' },
          title: `Drohnen-Komponente ${weak[0]} nachziehen (Lv. ${min})`,
          why: `Deine Komponenten sind unausgeglichen (${min}–${max}). Schwache Teile bremsen den Gesamtwert.`,
          step: `Komponenten-Kisten öffnen und gezielt ${weak.join(', ')} zusammenführen.` });
      }
    }
    const boost = N(d.boost);
    if (known(d.boost) || known(d.level)) {
      const nextUnlock = game.drone.boostUnlocks.find(u => boost < u.at);
      if (nextUnlock) {
        const gap = nextUnlock.at - boost;
        push({ cat: 'Drohne', score: W.droneBoostUnlock + (gap <= nextUnlock.at * 0.15 ? 15 : -10), go: { view: 'drone' },
          title: `Kampffortschritt bis ${nextUnlock.at} pushen (${nextUnlock.label})`,
          why: `Aktuell ${boost}. Es fehlen ${gap} Stufen bis zum nächsten Chip-Set.`,
          step: 'Chips im Chip-Labor aufwerten – das füllt den Kampffortschritt.' });
      }
    }
    const dl = N(d.level);
    const ms = game.drone.levelMilestones.find(m => dl < m);
    if (dl && ms && ms - dl <= 5) {
      push({ cat: 'Drohne', score: W.droneMilestone + (6 - (ms - dl)) * 2, go: { view: 'drone' },
        title: `Drohne auf Lv. ${ms} bringen (aktuell ${dl})`,
        why: `Lv. ${ms} ist ein Meilenstein mit Skill-Fortschritt – nur noch ${ms - dl} Stufen.`,
        step: 'Kampfdaten und Drohnenteile einsetzen.' });
    }
    if (boost >= 10) {
      const chipsMain = ((d.chips || {})[mainType]) || {};
      const vals = game.drone.chipSlots.map(s => N((chipsMain[s.id] || {}).r));
      const empty = game.drone.chipSlots.filter((s, i) => vals[i] === 0);
      const low = game.drone.chipSlots.filter((s, i) => vals[i] > 0 && vals[i] < 3);
      if (empty.length) {
        push({ cat: 'Drohne', score: W.droneChipsMain + empty.length * 3, go: { view: 'drone' },
          title: `Chip-Set ${TYPE_LABEL[mainType]} bestücken (${empty.length} ${empty.length === 1 ? 'Slot' : 'Slots'} leer)`,
          why: 'Chips für deinen Haupttyp wirken direkt in jedem Kampf von Truppe 1.',
          step: `Slots ${empty.map(s => s.label).join(', ')} mit ${TYPE_LABEL[mainType]}-Chips füllen.` });
      } else if (low.length) {
        push({ cat: 'Drohne', score: W.droneChipsMain - 15, go: { view: 'drone' },
          title: `${TYPE_LABEL[mainType]}-Chips auf Gold heben`,
          why: `Noch nicht golden: ${low.map(s => s.label).join(', ')}.`,
          step: 'Premium-Chipmaterial für legendäre Chips nutzen (Chip-Labor Lv. 20).' });
      }
    }

    // ---------- 6. Overlord-Gorilla ----------
    const g = state.gorilla || {};
    if (!g.unlocked) {
      push({ cat: 'Gorilla', score: 25, go: { view: 'gorilla' },
        title: 'Overlord-Gorilla erfassen bzw. freischalten',
        why: 'Der Gorilla ist eine Zusatzeinheit, die die Werte einer ganzen Truppe anhebt.',
        step: 'Hast du ihn schon? Dann im Reiter „Gorilla“ eintragen.' });
    } else {
      const bond = N(g.bond);
      const tr = game.gorilla.trainingTracks.map(t => ({ ...t, lv: N((g.training || {})[t.id]) }));
      const lowT = tr.slice().sort((a, b) => a.lv - b.lv)[0];
      if (bond < game.gorilla.deployRank) {
        if (lowT.lv < game.gorilla.deployTraining) {
          push({ cat: 'Gorilla', score: W.gorillaDeploy, go: { view: 'gorilla' },
            title: `Gorilla-Training „${lowT.label}“ auf ${game.gorilla.deployTraining} bringen (Lv. ${lowT.lv})`,
            why: `Für den Einsatz braucht der Gorilla den Rang „${game.gorilla.bondRanks[game.gorilla.deployRank]}“.`,
            step: 'Trainingsbücher immer in den niedrigsten Trainingszweig.' });
        } else {
          const pc = game.gorilla.promotionCost;
          const ok = N(R.certificates) >= pc.certificates && N(R.guidebooks) >= pc.guidebooks && N(R.bondBadges) >= pc.bondBadges;
          push({ cat: 'Gorilla', score: W.gorillaDeploy + (ok ? 10 : 0), go: { view: 'gorilla' },
            title: 'Gorilla-Bindung bis zum Einsatz erhöhen',
            why: `Aktueller Rang: ${game.gorilla.bondRanks[bond] || '–'}. Ziel: ${game.gorilla.bondRanks[game.gorilla.deployRank]}.`,
            step: ok ? 'Material reicht – jetzt befördern.' : `Bindungsabzeichen sammeln (${fmt(R.bondBadges)}/${pc.bondBadges}).` });
        }
      } else {
        if (String(g.squad) !== '1') {
          push({ cat: 'Gorilla', score: W.gorillaAssign, go: { view: 'gorilla' },
            title: 'Gorilla in Truppe 1 einsetzen',
            why: 'Er ist einsatzbereit, steht aber nicht in deiner Haupttruppe.',
            step: 'Im Gorilla-Menü den Einsatz auf Truppe 1 legen.' });
        }
        push({ cat: 'Gorilla', score: W.gorillaTraining, go: { view: 'gorilla' },
          title: `Gorilla-Training „${lowT.label}“ weiterziehen (Lv. ${lowT.lv})`,
          why: 'Gleichmäßiges Training hält die Beförderungs-Schwellen offen.',
          step: 'Tägliche Radar-Missionen (Overlord) für Trainingsbücher nutzen.' });
      }
    }

    // ---------- 7. Truppenstufe ----------
    const tt = N(state.profile.troopTier);
    if (tt && tt < 10) {
      push({ cat: 'Basis', score: W.troopTier + (10 - tt) * 2, go: { view: 'overview', focus: 'profile.troopTier' },
        title: `Truppenstufe auf T${tt + 1} heben`,
        why: 'Höhere Truppenstufen erhöhen die Truppen-Kampfkraft sofort.',
        step: 'Kasernen-Upgrade bzw. passende Forschung priorisieren.' });
    }

    // ---------- 8. Eigene Ziele ----------
    (state.custom || []).forEach(c => {
      const v = N(c.value), t = N(c.target);
      if (t > 0 && v < t) {
        push({ cat: 'Eigenes Ziel', score: W.customGoal + (c.priority ? 30 : 0), go: { view: 'more' },
          title: `${c.name}: ${fmt(v)} → ${fmt(t)}`, why: `Noch ${fmt(t - v)} bis zu deinem Ziel.`, step: c.note || 'Weiter ausbauen.' });
      }
    });

    // ---------- 9. Aktualität ----------
    if (state.updatedAt) {
      const days = Math.floor((Date.now() - new Date(state.updatedAt).getTime()) / 864e5);
      if (days >= 14) {
        push({ cat: 'Pflege', score: W.staleData, go: { view: 'heroes' },
          title: 'Daten aktualisieren', why: `Letzte Änderung vor ${days} Tagen.`, step: 'Kurz Level, Sterne und Drohne nachtragen.' });
      }
    }

    out.sort((a, b) => b.score - a.score);
    return { mainType, list: out, formation: form };
  }

  global.LWRecommend = { compute, formationInfo, effStars, mainTypeOf, known, skillCount, skillCap, skillName, skillInfo, awakeningAvailable };
})(window);
