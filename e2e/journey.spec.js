import { expect as baseExpect, test } from '@playwright/test';

// Parcours complet d'un joueur, sur la base PGlite de scripts/e2e-database.mjs
// (`pnpm test:e2e:journey`) : connexion, premier réglage, île 3D, dépôt, pose d'un élément,
// retrait, coffre-fort ; puis la boutique (déblocage par le record, achat, pose).
// Fournisseur de paiement de test : la réponse de l'opérateur est simulée.

const PASSWORD = 'mot de passe de test e2e';
// Cahier des charges, J6 : moins de 3 Mo à télécharger avant le premier affichage de l'île.
const FIRST_VIEW_BUDGET = 3 * 1024 * 1024;
// La base PGlite des parcours n'a qu'une connexion : les pages préchargées depuis l'île passent
// l'une après l'autre et une navigation peut attendre plus de 10 s derrière elles.
const expect = baseExpect.configure({ timeout: 25_000 });

test.skip(process.env.E2E_JOURNEY !== '1', 'parcours lancé par pnpm test:e2e:journey');

test('un joueur règle son compte, dépose, retire, puis bloque', async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const email = testInfo.project.name === 'mobile' ? 'e2e-mobile@ilot.test' : 'e2e-desktop@ilot.test';
  // Octets reçus depuis l'ouverture (contexte neuf, sans cache), jusqu'au premier affichage de l'île.
  /** @type {Promise<number>[]} */
  const transfers = [];
  /** @param {import('@playwright/test').Response} response */
  const countTransfer = (response) => {
    transfers.push(
      response
        .request()
        .sizes()
        .then((sizes) => sizes.responseBodySize + sizes.responseHeadersSize)
        .catch(() => 0),
    );
  };
  page.on('response', countTransfer);

  await signUpPlayer(page, email);
  await expect(page.getByText('Mode test', { exact: false }).first()).toBeVisible();

  // L'île : la scène 3D, ou son message de repli si le navigateur de test n'a pas WebGL.
  const scene = page.getByTestId('island-scene');
  await expect(scene.locator('canvas').or(scene.getByText('n’affiche pas la 3D'))).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState('networkidle');
  page.off('response', countTransfer);
  const downloaded = (await Promise.all(transfers)).reduce((sum, size) => sum + size, 0);
  expect(downloaded).toBeLessThan(FIRST_VIEW_BUDGET);

  // Dépôt de 10 000 FC, frais ajoutés : 10 200 FC payés.
  await deposit(page, '10000', /10\s200\sFC/);
  await expect(page.getByText(/^10\s000\sFC$/).first()).toBeVisible();
  await expect(page.getByText(/^Encore\s/)).toContainText('pour le prochain palier');

  // Premier petit palier franchi : un élément gagné, posé sur l'île.
  await page.getByRole('button', { name: 'Placer un élément (1)' }).click();
  await page.getByRole('button', { name: 'Palmier' }).click();
  await page.getByRole('button', { name: 'Choisir la case pour moi' }).click();
  await page.getByRole('button', { name: 'Poser ici' }).click();
  await expect(page.getByRole('button', { name: /^Placer un élément/ })).toHaveCount(0);
  await expectNoOverflow(page);

  // Retrait de 5 000 FC confirmé par le code PIN : 5 100 FC débités.
  await page.getByRole('link', { name: 'Retirer', exact: true }).click();
  await expect(page).toHaveURL(/\/withdraw$/);
  await page.getByLabel('Montant à recevoir').fill('5000');
  await expect(page.getByText(/5\s100\sFC/)).toBeVisible();
  await page.getByLabel('Code PIN').fill('1111');
  await page.getByRole('button', { name: 'Retirer', exact: true }).click();
  await expect(page.locator('form').getByRole('alert')).toContainText('Code PIN incorrect');
  await page.getByLabel('Code PIN').fill('2580');
  await page.getByRole('button', { name: 'Retirer', exact: true }).click();
  await expect(page).toHaveURL(/\/payments\/[0-9a-f-]{36}$/);
  await page.getByRole('button', { name: 'Simuler : paiement validé' }).click();
  await expect(page.getByText('Retrait réussi', { exact: false })).toBeVisible();

  await page.getByRole('link', { name: 'Retour à mon île' }).first().click();
  await expect(page.getByText(/^4\s900\sFC$/).first()).toBeVisible();
  await expectNoOverflow(page);
  // Un dépôt commencé puis abandonné : le joueur l'annule, rien n'est crédité.
  await page.getByRole('link', { name: 'Déposer' }).click();
  await expect(page).toHaveURL(/\/deposit$/);
  await visible(page.getByLabel('Montant à épargner')).fill('5000');
  await visible(page.getByRole('button', { name: 'Continuer' })).click();
  await expect(page).toHaveURL(/\/payments\/[0-9a-f-]{36}$/);
  await visible(page.getByRole('button', { name: 'Annuler ce dépôt' })).click();
  await expectNoOverflow(page);
  await visible(page.getByRole('button', { name: 'Oui, annuler' })).click();
  await expect(visible(page.getByText('Tu as annulé ce dépôt', { exact: false }))).toBeVisible();
  await page.getByRole('link', { name: 'Retour à mon île' }).first().click();
  await expect(page.getByText(/^4\s900\sFC$/).first()).toBeVisible();

  // Le record ne baisse pas après un retrait (dans le menu).
  await openMenu(page);
  await expect(visible(page.getByText(/^10\s000\sFC$/))).toBeVisible();
  // Le retrait et le dépôt annulé sont dans la page des mouvements.
  await page.getByRole('link', { name: /^Mes mouvements/ }).click();
  await expect(page).toHaveURL(/\/payments$/);
  // Le montant sorti du solde, frais compris.
  await expect(visible(page.getByRole('link', { name: /^Retrait\s\d/ }))).toContainText(/−5\s100\sFC/);
  await expect(visible(page.getByRole('link', { name: /annulé$/ }))).toContainText(/\+5\s000\sFC/);
  await expectNoOverflow(page);
  await page.getByRole('link', { name: 'Retour à mon île' }).first().click();

  // Coffre-fort : 2 000 FC bloqués pour deux mois, confirmés par le code PIN.
  await openMenu(page);
  await page.getByRole('link', { name: /^Coffre-fort/ }).click();
  await expect(page).toHaveURL(/\/vault$/);
  await page.getByLabel('Montant à bloquer').fill('2000');
  const unlockDate = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel('Jusqu’au').fill(unlockDate);
  await expect(page.getByText(/2\s000\sFC bloqués jusqu’au/)).toBeVisible();
  await visible(page.getByLabel('Code PIN')).fill('2580');
  await page.getByRole('button', { name: 'Bloquer', exact: true }).click();
  await expect(page).toHaveURL(/\/vault\?locked=1$/);
  await expect(page.getByRole('status')).toContainText('ton argent est au coffre-fort');
  await expectNoOverflow(page);

  await page.getByRole('link', { name: 'Retour à mon île' }).first().click();
  // L'épargne totale ne change pas en bloquant ; le menu détaille disponible et bloqué.
  await expect(page.getByText(/^4\s900\sFC$/).first()).toBeVisible();
  await openMenu(page);
  await expect(page.getByRole('link', { name: /^Coffre-fort/ })).toContainText(/2\s000\sFC/);
  await expect(visible(page.getByText(/^2\s900\sFC$/))).toBeVisible();

  // Déblocage d'urgence depuis l'aide : 5 % de frais, puis annulation sans frais.
  await page.getByRole('link', { name: 'Aide', exact: true }).click();
  await expect(page).toHaveURL(/\/help$/);
  await page.getByRole('link', { name: 'Demander un déblocage d’urgence' }).click();
  await expect(page).toHaveURL(/\/help\/emergency-unlock$/);
  await expect(visible(page.getByText(/^100\sFC$/))).toBeVisible();
  await expect(visible(page.getByText(/^1\s900\sFC$/))).toBeVisible();
  await visible(page.getByLabel('Code PIN')).fill('2580');
  await page.getByRole('button', { name: 'Demander le déblocage' }).click();
  await expect(page).toHaveURL(/\/help\/emergency-unlock\?requested=1$/);
  await expect(page.getByText('Déblocage prévu le', { exact: false })).toBeVisible();
  await expectNoOverflow(page);
  await page.getByRole('button', { name: 'Annuler la demande' }).click();
  await expect(page).toHaveURL(/\/help\/emergency-unlock\?cancelled=1$/);
  await expect(page.getByRole('status')).toContainText('Demande annulée');
  await expect(page.getByRole('button', { name: 'Demander le déblocage' })).toBeVisible();
});

