import dotenv from "dotenv";
import { getFonepayRuntimeState, getBanksList, generateIntentQr } from "../services/fonepayClient.js";
import { generateFonepayTransactionId } from "../services/fonepayService.js";

dotenv.config();

async function main() {
  const state = getFonepayRuntimeState();
  if (!state.active) {
    console.error(`Fonepay is not active: ${state.reason}`);
    process.exit(1);
  }

  console.log("1. Checking Fonepay login + /banks/list...");
  const banks = await getBanksList({ forceRefresh: true });
  console.log(`   OK — fetched ${banks.length} sanitized intent bank(s).`);

  console.log("2. Checking /generate-intent-qr...");
  const testId = generateFonepayTransactionId("SLFP");
  const qr = await generateIntentQr({
    amount: 1,
    billId: testId,
    referenceLabel: testId,
  });

  console.log("   OK — QR generated:", {
    transactionId: testId,
    prn: qr.prn,
    qrDisplayName: qr.qrDisplayName,
    hasQrPayload: Boolean(qr.qrMessage),
    hasWebsocketUrl: Boolean(qr.websocketUrl),
  });
}

main().catch((err) => {
  console.error("Fonepay smoke check failed:", err.response?.data || err.message);
  process.exit(1);
});
