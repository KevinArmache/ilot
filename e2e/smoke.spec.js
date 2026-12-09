import { expect, test } from '@playwright/test';

test.describe('accueil', () => {
  test('affiche la page en français avec ses balises SEO', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(page).toHaveTitle(/Îlot/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /.{50,}/);
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(1);
    await expect(page.locator('meta[property="og:image"]')).toHaveCount(1);
    await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(1);
  });

  test('passe en anglais avec le sélecteur de langue', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'en', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your savings grow your island');
  });

  test('ne déborde pas horizontalement', async ({ page }) => {
    await page.goto('/');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe('panel d’administration', () => {
  test('renvoie vers la connexion sans session', async ({ page }) => {
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/admin\/sign-in$/);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.getByLabel('E-mail')).toBeVisible();
  });

  test('refuse un mauvais mot de passe sans en dire plus', async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, 'nécessite la base Neon development');
    await page.goto('/admin/sign-in');
    await page.getByLabel('E-mail').fill('nobody@example.com');
    await page.getByLabel('Mot de passe').fill('wrong-password-123');
    await page.getByRole('button', { name: 'Se connecter' }).click();
    // Limité au formulaire : Next.js ajoute aussi son propre élément role="alert" (annonce des navigations).
    await expect(page.locator('form').getByRole('alert')).toHaveText('E-mail ou mot de passe incorrect.');
  });
});