test('un joueur débloque un objet de la boutique, l’achète et le pose', async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const email = testInfo.project.name === 'mobile' ? 'e2e-shop-mobile@ilot.test' : 'e2e-shop-desktop@ilot.test';
  await signUpPlayer(page, email);

  // Dépôt de 60 000 FC : le record passe le palier du manguier (dès 50 000 FC).
  await deposit(page, '60000', /61\s200\sFC/);
  await expect(page.getByText(/^60\s000\sFC$/).first()).toBeVisible();

  await openMenu(page);
  await page.getByRole('button', { name: 'Boutique' }).click();
  const shop = page.getByRole('region', { name: 'Boutique' });
  await expect(shop).toContainText(/Disponible : 60\s000\sFC/);
  // Le chien attend un record de 100 000 FC : pas encore à vendre.
  await expect(shop.getByText(/^Dès 100\s000\sFC$/)).toBeVisible();
  await expect(shop.getByRole('button', { name: /Petit chien/ })).toHaveCount(0);
  await expectNoOverflow(page);

  // Achat confirmé par le code PIN : le prix quitte le disponible, le record ne bouge pas.
  await shop.getByRole('button', { name: 'Acheter : Manguier' }).click();
  await expect(shop.getByRole('heading', { name: 'Acheter Manguier ?' })).toBeVisible();
  await expect(shop).toContainText(/Il te restera 59\s500\sFC/);
  await shop.getByLabel('Code PIN').fill('1111');
  await shop.getByRole('button', { name: 'Confirmer l’achat' }).click();
  await expect(shop.getByRole('alert')).toContainText('Code PIN incorrect');
  await shop.getByLabel('Code PIN').fill('2580');
  await shop.getByRole('button', { name: 'Confirmer l’achat' }).click();

  // Le manguier se pose aussitôt, sur une case choisie pour le joueur.
  await expect(page.getByText(/^Manguier ·/)).toBeVisible();
  await page.getByRole('button', { name: 'Choisir la case pour moi' }).click();
  await page.getByRole('button', { name: 'Poser ici' }).click();
  await expect(page.getByText(/^Manguier ·/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Poser mes achats/ })).toHaveCount(0);
  await expect(page.getByText(/^59\s500\sFC$/).first()).toBeVisible();
  // Le record (dans le menu) ne bouge pas.
  await openMenu(page);
  await expect(visible(page.getByText(/^60\s000\sFC$/))).toBeVisible();

  await page.getByRole('button', { name: 'Boutique' }).click();
  await expect(shop).toContainText('Tu en as 1');
  await expect(shop).toContainText(/Disponible : 59\s500\sFC/);
  await expectNoOverflow(page);
});

