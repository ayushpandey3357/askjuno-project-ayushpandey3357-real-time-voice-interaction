/**
 * Stage 1 (₹9) unlock entitlement.
 *
 * The extra university matches and the Complimentary Country Guidance Webinar may
 * only be shown once a payment has been **confirmed** by a payments backend.
 *
 * No payment provider, order flow or entitlement API is connected in this build,
 * and a button click, a dismissed dialog or anything else the browser does is not
 * proof of payment. There is therefore no verified confirmation to read, so the
 * Stage 1 unlock stays locked and all paid content stays hidden.
 *
 * When a payment backend is approved, this function is the single place to read
 * the verified entitlement from (the server's confirmed payment record) — never
 * from UI state.
 */
export function readVerifiedStageOneUnlock(): boolean {
  return false;
}
