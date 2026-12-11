import { describe, expect, it } from 'vitest';
import fr from '../i18n/translations/fr.json';
import en from '../i18n/translations/en.json';
import { escapeHtml, renderEmail } from './email-template.js';
import { notificationEmail } from './push/messages.js';

const layout = {
  linkHelp: 'Si le bouton ne s’ouvre pas :',
  spamHint: 'Il était dans tes spams ?',
  footer: 'Tu as un compte Îlot.',
};

/** @param {Partial<import('./email-template.js').EmailContent>} [content] */
function render(content = {}) {
  return renderEmail({
    lang: 'fr',
    siteUrl: 'https://ilot.example',
    preheader: 'Aperçu',
    title: 'Bienvenue',
    paragraphs: ['Premier paragraphe.'],
    layout,
    ...content,
  });
}

describe('renderEmail', () => {
  it('reprend le design system : bouton corail en pilule, carte arrondie, île du site en logo', () => {
    const { html } = render({ action: { label: 'Confirmer', url: 'https://ilot.example/verify?token=a&b=1' } });
    expect(html).toContain('background:#ff7a59');
    expect(html).toContain('border-radius:999px');
    expect(html).toContain('border-radius:20px');
    // L'île seule, comme dans l'en-tête du site, et non l'icône d'application où elle est petite.
    expect(html).toContain('src="https://ilot.example/email-logo.png" width="48" height="48"');
    expect(html).toContain('href="https://ilot.example/verify?token=a&amp;b=1"');
    expect(html).toContain('<html lang="fr">');
  });

  it('échappe le texte et refuse les liens qui ne sont pas http(s)', () => {
    const { html } = render({ title: '<script>alert(1)</script>' });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(() => render({ action: { label: 'x', url: 'javascript:alert(1)' } })).toThrow(RangeError);
    expect(escapeHtml(`"'&`)).toBe('&quot;&#39;&amp;');
  });

  it('joint une version texte avec le lien, le montant et le site', () => {
    const { text } = render({
      highlight: { label: 'Montant', value: '10 000 FC' },
      action: { label: 'Voir', url: 'https://ilot.example/payments/1' },
      note: 'Petite note.',
    });
    expect(text).toBe(
      [
        'Bienvenue',
        'Premier paragraphe.',
        'Montant : 10 000 FC',
        'Voir : \nhttps://ilot.example/payments/1',
        'Petite note.',
        'Il était dans tes spams ?',
        'Tu as un compte Îlot.\nhttps://ilot.example/',
      ].join('\n\n'),
    );
    expect(render({ lang: 'en', highlight: { label: 'Amount', value: '$5' } }).text).toContain('Amount: $5');
  });

  it('sans montant ni bouton, n’affiche ni l’encadré ni le lien de secours', () => {
    const { html } = render();
    expect(html).not.toContain('#f6e7c8');
    expect(html).not.toContain(layout.linkHelp);
  });

  it('rappelle dans chaque e-mail de le marquer « Non spam » s’il était dans les spams', () => {
    const { html, text } = render();
    expect(html).toContain(layout.spamHint);
    expect(text).toContain(layout.spamHint);
    for (const copy of [fr.email.layout, en.email.layout]) expect(copy.spamHint).toMatch(/spam/i);
  });
});

describe('notificationEmail', () => {
  const money = (/** @type {bigint} */ amount) => `${amount} FC`;

  it.each(Object.keys(fr.push.messages))('a un e-mail en français et en anglais (%s)', (kind) => {
    for (const copy of [fr.email.notifications, en.email.notifications]) {
      const content = notificationEmail(
        { kind, data: { amount: '9000', fee: '1000', currency: 'CDF', paymentId: 'p-1' } },
        copy,
        money,
      );
      expect(content?.subject).toBeTruthy();
      expect(content?.paragraphs.join(' ')).not.toMatch(/\{\w+\}/);
      expect(content?.highlight?.value).toBe('9000 FC');
    }
  });

  it('mène au paiement, au coffre-fort ou à l’île', () => {
    const copy = fr.email.notifications;
    const path = (/** @type {string} */ kind, /** @type {object} */ data) =>
      notificationEmail({ kind, data }, copy, money)?.path;
    expect(path('deposit.succeeded', { amount: '1', paymentId: 'abc' })).toBe('/payments/abc');
    expect(path('vault.released', { amount: '1', lockId: 'l' })).toBe('/vault');
    expect(notificationEmail({ kind: 'unknown.kind', data: {} }, copy, money)).toBeNull();
    expect(notificationEmail({ kind: 'toString', data: {} }, copy, money)).toBeNull();
  });

  it('met les frais dans le texte du déblocage d’urgence', () => {
    const content = notificationEmail(
      { kind: 'vault.emergency_executed', data: { amount: '9000', fee: '1000', currency: 'CDF' } },
      fr.email.notifications,
      money,
    );
    expect(content?.paragraphs[0]).toBe(
      '9000 FC sont disponibles sur ton solde. Des frais de 1000 FC ont été retenus.',
    );
  });
});