test('un joueur accepte d’apparaître au classement, invite un ami, puis retire son accord', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  const project = testInfo.project.name;
  await signUpPlayer(page, `e2e-board-${project}@ilot.test`);

  // Un dépôt de 30 000 FC : 3 petits paliers ce mois-ci et une semaine de série.
  await deposit(page, '30000', /30\s600\sFC/);

  // Sans accord, le joueur voit sa place pour lui seul.
  await openMenu(page);
  await page.getByRole('button', { name: 'Classement' }).click();
  const board = page.getByRole('region', { name: 'Classements' });
  await expect(board.getByText(/^Tu serais \d+(er|ᵉ)\./)).toBeVisible();
  await board.getByRole('button', { name: 'Le mois' }).click();
  await expect(board.getByText(/^Tu serais \d+(er|ᵉ)\./)).toBeVisible();
  await expectNoOverflow(page);

  // Réponses de l'API : ni montant, ni nom complet, ni numéro (D14).
  for (const [boardName, scope] of [
    ['streak', 'africa'],
    ['month', 'country'],
    ['island', 'africa'],
    ['month', 'friends'],
  ]) {
    const response = await page.request.get(`/api/leaderboards?board=${boardName}&scope=${scope}`);
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toContain('no-store');
    const text = await response.text();
    expect(text).not.toMatch(/30000|30600|FC|Mbuyi|812345678|legalName|record|amount|balance/i);
    const body = JSON.parse(text);
    for (const row of body.rows) {
      expect(Object.keys(row).sort()).toEqual(['country', 'island', 'me', 'name', 'rank', 'score']);
      expect(Object.keys(row.island).sort()).toEqual(['bigCount', 'extraFloors', 'level', 'seed']);
    }
  }

  // Accord explicite, sur un écran qui dit ce qui sera visible.
  await board.getByRole('link', { name: 'Apparaître dans le classement' }).click();
  await expect(page).toHaveURL(/\/leaderboards\/consent$/);
  await expect(page.getByRole('heading', { name: 'Ce que les autres verront' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Ce qui reste privé' })).toBeVisible();
  await expectNoOverflow(page);
  await page.getByRole('button', { name: 'J’accepte d’apparaître' }).click();
  await expect(page.getByText('Tu apparais dans les classements publics.')).toBeVisible();

  // Le joueur figure maintenant dans le classement, mis en avant.
  await page.goto('/island');
  await openMenu(page);
  await page.getByRole('button', { name: 'Classement' }).click();
  await board.getByRole('button', { name: 'Le mois' }).click();
  await expect(board.getByText(/^Ta place : \d+(er|ᵉ)/)).toBeVisible();
  const mine = board.locator('[aria-current="true"]');
  await expect(mine).toContainText('Toi');
  await expect(mine).toContainText('3 paliers');

  // Numéro mobile money corrigé depuis le compte : un chiffre manquant est refusé tout de suite.
  await page.goto('/account');
  const details = page.locator('#profile');
  await visible(details.getByLabel('Numéro mobile money')).fill('81 234 567');
  await details.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(details.getByText('Ce numéro n’est pas un numéro mobile valable', { exact: false })).toBeVisible();
  await details.getByLabel('Numéro mobile money').fill('81 234 5678');
  await details.getByLabel('Code PIN').fill('2580');
  await details.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(details.getByText('Rien n’a changé.')).toBeVisible();

  // Pseudonyme et lien d'ami, depuis le compte.
  const nickname = page.locator('#pseudonym');
  await visible(nickname.getByLabel('Ton pseudonyme')).fill('12345678');
  await nickname.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Pas plus de 4 chiffres d’affilée', { exact: false })).toBeVisible();
  const pseudonym = `Lagon-${project}`;
  await visible(nickname.getByLabel('Ton pseudonyme')).fill(pseudonym);
  await nickname.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Pseudonyme enregistré.')).toBeVisible();
  await page.getByRole('button', { name: 'Créer un lien d’ami' }).click();
  const link = await page.getByLabel('Lien d’ami').inputValue();
  expect(link).toMatch(/\/friends\/[A-Za-z0-9_-]{43}$/);
  await expectNoOverflow(page);

  // L'ami ouvre le lien sans session, se connecte, fait son premier réglage, puis accepte.
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL } = testInfo.project.use;
  const friendContext = await browser.newContext({
    viewport,
    userAgent,
    deviceScaleFactor,
    isMobile,
    hasTouch,
    baseURL,
  });
  const friend = await friendContext.newPage();
  const invitePath = new URL(link).pathname;
  await friend.goto(invitePath);
  await expect(friend.getByRole('heading', { name: 'Awa t’invite à devenir son ami' })).toBeVisible();
  await friend.getByRole('link', { name: 'Se connecter pour accepter' }).click();
  await expect(friend).toHaveURL(/\/sign-in\?next=/);
  await friend.getByLabel('E-mail').fill(`e2e-friend-${project}@ilot.test`);
  await friend.getByLabel('Mot de passe').fill(PASSWORD);
  await friend.getByRole('button', { name: 'Se connecter' }).click();
  await expect(friend).toHaveURL((url) => url.pathname === invitePath);
  await friend.getByRole('link', { name: 'Faire mon premier réglage' }).click();
  await expect(friend).toHaveURL(/\/onboarding$/);
  await onboard(friend, 'Jean Lukusa');
  await friend.goto(invitePath);
  await friend.getByRole('button', { name: 'Accepter' }).click();
  await expect(friend.getByText('C’est fait : Awa et toi êtes amis.')).toBeVisible();
  await expectNoOverflow(friend);
  await friend.goto(invitePath);
  await expect(friend.getByText('Ce lien a déjà servi', { exact: false })).toBeVisible();
  await friendContext.close();

  // Entre amis : prénoms seulement.
  await page.goto('/island');
  await openMenu(page);
  await page.getByRole('button', { name: 'Classement' }).click();
  await board.getByRole('button', { name: 'Entre amis' }).click();
  const friendsScore = board.getByRole('group', { name: 'Score entre amis' });
  await expect(friendsScore).toBeVisible();
  await expect(board.locator('[aria-current="true"]')).toContainText('Awa');
  await friendsScore.getByRole('button', { name: 'Grands îlots' }).click();
  await expect(board.getByText('Ton premier grand palier', { exact: false })).toBeVisible();

  // Retrait de l'accord en un geste : le joueur disparaît aussitôt des classements publics.
  await page.goto('/leaderboards/consent');
  await page.getByRole('button', { name: 'Ne plus apparaître' }).click();
  await expect(page.getByText('tu n’apparais plus dans les classements publics', { exact: false })).toBeVisible();
  const after = await page.request.get('/api/leaderboards?board=month&scope=africa');
  expect(JSON.stringify((await after.json()).rows)).not.toContain(pseudonym);

  await page.goto('/account');
  await expect(page.getByText('Jean', { exact: true })).toBeVisible();
});

/**
 * Connexion d'un joueur de test, puis premier réglage : il arrive sur son île.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} email
 */
async function signUpPlayer(page, email) {
  // Connexion : sans profil, le joueur arrive sur le premier réglage.
  await page.goto('/sign-in');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Mot de passe').fill(PASSWORD);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await onboard(page, 'Awa Mbuyi');
}

/**
 * Premier réglage en RDC, en francs congolais.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} name
 */
async function onboard(page, name) {
  // Plusieurs pays sont ouverts : le joueur choisit le sien (la RDC).
  await page.getByLabel('Pays').selectOption('CD');
  await expect(page.getByLabel('Pays')).toHaveValue('CD');
  await page.getByLabel('Nom complet').fill(name);
  await page.getByLabel('Numéro mobile money').fill('081 234 5678');
  await page.getByLabel('Code PIN (4 chiffres)').fill('2580');
  await page.getByLabel('Confirme le code PIN').fill('2580');
  await page.getByRole('button', { name: 'Valider' }).click();
  await expect(page).toHaveURL(/\/island$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Bonjour ${name.split(' ')[0]}`);
}

/**
 * Dépôt validé chez le fournisseur de test (frais ajoutés), puis retour sur l'île.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} amount
 * @param {RegExp} paid montant payé, frais compris
 */
async function deposit(page, amount, paid) {
  await page.getByRole('link', { name: 'Déposer' }).click();
  await expect(page).toHaveURL(/\/deposit$/);
  await page.getByLabel('Montant à épargner').fill(amount);
  await expect(page.getByText(paid)).toBeVisible();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page).toHaveURL(/\/payments\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('status').first()).toContainText('En attente de ta validation');
  await page.getByRole('button', { name: 'Simuler : paiement validé' }).click();
  await expect(page.getByText('Dépôt réussi', { exact: false })).toBeVisible();

  await page.getByRole('link', { name: 'Retour à mon île' }).first().click();
  await expect(page).toHaveURL(/\/island$/);
}

/**
 * Ouvre le menu de l'île : coffre-fort, boutique, classement, mouvements, aide, compte.
 *
 * @param {import('@playwright/test').Page} page
 */
async function openMenu(page) {
  await page.locator('summary', { hasText: 'Menu' }).click();
}

// Next.js garde les écrans déjà visités, cachés, dans la page : on vise le champ affiché.
/** @param {import('@playwright/test').Locator} locator */
function visible(locator) {
  return locator.filter({ visible: true });
}

/** @param {import('@playwright/test').Page} page */
async function expectNoOverflow(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}
