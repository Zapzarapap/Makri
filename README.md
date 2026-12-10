# Makri

Kalorien- und Makro-Tracker als Web-App (PWA), gedacht für den Einsatz am iPhone über GitHub Pages.

## Funktionen

- **Eintragen:** Tageskalender, beliebig viele Einträge pro Tag (freie Liste, nach Uhrzeit sortiert). Lebensmittel oder Gerichte mit einem Klick hinzufügen.
- **Verwalten:** Lebensmittel (Bezugsmenge frei wählbar, z. B. 100 g oder 1 Stück), Gerichte aus Zutaten mit Portionen, Ziele mit Gültigkeitsdatum.
- **Statistik:** Zeitraum wählbar (7 Tage, 30 Tage, 3 Monate, 1 Jahr, eigener Zeitraum). Durchschnitte, Zielerreichung, Kalorien pro Tag und Top 5 Lebensmittel.
- **Daten:** Tracking und Lebensmittel-Datenbank haben jeweils eigenen JSON-Export und -Import.

## Datenlogik

- Kalorien werden manuell eingegeben (wie auf der Packung).
- Bezugsmenge frei wählbar (z. B. 100 g, 1 Stück, 1 EL). Optional kann eine Einheit ein Gewicht haben (1 Stück = 25 g), dann lässt sich auch in g oder ml eintragen.
- Tageseinträge speichern Nährwerte und Zutaten als Snapshot. Änderungen an Lebensmitteln oder Gerichten wirken nicht rückwirkend auf vergangene Tage.
- Ziele sind datiert. Ein Tag nutzt das jüngste Ziel mit gültig-ab-Datum kleiner oder gleich diesem Tag.
- Tage ohne Eintrag gelten als „nicht erfasst“ und fließen nicht in Durchschnitte ein.

## Lokal starten

Einfach `index.html` in einem Browser öffnen, oder einen kleinen Server starten (`python3 -m http.server`).

## Deployment

Repo-Einstellungen → Pages → Branch `main`, Ordner `/ (root)`. Danach ist die App unter `https://zapzarapap.github.io/Makri/` erreichbar. Auf dem iPhone in Safari öffnen → Teilen → „Zum Home-Bildschirm“.

## Standard-Lebensmittel

`data/standard-foods.js` enthält eine Basis-Tabelle mit 67 gängigen Lebensmitteln (Getreide, Fleisch, Milchprodukte, Gemüse, Obst, Öle, Gewürze, Süßes). Die Werte sind gerundete Richtwerte und sollten vor dem Vertrauen gegengeprüft werden. Beim ersten Start werden sie übernommen und als „Standard“ markiert. Gelöschte Standard-Lebensmittel kommen nach einem Neustart nicht zurück. Die Tabelle wird erweitert, indem man Einträge in die Datei einträgt und `seedVersion` erhöht.
