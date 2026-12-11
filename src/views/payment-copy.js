// Textes du formulaire de paiement, tirés des traductions (dépôt ou retrait).

/**
 * @param {import('@/i18n/translations').Translations['payments']} t
 * @param {'deposit' | 'withdraw'} screen
 * @returns {import('@/components/payments/payment-form').PaymentFormCopy}
 */
export function paymentFormCopy(t, screen) {
  const copy = t[screen];
  return {
    amount: copy.amount,
    amountHint: copy.amountHint,
    pin: t.withdraw.pin,
    pinHint: t.withdraw.pinHint,
    all: t.withdraw.all,
    summary: t.summary.title,
    empty: t.summary.empty,
    pays: t.summary.pays,
    credited: t.summary.credited,
    debited: t.summary.debited,
    sent: t.summary.sent,
    fee: t.summary.fee,
    rate: t.summary.rate,
    operatorFee: t.summary.operatorFee,
    network: t.network.label,
    networkHint: t.network.hint,
    networkMismatch: t.network.mismatch,
    otp: t.otp.label,
    otpHint: t.otp.hint,
    operatorFees: t.summary.operatorFees,
    submit: copy.submit,
    pending: copy.pending,
    min: t.errors.min,
    max: t.errors.max,
  };
}
