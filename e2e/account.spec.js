import { expect, test } from '@playwright/test';

test.describe('comptes joueurs', () => {
  test('l’accueil mène à l’inscription et à la connexion', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Créer mon compte' }).click();
    await expect(page).toHaveURL(/\/sign-up$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Crée ton compte');
    await page.getByRole('link', { name: 'Se connecter' }).last().click();
    await expect(page).toHaveURL(/\/sign-in$/);
  });

  test('l’inscription a ses balises SEO et refuse deux mots de passe différents', async ({ page }) => {
    await page.goto('/sign-up');
    await expect(page).toHaveTitle(/Créer un compte · Îlot/);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /.{50,}/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/sign-up$/);
    await page.getByLabel('E-mail').fill('awa@example.com');
    await page.getByLabel('Mot de passe', { exact: true }).fill('une phrase assez longue');
    await page.getByLabel('Confirme le mot de passe').fill('une autre phrase longue');
    await page.getByRole('button', { name: 'Créer mon compte' }).click();
    await expect(page.locator('form').getByRole('alert')).toHaveText('Les deux mots de passe ne sont pas identiques.');
    // L'adresse saisie reste dans le champ.
    await expect(page.getByLabel('E-mail')).toHaveValue('awa@example.com');
  });

  test('la connexion propose le mot de passe oublié', async ({ page }) => {
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bon retour');
    await page.getByRole('link', { name: 'Mot de passe oublié ?' }).click();
    await expect(page).toHaveURL(/\/forgot-password$/);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  });

  test('un lien de nouveau mot de passe sans jeton est refusé', async ({ page }) => {
    await page.goto('/reset-password?error=INVALID_TOKEN');
    await expect(page.getByText(/Ce lien n.est plus valable/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Recevoir un nouveau lien' })).toBeVisible();
  });

  test('l’espace joueur renvoie vers la connexion sans session', async ({ page }) => {
    for (const path of ['/island', '/onboarding']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/sign-in$/);
    }
  });

  test('les écrans de compte ne débordent pas horizontalement', async ({ page }) => {
    for (const path of ['/sign-up', '/sign-in', '/forgot-password']) {
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, path).toBeLessThanOrEqual(0);
    }
  });
});

test.describe('référencement', () => {
  test('robots.txt exclut l’espace joueur et le sitemap liste les pages publiques', async ({ request }) => {
    const robots = await (await request.get('/robots.txt')).text();
    for (const path of ['/island', '/onboarding', '/reset-password', '/admin']) {
      expect(robots).toContain(`Disallow: ${path}`);
    }
    const sitemap = await (await request.get('/sitemap.xml')).text();
    expect(sitemap).toContain('/sign-up</loc>');
    expect(sitemap).toContain('/sign-in</loc>');
  });
});
