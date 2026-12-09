# Terrasse Card

Dashboard-Karte für Home Assistant, gebaut für eine **Reolink TrackMix** (Weitwinkel + Tele), funktioniert aber mit jeder Reolink-Kamera der offiziellen Reolink-Integration.

- **Livebild** mit Umschalter Weitwinkel/Tele, Umschalter **HD/SD** (wird pro Gerät gemerkt), Vollbild (auch auf dem iPhone)
- **Steuerkreuz** (gedrückt halten = schwenken), Positionen, **Zoom-Regler** für das Tele-Objektiv
- **Kamerafahrt** per Skript starten/stoppen
- **24-h-Zeitleiste** der Aufnahmen, farbig nach Art (Tier, Person, Bewegung), Tage bis eine Woche zurück
- **Aufnahmen-Galerie** mit Vorschaubildern und Filter
- Wiedergabe direkt im großen Bild, mit „Zurück zu Live“ und Blättern. Clips starten sofort in „Schnell“ (Unterstream); **„In HD ansehen“** lädt denselben Clip im Hintergrund in HD und wechselt an derselben Stelle
- **Am Stück**: nach dem Ende spielt automatisch die nächstneuere Aufnahme, auch über Mitternacht hinweg, bis zur neuesten (abschaltbar, wird pro Gerät gemerkt)

Die Aufnahmen kommen aus der Reolink-Medienquelle von Home Assistant (SD-Karte der Kamera). Es wird nichts zusätzlich gespeichert.

## Installation

1. Home Assistant → **Einstellungen → Marketplace** → **Aus Link hinzufügen** → `https://github.com/Sandman951/terrasse-card` (Kategorie: Dashboard).
2. **Terrasse Card** installieren. Die Ressource wird automatisch eingetragen.
3. Browser-Cache leeren bzw. in der App den Frontend-Cache zurücksetzen.

## Konfiguration

Am besten in einer **Panel-Ansicht** (eine Karte über die ganze Breite):

```yaml
type: custom:terrasse-card
title: Terrasse
subtitle: Reolink TrackMix
camera_wide: camera.terrasse_standardauflosung_objektiv_0   # Pflicht
camera_tele: camera.terrasse_standardauflosung_objektiv_1   # optional
camera_wide_hd: camera.terrasse_hochauflosung_objektiv_0    # optional, HD-Livebild
camera_tele_hd: camera.terrasse_hochauflosung_objektiv_1    # optional, HD-Livebild; false = kein HD für dieses Objektiv
camera_tele_hd_query: "(pointer: fine)"                     # optional: HD-Knopf nur auf Geräten mit Maus (PC)
preset_select: select.terrasse_ptz_voreinstellung
presets:
  - { label: Grundstellung, option: Grundstellung, lens: 0, zoom: 1000 }
  - { label: Garten, option: Garten, zoom: 1000 }
  - { label: Futterhaus, option: Zoom Futterhaus, lens: 1, zoom: 6000 }
  # lens: schaltet das Livebild mit
  # zoom: setzt nach dem Anfahren den Zoom (zoom_entity) auf diesen Wert –
  #       die Kamera meldet nach einer Position sonst den alten Zoom weiter
home_option: Grundstellung            # Haus-Taste im Steuerkreuz
ptz_prefix: button.terrasse_ptz_      # + links / rechts / aufwarts / abwarts
ptz_stop: button.terrasse_ptz_stopp
ptz_speed: 20
zoom_entity: number.terrasse_zoom
drive_toggle: script.kamerafahrt_umschalten   # Taste „Kamerafahrt starten/stoppen“
drive_script: script.kamerafahrt              # läuft gerade?
record_switch: switch.terrasse_aufzeichnen    # Anzeige „Aufzeichnung an/aus“
back_path: /dashboard-home                    # Zurück-Taste (sonst Browser-Zurück)
night_start: 22                               # dunkel hinterlegtes Nachtfenster
night_end: 5
days: 7
```

