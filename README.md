# Îlot

Tirelire en ligne en argent réel qui est aussi un jeu : plus on épargne, plus son île grandit.
Application Next.js (PWA), Prisma + Neon, Better Auth, Upstash Redis.

## Démarrer

Prérequis : Node.js 24, pnpm 11.

```bash
pnpm install              # installe et génère le client Prisma
cp .env.example .env      # puis compléter (voir ci-dessous)
pnpm db:migrate           # applique les migrations (prisma migrate deploy)
pnpm dev                  # http://localhost:3000 (panel : /admin)
```

Créer le premier administrateur (les admins ne s'inscrivent pas, ils sont créés) :

```bash
pnpm auth:create-admin --email prenom@exemple.com --password "un-mot-de-passe-long"
```

## Comptes

Tout le monde se connecte par **e-mail et mot de passe** (une seule instance Better Auth).

- Joueurs : inscription libre, adresse à confirmer par lien avant la première connexion,
  nouveau mot de passe par lien (les sessions ouvertes sont alors fermées).
- Administrateurs : rôle `admin`, posé par un administrateur, jamais par l'inscription.
- Parcours joueur : `/sign-up` → lien reçu par e-mail → `/onboarding` (pays, monnaie, langue,
  nom complet, numéro mobile money, code PIN) → `/island`. Un joueur sans profil est renvoyé vers
  `/onboarding`. Niveau KYC 1 = adresse confirmée + nom + numéro mobile money.
- Numéro mobile money : vérifié avec le plan de numérotation du pays (`libphonenumber-js`,
  `src/lib/phone.js`) : longueur exacte et préfixe d'un réseau mobile. Un numéro auquel il manque
  un chiffre est refusé à la saisie, avant que SasPay ne le refuse au dépôt.
- Administrateurs : le menu de l'île affiche un lien « Administration » vers `/admin`.
- Pays : tous fermés au départ. Un administrateur les ouvre dans `/admin/countries` (journal d'audit).
  Un administrateur peut faire son premier réglage dans un pays encore fermé, pour essayer le jeu
  avant l'ouverture ; les joueurs ne voient que les pays ouverts.
  La monnaie choisie est celle du pays ou le dollar ; la base refuse toute autre combinaison et
  tout numéro qui ne commence pas par l'indicatif du pays.
- Code PIN : 4 chiffres, haché (HMAC avec `PIN_PEPPER`, puis scrypt), bloqué 15 minutes après
  5 mauvais codes. La vérification se fait dans sa propre transaction (`checkUserPin`).
- E-mails : envoyés par **Nodemailer** sur le serveur SMTP de la boîte d'envoi quand `SMTP_HOST` et
  `EMAIL_FROM` sont renseignés (port 465 chiffré dès la connexion, sinon STARTTLS exigé). Sinon, en
  développement, ils s'affichent dans la console de `pnpm dev` ; en production, l'envoi échoue. Ils
  partent dans la langue de l'interface (ou celle du profil pour les notifications).
  - Mise en page commune (`src/lib/email-template.js`) : couleurs du site, carte arrondie, bouton
    corail, montant mis en avant ; HTML en tableaux et styles en ligne, plus une version texte.
  - E-mails envoyés : confirmation de l'adresse, nouveau mot de passe, et chaque notification
    (dépôt reçu, retrait envoyé ou revenu sur le solde, coffre-fort ouvert, déblocage d'urgence).
    Les notifications partent par e-mail (`src/lib/push/email.js`) à côté des appareils, avec leur
    propre état (`emailStatus`) : envoi juste après l'opération, puis nouvel essai par les tâches
    planifiées (5 essais au plus). Jamais vers une adresse non confirmée.
  - Avec **Gmail** : `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER` = l'adresse Gmail
    complète, `SMTP_PASSWORD` = un **mot de passe d'application** (compte Google > Sécurité,
    validation en deux étapes obligatoire ; les espaces affichés par Google sont retirés),
    `EMAIL_FROM` = `Îlot <la même adresse>` (Gmail remplace toute autre adresse d'expéditeur).
    Limite d'environ 500 destinataires par jour pour un compte gratuit.
  - `pnpm email:check` teste la connexion sans rien envoyer ; `pnpm email:check moi@exemple.com`
    envoie en plus un e-mail de test à cette adresse.

## Variables d'environnement

| Variable                                               | Rôle                                                                    |
| ------------------------------------------------------ | ----------------------------------------------------------------------- |
| `DATABASE_URL`                                         | Neon, connexion **poolée** (hôte `-pooler`), utilisée par l'application |
| `DIRECT_URL`                                           | Neon, connexion directe (même URL sans `-pooler`), pour les migrations  |
| `BETTER_AUTH_SECRET`                                   | secret de session (32 caractères minimum)                               |
| `BETTER_AUTH_URL`, `NEXT_PUBLIC_SITE_URL`              | URL publique du site                                                    |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`   | Upstash Redis (onglet REST API de la base)                              |
| `PIN_PEPPER`                                           | secret mêlé aux codes PIN avant hachage (32 caractères minimum)         |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | serveur SMTP des e-mails, par Nodemailer (facultatif en développement)  |
| `EMAIL_FROM`                                           | expéditeur des e-mails, autorisé par ce serveur SMTP                    |
| `PAYMENT_PROVIDER`                                     | `saspay` par défaut dès que `SASPAY_API_KEY` est là                     |
| `PAYMENTS_TEST_SECRET`                                 | signature des événements du prestataire de test (32 caractères minimum) |
| `SASPAY_API_KEY`, `SASPAY_ENV`                         | clé secrète SasPay et API visée (`live` par défaut, ou `sandbox`)       |
| `SASPAY_WEBHOOK_SECRET`                                | secret du webhook SasPay ; sans lui, aucune notification n'est appliquée |
| `SASPAY_PAYOUTS`                                       | retraits ouverts par défaut ; `off` les ferme                           |
| `CRON_SECRET`                                          | jeton des tâches planifiées Vercel Cron (32 caractères minimum)         |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`                | clés Web Push (`npx web-push generate-vapid-keys`)                      |
| `VAPID_SUBJECT`                                        | contact donné aux services push (`mailto:` ou `https://`)               |
| `PWA_GATES`                                            | `off` coupe les portes d'entrée (développement, tests ; jamais en prod) |

Pour l'instant, `.env` pointe sur la branche **production** de Neon (une branche de développement viendra plus tard).

## Offres gratuites

Le projet est pensé pour tenir sur Vercel Hobby, Upstash Free et Neon Free.

| Service       | Usage                             | Limites à surveiller                                                                                                                                      |
| ------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vercel Hobby  | pages, server actions, routes API | 1 M d'appels de fonctions et 4 h de CPU actif par mois ; tâches planifiées une fois par jour au plus. Au-delà, le compte peut être mis en pause 30 jours. |
| Upstash Redis | limitation de débit, cache court  | 500 000 commandes par mois, 250 Mo                                                                                                                        |
| Neon          | toutes les données, dont l'argent | stockage et heures de calcul de l'offre                                                                                                                   |

Règles qui en découlent :

- **Aucun processus permanent** (pas de worker, pas de connexion Redis ouverte) : tout passe par
  des requêtes HTTP courtes. Redis est appelé en REST (`src/lib/redis.js`).
- **Tâches de fond** : une tâche Vercel Cron quotidienne pour le rapprochement et les
  traitements de fin de mois ; Upstash QStash (1 000 messages par jour gratuits) pour ce qui
  doit partir à une date précise (fin d'un blocage, déblocage d'urgence, rappels). QStash
  appelle une route API signée, donc rien ne tourne en continu.
- **Redis ne garde rien d'important** : on peut le vider sans perdre d'argent ni de compte.
- **Limites de débit** : celles de Better Auth (en base) pour `/api/auth/*`, celles d'Upstash
  (`src/lib/rate-limit.js`) pour les server actions sensibles, en fenêtre fixe pour limiter
  le nombre de commandes.

## Argent

- **Montants** : `BigInt` dans la plus petite unité utilisée de la monnaie (le franc pour CDF
  et XOF, le centime pour USD). Jamais de nombre à virgule.
- **Règles** (`src/lib/rules/`, modules purs) : une seule fonction d'arrondi (`mulDivHalfUp`, au
  plus proche, moitié vers le haut), frais en points de base (2 % = 200), paliers, record, niveaux.
- **Frais** : réglages `fees.*` de la table `setting`. Mode de départ « ajoutés » : 100 000 crédités
  coûtent 102 000. Le déblocage d'urgence prend toujours ses 5 % sur la somme débloquée. Chaque
  journal garde le taux et le mode appliqués.
- **Ledger** (`src/lib/ledger/`) : partie double. Le solde d'un compte est la somme de ses lignes,
  chaque journal fait 0 par monnaie. Comptes des joueurs et revenus positifs, contreparties
  (`PARTNER_FLOAT`, `IN_TRANSIT`) négatives : `−partner_float = soldes des joueurs + revenus`.
- **Garde-fous dans la base** (migration `*_ledger`) : lignes, journaux et réglages immuables,
  journaux équilibrés à la validation, soldes tenus par trigger et jamais négatifs pour un joueur
  (même avec deux retraits simultanés). Une erreur se corrige par une écriture inverse
  (`reverseJournal`), une fois par journal.
- **Écrire** : construire le journal (`operations.js`), puis `postJournal(tx, journal)` dans une
  transaction Prisma. Une même clé d'idempotence n'écrit qu'une fois.
- **Contrôler** : `verifyLedger()` compare chaque solde à la somme de ses lignes.
- **Tests** : les tests d'intégration du ledger tournent dans des transactions annulées, en
  monnaie `XTS` (code ISO réservé aux tests) : rien n'est enregistré.

## Paiements

- **États** (`src/lib/payments/service.js`, gardés aussi par trigger dans la base) :
  `CREATED → PENDING | FAILED`, `PENDING → SUCCEEDED | FAILED | EXPIRED`, `EXPIRED → SUCCEEDED`
  (dépôt confirmé en retard), `SUCCEEDED → REVERSED`.
- **Dépôt** : rien n'est crédité avant la confirmation du prestataire. Le journal de dépôt et le
  record de l'île sont écrits dans la même transaction que le changement d'état.
- **Retrait** : la somme est mise de côté (`IN_TRANSIT`) dès la demande, avec le code PIN. En cas
  d'échec, elle revient au joueur ; en cas de succès, elle part chez le prestataire.
- **Annulation** (`cancelDeposit`) : le joueur annule un dépôt pas encore payé, depuis la page du
  paiement ou depuis `/payments`. Le prestataire est d'abord interrogé : un dépôt déjà payé est
  crédité, pas annulé. Le dépôt annulé passe `EXPIRED` (ou `FAILED` s'il était encore
  `CREATED`) avec le motif `cancelled_by_player` et s'affiche « annulé » ; payé quand même plus
  tard, il est crédité comme un dépôt expiré. Un retrait ne s'annule jamais (il est peut-être déjà
  chez l'opérateur).
- **Mouvements** (`/payments`) : demandes en attente en haut (continuer, annuler), puis l'historique
  par mois, filtré (tout, dépôts, retraits), 20 lignes par page. Le menu de l'île y mène.
- **Prudence** : montant ou monnaie qui ne correspond pas, échec annoncé après un succès, retrait
  sans réponse : le paiement passe « à vérifier » (`needsReview`) et rien n'est crédité ni rendu
  automatiquement. La liste est dans `/admin/payments`.
- **Webhooks** : `POST /api/payments/<prestataire>/webhook`. Un même événement n'est appliqué
  qu'une fois (`paymentEvent`, unique par prestataire et identifiant).
- **SasPay** (`src/lib/payments/saspay-provider.js`) : dépôt par `POST /payments/softpay/`, retrait
  par `POST /payouts/initialize/`, statut par `GET /payments|payouts/{id}/verify/`. Le joueur
  choisit son opérateur (mémorisé dans `playerProfile.networkCode`) ; le code à usage unique est
  demandé pour les opérateurs qui l'exigent, et la page de l'opérateur (`checkoutUrl`, Wave…) est
  proposée sur l'écran du paiement. Les frais de SasPay s'ajoutent au montant payé
  (`fee_charge_mode: ADD_ON`), avec une estimation affichée avant l'envoi.
- **Coupures** : l'identifiant du paiement sert de clé d'idempotence chez SasPay. Sans réponse
  claire (réseau, délai, erreur 5xx, 409, 429), le paiement reste « en préparation » et la même
  demande est refaite ; seul un refus clair le fait échouer. Un retrait n'est jamais rendu sans
  échec confirmé.
- **Webhook SasPay** : `https://<domaine>/api/payments/saspay/webhook`, signature
  `X-Webhook-Signature` (HMAC-SHA256 de `horodatage.corps`) vérifiée à temps constant,
  `X-Webhook-Timestamp` à 5 minutes près. GET et HEAD répondent 200 ; tant que le secret n'est pas
  réglé, une notification reçoit 200 sans être appliquée, pour que SasPay accepte l'adresse avant
  de donner son secret. La page du paiement interroge aussi SasPay, au plus 6 fois par minute et
  par paiement.
- **Prestataire de test** (`PAYMENT_PROVIDER=test`) : événements signés en HMAC-SHA256, boutons
  « simuler » sur l'écran du paiement. Réservé aux parcours automatiques (`E2E_JOURNEY=1`, posé par
  `pnpm test:e2e:journey`) : jamais en développement, jamais quand `VERCEL_ENV=production`.
- **Rapprochement** : Vercel Cron appelle chaque jour `/api/cron/reconcile` (jeton `CRON_SECRET`) :
  relance des paiements en attente, `verifyLedger()`, comptage des paiements à vérifier. Le
  résultat va au journal d'audit et sur le tableau de bord du panel.
- **Plafonds** : en dollars dans `amounts.usd` (1 $ à 500 $ par opération, valeurs provisoires
  en attendant les niveaux de vérification d'identité), convertis au taux du jour.
- **Compte en dollars payé en monnaie locale** : avec un opérateur en francs, le montant est
  converti au taux du jour et figé sur le paiement (`payCurrency`, `payAmount`, `accountRate`,
  `payRate`). Le ledger passe par un compte `FX_POSITION` par monnaie, pour que chaque journal
  s'équilibre dans chaque monnaie ; Îlot porte le risque de change.

## Monnaies et taux de change

- **Montants en dollars** : le réglage `amounts.usd` fixe en cents de dollar les paliers de l'île
  (5 $ et 50 $), les plafonds de paiement et le minimum de la série ; `shopItem.unlockAtUsd` et
  `shopItem.priceUsd` font de même pour la boutique. Chaque monnaie en reçoit l'équivalent au taux
  du jour, arrondi à 3 chiffres significatifs (11 300 FC, pas 11 342 FC) : `src/lib/rates/derived.js`.
- **Taux** : table `exchangeRate` (ajout seul), unités de la monnaie pour 1 $ en millionièmes. Vercel
  Cron appelle `/api/cron/rates` chaque nuit à 1 h 40 UTC : lecture de `GET /exchange-rates/` et
  `GET /pricing/my-rates/` chez SasPay, puis, dans une transaction, nouveaux taux, paliers et prix de
  la boutique recalculés, opérateurs et frais mis à jour. Un écart de plus de 15 % en un jour est
  refusé et signalé dans `/admin/rates`, où l'on peut relire tout de suite ou saisir un taux à la main.
- **L'île ne rétrécit jamais** : `island.smallCount` et `island.bigCount` ne font que monter
  (trigger), même quand une monnaie baisse et que ses paliers montent.
- **Opérateurs** : table `paymentNetwork` (réseaux mobile money du compte marchand SasPay). La base
  refuse d'ouvrir un pays sans opérateur de dépôt actif ; le Nigeria n'a pour l'instant que des
  virements bancaires, non proposés.
- **Tests** : les bases de test fixent des taux ronds (2 000 FC et 600 FCFA pour 1 $,
  `src/test/test-rates.js`) pour que les montants des tests ne suivent pas le marché.

## Coffre-fort

- **Bloquer** (`/vault`, code PIN) : la somme passe du disponible au bloqué jusqu'à **minuit,
  heure du pays du joueur**, du jour choisi (`src/lib/vault/dates.js`, fuseau `country.timeZone`).
  Réglage `vault.lockRules` : au moins 1 jour, au plus 5 ans, 10 blocages actifs (provisoire).
- **Fin automatique** : Vercel Cron appelle `/api/cron/vault` chaque nuit à 0 h 05 UTC (minuit est
  passé dans tous les fuseaux d'Afrique de UTC+0 à UTC+3). Les écrans du joueur (île, coffre-fort,
  retrait) libèrent aussi ses blocages arrivés à leur date dès qu'il les ouvre.
- **Déblocage d'urgence** : depuis l'aide (`/help/emergency-unlock`), pas depuis le jeu. Frais
  `fees.emergency.rateBps` (5 %) pris sur la somme débloquée, délai `vault.emergencyDelayHours`
  (48 h) annulable. Taux et délai sont figés à la demande. Le blocage entier est débloqué.
- **La fin normale l'emporte** : si la date prévue arrive avant l'exécution de la demande, le
  blocage se termine sans frais et la demande est classée « remplacée ». Une demande qui finirait
  après la date prévue est refusée.
- **Garde-fous dans la base** (migration `*_vault`) : montant, date et écritures figés ; aucune
  fin avant l'heure (horloge de la base) ; fin d'urgence seulement avec une demande exécutée au
  bout du délai ; une seule demande en attente par blocage ; rien ne s'efface.

## Application et notifications

- **PWA** : manifest (`src/app/manifest.js`, ouverture sur `/island`, nom « Ilot » sans accent sous
  l'icône pour que la recherche du téléphone la trouve, `APP_LABEL`) et service worker Serwist
  (`src/worker/sw.js`, servi à `/serwist/sw.js`, prérendu à la compilation). Scripts, styles,
  polices et images en cache ; pages et données toujours lues sur le réseau (jamais un ancien
  solde) ; sans réseau, la page « Hors ligne ».
- **Portes d'entrée** (`src/components/pwa/`) : sur téléphone et tablette, connexion,
  inscription, premier réglage et écrans du joueur ne s'ouvrent que dans l'application installée
  (choix fait en CSS avec la variante `installed:`, sans attendre JavaScript), puis avec les
  notifications activées sur l'appareil. Sur ordinateur, l'application s'ouvre directement (un
  iPad qui se présente comme un Mac compte comme un ordinateur). Instructions selon le téléphone
  (`src/lib/pwa/platform.js`). Toujours actives sur
  la production Vercel ; `PWA_GATES=off` les coupe ailleurs. Sans `VAPID_PUBLIC_KEY`, la porte
  des notifications est sautée et l'oubli est signalé dans les journaux.
- **Mesure des abandons** : chaque appareil (identifiant anonyme tiré au hasard) est compté une
  fois par étape ; résultat sur 30 jours dans le tableau de bord du panel.
- **Notifications** : écrites dans la table `notification` dans la même transaction que
  l'opération (dépôt reçu, retrait envoyé ou échoué, fin de blocage, déblocage d'urgence),
  envoyées juste après la réponse, puis reprises par les tâches de nuit (5 essais au plus).
  Abonnements disparus supprimés. Sans clés VAPID, rien ne part et la file attend.
- **À tester sur de vrais téléphones** (Android avec Chrome, iPhone avec iOS 16.4 ou plus) : les
  navigateurs de test ne savent ni installer l'application ni recevoir de notifications.

## Île 3D

- **Règles** (`src/lib/island/`, sans dépendance au navigateur, testées) : forme tirée de la
  graine du joueur, surface qui grandit à chaque grand palier sans jamais rétrécir
  (`terrain.js`) ; un élément gratuit par petit palier, posé sur une case libre de l'herbe, hors
  de la maison (3 × 3 au centre) et du coffre-fort (`placement.js`, `service.js`).
- **Garde-fous en base** (migration `island_items`) : le nombre d'éléments gratuits posés ne
  dépasse jamais `record / petit palier`, une case ne porte qu'un élément, un élément déplacé ne
  change ni de sorte ni d'origine. Liste des éléments proposés : réglage `island.freeItems`.
- **Scène** (`src/components/island/`) : three.js et React Three Fiber, chargés après la page.
  Caméra isométrique (glisser, pincer, molette, quarts de tour), terrain et objets dessinés par
  le code (couleurs de sommets, aucune texture ni modèle à télécharger), éléments d'une même
  sorte dessinés en un seul appel, jour et nuit selon l'heure du téléphone (nuit claire : ciel
  bleu soir et lune forte, l'île reste lisible).
- **Deux qualités**, sans bouton : haute (ombres douces, vagues) ou légère, choisie par l'app
  selon l'appareil ; passage automatique en légère sous 24 images/s, gardé sur le téléphone. Sans WebGL ou sans
  carte graphique (rendu logiciel), un message remplace la scène et le reste de l'écran marche.
- **Poids** : le parcours de bout en bout vérifie moins de 3 Mo téléchargés avant le premier
  affichage de l'île (environ 1,3 Mo mesuré).
- **À tester sur un vrai téléphone d'entrée de gamme** : objectif 30 images/s. Les navigateurs
  de test dessinent sans carte graphique.

## Boutique

- **Catalogue** (tables `shop_item` et `shop_item_price`, migration `shop`) : six objets
  vivants (manguier, petit chien, fontaine, oiseaux, voilier, feux d'artifice), avec par monnaie
  un seuil de déblocage (le record) et un prix. Un objet peut être réservé à certains pays,
  limité par joueur, mis en vente ou retiré à une date.
- **Achat** (`src/lib/shop/service.js`, action `buyItemAction`) : confirmé par le code PIN,
  payé avec le disponible uniquement (écriture `user_available → shop_revenue`). Le record ne
  bouge pas. Même clé de formulaire, même achat : un double appui n'achète jamais deux fois.
  Un objet qui se pose sur une case est refusé quand l'île n'a plus de case libre.
- **Garde-fous en base** : à l'insertion d'un achat, la base vérifie à nouveau la sorte, la mise
  en vente, le pays, le prix affiché, le seuil, la limite par joueur et l'écriture comptable
  (exactement le prix, pris au disponible du joueur). Un achat ne se modifie ni ne s'efface.
  Un objet acheté se pose une seule fois ; un élément gratuit n'est jamais relié à un achat.
- **Objets vivants** (`src/components/island/living.jsx`) : le manguier fait pousser puis tomber
  ses mangues, le chien se promène, joue et dort la nuit, l'eau de la fontaine coule, les oiseaux
  se posent sur les arbres et le toit, le voilier fait le tour de l'île, les feux d'artifice
  partent le soir. Oiseaux et voilier n'occupent pas de case (trois au plus par joueur).
- **Après un dépôt** : au retour sur l'île après un dépôt réussi (moins d'un jour, une fois par
  appareil), une courte pluie de pièces d'or tombe sur l'île (environ 3 secondes).

## Classements

- **Trois scores** (`src/lib/leaderboards/service.js`), calculés dans la base à chaque lecture :
  semaines d'affilée avec un dépôt du joueur lui-même (au-dessus d'un minimum par monnaie,
  réglage `leaderboards.streakMinDeposit`), petits paliers franchis depuis le 1er du mois
  (nouveaux records seulement) et grands paliers (niveau de l'île). Semaines et mois suivent
  l'heure du pays de chaque joueur. Égalité : le premier arrivé au score passe devant.
- **Quatre classements**, pour l'Afrique ou le pays, plus « Entre amis » avec les trois scores.
  Panneau « Classement » sur l'île (`src/components/leaderboards/`), données lues sur
  `GET /api/leaderboards` : rang, pseudonyme (prénom entre amis), pays (sauf dans le classement
  d'un pays), score et miniature de l'île. **Jamais de montant, de nom complet ni de numéro** (vérifié par
  les tests en base et par le parcours e2e).
- **Accord** (`/leaderboards/consent`) : désactivé pour tout nouveau compte. L'écran dit ce qui
  sera visible, puis « J'accepte d'apparaître ».
  Le retrait se fait en un geste. Chaque accord et chaque retrait sont gardés dans
  `leaderboard_consent` (table en ajout seul) ; la base refuse toute autre façon de rendre un
  profil public. Sans accord, le joueur voit sa place pour lui seul (« Tu serais 12ᵉ »).
- **Compte** (`/account`) : nom complet et numéro mobile money (code PIN demandé, audit
  `profile.updated` avec numéros masqués ; le nom ne change plus au niveau KYC 2), pseudonyme
  (3 à 24 caractères, jamais 5 chiffres de suite, mots refusés dans `leaderboards.blockedWords`),
  pays, monnaie du compte, accord et amis.
- **Monnaie du compte** : une seule monnaie, celle du pays ou le dollar, que le joueur peut
  changer dans « Mon compte » avec son code PIN (`src/lib/account-currency.js`). Le disponible
  est converti au taux du jour, arrondi vers le bas, par la position de change (journal
  `CONVERSION`) ; le record de l'île passe dans la nouvelle monnaie sans gagner ni perdre de
  palier, et aucun événement de record n'est créé. Refusé pendant un blocage du coffre-fort, un
  paiement en cours ou dans les 7 jours après un dépôt expiré (le fournisseur peut encore le
  confirmer). La base garde le profil et l'île dans la même monnaie.
- **Amis** : lien à usage unique valable 7 jours (`friends.inviteHours`), seule son empreinte
  est gardée. Celui qui l'ouvre sans session se connecte et revient sur le lien
  (`/sign-in?next=`, limité aux liens d'ami). Chacun peut retirer l'amitié ; 200 amis au plus
  (`friends.maxFriends`).
- **Exclusion** : un administrateur peut exclure un compte des classements publics, avec un motif
  (table `leaderboard_exclusion`, écran prévu avec le panel).

## Ajouter une migration

1. Modifier `prisma/schema.prisma`.
2. `pnpm db:diff` affiche le SQL à appliquer ; l'enregistrer dans
   `prisma/migrations/<AAAAMMJJHHMMSS>_<nom>/migration.sql` et le relire. Les contraintes et
   triggers que Prisma ne sait pas décrire s'ajoutent à la main dans le même fichier.
3. Faire valider la migration par le porteur, puis `pnpm db:migrate` l'applique
   (`prisma migrate deploy` : jamais de réinitialisation de la base).

## Scripts

| Script                  | Rôle                                                                           |
| ----------------------- | ------------------------------------------------------------------------------ |
| `pnpm test`             | tests unitaires (sans réseau)                                                  |
| `pnpm test:integration` | tests contre Neon et Upstash (comptes et compteurs de test supprimés à la fin) |
| `pnpm test:db`          | tests de la base sur PGlite (PostgreSQL embarqué, toutes les migrations)       |
| `pnpm test:e2e`         | parcours Playwright, ordinateur et mobile                                      |
| `pnpm test:e2e:journey` | parcours complet (dépôt, retrait, coffre-fort) sur une base PGlite jetable     |
| `pnpm check`            | vérification des types JSDoc (`checkJs`), pages et service worker              |
| `pnpm lint`             | ESLint                                                                         |
| `pnpm auth:generate`    | régénère les tables Better Auth dans `prisma/schema.prisma`                    |
| `pnpm icons:generate`   | régénère favicon et icônes à partir de `src/lib/brand.js`                      |

## Organisation

```
prisma/            schéma et migrations
scripts/           scripts ponctuels (icônes, base et parcours e2e)
e2e/               tests Playwright
src/app/           pages, routes API, metadata (SEO, Open Graph, manifest)
src/app/admin/     panel d'administration (rôle admin vérifié côté serveur)
src/actions/       server actions
src/components/    composants (ui, site, admin, pwa)
src/views/         vues de pages
src/i18n/          langues (fr, en) et fichiers de traduction
src/lib/           Prisma, Better Auth, Redis, accès (dal.js), règles métier
src/worker/        service worker (types des workers : src/worker/jsconfig.json)
src/proxy.js       premier filtre des routes /admin
```

Règles : JavaScript + JSX uniquement (JSDoc + `checkJs`), montants en `BigInt` dans la plus petite
unité de chaque monnaie, toute valeur réglable en base de données, tous les textes visibles dans
`src/i18n/translations`.
