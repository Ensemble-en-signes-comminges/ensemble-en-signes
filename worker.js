/**
 * Ensemble en Signes Comminges — Worker Cloudflare (site statique + API + panneau admin)
 * Dépendances : binding KV SITE_KV, binding ASSETS, secret ADMIN_PASSWORD.
 * Aucun service tiers ni base de données externe.
 */

const CONTENT_KEY = 'site_content';
const COOKIE_NAME = 'esc_admin';
const SESSION_TTL = 12 * 60 * 60; // 12 heures
const MAX_LOGIN_ATTEMPTS = 10;

const DEFAULT_CONTENT = {
  settings: {
    location: 'Saint-Gaudens',
    tagline: 'Cafés signes & rencontres LSF',
    email: 'ensembleensignes.comminges@gmail.com',
    instagram: 'https://www.instagram.com/ensembleensignes'
  },
  events: [],
  team: [
    {
      id: 'team-presidence',
      role: 'Présidence',
      name: '[Prénom Nom]',
      bio: "Coordination générale de l'association, représentation locale et lien avec les partenaires du Comminges."
    },
    {
      id: 'team-animation',
      role: 'Animation & Cafés signes',
      name: '[Prénom Nom]',
      bio: "Accueil des participants, préparation des thèmes d'échange et animation conviviale des Cafés signes."
    },
    {
      id: 'team-sensibilisation',
      role: 'Sensibilisation & LSF',
      name: '[Prénom Nom]',
      bio: "Accompagnement des débutants, partage des repères culturels et mise à jour des ressources pédagogiques."
    },
    {
      id: 'team-communication',
      role: 'Communication & Agenda',
      name: '[Prénom Nom]',
      bio: "Diffusion des dates d'événements, gestion des publications et suivi des messages reçus."
    }
  ],
  announcement: {
    active: false,
    id: '',
    badge: 'Info',
    title: '',
    message: '',
    link: '',
    isQuestion: false,
    reload: false
  },
  docs: null
};

let staticDocsCache = null;

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers
    }
  });
}

function str(value, max = 200) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function bool(value) {
  return value === true;
}