Alles außer `camera_wide` ist optional; nicht konfigurierte Teile werden ausgeblendet.
Fehlen `camera_wide_hd`/`camera_tele_hd`, sucht die Karte die passende `…hochauflosung…`-Entität selbst. Der HD/SD-Knopf im Livebild erscheint nur, wenn es für das gewählte Objektiv eine verfügbare HD-Entität gibt (bei Reolink ist die Tele-HD-Entität ab Werk deaktiviert). Standard ist SD, das schont den Upload bei Fernzugriff.
`reolink_entry` (Config-Entry-ID) wird automatisch aus der Medienquelle ermittelt und muss nur in Sonderfällen angegeben werden.

## Hinweise

- Clips werden von Home Assistant als HLS-Stream ausgeliefert. Safari/iOS spielt das direkt ab; in anderen Browsern lädt die Karte bei Bedarf `hls.js` von jsDelivr nach.
- Auf dem iPhone kann nur ein Video ins System-Vollbild. Liefert das Livebild kein Video, füllt die Karte stattdessen den Bildschirm.

## Versionen

- **1.8.0** – `camera_wide_hd_query` / `camera_tele_hd_query`: HD-Livebild nur auf Geräten, auf die eine CSS-Media-Query passt, z. B. `(pointer: fine)` für den PC.
- **1.7.3** – „Zurück zu Schnell“ tauscht die Quelle im selben Player (kein zweiter Hintergrund-Player neben dem HD-Video, das scheiterte auf dem iPhone). Fehler zeigen jetzt den Media-Error-Code.
- **1.7.2** – Fix: Bei jedem Wechsel HD↔Schnell wird die Stream-Adresse frisch angefordert. Die alte HLS-Sitzung von HA ist nach dem Freigeben ihres Players nicht wieder nutzbar (iPhone: „SD“ tat nichts).
- **1.7.1** – „Zurück zu Schnell“ (iPhone: „SD“) im HD-Modus, ebenfalls an derselben Stelle; Startzeit-Unterschied zwischen HD- und Schnell-Datei wird ausgeglichen. iPhone: Info und Blättern oben, Knöpfe darunter.
- **1.7.0** – Clips starten immer in „Schnell“, HD auf Wunsch pro Clip ohne Unterbrechung. HD-Clips brauchen deutlich länger, bis sie spielbar sind; bisher stand das Bild so lange schwarz. Watchdog mit festen Fristen entfernt, stattdessen „Nochmal versuchen“ bei echtem Fehler. Galerie-Umschalter HD/Schnell entfällt.
- **1.6.3** – Fix zu 1.6.2: Der Neustart greift nur noch bei echtem Stillstand (20 s ohne jedes Lade-Ereignis). Die starre 8-s-Frist brach langsam anlaufende HD-Clips auf dem iPhone ab.
- **1.6.2** – Startet ein Clip nach 8 s nicht, wird er einmal frisch neu geladen (Kamera hält die vorige Wiedergabe manchmal noch offen), danach klare Meldung statt Ladekringel. Objektiv und Qualität werden pro Clip angezeigt. iPhone: Knopf heißt nur „Live“.
- **1.6.1** – iPhone: Video bei der Wiedergabe war 0 px hoch (die umgebrochene Leiste füllte das 16:9-Feld). Die Leiste sitzt jetzt unter dem Video.
- **1.6.0** – Aufnahmen „Am Stück“ abspielen (auch über Mitternacht, Ende nach der neuesten). `camera_wide_hd`/`camera_tele_hd: false` schaltet HD für ein Objektiv ab.
- **1.5.0** – Livebild: Umschalter HD/SD (Haupt-/Unterstream), Wahl wird pro Gerät gemerkt, Standard SD.
- **1.4.1** – Fix: Beim Wechsel der Aufnahme wird der alte Player beendet. Vorher blieben auf dem iPad Verbindungen offen, und ab der dritten Aufnahme lief nichts mehr.
- **1.4.0** – Für den Marketplace: alle Entitäten aus der Konfiguration, Reolink-Quelle wird automatisch erkannt, nicht konfigurierte Teile werden ausgeblendet.
- **1.3.2** – iPhone: Livebild läuft nach dem Verlassen des Vollbilds weiter.
- **1.3.1** – Kamerafahrt-Taste springt nach Ende der Fahrt zurück.
- **1.3.0** – Zoom-Regler für das Tele-Objektiv.
- **1.2.0** – Vollbild-Taste.
- **1.1.0** – Positionen können das Objektiv mitschalten.
- **1.0.0** – Erste Version.
