import { expect as baseExpect, test } from '@playwright/test';

// Parcours complet d'un joueur, sur la base PGlite de scripts/e2e-database.mjs
// (`pnpm test:e2e:journey`) : connexion, premier réglage, île 3D, dépôt, pose d'un élément,
// retrait, coffre-fort.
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

  // Connexion : sans profil, le joueur arrive sur le premier réglage.
  await page.goto('/sign-in');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Mot de passe').fill(PASSWORD);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/onboarding$/);

  // Premier réglage : la RDC est le seul pays ouvert, elle est déjà choisie.
  await expect(page.getByLabel('Pays')).toHaveValue('CD');
  await page.getByLabel('Nom complet').fill('Awa Mbuyi');
  await page.getByLabel('Numéro mobile money').fill('081 234 5678');
  await page.getByLabel('Code PIN (4 chiffres)').fill('2580');
  await page.getByLabel('Confirme le code PIN').fill('2580');
  await page.getByRole('button', { name: 'Valider' }).click();
  await expect(page).toHaveURL(/\/island$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bonjour Awa');
  await expect(page.getByText('Mode test', { exact: false }).first()).toBeVisible();

  // L'île : la scène 3D, ou son message de repli si le navigateur de test n'a pas WebGL.
  const scene = page.getByTestId('island-scene');
  await expect(scene.locator('canvas').or(scene.getByText('n’affiche pas la 3D'))).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState('networkidle');
  page.off('response', countTransfer);
  const downloaded = (await Promise.all(transfers)).reduce((sum, size) => sum + size, 0);
  expect(downloaded).toBeLessThan(FIRST_VIEW_BUDGET);

  // Dépôt de 10 000 FC, frais ajoutés : 10 200 FC payés.
  await page.getByRole('link', { name: 'Déposer' }).click();
  await expect(page).toHaveURL(/\/deposit$/);
  await page.getByLabel('Montant à épargner').fill('10000');
  await expect(page.getByText(/10\s200\sFC/)).toBeVisible();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page).toHaveURL(/\/payments\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('status').first()).toContainText('En attente de ta validation');
  await page.getByRole('button', { name: 'Simuler : paiement validé' }).click();
  await expect(page.getByText('Dépôt réussi', { exact: false })).toBeVisible();

  await page.getByRole('link', { name: 'Retour à mon île' }).first().click();
  await expect(page).toHaveURL(/\/island$/);
  await expect(page.getByText(/^10\s000\sFC$/).first()).toBeVisible();
  await expect(page.getByText(/Plus que\s/)).toContainText('avant ton prochain palier');

  // Premier petit palier franchi : un élément gagné, posé sur l'île.
  await page.getByRole('button', { name: 'Placer un élément (1)' }).click();
  await page.getByRole('button', { name: 'Palmier' }).click();
  await page.getByRole('button', { name: 'Choisir la case pour moi' }).click();
  await page.getByRole('button', { name: 'Poser ici' }).click();
  await expect(page.getByRole('button', { name: /^Placer un élément/ })).toHaveCount(0);
  await expectNoOverflow(page);

  // Retrait de 5 000 FC confirmé par le code PIN : 5 100 FC débités.
  await page.getByRole('link', { name: 'Retirer de l’argent' }).click();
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
  // Le record ne baisse pas après un retrait.
  await expect(page.getByText(/^10\s000\sFC$/).first()).toBeVisible();
  await expectNoOverflow(page);

  // Coffre-fort : 2 000 FC bloqués pour deux mois, confirmés par le code PIN.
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
  await expect(page.getByRole('link', { name: /^Coffre-fort/ })).toContainText(/2\s000\sFC/);
  await page.locator('summary', { hasText: 'Menu' }).click();
  await expect(visible(page.getByText(/^2\s900\sFC$/))).toBeVisible();
  await page.locator('summary', { hasText: 'Menu' }).click();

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
