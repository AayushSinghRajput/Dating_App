import { useCallback, useState } from "react";
import { useFocusEffect, useRouter } from "expo-router";
import Toast from "react-native-toast-message";
import { getPremiumStatus, activateBoost, PremiumStatus } from "@/services/paymentService";
import { rewindLastSwipe } from "@/services/matchService";

interface UsePremiumActionsOptions {
  onRewindSuccess?: () => void;
}

// Shared Boost/Rewind logic, used by any entry point (header action sheet,
// discovery toolbar, etc.).
export function usePremiumActions(options: UsePremiumActionsOptions = {}) {
  const { onRewindSuccess } = options;
  const router = useRouter();
  const [status, setStatus] = useState<PremiumStatus | null>(null);
  const [rewinding, setRewinding] = useState(false);
  const [boosting, setBoosting] = useState(false);

  const loadStatus = useCallback(() => {
    getPremiumStatus().then(setStatus).catch(() => {});
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadStatus();
    }, [loadStatus])
  );

  const goPerks = useCallback(() => router.push("/screen/PaymentSettings"), [router]);

  const handleRewind = useCallback(async () => {
    if (rewinding) return;
    setRewinding(true);
    try {
      await rewindLastSwipe();
      Toast.show({
        type: "success",
        text1: "Last swipe undone",
        text2: onRewindSuccess ? "Profile restored to your feed." : undefined,
      });
      onRewindSuccess?.();
    } catch (error: any) {
      if (error.message?.includes("unavailable")) {
        Toast.show({
          type: "info",
          text1: "Rewind unavailable",
          text2: "Tap to view your perks",
          onPress: goPerks,
        });
      } else {
        Toast.show({ type: "error", text1: "Couldn't rewind", text2: error.message });
      }
    } finally {
      setRewinding(false);
    }
  }, [rewinding, goPerks, onRewindSuccess]);

  const handleBoost = useCallback(async () => {
    if (boosting) return;
    setBoosting(true);
    try {
      await activateBoost();
      Toast.show({ type: "success", text1: "Boost activated!", text2: "You're getting priority visibility for 30 minutes." });
      loadStatus();
    } catch (error: any) {
      Toast.show({
        type: error.message?.includes("24 hours") ? "info" : "error",
        text1: error.message?.includes("24 hours") ? "Boost cooldown active" : "Couldn't boost",
        text2: error.message,
      });
    } finally {
      setBoosting(false);
    }
  }, [boosting, loadStatus]);

  return { status, rewinding, boosting, handleRewind, handleBoost, goPerks, loadStatus };
}
