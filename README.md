# Faustball Team

Web-App (PWA, ohne Build) für die Mannschaft: Zu-/Absagen mit Frist, Fahrgemeinschaften
(nur Spiel/Turnier), Aufgaben pro Termin und pro Woche (mit Rotation), Trainings-Statistik.
Hell/Dunkel folgt dem System.

## Einrichten (einmalig)
1. supabase.com: Projekt öffnen (das vom Training geht), **SQL Editor** → Inhalt von `supabase.sql` einfügen → Run.
2. **Project Settings → API**: Project URL und anon/publishable Key in `js/config.js` eintragen.
3. Den Ordner (ohne README) in ein neues GitHub-Repo hochladen, **Settings → Pages** aktivieren.
4. Die Seite öffnen → „Team anlegen“ (Name, Spieler-PIN, Admin-PIN). Danach unter **Team** den Kader eintragen.
5. **Team → Team-Link → Teilen**: Link in die WhatsApp-Gruppe, die Spieler-PIN extra dazuschreiben.

## Dashboard
Glass-Dashboard → Seite **Faustball** → Verbindung: Team-Link + Admin-PIN eintragen.
„In Kalender ‚Faustball‘ übernehmen“ legt kommende Termine im Kalender „Faustball“ an,
zieht Änderungen nach und löscht abgesagte (Zuordnung in `glass-dashboard/data/faustball-sync.json`).

## Testen ohne Supabase
`?demo=1` an die Adresse hängen: Spieler-PIN 1234, Admin-PIN 9999, Daten nur im Browser.

Bei Änderungen an Dateien: `VERSION` in `sw.js` erhöhen.
