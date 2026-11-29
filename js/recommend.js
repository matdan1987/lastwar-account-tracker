/*
 * Empfehlungs-Engine – rein regelbasiert, läuft komplett im Browser.
 * Jede Regel liefert Kandidaten { cat, title, why, step, score }.
 * Gewichte stehen in data/game.json → weights und können angepasst werden.
 */
(function (global) {
  'use strict';

  const TYPE_LABEL = { tank: 'Panzer', air: 'Flugzeug', missile: 'Rakete' };

  function effStars(h, game) {
    const steps = (game.hero.starSteps || 4) + 1;
    return (Number(h.stars) || 0) + Math.min(Number(h.starStep) || 0, steps - 1) / steps;
  }

  function gearValue(g) {
    if (!g) return 0;
    return (Number(g.r) || 0) * 1000 + (Number(g.s) || 0) * 50 + (Number(g.l) || 0);
  }

  function mainTypeOf(state, cat) {
    if (state.profile.mainType && state.profile.mainType !== 'auto') return state.profile.mainType;
    const sq = (state.squads[0] || { heroes: [] }).heroes.filter(Boolean);
    const count = { tank: 0, air: 0, missile: 0 };
    sq.forEach(id => { if (cat[id]) count[cat[id].type]++; });
    let best = null, n = 0;
    for (const t in count) if (count[t] > n) { best = t; n = count[t]; }
    if (best) return best;
    // Fallback: Typ der stärksten eigenen Helden
    const owned = Object.keys(state.heroes).filter(id => state.heroes[id].owned && cat[id]);
    owned.sort((a, b) => (state.heroes[b].level || 0) - (state.heroes[a].level || 0));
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

  function compute(state, catalogList, game) {
    const W = game.weights;
    const cat = {};
    catalogList.forEach(h => { cat[h.id] = h; });
    const tierScore = id => (game.tierScore[(cat[id] || {}).tier] || 1);
    const H = id => state.heroes[id] || {};
    const R = state.resources || {};
    const out = [];
    const push = (o) => out.push(o);

    const mainType = mainTypeOf(state, cat);
    const squad1 = ((state.squads[0] || {}).heroes || []).filter(id => id && cat[id] && H(id).owned);
    const ownedIds = Object.keys(state.heroes).filter(id => cat[id] && state.heroes[id].owned);

    // ---------- Grundcheck: noch keine Daten ----------
    if (!ownedIds.length) {
      push({ cat: 'Start', title: 'Erfasse zuerst deine Helden', why: 'Ohne Helden kann ich keine sinnvolle Empfehlung berechnen.', step: 'Tab „Helden“ öffnen, deine Helden antippen und „Besitze ich“ setzen.', score: 999 });
      return { mainType, list: out, formation: formationInfo([], cat) };
    }

    // ---------- 1. Hauptsquad vollständig? ----------
    if (squad1.length < 5) {
      const free = ownedIds.filter(id => !squad1.includes(id) && cat[id].type === mainType)
        .sort((a, b) => tierScore(b) - tierScore(a));
      push({
        cat: 'Squad', score: W.squadIncomplete,
        title: `Squad 1 vervollständigen (${squad1.length}/5)`,
        why: 'Ein leerer Platz kostet mehr Kampfkraft als jedes Upgrade.',
        step: free.length ? `Setze ${free.slice(0, 5 - squad1.length).map(id => cat[id].name).join(', ')} in Squad 1.` : 'Im Tab „Squads“ Helden zuweisen.'
      });
    }

    // ---------- 2. Formations-Reinheit ----------
    const form = formationInfo(squad1, cat);
    const sameMain = form.count[mainType] || 0;
    if (squad1.length >= 3 && sameMain < 5) {
      const candidates = ownedIds.filter(id => cat[id].type === mainType && !squad1.includes(id))
        .sort((a, b) => tierScore(b) - tierScore(a));
      if (candidates.length) {
        const off = squad1.filter(id => cat[id].type !== mainType);
        push({
          cat: 'Squad', score: W.formationPurity + (5 - sameMain) * 3,
          title: `Squad 1 auf reine ${TYPE_LABEL[mainType]}-Formation umstellen`,
          why: `Aktuell: ${form.label}. Fünf gleiche Typen geben +20 % auf Angriff, Verteidigung und HP.`,
          step: `Tausche ${off.map(id => cat[id].name).join(', ') || 'die Fremdtypen'} gegen ${candidates.slice(0, Math.max(1, off.length)).map(id => cat[id].name).join(', ')}.`
        });
      } else {
        push({
          cat: 'Helden', score: W.formationPurity - 15,
          title: `Weitere ${TYPE_LABEL[mainType]}-Helden sammeln`,
          why: `Dir fehlen ${5 - sameMain} ${TYPE_LABEL[mainType]}-Helden für den vollen 20-%-Formationsbonus.`,
          step: 'Rekrutierungs-Tickets und Event-Splitter gezielt in diesen Typ stecken.'
        });
      }
    }

    // ---------- 3. Erwachen & Exklusivwaffen ----------
    const gate = game.hero.ewAwakenGate;
    const ewCands = [];
    ownedIds.forEach(id => {
      const c = cat[id], h = H(id);
      const inMain = squad1.includes(id);
      if (c.awaken && (Number(h.awaken) || 0) === 0) {
        const s = effStars(h, game);
        if (s >= 5 && (Number(h.ew) || 0) >= gate) {
          push({ cat: 'Erwachen', score: W.awakenReady + (inMain ? 10 : 0),
            title: `${c.name} erwachen lassen`,
            why: `${c.name} erfüllt alle Bedingungen (5 Sterne + Exklusivwaffe Lv. ${gate}). Erwachen ist dauerhaft und der größte Sprung der Saison.`,
            step: '50 Erwachen-Splitter sammeln (Erwachen-Pass/Events) und freischalten.' });
        } else if (inMain || c.type === mainType) {
          const missing = [];
          if (s < 5) missing.push(`${(5 - s).toFixed(1).replace('.', ',')} Sterne`);
          if ((Number(h.ew) || 0) < gate) missing.push(`Exklusivwaffe +${gate - (Number(h.ew) || 0)} Stufen`);
          const close = s >= 5 && (gate - (Number(h.ew) || 0)) <= 5;
          push({ cat: 'Erwachen', score: W.ewToGate + (inMain ? 12 : 0) + tierScore(id) + (close ? 10 : 0),
            title: `${c.name} fürs Erwachen vorbereiten`,
            why: `Erwachen braucht 5 Sterne und Exklusivwaffe Lv. ${gate}. Es fehlen: ${missing.join(' und ')}.`,
            step: (Number(h.ew) || 0) < gate ? `Exklusivwaffen-Material zuerst in ${c.name} stecken.` : `Splitter für ${c.name} sammeln, bis 5 Sterne erreicht sind.` });
        }
      } else if (c.ew && inMain && (Number(h.ew) || 0) < gate && effStars(h, game) >= 4) {
        ewCands.push({ cat: 'Exklusivwaffe', score: W.ewToGate - 10 + tierScore(id) + effStars(h, game),
          title: `Exklusivwaffe von ${c.name} ausbauen (Lv. ${Number(h.ew) || 0} → ${gate})`,
          why: 'Exklusivwaffen geben große Werte-Sprünge und schalten bei späteren Saisons das Erwachen frei.',
          step: `Exklusivwaffen-Material${R.ewMaterial ? ` (${fmt(R.ewMaterial)} vorrätig)` : ''} in ${c.name} investieren.` });
      }
    });

    ewCands.sort((a, b) => b.score - a.score).slice(0, 1).forEach(push);

    // ---------- 4. Sterne / Level / Skills im Hauptsquad ----------
    if (squad1.length) {
      // Sterne: schwächster Held mit höchster Meta-Gewichtung
      const starCand = squad1.map(id => ({ id, s: effStars(H(id), game) }))
        .filter(x => x.s < 5)
        .sort((a, b) => (a.s - tierScore(a.id) * 0.4) - (b.s - tierScore(b.id) * 0.4));
      if (starCand.length) {
        const x = starCand[0];
        const urHint = (Number(R.urShards) || 0) > 0 && (H(x.id).rarity || cat[x.id].rarity) === 'UR'
          ? ` Du hast ${fmt(R.urShards)} Universal-UR-Splitter – hier einsetzen.` : '';
        push({ cat: 'Helden', score: W.heroStars + (5 - x.s) * 4 + tierScore(x.id),
          title: `Sterne von ${cat[x.id].name} erhöhen (${x.s.toFixed(1).replace('.', ',')} ★)`,
          why: 'Sterne skalieren alle Werte prozentual – beim schwächsten Kernhelden bringen sie am meisten.' + urHint,
          step: `Splitter gezielt für ${cat[x.id].name} sammeln (Events, Shop, Universal-Splitter).` });
      }

      // Level
      const lv = squad1.map(id => Number(H(id).level) || 1);
      const avg = lv.reduce((a, b) => a + b, 0) / lv.length;
      const lagging = squad1.filter(id => (Number(H(id).level) || 1) < avg - 5)
        .sort((a, b) => (Number(H(a).level) || 1) - (Number(H(b).level) || 1));
      if (lagging.length) {
        push({ cat: 'Helden', score: W.heroLevel + Math.min(20, Math.round(avg - (Number(H(lagging[0]).level) || 1))),
          title: `${cat[lagging[0]].name} hochleveln (Lv. ${Number(H(lagging[0]).level) || 1})`,
          why: `Liegt deutlich unter dem Squad-Schnitt von Lv. ${Math.round(avg)}.`,
          step: 'Helden-EXP aus der Idle-Belohnung und Events zuerst hier einsetzen.' });
      }

      // Skills
      let worst = null;
      squad1.forEach(id => {
        const sk = (H(id).skills || []).map(n => Number(n) || 1);
        if (!sk.length) return;
        const min = Math.min(...sk), idx = sk.indexOf(min);
        const val = min - tierScore(id) * 2;
        if (min < game.hero.maxSkill && (!worst || val < worst.val)) worst = { id, min, idx, val };
      });
      if (worst) {
        push({ cat: 'Skills', score: W.heroSkills + Math.max(0, 20 - worst.min) / 2,
          title: `Skill „${game.hero.skillLabels[worst.idx] || 'Skill ' + (worst.idx + 1)}“ von ${cat[worst.id].name} steigern (Lv. ${worst.min})`,
          why: 'Niedrigster Skill eines Kernhelden.' + ((Number(R.skillMedals) || 0) ? ` ${fmt(R.skillMedals)} Skill-Medaillen liegen bereit.` : ''),
          step: 'Skill-Medaillen hier investieren statt auf Bank-Helden.' });
      }

      // ---------- 5. Ausrüstung ----------
      const gearCands = [];
      squad1.forEach(id => {
        const role = cat[id].role;
        const prio = game.gear.priorityByRole[role] || game.gear.priorityByRole.attack;
        const gear = H(id).gear || {};
        prio.forEach((slot, pIdx) => {
          const g = gear[slot] || { r: 0, l: 0, s: 0 };
          const r = Number(g.r) || 0, l = Number(g.l) || 0, s = Number(g.s) || 0;
          const base = tierScore(id) * 2 - pIdx * 4;
          const label = (game.gear.slots.find(x => x.id === slot) || {}).label || slot;
          if (r < 3) {
            gearCands.push({ cat: 'Ausrüstung', score: W.gearRarity + base + (3 - r) * 3,
              title: `${cat[id].name}: ${label} auf Gold bringen`,
              why: `Aktuell ${game.gear.rarities[r]}. Für ${game.roles[role]}-Helden ist ${label} Priorität ${pIdx + 1}.`,
              step: 'Legendäre Ausrüstung in der Fabrik bauen bzw. zusammensetzen und ausrüsten.' });
          } else if (r === 3 && l < game.gear.maxLevel) {
            gearCands.push({ cat: 'Ausrüstung', score: W.gearLevel + base + (game.gear.maxLevel - l) / 4,
              title: `${cat[id].name}: ${label} leveln (Lv. ${l} → ${game.gear.maxLevel})`,
              why: `Priorität ${pIdx + 1} für ${game.roles[role]}-Helden. Erst ab Lv. ${game.gear.maxLevel} geht die Sterne-Beförderung los.`,
              step: `Aufwertungs-Erz${R.ore ? ` (${fmt(R.ore)} vorrätig)` : ''} in dieses Teil stecken.` });
          } else if (l >= game.gear.maxLevel && s < game.gear.maxStars) {
            const p = game.gear.promotion.find(x => x.to === s + 1) || {};
            const needLeg = p.legendary || 0, needMyth = p.mythic || 0;
            const have = needMyth ? (Number(R.mythBlueprints) || 0) : (Number(R.legBlueprints) || 0);
            const need = needMyth || needLeg;
            const enough = have >= need;
            gearCands.push({ cat: 'Ausrüstung', score: W.gearPromote + base + (enough ? 10 : -15),
              title: `${cat[id].name}: ${label} befördern (${s} → ${s + 1} ★)`,
              why: `Braucht ${need} ${needMyth ? 'mythische' : 'legendäre'} Blaupausen – du hast ${fmt(have)}.`,
              step: enough ? 'Jetzt befördern.' : 'Blaupausen in Events/Saison-Shop sammeln, nicht auf Nebenhelden verteilen.' });
          }
        });
      });
      gearCands.sort((a, b) => b.score - a.score).slice(0, 2).forEach(push);
    }

    // ---------- 6. Drohne ----------
    const d = state.drone || {};
    const comps = game.drone.components.map(c => ({ ...c, lv: Number((d.components || {})[c.id]) || 0 }));
    if (comps.some(c => c.lv > 0)) {
      const min = Math.min(...comps.map(c => c.lv)), max = Math.max(...comps.map(c => c.lv));
      if (max - min >= 2) {
        const weak = comps.filter(c => c.lv === min).map(c => c.label);
        push({ cat: 'Drohne', score: W.droneComponents + (max - min) * 2,
          title: `Drohnen-Komponente ${weak[0]} nachziehen (Lv. ${min})`,
          why: `Deine Komponenten sind unausgeglichen (${min}–${max}). Schwache Teile bremsen den Gesamtwert.`,
          step: `Komponenten-Kisten öffnen und gezielt ${weak.join(', ')} zusammenführen.` });
      }
    }
    const boost = Number(d.boost) || 0;
    const nextUnlock = game.drone.boostUnlocks.find(u => boost < u.at);
    if (nextUnlock && (d.level || boost)) {
      const gap = nextUnlock.at - boost;
      push({ cat: 'Drohne', score: W.droneBoostUnlock + (gap <= nextUnlock.at * 0.15 ? 15 : -10),
        title: `Kampffortschritt bis ${nextUnlock.at} pushen (${nextUnlock.label})`,
        why: `Aktuell ${boost}. Es fehlen ${gap} Stufen bis zum nächsten Chip-Set.`,
        step: 'Chips im Chip-Labor aufwerten – das füllt den Kampffortschritt.' });
    }
    const dl = Number(d.level) || 0;
    const ms = game.drone.levelMilestones.find(m => dl < m);
    if (dl && ms && ms - dl <= 5) {
      push({ cat: 'Drohne', score: W.droneMilestone + (6 - (ms - dl)) * 2,
        title: `Drohne auf Lv. ${ms} bringen (aktuell ${dl})`,
        why: `Lv. ${ms} ist ein Meilenstein mit Skill-Fortschritt – nur noch ${ms - dl} Stufen.`,
        step: `Kampfdaten${R.combatData ? ` (${fmt(R.combatData)})` : ''} und Drohnenteile${R.droneParts ? ` (${fmt(R.droneParts)})` : ''} einsetzen.` });
    }
    const chipsMain = ((d.chips || {})[mainType]) || {};
    const chipVals = game.drone.chipSlots.map(s => Number((chipsMain[s.id] || {}).r) || 0);
    if (boost >= 10) {
      const empty = game.drone.chipSlots.filter((s, i) => chipVals[i] === 0);
      const low = game.drone.chipSlots.filter((s, i) => chipVals[i] > 0 && chipVals[i] < 3);
      if (empty.length) {
        push({ cat: 'Drohne', score: W.droneChipsMain + empty.length * 3,
          title: `Chip-Set ${TYPE_LABEL[mainType]} bestücken (${empty.length} ${empty.length === 1 ? 'Slot' : 'Slots'} leer)`,
          why: 'Chips für deinen Haupttyp wirken direkt in jedem Kampf von Squad 1.',
          step: `Slots ${empty.map(s => s.label).join(', ')} mit ${TYPE_LABEL[mainType]}-Chips füllen.` });
      } else if (low.length) {
        push({ cat: 'Drohne', score: W.droneChipsMain - 15,
          title: `${TYPE_LABEL[mainType]}-Chips auf Gold heben`,
          why: `Noch nicht golden: ${low.map(s => s.label).join(', ')}.`,
          step: `Premium-Chipmaterial${R.chipPremium ? ` (${fmt(R.chipPremium)})` : ''} für legendäre Chips nutzen (Chip-Labor Lv. 20).` });
      }
    }

    // ---------- 7. Overlord-Gorilla ----------
    const g = state.gorilla || {};
    if (!g.unlocked) {
      push({ cat: 'Gorilla', score: 25,
        title: 'Overlord-Gorilla freischalten',
        why: 'Der Gorilla ist eine Zusatzeinheit, die die Werte eines ganzen Squads anhebt.',
        step: 'Rettungs-Event abschließen, dann Spezialtraining starten.' });
    } else {
      const bond = Number(g.bond) || 0;
      const tr = game.gorilla.trainingTracks.map(t => ({ ...t, lv: Number((g.training || {})[t.id]) || 0 }));
      const deployable = bond >= game.gorilla.deployRank;
      if (!deployable) {
        const lowT = tr.slice().sort((a, b) => a.lv - b.lv)[0];
        if (lowT.lv < game.gorilla.deployTraining) {
          push({ cat: 'Gorilla', score: W.gorillaDeploy,
            title: `Gorilla-Training „${lowT.label}“ auf ${game.gorilla.deployTraining} bringen (Lv. ${lowT.lv})`,
            why: `Für den Einsatz braucht der Gorilla den Rang „${game.gorilla.bondRanks[game.gorilla.deployRank]}“. Erst dann zählt er im Kampf.`,
            step: `Trainingsbücher${R.guidebooks ? ` (${fmt(R.guidebooks)})` : ''} immer in den niedrigsten Trainingszweig.` });
        } else {
          const pc = game.gorilla.promotionCost;
          const ok = (Number(R.certificates) || 0) >= pc.certificates && (Number(R.guidebooks) || 0) >= pc.guidebooks && (Number(R.bondBadges) || 0) >= pc.bondBadges;
          push({ cat: 'Gorilla', score: W.gorillaDeploy + (ok ? 10 : 0),
            title: 'Gorilla-Bindung erhöhen bis Einsatz',
            why: `Aktueller Rang: ${game.gorilla.bondRanks[bond] || '–'}. Ziel: ${game.gorilla.bondRanks[game.gorilla.deployRank]}.`,
            step: ok ? 'Material reicht – jetzt befördern.' : `Bindungsabzeichen sammeln (${fmt(R.bondBadges || 0)}/${pc.bondBadges}) – VIP-, Allianz- und Kampagnen-Shop.` });
        }
      } else {
        if (String(g.squad) !== '1') {
          push({ cat: 'Gorilla', score: W.gorillaAssign,
            title: 'Gorilla in Squad 1 einsetzen',
            why: 'Er ist einsatzbereit, steht aber nicht in deinem Hauptsquad.',
            step: 'Im Gorilla-Menü den Einsatz auf Squad 1 legen.' });
        }
        const lowT = tr.slice().sort((a, b) => a.lv - b.lv)[0];
        push({ cat: 'Gorilla', score: W.gorillaTraining,
          title: `Gorilla-Training „${lowT.label}“ weiterziehen (Lv. ${lowT.lv})`,
          why: 'Gleichmäßiges Training hält die Beförderungs-Schwellen offen.',
          step: 'Tägliche Radar-Missionen (Overlord) für Trainingsbücher nutzen.' });
      }
    }

    // ---------- 8. Truppenstufe ----------
    const tt = Number(state.profile.troopTier) || 0;
    if (tt && tt < 10) {
      push({ cat: 'Basis', score: W.troopTier + (10 - tt) * 2,
        title: `Truppenstufe auf T${tt + 1} heben`,
        why: 'Höhere Truppenstufen erhöhen Squad-Kampfkraft und Kapazität sofort.',
        step: 'Kasernen-Upgrade bzw. passende Forschung priorisieren.' });
    }

    // ---------- 9. Eigene Ziele ----------
    (state.custom || []).forEach(c => {
      const v = Number(c.value) || 0, t = Number(c.target) || 0;
      if (t > 0 && v < t) {
        push({ cat: 'Eigenes Ziel', score: W.customGoal + (c.priority ? 30 : 0),
          title: `${c.name}: ${fmt(v)} → ${fmt(t)}`,
          why: `Noch ${fmt(t - v)} bis zu deinem Ziel.`, step: c.note || 'Weiter ausbauen.' });
      }
    });

    // ---------- 10. Aktualität ----------
    if (state.updatedAt) {
      const days = Math.floor((Date.now() - new Date(state.updatedAt).getTime()) / 864e5);
      if (days >= 14) {
        push({ cat: 'Pflege', score: W.staleData,
          title: 'Daten aktualisieren',
          why: `Letzte Änderung vor ${days} Tagen – Empfehlungen basieren evtl. auf alten Werten.`,
          step: 'Kurz Helden-Level, Sterne und Drohne nachtragen.' });
      }
    }

    out.sort((a, b) => b.score - a.score);
    return { mainType, list: out, formation: form };
  }

  function fmt(n) {
    n = Number(n) || 0;
    return n.toLocaleString('de-DE');
  }

  global.LWRecommend = { compute, formationInfo, effStars, gearValue, mainTypeOf };
})(window);