function uid(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeContent(input, version) {
  const src = input && typeof input === 'object' ? input : {};
  const settingsSrc = src.settings && typeof src.settings === 'object' ? src.settings : {};
  const annSrc = src.announcement && typeof src.announcement === 'object' ? src.announcement : {};

  const events = Array.isArray(src.events)
    ? src.events.slice(0, 200).filter((ev) => ev && typeof ev === 'object' && /^\d{4}-\d{2}-\d{2}$/.test(String(ev.date || '')))
      .map((ev) => ({
        id: str(ev.id, 64) || uid('ev'),
        date: str(ev.date, 10),
        title: str(ev.title, 160) || 'Événement',
        time: str(ev.time, 60),
        place: str(ev.place, 160),
        description: str(ev.description, 600)
      }))
    : [];

  const team = Array.isArray(src.team)
    ? src.team.slice(0, 30).filter((m) => m && typeof m === 'object')
      .map((m) => ({
        id: str(m.id, 64) || uid('team'),
        role: str(m.role, 120) || 'Membre',
        name: str(m.name, 120) || '[Prénom Nom]',
        bio: str(m.bio, 600)
      }))
    : [];

  const active = bool(annSrc.active);
  const announcement = {
    active,
    id: str(annSrc.id, 64) || (active ? uid('banner') : ''),
    badge: str(annSrc.badge, 50) || 'Info',
    title: str(annSrc.title, 140),
    message: str(annSrc.message, 600),
    link: /^https?:\/\//i.test(str(annSrc.link, 300)) ? str(annSrc.link, 300) : '',
    isQuestion: bool(annSrc.isQuestion),
    reload: bool(annSrc.reload)
  };

  let docs = null;
  if (src.docs && typeof src.docs === 'object') {
    docs = {
      legalmention: str(src.docs.legalmention, 20000),
      polconf: str(src.docs.polconf, 20000),
      usecondition: str(src.docs.usecondition, 20000)
    };
  }

  return {
    version: Number.isFinite(Number(version)) ? Number(version) : 1,
    updatedAt: new Date().toISOString(),
    settings: {
      location: str(settingsSrc.location, 120) || DEFAULT_CONTENT.settings.location,
      tagline: str(settingsSrc.tagline, 160) || DEFAULT_CONTENT.settings.tagline,
      email: str(settingsSrc.email, 200) || DEFAULT_CONTENT.settings.email,
      instagram: /^https?:\/\//i.test(str(settingsSrc.instagram, 300))
        ? str(settingsSrc.instagram, 300)
        : DEFAULT_CONTENT.settings.instagram
    },
    events,
    team,
    announcement,
    docs
  };
}

async function loadContent(env) {
  const raw = await env.SITE_KV.get(CONTENT_KEY);
  if (!raw) return { ...DEFAULT_CONTENT, version: 1, updatedAt: new Date(0).toISOString() };
  try {
    const parsed = JSON.parse(raw);
    return normalizeContent(parsed, parsed.version || 1);
  } catch {
    return { ...DEFAULT_CONTENT, version: 1, updatedAt: new Date(0).toISOString() };
  }
}

async function saveContent(env, content) {
  await env.SITE_KV.put(CONTENT_KEY, JSON.stringify(content));
}

async function getStaticDocs(env, request) {
  if (staticDocsCache) return staticDocsCache;
  const base = new URL(request.url).origin;
  const keys = ['legalmention', 'polconf', 'usecondition'];
  const values = await Promise.all(keys.map(async (key) => {
    const res = await env.ASSETS.fetch(new Request(`${base}/${key}.md`));
    return res.ok ? await res.text() : '';
  }));
  staticDocsCache = {
    legalmention: values[0],
    polconf: values[1],
    usecondition: values[2]
  };
  return staticDocsCache;
}

function pollKey(bannerId) {
  return `poll:${bannerId}`;
}

async function getPoll(env, bannerId) {
  if (!bannerId) return { oui: 0, non: 0 };
  const raw = await env.SITE_KV.get(pollKey(bannerId));
  try {
    const p = JSON.parse(raw || '{}');
    return { oui: Math.max(0, Number(p.oui) || 0), non: Math.max(0, Number(p.non) || 0) };
  } catch {
    return { oui: 0, non: 0 };
  }
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const len = Math.max(x.length, y.length);
  for (let i = 0; i < len; i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}

async function signPayload(env, payload) {
  const keyMaterial = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`esc-admin-session-v1:${env.ADMIN_PASSWORD}`)
  );
  const key = await crypto.subtle.importKey('raw', keyMaterial, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function createSessionToken(env) {
  const payload = `admin.${Math.floor(Date.now() / 1000) + SESSION_TTL}`;
  return `${payload}.${await signPayload(env, payload)}`;
}

async function isAuthenticated(request, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const cookie = request.headers.get('Cookie') || '';
  const match = cookie.match(/(?:^|;\s*)esc_admin=([^;]+)/);
  if (!match) return false;
  let token;
  try {
    token = decodeURIComponent(match[1]);
  } catch {
    return false;
  }
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'admin') return false;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const expected = await signPayload(env, `${parts[0]}.${parts[1]}`);
  return timingSafeEqual(parts[2], expected);
}

async function ipHash(request, salt) {
  const ip = request.headers.get('CF-Connecting-IP')
    || request.headers.get('X-Forwarded-For')
    || 'unknown';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${ip}`));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function readJson(request) {
  try {
    const body = await request.json();
    return body && typeof body === 'object' ? body : null;
  } catch {
    return null;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    try {
      // --- API publique (affichage en direct) ---
      if (path === '/api/content' && request.method === 'GET') {
        const content = await loadContent(env);
        const docs = content.docs || await getStaticDocs(env, request);
        const poll = content.announcement.active && content.announcement.isQuestion
          ? await getPoll(env, content.announcement.id)
          : null;
        return json({ ...content, docs, poll });
      }

      if (path === '/api/session' && request.method === 'GET') {
        return json({ authenticated: await isAuthenticated(request, env) });
      }

      if (path === '/api/login' && request.method === 'POST') {
        if (!env.ADMIN_PASSWORD) {
          return json({ error: 'Secret ADMIN_PASSWORD non configuré sur Cloudflare.' }, 503);
        }
        const attemptKey = `login_fail:${await ipHash(request, 'login')}`;
        const fails = Number((await env.SITE_KV.get(attemptKey)) || 0);
        if (fails >= MAX_LOGIN_ATTEMPTS) {
          return json({ error: 'Trop de tentatives. Réessayez dans 15 minutes.' }, 429);
        }
        const body = await readJson(request);
        if (!timingSafeEqual(String(body?.password || ''), env.ADMIN_PASSWORD)) {
          await env.SITE_KV.put(attemptKey, String(fails + 1), { expirationTtl: 900 });
          return json({ error: 'Mot de passe incorrect' }, 401);
        }
        await env.SITE_KV.delete(attemptKey);
        const token = await createSessionToken(env);
        return json({ ok: true, authenticated: true }, 200, {
          'Set-Cookie': `${COOKIE_NAME}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL}`
        });
      }

      if (path === '/api/logout' && request.method === 'POST') {
        return json({ ok: true, authenticated: false }, 200, {
          'Set-Cookie': `${COOKIE_NAME}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`
        });
      }

      if (path === '/api/vote' && request.method === 'POST') {
        const body = await readJson(request);
        const content = await loadContent(env);
        const ann = content.announcement;
        if (!body || !ann.active || !ann.isQuestion || !ann.id || body.bannerId !== ann.id) {
          return json({ error: 'Aucun sondage actif' }, 400);
        }
        if (body.vote !== 'oui' && body.vote !== 'non') {
          return json({ error: 'Réponse invalide' }, 400);
        }
        const voteKey = `voted:${await ipHash(request, `vote:${ann.id}`)}`;
        if (await env.SITE_KV.get(voteKey)) {
          return json({ ok: true, already: true, poll: await getPoll(env, ann.id) });
        }
        const poll = await getPoll(env, ann.id);
        poll[body.vote] += 1;
        await env.SITE_KV.put(pollKey(ann.id), JSON.stringify(poll));
        await env.SITE_KV.put(voteKey, '1', { expirationTtl: 86400 });
        return json({ ok: true, poll });
      }

      // --- API privée (panneau admin) ---
      if (path.startsWith('/api/admin/')) {
        if (!(await isAuthenticated(request, env))) {
          return json({ error: 'Authentification requise' }, 401);
        }

        if (path === '/api/admin/content' && request.method === 'GET') {
          const content = await loadContent(env);
          const docs = content.docs || await getStaticDocs(env, request);
          return json({ ...content, docs, docsOverridden: !!content.docs, poll: await getPoll(env, content.announcement.id) });
        }

        if (path === '/api/admin/content' && request.method === 'PUT') {
          const body = await readJson(request);
          if (!body) return json({ error: 'Données invalides' }, 400);
          const previous = await loadContent(env);
          const next = normalizeContent(body, (previous.version || 1) + 1);
          await saveContent(env, next);
          return json({
            ok: true,
            content: next,
            poll: await getPoll(env, next.announcement.id)
          });
        }

        if (path === '/api/admin/reset' && request.method === 'POST') {
          const previous = await loadContent(env);
          const fresh = {
            ...DEFAULT_CONTENT,
            version: (previous.version || 1) + 1,
            updatedAt: new Date().toISOString()
          };
          await saveContent(env, fresh);
          return json({ ok: true, content: fresh });
        }

        if (path === '/api/admin/reset-poll' && request.method === 'POST') {
          const body = await readJson(request);
          const content = await loadContent(env);
          const id = str(body?.bannerId, 64) || content.announcement.id;
          if (id) await env.SITE_KV.delete(pollKey(id));
          return json({ ok: true, poll: { oui: 0, non: 0 } });
        }

        if (path === '/api/admin/export' && request.method === 'GET') {
          const content = await loadContent(env);
          const docs = content.docs || await getStaticDocs(env, request);
          return json({ ...content, docs, poll: await getPoll(env, content.announcement.id) }, 200, {
            'Content-Disposition': 'attachment; filename="ensemble-en-signes-sauvegarde.json"'
          });
        }

        if (path === '/api/admin/import' && request.method === 'POST') {
          const body = await readJson(request);
          if (!body) return json({ error: 'Fichier de sauvegarde invalide' }, 400);
          const previous = await loadContent(env);
          const next = normalizeContent(body, (previous.version || 1) + 1);
          await saveContent(env, next);
          return json({ ok: true, content: next });
        }

        return json({ error: 'Route inconnue' }, 404);
      }

      // --- Panneau d'administration ---
      if (path === '/admin' || path === '/admin/') {
        const res = await env.ASSETS.fetch(new Request(new URL('/admin.html', url.origin)));
        return new Response(await res.text(), {
          status: res.status,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Robots-Tag': 'noindex, nofollow',
            'X-Content-Type-Options': 'nosniff'
          }
        });
      }

      return env.ASSETS.fetch(request);
    } catch (err) {
      return json({ error: 'Erreur serveur', detail: err && err.message ? err.message : String(err) }, 500);
    }
  }
};
