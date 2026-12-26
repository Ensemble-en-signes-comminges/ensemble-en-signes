# ensemble-en-signes

Site officiel de l'association **Ensemble en Signes Comminges** (Saint-Gaudens, Comminges) — LSF, Cafés signes et rencontres locales.

- `public/` : site statique (`index.html`, documents légaux `.md`, images) et interface `/admin` (`admin.html`).
- `worker.js` : Worker Cloudflare (API en direct + authentification du panneau).
- `wrangler.toml` : configuration de déploiement Cloudflare (Workers Static Assets + KV).
- `GUIDE-ADMIN.md` : procédure de déploiement et d'utilisation du panneau d'administration.

Déploiement : suivre `GUIDE-ADMIN.md` (`npx wrangler deploy`). Le panneau est accessible sur `/admin`.
