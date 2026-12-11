import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import QRCode from "react-native-qrcode-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Toast from "react-native-toast-message";
import { useTheme } from "@/contexts/ThemeContext";
import {
  cancelFonepayPayment,
  FonepayBank,
  FonepaySession,
  verifyFonepayPayment,
} from "@/services/paymentService";

interface FonepayCheckoutModalProps {
  visible: boolean;
  session: FonepaySession | null;
  banks: FonepayBank[];
  onSuccess: () => void;
  onClose: () => void;
}

const MAX_WS_RECONNECTS = 3;

function buildBankDeepLink(bank: FonepayBank, qrMessage: string): string {
  const encoded = encodeURIComponent(qrMessage);
  const [schemePart, hostPart] = bank.intentScheme.split("://");
  const scheme = schemePart;
  const host = hostPart || "payment";

  if (Platform.OS === "android" && bank.packageName) {
    return `intent://${host}/?qrPayload=${encoded}#Intent;scheme=${scheme};package=${bank.packageName};end`;
  }
  return hostPart
    ? `${scheme}://${hostPart}/?qrPayload=${encoded}`
    : `${scheme}://?qrPayload=${encoded}`;
}

function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.floor(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function getBankInitials(name: string): string {
  const words = name
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "BK";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function BankLogo({ bank }: { bank: FonepayBank }) {
  const [failed, setFailed] = useState(false);

  if (!bank.icon || failed) {
    return (
      <View style={styles.bankFallbackIcon}>
        <Text style={styles.bankFallbackText}>{getBankInitials(bank.name)}</Text>
      </View>
    );
  }

  return (
    <View style={styles.bankIconWrap}>
      <Image
        source={{ uri: bank.icon }}
        style={styles.bankIcon}
        resizeMode="contain"
        onError={() => setFailed(true)}
      />
    </View>
  );
}

export default function FonepayCheckoutModal({
  visible,
  session,
  banks,
  onSuccess,
  onClose,
}: FonepayCheckoutModalProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const topInset = Math.max(
    insets.top,
    Platform.OS === "android" ? StatusBar.currentHeight ?? 36 : 16
  );
  const bottomInset = Math.max(
    insets.bottom,
    Platform.OS === "android" ? 48 : 16
  );
  const [manualVerifying, setManualVerifying] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [cancelReason, setCancelReason] = useState<"user" | "back">("user");
  const [remainingMs, setRemainingMs] = useState(0);

  const settledRef = useRef(false);
  const verifyingRef = useRef(false);
  const mountedAtRef = useRef(Date.now());
  const wsRef = useRef<WebSocket | null>(null);
  const wsReconnectsRef = useRef(0);

  const runVerify = useCallback(
    async (manual = false) => {
      if (!session || settledRef.current || verifyingRef.current) return;
      verifyingRef.current = true;
      if (manual) setManualVerifying(true);

      try {
        const res = await verifyFonepayPayment(session.transactionUuid);
        if (res.status === "completed") {
          settledRef.current = true;
          onSuccess();
        } else if (res.status === "failed" || res.status === "expired" || res.status === "cancelled") {
          settledRef.current = true;
          Toast.show({
            type: "error",
            text1: `Payment ${res.status}`,
            text2: "Please initiate a new payment to continue.",
          });
          onClose();
        }
      } catch {
        // Transient network error — polling / resume will retry
      } finally {
        verifyingRef.current = false;
        if (manual) setManualVerifying(false);
      }
    },
    [session, onSuccess, onClose]
  );

  // Reset refs when a new session opens
  useEffect(() => {
    if (visible && session) {
      settledRef.current = false;
      verifyingRef.current = false;
      setManualVerifying(false);
      setCancelModalVisible(false);
      mountedAtRef.current = Date.now();
      wsReconnectsRef.current = 0;
      setRemainingMs(Math.max(0, new Date(session.expiresAt).getTime() - Date.now()));
    }
  }, [visible, session]);

  // Countdown timer to expiresAt
  useEffect(() => {
    if (!visible || !session) return;
    const interval = setInterval(() => {
      const diff = Math.max(0, new Date(session.expiresAt).getTime() - Date.now());
      setRemainingMs(diff);
      if (diff === 0 && !settledRef.current) {
        runVerify();
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [visible, session, runVerify]);

  // Adaptive polling: 5s for first 2 minutes, then 15s
  useEffect(() => {
    if (!visible || !session) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let active = true;

    const scheduleNext = () => {
      if (!active || settledRef.current) return;
      const elapsed = Date.now() - mountedAtRef.current;
      const delay = elapsed < 2 * 60 * 1000 ? 5000 : 15000;
      timer = setTimeout(async () => {
        await runVerify();
        scheduleNext();
      }, delay);
    };

    scheduleNext();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [visible, session, runVerify]);

  // AppState resume trigger (equivalent to visibilitychange / pageshow on mobile)
  useEffect(() => {
    if (!visible || !session) return;
    const sub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") {
        runVerify();
      }
    });
    return () => sub.remove();
  }, [visible, session, runVerify]);

  // Fonepay WebSocket trigger (never trusted directly — only triggers /verify)
  useEffect(() => {
    if (!visible || !session?.websocketUrl) return;
    let closedByUs = false;

    const connect = () => {
      if (closedByUs || settledRef.current || !session.websocketUrl) return;
      try {
        const ws = new WebSocket(session.websocketUrl);
        wsRef.current = ws;

        ws.onmessage = (event) => {
          try {
            const outer = JSON.parse(String(event.data || "{}"));
            const rawInner = outer?.transactionStatus;
            const inner = typeof rawInner === "string" ? JSON.parse(rawInner) : rawInner;
            if (inner?.QRVerified || inner?.paymentSuccess) {
              runVerify();
            }
          } catch {
            // Ignore malformed socket frames
          }
        };

        ws.onclose = () => {
          if (!closedByUs && !settledRef.current && wsReconnectsRef.current < MAX_WS_RECONNECTS) {
            wsReconnectsRef.current += 1;
            setTimeout(connect, 2000);
          }
        };

        ws.onerror = () => {
          ws.close();
        };
      } catch {
        // Ignore socket init errors — polling remains active
      }
    };

    connect();
    return () => {
      closedByUs = true;
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [visible, session?.websocketUrl, runVerify]);

  const handleOpenBank = async (bank: FonepayBank) => {
    if (!session) return;
    const url = buildBankDeepLink(bank, session.qrMessage);
    try {
      await Linking.openURL(url);
    } catch {
      Toast.show({
        type: "info",
        text1: `${bank.name} not found`,
        text2: "You can scan the QR code from your banking app instead.",
      });
    }
  };

  const confirmCancel = (reason: "user" | "back") => {
    if (!session || cancelling) return;
    setCancelReason(reason);
    setCancelModalVisible(true);
  };

  const handleConfirmCancel = async () => {
    if (!session || cancelling) return;
    setCancelling(true);
    try {
      const res = await cancelFonepayPayment(session.transactionUuid, cancelReason);
      setCancelModalVisible(false);
      if (res.status === "completed") {
        settledRef.current = true;
        onSuccess();
        return;
      }
      settledRef.current = true;
      onClose();
    } catch (err: any) {
      Toast.show({
        type: "error",
        text1: "Cancel Failed",
        text2: err?.message || "Please try again.",
      });
    } finally {
      setCancelling(false);
    }
  };

  if (!session) return null;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      statusBarTranslucent
      onRequestClose={() => confirmCancel("back")}
    >
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        {/* Header */}
        <View
          style={[
            styles.header,
            {
              borderBottomColor: colors.border,
              backgroundColor: colors.surface,
              paddingTop: topInset + 8,
            },
          ]}
        >
          <View style={styles.headerTextWrap}>
            <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
              Pay with Fonepay
            </Text>
            <Text style={[styles.headerSub, { color: colors.textSecondary }]} numberOfLines={1}>
              {session.qrDisplayName}
            </Text>
          </View>
          <View style={styles.timerBadge}>
            <Ionicons name="time-outline" size={14} color="#dc2626" />
            <Text style={styles.timerText}>{formatCountdown(remainingMs)}</Text>
          </View>
        </View>

        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {/* Dynamic QR Card */}
          <View style={[styles.qrCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.amountBlock}>
              <Text style={[styles.amountLabel, { color: colors.textSecondary }]}>TOTAL AMOUNT</Text>
              <Text style={[styles.amountValue, { color: colors.text }]}>
                NPR {session.amount.toFixed(2)}
              </Text>
            </View>

            <View style={styles.qrWrapper}>
              <QRCode value={session.qrString} size={188} backgroundColor="#ffffff" color="#111827" />
            </View>

            <Text style={[styles.qrHint, { color: colors.textSecondary }]}>
              Scan this dynamic QR with any Fonepay-enabled banking app or tap your bank below
            </Text>

            <View style={styles.statusPill}>
              {manualVerifying ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : (
                <View style={styles.statusDot} />
              )}
              <Text style={[styles.statusText, { color: colors.textSecondary }]}>
                {manualVerifying ? "Checking payment status..." : "Waiting for payment confirmation..."}
              </Text>
            </View>
          </View>

          {/* Bank Picker */}
          <View style={styles.banksSection}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Open Banking App Directly
            </Text>
            {banks.length === 0 ? (
              <Text style={[styles.noBanksText, { color: colors.textSecondary }]}>
                No direct bank links available. Please scan the QR code above.
              </Text>
            ) : (
              <View style={styles.bankGrid}>
                {banks.map((bank) => (
                  <Pressable
                    key={bank.id}
                    style={({ pressed }) => [
                      styles.bankCard,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                      pressed && { opacity: 0.75, transform: [{ scale: 0.98 }] },
                    ]}
                    onPress={() => handleOpenBank(bank)}
                  >
                    <BankLogo bank={bank} />
                    <Text style={[styles.bankName, { color: colors.text }]} numberOfLines={2}>
                      {bank.name}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        </ScrollView>

        {/* Footer Actions */}
        <View
          style={[
            styles.footer,
            {
              borderTopColor: colors.border,
              backgroundColor: colors.surface,
              paddingBottom: bottomInset,
            },
          ]}
        >
          <Pressable
            style={({ pressed }) => [
              styles.verifyBtn,
              manualVerifying && { opacity: 0.65 },
              pressed && !manualVerifying && { opacity: 0.9 },
            ]}
            onPress={() => runVerify(true)}
            disabled={manualVerifying || cancelling}
          >
            {manualVerifying ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Text style={styles.verifyBtnText}>I&apos;ve Paid — Check Status</Text>
            )}
          </Pressable>

          <Pressable
            style={({ pressed }) => [
              styles.cancelBtn,
              { borderColor: colors.border },
              pressed && { opacity: 0.7 },
            ]}
            onPress={() => confirmCancel("user")}
            disabled={cancelling}
          >
            <Text style={[styles.cancelBtnText, { color: colors.textSecondary }]}>
              {cancelling ? "Cancelling..." : "Cancel Payment"}
            </Text>
          </Pressable>
        </View>

        {/* Custom Cancel Confirmation Popup */}
        <Modal
          visible={cancelModalVisible}
          transparent
          animationType="fade"
          statusBarTranslucent
          onRequestClose={() => {
            if (!cancelling) setCancelModalVisible(false);
          }}
        >
          <View style={styles.dialogBackdrop}>
            <View
              style={[
                styles.dialogCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={styles.dialogIconWrap}>
                <Ionicons name="alert-circle-outline" size={28} color="#dc2626" />
              </View>

              <Text style={[styles.dialogTitle, { color: colors.text }]}>
                Cancel this payment?
              </Text>
              <Text style={[styles.dialogMessage, { color: colors.textSecondary }]}>
                If you already completed the transfer in your banking app, we&apos;ll verify it once before cancelling.
              </Text>

              <View style={styles.dialogActions}>
                <Pressable
                  style={({ pressed }) => [
                    styles.dialogSecondaryBtn,
                    { borderColor: colors.border },
                    pressed && { opacity: 0.75 },
                  ]}
                  onPress={() => setCancelModalVisible(false)}
                  disabled={cancelling}
                >
                  <Text style={[styles.dialogSecondaryText, { color: colors.text }]}>
                    Keep Waiting
                  </Text>
                </Pressable>

                <Pressable
                  style={({ pressed }) => [
                    styles.dialogDestructiveBtn,
                    cancelling && { opacity: 0.7 },
                    pressed && !cancelling && { opacity: 0.9 },
                  ]}
                  onPress={handleConfirmCancel}
                  disabled={cancelling}
                >
                  {cancelling ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Text style={styles.dialogDestructiveText}>Yes, Cancel</Text>
                  )}
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
    gap: 12,
  },
  headerTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: { fontSize: 18, fontWeight: "800", letterSpacing: -0.3 },
  headerSub: { fontSize: 12.5, marginTop: 2 },
  timerBadge: {
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(220, 38, 38, 0.1)",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  timerText: {
    color: "#dc2626",
    fontWeight: "800",
    fontSize: 13,
    fontVariant: ["tabular-nums"],
  },
  scrollContent: { padding: 16, paddingBottom: 24, gap: 20 },
  qrCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
    alignItems: "center",
    gap: 14,
  },
  amountBlock: {
    alignItems: "center",
    gap: 2,
  },
  amountLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.8,
  },
  amountValue: {
    fontSize: 22,
    fontWeight: "800",
    letterSpacing: -0.4,
    fontVariant: ["tabular-nums"],
  },
  qrWrapper: {
    padding: 14,
    backgroundColor: "#ffffff",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#e5e7eb",
  },
  qrHint: { fontSize: 12.5, textAlign: "center", lineHeight: 18, paddingHorizontal: 8 },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(16, 185, 129, 0.1)",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#10b981",
  },
  statusText: { fontSize: 12, fontWeight: "600" },
  banksSection: { gap: 12 },
  sectionTitle: { fontSize: 15, fontWeight: "700" },
  noBanksText: { fontSize: 13 },
  bankGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  bankCard: {
    width: "31.3%",
    minHeight: 96,
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  bankIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: "#ffffff",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  bankIcon: { width: 34, height: 34 },
  bankFallbackIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: "rgba(220, 38, 38, 0.1)",
    alignItems: "center",
    justifyContent: "center",
  },
  bankFallbackText: {
    color: "#dc2626",
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 0.4,
  },
  bankName: { fontSize: 11.5, fontWeight: "600", textAlign: "center", lineHeight: 15 },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 10,
    borderTopWidth: 1,
  },
  verifyBtn: {
    backgroundColor: "#dc2626",
    borderRadius: 14,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  verifyBtnText: { color: "#ffffff", fontWeight: "800", fontSize: 15 },
  cancelBtn: {
    borderRadius: 14,
    borderWidth: 1,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelBtnText: { fontWeight: "700", fontSize: 14 },
  dialogBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.55)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 24,
  },
  dialogCard: {
    width: "100%",
    maxWidth: 360,
    borderRadius: 22,
    borderWidth: 1,
    padding: 24,
    alignItems: "center",
    gap: 12,
  },
  dialogIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "rgba(220, 38, 38, 0.12)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  dialogTitle: {
    fontSize: 18,
    fontWeight: "800",
    textAlign: "center",
    letterSpacing: -0.2,
  },
  dialogMessage: {
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: "center",
  },
  dialogActions: {
    flexDirection: "row",
    gap: 10,
    width: "100%",
    marginTop: 8,
  },
  dialogSecondaryBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  dialogSecondaryText: {
    fontSize: 14,
    fontWeight: "700",
  },
  dialogDestructiveBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 14,
    backgroundColor: "#dc2626",
    alignItems: "center",
    justifyContent: "center",
  },
  dialogDestructiveText: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "800",
  },
});
