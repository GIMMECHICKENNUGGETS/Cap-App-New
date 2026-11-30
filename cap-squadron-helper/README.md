# CAP Squadron Helper

Cross-platform React Native (Expo Router) application for Civil Air Patrol squadrons targeting **iOS**, **Android**, and **Web**, backed by **Supabase** (PostgreSQL + RLS + Realtime + Google OAuth).

## Features
- **Google OAuth Sign-In** across Web, iOS (`capsquadron://auth/callback`), and Android (`capsquadron://auth/callback`)
- **Unit Management**: Join any squadron with a 6-character code, create a unit via quick modal or full CAP Region & Wing State charter builder (`/create-squadron`)
- **Stream**: Squadron announcements with live Supabase Realtime updates, unread badges, copyable unit join code banner, and author/admin deletion
- **Events**: Private invite-only events, cross-platform date & time pickers (Web HTML5, iOS native, Android native) + quick date/time presets, Event Dashboard, edit/delete, and one-tap **Request Attendance** integration
- **Attendance**: RSVP tracking (`Yes`, `Maybe`, `No`, `N/A`), summary counters, self-RSVP & admin override pills, standalone `+ Request Attendance` modal
- **People / Roster**: CAP rank formatting (`C/2dLt`, `2d Lt`, etc.), admin promotion/demotion, event creation permission delegation (`+ Allow Events`), member removal
- **Chain of Command**: Interactive pan & pinch/wheel-zoom org chart, CAP standard template generator, add/edit/assign/remove leadership positions
- **Settings**: Join code copy/regenerate, squadron profile editor, display name & CAP rank formatter, in-app vs device notification toggle + test alert, leave/delete squadron

## Setup

### 1. Install Dependencies
```bash
npm install
```

### 2. Supabase Database & Google Login
Connected Supabase project: `https://zkciozylllfdeduvjqto.supabase.co`

1. Environment variables are configured in `.env` (see `.env.example`).
2. Database schema, triggers, RLS policies, and Realtime publications are applied (`supabase/migrations/001_init.sql`).
3. To activate **Google Login** on this new Supabase project:
   - Open your Supabase Dashboard (`zkciozylllfdeduvjqto`) → **Authentication → Providers → Google**
   - Toggle **Enable Sign in with Google** ON and enter your Google OAuth **Client ID** and **Client Secret**
   - In Google Cloud Console → **Credentials → OAuth 2.0 Client ID → Authorized redirect URIs**, add:
     `https://zkciozylllfdeduvjqto.supabase.co/auth/v1/callback`

### 3. Run Locally
```bash
npm run web      # Web
npm run ios      # iOS Simulator
npm run android  # Android Emulator
```

### 4. Web Production Export (Vercel)
```bash
npx expo export --platform web
```
