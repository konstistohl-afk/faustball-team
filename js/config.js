// Supabase-Zugang. Der anon-Key ist öffentlich: Die Datenbank lässt nur die
// fb_*-Funktionen zu, und die prüfen Team-Code + PIN.
// Supabase → Project Settings → API: „Project URL“ und „anon public“ (bzw. „Publishable key“).
export const SUPABASE_URL = 'https://dlgkdhvikjqlntsrqpvy.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_sJYnIlpa9iblnXooY7c5RA_7OwO0424';

// Öffentliche Adresse der App (für den Team-Link, auch wenn sie im Dashboard läuft)
export const SITE_URL = 'https://konstistohl-afk.github.io/faustball-team/';

// Öffentlicher Schlüssel für Push-Benachrichtigungen (der private liegt nur in Supabase).
export const VAPID_PUBLIC = 'BKvZV2EllgYeGx5E8WaULHqM49oDK7aOzM6Pj01so1b9OQ2KvyC72iCyZTSI9dpJ3iv0PP6Sj1wdJCVnBy3PokU';
