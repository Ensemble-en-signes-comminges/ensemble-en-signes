# Panneau d'administration — Ensemble en Signes Comminges

Panneau en direct hébergé sur **Cloudflare Workers + KV**, sans serveur externe ni Supabase.

- Site public : `/` (fichiers statiques dans `public/`)
- Panneau admin : `/admin`
- API publique (lecture seule) : `/api/content`
- API privée : `/api/admin/*` (session authentifiée)

Ce que le panneau permet de modifier **en direct, sans redéployer** :
- **Agenda** : ajouter / modifier / supprimer des événements sur le calendrier mensuel.
- **Équipe** : ajouter / modifier / supprimer / réordonner les membres et leurs rôles.
- **Annonce en direct** : bandeau personnalisé (étiquette, titre, message, lien), question interactive Oui/Non avec résultats en direct, et rechargement forcé des visiteurs déjà connectés.
- **Paramètres** : localité, accroche, adresse mail, lien Instagram.
- **Documents légaux** : édition des textes affichés dans la modale (ou retour aux fichiers `.md` du dépôt).
- **Sauvegarde** : export / import JSON et réinitialisation complète.

---

## Déploiement (une seule fois)

Prérequis : un compte Cloudflare propriétaire du domaine / du worker `ensemble-en-signes`, et Node.js installé.

1. **Se connecter à Cloudflare :**
   ```bash
   npx wrangler login
   ```

2. **Créer le namespace KV :**
   ```bash
   npx wrangler kv namespace create SITE_KV
   ```
   Wrangler affiche un `id`. Copiez-le dans `wrangler.toml` à la place de `REMPLACER_PAR_L_ID_DE_VOTRE_NAMESPACE_KV` :
   ```toml
   [[kv_namespaces]]
   binding = "SITE_KV"
   id = "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
   ```

3. **Définir le mot de passe administrateur** (stocké comme secret Cloudflare, **jamais dans le dépôt**) :
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   ```
   Choisissez un mot de passe long et unique. Si vous avez réutilisé l'ancien mot de passe de `admin-boardcast-password.txt`, **changez-le** : ce fichier était public dans le dépôt.

4. **Déployer :**
   ```bash
   npx wrangler deploy
   ```
   L'URL du worker (`https://ensemble-en-signes.<votre-sous-domaine>.workers.dev`) sert désormais le site, l'API et `/admin`. Si un domaine personnalisé est branché dessus, `/admin` y est également accessible.

> **Important :** le déploiement doit se faire via `wrangler deploy` (et non via un simple envoi statique de la racine du dépôt), car les fichiers publics sont maintenant dans `public/` et `worker.js` gère `/api/*` et `/admin`. Les URL publiques du site restent identiques (`/`, `/legalmention.md`, `/images/logo.jpg`, etc.).

---

## Utilisation

1. Ouvrez `https://<votre-domaine>/admin` et saisissez le mot de passe.
2. La session reste valable **12 heures** (cookie `HttpOnly`, `Secure`, `SameSite=Lax`).
3. Dans chaque onglet, préparez vos modifications puis cliquez sur **« Enregistrer et publier »** (ou « Publier le bandeau » pour l'annonce).
4. Le site public récupère les nouvelles données automatiquement **toutes les 15 secondes** (et dès que l'onglet redevient actif). Pour une diffusion immédiate, cochez « Forcer le rechargement » dans l'onglet Annonce.

### Agenda
Les événements sont enregistrés au format `{ date: AAAA-MM-JJ, title, time, place, description }`. Le calendrier affiche un pastille « N év. » sur les jours concernés et les détails au clic sur le jour. Aucun événement n'est inventé : la liste démarre vide.

### Annonce & sondage
- **Masquer le bandeau** : bouton dédié (ou décochez « Afficher le bandeau » puis enregistrez).
- **Question Oui / Non** : chaque visiteur peut voter une fois par bandeau (limité par adresse IP pendant 24 h). Les résultats s'affichent en direct dans `/admin` et peuvent être réinitialisés.
- Les visiteurs peuvent fermer le bandeau pour leur session ; il réapparaît si un nouveau bandeau est publié.

### Documents légaux
Par défaut, la modale charge `/legalmention.md`, `/polconf.md` et `/usecondition.md` depuis `public/`. Dès que vous modifiez l'un des trois textes dans le panneau, les trois textes sont enregistrés dans KV et servis en priorité. « Revenir aux fichiers .md du site » restaure le comportement d'origine.

### Sauvegarde
Avant toute manipulation importante, téléchargez une sauvegarde JSON depuis l'onglet **Sauvegarde**. Elle contient tout le contenu géré par le panneau (hors fichiers statiques du dépôt).

---

## Sécurité & maintenance

- Mot de passe : **secret Cloudflare** (`ADMIN_PASSWORD`), comparaison à temps constant, limitation à 10 échecs / 15 minutes par IP.
- Session : cookie signé HMAC-SHA256 (dérivé du secret), durée 12 h, `HttpOnly` + `Secure`.
- Contenu saisi par l'admin : validé et échappé côté serveur et côté site public (pas d'injection HTML).
- `/admin` renvoie `X-Robots-Tag: noindex, nofollow`.
- Coûts : dans les quotas gratuits Cloudflare Workers + KV pour un usage associatif.
- Pour mettre à jour le site (design, sections statiques), modifiez `public/index.html`, `public/admin.html` ou `worker.js`, puis `npx wrangler deploy`. Les données KV ne sont pas affectées par un redéploiement.

### Dépannage
| Symptôme | Cause probable | Solution |
| --- | --- | --- |
| « Secret ADMIN_PASSWORD non configuré » | Secret absent | `npx wrangler secret put ADMIN_PASSWORD` puis redéployer |
| « Authentification requise » après connexion | Cookie expiré (12 h) | Se reconnecter sur `/admin` |
| Modifications pas visibles | Propagation KV (quelques secondes) ou cache navigateur | Attendre ~15 s ou cocher « Forcer le rechargement » |
| 404 sur `/admin` | Déploiement statique au lieu de Wrangler | `npx wrangler deploy` avec `wrangler.toml` |
