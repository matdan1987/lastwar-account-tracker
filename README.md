# Last War Account-Tracker

Persönlicher Account-Tracker für **Last War: Survival** – als statische Web-App auf GitHub Pages.

Erfasse alles, was dein Account hat, und lass dir sagen, worauf du als Nächstes den **Main-Fokus** legen solltest.

## Was kann die App?

| Bereich | Erfasst |
|---|---|
| **Helden** | Wie im Spiel in vier Reitern: *Attribute* (Level, Kampfkraft, Angriff/HP/Verteidigung/Truppenkapazität, Ausrüstung), *Fähigkeiten* (4 × bis Lv. 40), *Rang* (Sterne + Zwischenstufe), *Exklusive Waffen* (bis Lv. 50, 3 EW-Fähigkeiten, Erwachen) |
| **Ausrüstung** | Pro Held 4 Slots (Kanone, Datenchip, Panzerung, Radar): Blau/Lila/Gold/Mythisch, Level 0–40, 0–5 Sterne |
| **Squads** | 4 Squads à 5 Helden, Kampfkraft, Formationsbonus-Anzeige |
| **Drohne** | Level, Kampffortschritt, 6 Komponenten, Skill-Chip-Sets für Panzer/Flugzeug/Rakete |
| **Overlord-Gorilla** | Bindungsrang, Spezialtraining (3 Zweige), Beförderung, Skills, Einsatz-Squad |
| **Ressourcen** | Splitter, Medaillen, Blaupausen, Drohnenteile, Gorilla-Material … |
| **Eigene Ziele** | Freie Bereiche (Forschung, Dekorationen, Gebäude …) mit Ist/Ziel |
| **Verlauf** | Kampfkraft-Snapshots mit Kurve |

### Fokus-Empfehlungen

Die Startseite berechnet aus deinen Daten eine priorisierte Liste – z. B.:

- Squad 1 auf reine Formation umstellen (+20 % Bonus)
- Held X fürs Erwachen vorbereiten (5 ★ + Exklusivwaffe Lv. 20)
- Ausrüstung nach Rollen-Priorität ausbauen bzw. befördern, wenn die Blaupausen reichen
- Drohnen-Komponenten ausgleichen, nächstes Chip-Set freischalten
- Gorilla-Training bis zur Einsatzbereitschaft

Unbekannte Werte darfst du leer lassen – sie werden übersprungen statt als 0 gewertet. Jede Empfehlung hat einen **Los**-Button, der direkt zur passenden Stelle springt.

Alle Regeln und Gewichte stehen in [`data/game.json`](data/game.json) und lassen sich anpassen.
Der Heldenkatalog liegt in [`data/heroes.json`](data/heroes.json) – neue Helden können auch direkt in der App angelegt werden.

## Eigene Heldenbilder

Unter **Mehr → Heldenbilder**: mehrere Bilder auf einmal hochladen (Dateiname = Heldenname → automatische Zuordnung) oder Karten direkt aus einem Screenshot der Helden-Liste ausschneiden. Einzelne Bilder auch im Helden-Detail per Tipp aufs Porträt. Bilder werden **nur lokal im Browser** gespeichert (und beim Export mitgenommen) – sie landen nie im Repository.

## Daten & Datenschutz

- Keine Datenbank, kein Server: alles wird im **localStorage** deines Browsers gespeichert.
- **Export/Import als JSON** unter „Mehr → Daten“ – so überträgst du deinen Stand zwischen Handy und PC oder sicherst ihn.
- **Demo-Daten** (frei erfunden) zum Ausprobieren.

## Tech

Reines HTML, CSS und Vanilla JavaScript, Daten als JSON. Kein Build-Schritt.

```
index.html
css/style.css
js/app.js          # UI, Speicherung, Export/Import
js/recommend.js    # Empfehlungs-Engine
data/heroes.json   # Heldenkatalog
data/game.json     # Spielregeln, Gewichte, Material
```

Lokal testen: `python3 -m http.server` im Projektordner, dann http://localhost:8000 öffnen.

---

Inoffizielles Fan-Projekt, nicht mit dem Entwickler von Last War: Survival verbunden.
