![Ein Koordinator verteilt rollenspezifische Aufgaben an parallele Bearbeiter auf einem gemeinsamen Board, mit unabhängiger Abnahme vor der Zusammenfassung.](preview.svg)

### 1. Zwei Startmöglichkeiten

- **Direkt per `/swarm`-Befehl**: Senden Sie `/swarm <Aufgabe>` im Chat (nutzen Sie `/swarm start <Aufgabe>`, falls der Text mit einem Unterbefehl wie `board`, `status` oder `stop` beginnt; Dateien oder Bilder können direkt mitgesendet werden) oder starten Sie über den leeren Sitzungs-Tab **Whale Pod**. Trifft die Aufgabe auf ein aktives Team-Preset mit automatischer Besetzung, wird das Team sofort eingesetzt; andernfalls zerlegt der Koordinator das Ziel und stellt das Team zusammen.
- **Dauerhafter Schalter in der Modellauswahl**: Öffnen Sie die **Modellauswahl** unter dem Eingabefeld und aktivieren Sie **Enable Whale Pod cooperation**. Neue Aufgaben öffnen automatisch ein Board – passende Presets schlagen dem Koordinator eine Kandidatenliste vor, während normale Fragen oder kurze Antworten wie „weiter“ keine unnötigen Runden auslösen. Das Ausschalten unterbricht keine laufende Runde.

### 2. Klare Rollenverteilung und Abnahmeschleife

1. **Koordinator** (`@coordinator`): Verantwortet die Gesamtaufteilung und den Abschluss. Er weist jedem Bearbeiter klare Zuständigkeiten und überschneidungsfreie Dateipfade zu und führt nach bestandener Abnahme aller Teilaufgaben die modulübergreifende Prüfung und Zusammenfassung durch.
2. **Bearbeiter** (`@frontend`, `@backend`, `@debugger`, `@tester`, `@docs` usw.): Arbeiten parallel in isolierten Kontexten und veröffentlichen nummerierte **Berichte** auf dem gemeinsamen Board (kurz nacheinander eingehende Berichte werden gebündelt, bevor der Koordinator geweckt wird).
3. **Unabhängige Prüfer** (`@verifier-*`): Prüfen die Berichte anhand der Abnahmekriterien und vergeben **bestanden** (`pass`) oder **Änderungen erforderlich** (`changes`); die Runde endet erst, wenn alle aktiven Aufgaben bestanden haben.

### 3. Aufgaben-Presets, Modelle und Denkaufwand konfigurieren

Unter **Einstellungen → Whale Pod** lässt sich der Multi-Agenten-Workflow gezielt anpassen:

- **Integrierte und eigene Aufgaben-Presets**: Nutzen Sie sechs fertige Teamvorlagen – **Lean delivery** (Entwicklung + Test), **Full-stack team** (Frontend + Backend + Test + Review), **Frontend experience**, **Quality delivery** (inkl. Sicherheitsprüfung), **Docs and research** sowie **Maintenance** (Debugging + Refactoring + Regression) – oder erstellen Sie eigene Regeln aus 10 Spezialrollen nach Aufgabentyp und Schlüsselwörtern.
- **Modell und Denkaufwand pro Rolle**: Legen Sie ein gemeinsames Teammodell fest oder **weisen Sie einzelnen Rollen gezielt Anbieter, Modell und Denkaufwand zu** – etwa ein tief nachdenkendes Modell mit hohem Denkaufwand für Ursachenanalyse und Code-Reviews sowie ein schnelles, leichtgewichtiges Modell für Routineänderungen oder Dokumentation. Leere Felder übernehmen automatisch das Sitzungs- oder Standard-Subagentenmodell.
- **Umfang und Sicherheitsgrenzen**: Steuern Sie die **maximale Bearbeiterzahl pro Runde**, das Prüfintervall bei Inaktivität und die **Modell-Sperrliste**.

### 4. Visuelle Aufgabenverwaltung und Diskussionsboard

Über den Tab **Whale Pod** in der Kopfzeile oder rechten Seitenleiste der Sitzung behalten Sie den Ablauf in vier Ansichten im Griff:

- **Overview**: Zeigt Rundenziel, Gesamtfortschritt, den nächsten anstehenden Schritt und die Kette **Aufgabe · Bericht · Abnahme** jedes Mitglieds – inklusive Kopieren der Zusammenfassung und Export des Abnahmeprotokolls (sowie Aufgabenbaum bei aktiviertem **Zeitverlauf**-Plugin).
- **Board**: Alle Zuweisungen, Berichte und Prüfungen werden öffentlich unter `#Nummer` protokolliert und sind nach Mitglied oder Stichwort filterbar. Das Eingabefeld unterstützt zwei Modi:
  - **Public post**: Schreibt auf das Board und weckt Adressaten per `@Mitglied` (oder `@Gruppe`, `@workers`, `@verifiers`, `@all`);
  - **Direct message**: Sendet einem bereits gestarteten Mitglied private Hinweise außerhalb des öffentlichen Boards.
- **Members**: Zeigt Charakter-Avatar, Live-Status, Modell und Denkaufwand jeder Rolle; pausierte Mitglieder lassen sich mit einem Klick fortsetzen, Aufgaben anpassen oder Mitglieder entfernen.
- **Graph**: Stellt Aufgabenverteilung, Erwähnungen und Prüfbeziehungen als Knoten- und Liniengraph mit Schritt-für-Schritt-Wiedergabe und Vollbildmodus dar.

### 5. Befehlsübersicht und Voraussetzungen

| Befehl | Beschreibung |
| --- | --- |
| `/swarm <Aufgabe>` / `/swarm start <Aufgabe>` | Neue Whale-Pod-Runde starten |
| `/swarm board [abNr] [@Mitglied]` | Board-Nachrichten im Chat anzeigen (ab `#Nr` oder nach `@Mitglied` gefiltert) |
| `/swarm status` | Mitgliedsstatus und Abnahmefortschritt prüfen |
| `/swarm post @Mitglied <Nachricht>` | Öffentlich auf dem Board posten und Mitglied oder Gruppe wecken |
| `/swarm tell @Mitglied <Nachricht>` | Private Nachricht an ein gestartetes Mitglied senden |
| `/swarm revise @Mitglied <neueAufgabe>` | Aufgabe eines Mitglieds aktualisieren und neue Abnahme anfordern |
| `/swarm model @Mitglied <Anbieter> <Modell>` | Modell eines wartenden oder pausierten Mitglieds wechseln |
| `/swarm remove @Mitglied` / `/swarm stop` | Mitglied entfernen oder aktuelle Runde beenden (Board bleibt schreibgeschützt erhalten) |
| `/swarm help` | Vollständige Befehlshilfe anzeigen |

**Voraussetzungen:**
- **Git-Repository für Dateiänderungen**: Parallele Dateiänderungen nutzen Git-Arbeitsbäume zur sauberen Dateitrennung zwischen Rollen; reine Fragen, Recherchen oder schreibgeschützte Analysen benötigen kein Git.
- **Freigabe expliziter Modelle**: Vererbte Standardmodelle funktionieren sofort. Wenn Sie bestimmten Rollen eigene Modelle zuweisen, geben Sie diese zuvor unter **Plugins → Subagenten** frei.
