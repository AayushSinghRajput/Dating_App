import React, { useCallback, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import Toast from "react-native-toast-message";
import { useTheme } from "@/contexts/ThemeContext";
import {
  getActivePlans,
  getPremiumStatus,
  activateBoost,
  PremiumStatus,
  SubscriptionPlan,
} from "@/services/paymentService";
import DetailHeader from "@/src/components/ui/DetailHeader";

interface BenefitRowItem {
  id: string;
  title: string;
  desc: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
}

const UNLIMITED_THRESHOLD = 9999;

function buildPlanBenefits(plan: SubscriptionPlan): BenefitRowItem[] {
  if (plan.features && plan.features.length > 0) {
    const palette: { icon: keyof typeof Ionicons.glyphMap; color: string }[] = [
      { icon: "infinite", color: "#e63946" },
      { icon: "flash", color: "#0284c7" },
      { icon: "heart-circle", color: "#ec4899" },
      { icon: "rocket", color: "#8b5cf6" },
      { icon: "arrow-undo", color: "#f59e0b" },
      { icon: "chatbubbles", color: "#10b981" },
      { icon: "shield-checkmark", color: "#059669" },
    ];
    return plan.features.map((f, idx) => ({
      id: `${plan.planId}_f_${idx}`,
      title: f.title,
      desc: f.description || "",
      icon: palette[idx % palette.length].icon,
      color: palette[idx % palette.length].color,
    }));
  }

  const perks = plan.perks || ({} as SubscriptionPlan["perks"]);
  const rows: BenefitRowItem[] = [
    {
      id: "likes",
      title:
        perks.likesPerDay >= UNLIMITED_THRESHOLD
          ? "Unlimited Likes"
          : `${perks.likesPerDay ?? 20} Daily Likes`,
      desc:
        perks.likesPerDay >= UNLIMITED_THRESHOLD
          ? "Like as many profiles as you want with zero daily limits"
          : "Fresh daily likes reset every day at midnight",
      icon: "infinite",
      color: "#e63946",
    },
    {
      id: "super_likes",
      title: `${perks.superLikesPerDay ?? 5} Super Like${(perks.superLikesPerDay ?? 5) === 1 ? "" : "s"} Daily`,
      desc: "Stand out on their feed — plus earn bonus Super Likes by inviting friends",
      icon: "flash",
      color: "#0284c7",
    },
  ];

  if (perks.seeWhoLikedYou) {
    rows.push({
      id: "see_likes",
      title: "See Who Liked You",
      desc: "View everyone who already swiped right on your profile",
      icon: "heart-circle",
      color: "#ec4899",
    });
  }
  if ((perks.boostsPerDay ?? 0) > 0) {
    rows.push({
      id: "boost",
      title: `${perks.boostsPerDay} Daily Profile Boost`,
      desc: "Be a top profile in your area for 30 minutes every 24 hours",
      icon: "rocket",
      color: "#8b5cf6",
    });
  }
  if ((perks.rewindsPerMonth ?? 0) > 0) {
    rows.push({
      id: "rewind",
      title:
        perks.rewindsPerMonth >= UNLIMITED_THRESHOLD
          ? "Unlimited Rewinds"
          : `${perks.rewindsPerMonth} Monthly Rewinds`,
      desc: "Accidentally swiped left? Take it back anytime with one tap",
      icon: "arrow-undo",
      color: "#f59e0b",
    });
  }
  if (perks.adFree) {
    rows.push({
      id: "ads",
      title: "Ad-Free Experience",
      desc: "Pure, uninterrupted dating with zero ads",
      icon: "shield-checkmark",
      color: "#10b981",
    });
  }
  return rows;
}

export default function PaymentSettings() {
  const router = useRouter();
  const { colors } = useTheme();

  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<PremiumStatus | null>(null);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [boosting, setBoosting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [statusData, plansData] = await Promise.all([
        getPremiumStatus(true),
        getActivePlans(true).catch(() => ({ plans: [], tiers: [] })),
      ]);
      setStatus(statusData);
      setPlans(plansData.plans || []);
    } catch (error: any) {
      console.warn("[PaymentSettings] Failed to load membership data:", error);
      Toast.show({
        type: "error",
        text1: "Failed to Load Perks",
        text2: error?.message || "Please check your network connection.",
      });
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData().finally(() => setLoading(false));
    }, [loadData])
  );

  const unifiedPlan = useMemo<SubscriptionPlan>(
    () =>
      plans.find((p) => p.planId === "free" || p.isDefault || p.tier === "free") || {
        _id: "fallback_all_access",
        planId: "free",
        name: "Soulmate All-Access",
        tier: "free",
        billingInterval: "forever",
        durationDays: 0,
        price: 0,
        currency: "NPR",
        discountPercentage: 0,
        description: "Every core dating feature unlocked for every member.",
        perks: {
          likesPerDay: 9999,
          superLikesPerDay: 5,
          rewindsPerMonth: 9999,
          boostsPerDay: 1,
          seeWhoLikedYou: true,
          priorityMatches: false,
          passportMode: false,
          adFree: true,
        },
        active: true,
        isPopular: false,
      },
    [plans]
  );

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/(tabs)/settings");
    }
  };

  const handleActivateBoost = async () => {
    if (boosting || status?.boostActive) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    setBoosting(true);

    try {
      await activateBoost();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      Toast.show({
        type: "success",
        text1: "Boost Activated! 🚀",
        text2: "Your profile is now prioritized across discovery for 30 minutes.",
      });
      await loadData();
    } catch (error: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      Toast.show({
        type: error?.message?.includes("24 hours") ? "info" : "error",
        text1: error?.message?.includes("24 hours") ? "Boost Cooldown Active" : "Could Not Activate Boost",
        text2: error?.message || "Please try again later.",
      });
    } finally {
      setBoosting(false);
    }
  };

  const perksList = useMemo(() => buildPlanBenefits(unifiedPlan), [unifiedPlan]);
  const hasUnlimitedLikes =
    status?.likesRemaining === null ||
    (status?.perks?.likesPerDay ?? unifiedPlan.perks.likesPerDay) >= UNLIMITED_THRESHOLD;
  const bonusSuperLikes = status?.bonusSuperLikes ?? 0;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <DetailHeader title="Membership & Perks" onBack={handleBack} />

      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.accent} />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
            Loading your perks & quotas...
          </Text>
        </View>
      ) : (
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* 1. Unified All-Access Hero */}
          <View style={styles.heroOuter}>
            <LinearGradient
              colors={["#b45309", "#d97706", "#e63946"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.heroCard}
            >
              <View style={styles.heroTopRow}>
                <View style={styles.heroBadge}>
                  <Ionicons name="sparkles" size={24} color="#ffffff" />
                </View>
                <View style={styles.vipPill}>
                  <Text style={styles.vipPillText}>ALL-ACCESS UNLOCKED</Text>
                </View>
              </View>

              <Text style={styles.heroTitle}>{unifiedPlan.name || "Soulmate All-Access"}</Text>
              <Text style={styles.heroSubtitle}>
                Every core dating feature is included for free—unlimited likes, 5 daily Super Likes, See Who Liked You, unlimited Rewinds, and a Boost every 24 hours.
              </Text>
            </LinearGradient>
          </View>

          {/* 2. Today's Quotas */}
          {status && (
            <View
              style={[
                styles.usageCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={styles.usageHeaderRow}>
                <Text style={[styles.usageHeading, { color: colors.text }]}>
                  Today&apos;s Quotas
                </Text>
                <Text style={[styles.usageResetNotice, { color: colors.textSecondary }]}>
                  Daily limits reset at midnight
                </Text>
              </View>

              <View style={styles.usagePillGrid}>
                <View
                  style={[
                    styles.quotaBox,
                    { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
                  ]}
                >
                  <View style={styles.quotaHeaderRow}>
                    <View style={[styles.quotaIconWrap, { backgroundColor: "rgba(230, 57, 70, 0.12)" }]}>
                      <Ionicons name="heart" size={16} color="#e63946" />
                    </View>
                    <Text style={[styles.quotaNumber, { color: colors.text }]}>
                      {hasUnlimitedLikes ? "∞" : (status.likesRemaining ?? 0)}
                    </Text>
                  </View>
                  <Text style={[styles.quotaLabel, { color: colors.textSecondary }]} numberOfLines={1}>
                    {hasUnlimitedLikes ? "Unlimited Likes" : "Likes Remaining"}
                  </Text>
                </View>

                <View
                  style={[
                    styles.quotaBox,
                    { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
                  ]}
                >
                  <View style={styles.quotaHeaderRow}>
                    <View style={[styles.quotaIconWrap, { backgroundColor: "rgba(2, 132, 199, 0.12)" }]}>
                      <Ionicons name="flash" size={16} color="#0284c7" />
                    </View>
                    <Text style={[styles.quotaNumber, { color: colors.text }]}>
                      {status.superLikesRemaining ?? 0}
                    </Text>
                  </View>
                  <Text style={[styles.quotaLabel, { color: colors.textSecondary }]} numberOfLines={1}>
                    {bonusSuperLikes > 0
                      ? `Super Likes (${bonusSuperLikes} bonus)`
                      : "Super Likes Left"}
                  </Text>
                </View>
              </View>
            </View>
          )}

          {/* 3. Daily Profile Boost (1 every 24h) */}
          <View
            style={[
              styles.boostCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.boostTopRow}>
              <View style={[styles.boostIconWrap, { backgroundColor: "#ede9fe" }]}>
                <Ionicons name="rocket" size={24} color="#8b5cf6" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.boostTitle, { color: colors.text }]}>
                  Daily Profile Boost
                </Text>
                <Text style={[styles.boostDesc, { color: colors.textSecondary }]}>
                  {status?.boostActive
                    ? "Your boost is currently active! Nearby profiles are seeing you first."
                    : "Get top visibility in your area for 30 minutes (available once every 24 hours)."}
                </Text>
              </View>
            </View>

            {status?.boostActive ? (
              <View style={styles.activeBoostBadge}>
                <Ionicons name="flash" size={16} color="#10b981" />
                <Text style={styles.activeBoostText}>BOOST ACTIVE NOW</Text>
              </View>
            ) : (
              <Pressable
                style={({ pressed }) => [
                  styles.activateBoostBtn,
                  boosting && { opacity: 0.6 },
                  pressed && !boosting && { transform: [{ scale: 0.99 }] },
                ]}
                onPress={handleActivateBoost}
                disabled={boosting}
              >
                <LinearGradient
                  colors={["#8b5cf6", "#a855f7"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.boostGradient}
                >
                  {boosting ? (
                    <>
                      <ActivityIndicator size="small" color="#ffffff" />
                      <Text style={styles.boostBtnText}>Activating...</Text>
                    </>
                  ) : (
                    <>
                      <Ionicons name="rocket-outline" size={18} color="#ffffff" />
                      <Text style={styles.boostBtnText}>Activate 24h Boost (30 mins)</Text>
                    </>
                  )}
                </LinearGradient>
              </Pressable>
            )}
          </View>

          {/* 4. Included Features */}
          <View
            style={[
              styles.perksCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.perksHeading, { color: colors.text }]}>
              Included for Every Member
            </Text>

            {perksList.map((benefit) => (
              <View key={benefit.id} style={styles.perkRow}>
                <View style={[styles.perkIconBox, { backgroundColor: `${benefit.color}15` }]}>
                  <Ionicons name={benefit.icon} size={20} color={benefit.color} />
                </View>
                <View style={styles.perkTextWrap}>
                  <Text style={[styles.perkTitle, { color: colors.text }]}>
                    {benefit.title}
                  </Text>
                  {!!benefit.desc && (
                    <Text style={[styles.perkDesc, { color: colors.textSecondary }]}>
                      {benefit.desc}
                    </Text>
                  )}
                </View>
                <Ionicons name="checkmark-circle" size={20} color="#10b981" />
              </View>
            ))}
          </View>

          {/* 5. Earn Extra Super Likes via Referrals */}
          <Pressable
            style={({ pressed }) => [
              styles.referralBanner,
              { backgroundColor: colors.surface, borderColor: colors.border },
              pressed && { opacity: 0.9 },
            ]}
            onPress={() => router.push("/screen/ReferralProgram")}
          >
            <View style={[styles.perkIconBox, { backgroundColor: "rgba(192, 38, 211, 0.12)" }]}>
              <Ionicons name="gift" size={20} color="#c026d3" />
            </View>
            <View style={styles.perkTextWrap}>
              <Text style={[styles.perkTitle, { color: colors.text }]}>
                Want Bonus Super Likes?
              </Text>
              <Text style={[styles.perkDesc, { color: colors.textSecondary }]}>
                Invite friends with your code to earn extra Super Likes that never expire.
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
          </Pressable>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loadingContainer: { flex: 1, justifyContent: "center", alignItems: "center", gap: 12 },
  loadingText: { fontSize: 14, fontWeight: "500" },
  scrollView: { flex: 1 },
  scrollContent: { paddingBottom: 40 },
  heroOuter: {
    marginHorizontal: 16,
    marginTop: 14,
    marginBottom: 16,
    borderRadius: 20,
    shadowColor: "#d97706",
    shadowOpacity: 0.25,
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 14,
    elevation: 6,
  },
  heroCard: { borderRadius: 20, padding: 22 },
  heroTopRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
  heroBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(255, 255, 255, 0.22)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.35)",
  },
  vipPill: {
    backgroundColor: "rgba(0, 0, 0, 0.25)",
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.4)",
  },
  vipPillText: { color: "#ffffff", fontSize: 10.5, fontWeight: "800", letterSpacing: 0.6 },
  heroTitle: { fontSize: 22, fontWeight: "800", color: "#ffffff", marginBottom: 6, letterSpacing: -0.3 },
  heroSubtitle: { fontSize: 13.5, color: "rgba(255, 255, 255, 0.95)", lineHeight: 19 },
  usageCard: { marginHorizontal: 16, marginBottom: 16, borderRadius: 18, borderWidth: 1, padding: 16, gap: 12 },
  usageHeaderRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  usageHeading: { fontSize: 14, fontWeight: "800" },
  usageResetNotice: { fontSize: 11.5, fontWeight: "600" },
  usagePillGrid: { flexDirection: "row", gap: 10 },
  quotaBox: { flex: 1, borderRadius: 14, borderWidth: 1, padding: 12, gap: 8 },
  quotaHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  quotaIconWrap: { width: 32, height: 32, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  quotaNumber: { fontSize: 19, fontWeight: "900" },
  quotaLabel: { fontSize: 11.5, fontWeight: "600" },
  boostCard: {
    marginHorizontal: 16,
    marginBottom: 16,
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    gap: 14,
  },
  boostTopRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  boostIconWrap: { width: 48, height: 48, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  boostTitle: { fontSize: 16, fontWeight: "800", marginBottom: 2 },
  boostDesc: { fontSize: 12.5, lineHeight: 17 },
  activeBoostBadge: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#d1fae5",
    paddingVertical: 12,
    borderRadius: 14,
  },
  activeBoostText: { color: "#065f46", fontSize: 13, fontWeight: "800", letterSpacing: 0.4 },
  activateBoostBtn: { borderRadius: 14, overflow: "hidden" },
  boostGradient: { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingVertical: 13, gap: 8 },
  boostBtnText: { color: "#ffffff", fontSize: 14, fontWeight: "700" },
  perksCard: { marginHorizontal: 16, marginBottom: 16, borderRadius: 20, borderWidth: 1, padding: 18, gap: 14 },
  perksHeading: { fontSize: 16, fontWeight: "800", marginBottom: 4 },
  perkRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  perkIconBox: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  perkTextWrap: { flex: 1, gap: 2 },
  perkTitle: { fontSize: 14, fontWeight: "700" },
  perkDesc: { fontSize: 12, lineHeight: 16 },
  referralBanner: {
    marginHorizontal: 16,
    marginBottom: 16,
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
});
