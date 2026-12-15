import React, { useCallback, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  ActivityIndicator,
  Image,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import * as WebBrowser from "expo-web-browser";
import * as Linking from "expo-linking";
import * as Haptics from "expo-haptics";
import Toast from "react-native-toast-message";
import { useTheme } from "@/contexts/ThemeContext";
import {
  getActivePlans,
  getPremiumStatus,
  initiateEsewaPayment,
  initiateKhaltiPayment,
  activateBoost,
  PremiumStatus,
  SubscriptionPlan,
} from "@/services/paymentService";
import DetailHeader from "@/src/components/ui/DetailHeader";
import { formatDate } from "@/src/utils/dateFormatters";
import { EXTERNAL_BILLING_ENABLED } from "@/src/constants/billing";

interface BenefitRowItem {
  id: string;
  title: string;
  desc: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
}

function buildPlanBenefits(plan: SubscriptionPlan): BenefitRowItem[] {
  if (plan.features && plan.features.length > 0) {
    const palette: { icon: keyof typeof Ionicons.glyphMap; color: string }[] = [
      { icon: "infinite", color: "#e63946" },
      { icon: "flash", color: "#0284c7" },
      { icon: "heart-circle", color: "#ec4899" },
      { icon: "rocket", color: "#8b5cf6" },
      { icon: "arrow-undo", color: "#f59e0b" },
      { icon: "shield-checkmark", color: "#10b981" },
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
      title: perks.likesPerDay >= 9999 ? "Unlimited Likes" : `${perks.likesPerDay ?? 20} Daily Likes`,
      desc:
        perks.likesPerDay >= 9999
          ? "Like as many profiles as you want with zero daily limits"
          : "Fresh daily likes reset every day at midnight",
      icon: "infinite",
      color: "#e63946",
    },
    {
      id: "super_likes",
      title: `${perks.superLikesPerDay ?? 1} Super Like${(perks.superLikesPerDay ?? 1) === 1 ? "" : "s"} Daily`,
      desc: "Stand out with a glowing badge and notification on their feed",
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
      desc: "Be the top profile in your area for 30 mins (up to 10x views)",
      icon: "rocket",
      color: "#8b5cf6",
    });
  }
  if ((perks.rewindsPerMonth ?? 0) > 0) {
    rows.push({
      id: "rewind",
      title: perks.rewindsPerMonth >= 9999 ? "Unlimited Rewinds" : `${perks.rewindsPerMonth} Monthly Rewinds`,
      desc: "Accidentally swiped left? Take it back anytime with one tap",
      icon: "arrow-undo",
      color: "#f59e0b",
    });
  }
  if (perks.adFree) {
    rows.push({
      id: "ads",
      title: "Zero Ads & Interruptions",
      desc: "Pure, uninterrupted dating focused purely on chemistry",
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
  const [selectedPlanId, setSelectedPlanId] = useState<string>("pro_monthly");
  const [payingWith, setPayingWith] = useState<"esewa" | "khalti" | null>(null);
  const [boosting, setBoosting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [statusData, plansData] = await Promise.all([
        getPremiumStatus(),
        getActivePlans().catch(() => ({ plans: [], tiers: [] })),
      ]);
      setStatus(statusData);
      const activePlans = plansData.plans || [];
      setPlans(activePlans);

      const paid = activePlans.filter((p) => p.price > 0);
      if (paid.length > 0) {
        setSelectedPlanId((prev) =>
          paid.some((p) => p.planId === prev)
            ? prev
            : (paid.find((p) => p.isPopular) || paid[0]).planId
        );
      }
    } catch (error: any) {
      console.warn("[PaymentSettings] Failed to load subscription data:", error);
      Toast.show({
        type: "error",
        text1: "Failed to Load Subscription",
        text2: error?.message || "Please check your network connection.",
      });
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData().finally(() => setLoading(false));
    }, [loadData])
  );

  const freePlan = useMemo(
    () =>
      plans.find((p) => p.tier === "free" || p.price === 0) || {
        _id: "fallback_free",
        planId: "free",
        name: "Soulmate Free",
        tier: "free",
        billingInterval: "forever",
        durationDays: 0,
        price: 0,
        currency: "NPR",
        discountPercentage: 0,
        description: "Start matching and chatting with people near you.",
        perks: {
          likesPerDay: 20,
          superLikesPerDay: 1,
          rewindsPerMonth: 0,
          boostsPerDay: 0,
          seeWhoLikedYou: false,
          priorityMatches: false,
          passportMode: false,
          adFree: false,
        },
        active: true,
        isPopular: false,
      },
    [plans]
  );
  const paidPlans = useMemo(() => {
    const activePaid = plans.filter((p) => p.price > 0);
    if (activePaid.length > 0) return activePaid;
    return [
      {
        _id: "fallback_pro",
        planId: "pro_monthly",
        name: "Soulmate Pro",
        tier: "pro",
        billingInterval: "monthly",
        durationDays: 30,
        price: 500,
        currency: "NPR",
        discountPercentage: 0,
        description: "30 days of unlimited likes, boosts, and full visibility.",
        perks: {
          likesPerDay: 9999,
          superLikesPerDay: 5,
          rewindsPerMonth: 9999,
          boostsPerDay: 1,
          seeWhoLikedYou: true,
          priorityMatches: true,
          passportMode: false,
          adFree: true,
        },
        active: true,
        isPopular: true,
      },
    ];
  }, [plans]);
  const selectedPaidPlan = useMemo(
    () => paidPlans.find((p) => p.planId === selectedPlanId) || paidPlans[0] || null,
    [paidPlans, selectedPlanId]
  );

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/(tabs)/settings");
    }
  };

  const handlePay = async (provider: "esewa" | "khalti") => {
    if (payingWith) return;
    const planIdToBuy = selectedPaidPlan?.planId || "pro_monthly";
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setPayingWith(provider);

    try {
      const redirectUrl = Linking.createURL("payment-result");
      const { url } =
        provider === "esewa"
          ? { url: (await initiateEsewaPayment(planIdToBuy)).formUrl }
          : { url: (await initiateKhaltiPayment(planIdToBuy)).paymentUrl };

      const result = await WebBrowser.openAuthSessionAsync(url, redirectUrl);

      if (result.type === "success" && result.url) {
        const { queryParams } = Linking.parse(result.url);
        if (queryParams?.status === "success") {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          Toast.show({
            type: "success",
            text1: `Welcome to ${selectedPaidPlan?.name || "Soulmate Pro"}!`,
            text2: "All Free + Pro features are now unlocked for 30 days.",
          });
          await loadData();
        } else {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
          Toast.show({
            type: "error",
            text1: "Payment Incomplete",
            text2: "Your payment was not finished. Please try again.",
          });
        }
      } else if (result.type !== "cancel" && result.type !== "dismiss") {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        Toast.show({
          type: "error",
          text1: "Payment Canceled",
          text2: "The payment session was closed.",
        });
      }
    } catch (error: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      Toast.show({
        type: "error",
        text1: "Payment Failed to Start",
        text2: error?.message || "Please check your internet connection.",
      });
    } finally {
      setPayingWith(null);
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
        type: "error",
        text1: "Could Not Activate Boost",
        text2: error?.message || "Please try again later.",
      });
    } finally {
      setBoosting(false);
    }
  };

  const activePaidPlan = useMemo(
    () =>
      paidPlans.find((p) => p.planId === status?.currentPlan) ||
      selectedPaidPlan ||
      paidPlans[0] ||
      null,
    [paidPlans, status?.currentPlan, selectedPaidPlan]
  );

  const activeTotalDays = activePaidPlan?.durationDays || 30;
  const daysRemaining = status?.daysRemaining ?? 0;
  const progressPercent = Math.min(100, Math.max(4, Math.round((daysRemaining / activeTotalDays) * 100)));
  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <DetailHeader title="Plans & Subscriptions" onBack={handleBack} />

      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.accent} />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
            Loading plans & membership...
          </Text>
        </View>
      ) : (
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {status?.isPremium ? (
            /* 1. ACTIVE PRO MEMBER STATE */
            <View>
              <View style={styles.heroOuter}>
                <LinearGradient
                  colors={["#b45309", "#d97706", "#e63946"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.heroCard}
                >
                  <View style={styles.heroTopRow}>
                    <View style={styles.heroBadge}>
                      <Ionicons name="diamond" size={24} color="#ffffff" />
                    </View>
                    <View style={styles.vipPill}>
                      <Text style={styles.vipPillText}>
                        {(activePaidPlan?.name || "SOULMATE PRO").toUpperCase()} ACTIVE
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.heroTitle}>You&apos;re on {activePaidPlan?.name || "Soulmate Pro"}</Text>
                  <Text style={styles.heroSubtitle}>
                    All Free and Pro superpowers are unlocked—unlimited likes, 5 daily Super Likes, See Who Liked You, Rewinds, and Daily Boosts.
                  </Text>

                  <View style={styles.expiryBadge}>
                    <Ionicons name="time-outline" size={14} color="#ffffff" />
                    <Text style={styles.expiryText}>
                      {daysRemaining} {daysRemaining === 1 ? "day" : "days"} left • Expires {formatDate(status.premiumExpiresAt)}
                    </Text>
                  </View>

                  {/* 30-day cycle progress bar */}
                  <View style={styles.cycleTrack}>
                    <View style={[styles.cycleFill, { width: `${progressPercent}%` }]} />
                  </View>
                </LinearGradient>
              </View>

              {/* Boost Feature Card */}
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
                      {status.boostActive
                        ? "Your boost is currently active! Dating profiles are viewing you first."
                        : "Ready to be the top profile in your area for 30 minutes?"}
                    </Text>
                  </View>
                </View>

                {status.boostActive ? (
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
                          <Text style={styles.boostBtnText}>Activate Daily Boost (30 mins)</Text>
                        </>
                      )}
                    </LinearGradient>
                  </Pressable>
                )}
              </View>

              {/* Active Pro Privileges List */}
              {activePaidPlan && (
                <View
                  style={[
                    styles.perksCard,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.perksHeading, { color: colors.text }]}>
                    Active {activePaidPlan.name} Privileges
                  </Text>

                  {buildPlanBenefits(activePaidPlan).map((benefit) => (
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
              )}

              {/* Extend / Renew Section */}
              {EXTERNAL_BILLING_ENABLED && (
                <View style={styles.extendSection}>
                  <Text style={[styles.sectionHeading, { color: colors.text }]}>
                    Extend Your Membership
                  </Text>
                  <Text style={[styles.sectionSubheading, { color: colors.textSecondary }]}>
                    Add another {selectedPaidPlan?.durationDays || 30} days for Rs. {selectedPaidPlan?.price ?? 500}
                  </Text>

                  <View style={styles.paymentButtonRow}>
                    <Pressable
                      style={({ pressed }) => [
                        styles.gatewayBtn,
                        styles.esewaBtn,
                        payingWith === "esewa" && { opacity: 0.6 },
                        pressed && !payingWith && { transform: [{ scale: 0.98 }] },
                      ]}
                      onPress={() => handlePay("esewa")}
                      disabled={!!payingWith}
                    >
                      {payingWith === "esewa" ? (
                        <ActivityIndicator color="#ffffff" size="small" />
                      ) : (
                        <View style={styles.gatewayContent}>
                          <View style={styles.esewaLogoBadge}>
                            <Image
                              source={require("../../assets/images/esewa-logo.png")}
                              style={styles.gatewayEsewaLogo}
                              resizeMode="contain"
                            />
                          </View>
                          <Text style={styles.gatewayBtnText}>Extend via eSewa</Text>
                        </View>
                      )}
                    </Pressable>

                    <Pressable
                      style={({ pressed }) => [
                        styles.gatewayBtn,
                        styles.khaltiBtn,
                        payingWith === "khalti" && { opacity: 0.6 },
                        pressed && !payingWith && { transform: [{ scale: 0.98 }] },
                      ]}
                      onPress={() => handlePay("khalti")}
                      disabled={!!payingWith}
                    >
                      {payingWith === "khalti" ? (
                        <ActivityIndicator color="#ffffff" size="small" />
                      ) : (
                        <View style={styles.gatewayContent}>
                          <View style={styles.khaltiLogoBadge}>
                            <Image
                              source={require("../../assets/images/khalti-logo.png")}
                              style={styles.gatewayKhaltiLogo}
                              resizeMode="contain"
                            />
                          </View>
                          <Text style={styles.gatewayBtnText}>Extend via Khalti</Text>
                        </View>
                      )}
                    </Pressable>
                  </View>
                </View>
              )}
            </View>
          ) : (
            /* 2. FREE MEMBER UPGRADE FLOW */
            <View>
              {/* Today's Free Quota */}
              {status && (
                <View
                  style={[
                    styles.usageCard,
                    { backgroundColor: colors.surface, borderColor: colors.border, marginTop: 14 },
                  ]}
                >
                  <View style={styles.usageHeaderRow}>
                    <Text style={[styles.usageHeading, { color: colors.text }]}>
                      Today&apos;s Free Quota
                    </Text>
                    <Text style={[styles.usageResetNotice, { color: colors.textSecondary }]}>
                      Resets midnight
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
                          {status.likesRemaining ?? 0}
                        </Text>
                      </View>
                      <Text style={[styles.quotaLabel, { color: colors.textSecondary }]} numberOfLines={1}>
                        Likes Remaining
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
                        Super Likes Left
                      </Text>
                    </View>
                  </View>
                </View>
              )}

              {/* Free Plan Card (Clean Neutral Style) */}
              {freePlan && (
                <View
                  style={[
                    styles.freePlanCard,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <View style={styles.freeCardTop}>
                    <View style={{ flex: 1 }}>
                      <View style={styles.freeBadgeRow}>
                        <View style={[styles.currentPlanPill, { backgroundColor: colors.surfaceAlt }]}>
                          <Text style={[styles.currentPlanPillText, { color: colors.textSecondary }]}>
                            CURRENT PLAN
                          </Text>
                        </View>
                      </View>
                      <Text style={[styles.planTitle, { color: colors.text }]}>{freePlan.name}</Text>
                      {!!freePlan.description && (
                        <Text style={[styles.planSubtitle, { color: colors.textSecondary }]}>
                          {freePlan.description}
                        </Text>
                      )}
                    </View>
                    <View style={styles.priceContainer}>
                      <Text style={[styles.freePriceText, { color: colors.text }]}>
                        Rs. {freePlan.price}
                      </Text>
                      <Text style={[styles.priceDuration, { color: colors.textSecondary }]}>
                        / forever
                      </Text>
                    </View>
                  </View>

                  <View style={styles.freeBenefitsList}>
                    {buildPlanBenefits(freePlan).map((b) => (
                      <View key={b.id} style={styles.freeBenefitRow}>
                        <Ionicons name="checkmark-circle-outline" size={16} color={colors.textSecondary} />
                        <Text style={[styles.freeBenefitText, { color: colors.textSecondary }]}>
                          {b.title}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              )}

              {/* Dynamic Paid Plan Cards (Pro & Any Future Plans Added in Admin Panel) */}
              {paidPlans.map((plan) => {
                const isSelected = selectedPaidPlan?.planId === plan.planId;
                const benefits = buildPlanBenefits(plan);

                return (
                  <Pressable
                    key={plan._id}
                    onPress={() => setSelectedPlanId(plan.planId)}
                    style={[
                      styles.planCard,
                      {
                        backgroundColor: colors.surface,
                        borderColor: isSelected ? "#d97706" : colors.border,
                      },
                    ]}
                  >
                    {plan.isPopular && (
                      <View style={styles.planHeaderTag}>
                        <Text style={styles.planTagText}>MOST POPULAR</Text>
                      </View>
                    )}

                    <View style={styles.planTop}>
                      <View style={styles.planHeaderLeft}>
                        <Text style={[styles.planTitle, { color: colors.text }]} numberOfLines={2}>
                          {plan.name}
                        </Text>
                        <Text style={[styles.planSubtitle, { color: colors.textSecondary }]} numberOfLines={2}>
                          {plan.description || `${plan.durationDays || 30} days of complete dating freedom`}
                        </Text>
                      </View>

                      {EXTERNAL_BILLING_ENABLED && (
                        <View style={styles.priceContainer}>
                          <View style={styles.priceAmountRow}>
                            <Text style={[styles.priceCurrency, { color: colors.accent }]}>
                              {plan.currency === "NPR" ? "Rs." : plan.currency}
                            </Text>
                            <Text style={[styles.priceAmount, { color: colors.accent }]}>
                              {plan.price}
                            </Text>
                          </View>
                          <Text style={[styles.priceDuration, { color: colors.textSecondary }]}>
                            / {plan.durationDays > 0 ? `${plan.durationDays} days` : plan.billingInterval}
                          </Text>
                        </View>
                      )}
                    </View>

                    <Text style={[styles.inheritanceLabel, { color: "#d97706" }]}>
                      Everything in Free, plus:
                    </Text>

                    <View style={styles.benefitsList}>
                      {benefits.map((b) => (
                        <View key={b.id} style={styles.benefitRow}>
                          <View style={[styles.benefitIconWrap, { backgroundColor: `${b.color}15` }]}>
                            <Ionicons name={b.icon} size={18} color={b.color} />
                          </View>
                          <View style={styles.benefitTextWrap}>
                            <Text style={[styles.benefitName, { color: colors.text }]}>
                              {b.title}
                            </Text>
                            {!!b.desc && (
                              <Text style={[styles.benefitDesc, { color: colors.textSecondary }]}>
                                {b.desc}
                              </Text>
                            )}
                          </View>
                          <Ionicons name="checkmark-circle" size={18} color="#10b981" />
                        </View>
                      ))}
                    </View>

                    {EXTERNAL_BILLING_ENABLED && isSelected && (
                      <View style={styles.gatewaySection}>
                        <Text style={[styles.gatewayHeading, { color: colors.text }]}>
                          Upgrade to {plan.name} — Rs. {plan.price}
                        </Text>

                        <Pressable
                          style={({ pressed }) => [
                            styles.gatewayBtn,
                            styles.esewaBtn,
                            payingWith === "esewa" && { opacity: 0.6 },
                            pressed && !payingWith && { transform: [{ scale: 0.98 }] },
                          ]}
                          onPress={() => handlePay("esewa")}
                          disabled={!!payingWith}
                        >
                          {payingWith === "esewa" ? (
                            <ActivityIndicator color="#ffffff" size="small" />
                          ) : (
                            <View style={styles.gatewayContent}>
                              <View style={styles.esewaLogoBadge}>
                                <Image
                                  source={require("../../assets/images/esewa-logo.png")}
                                  style={styles.gatewayEsewaLogo}
                                  resizeMode="contain"
                                />
                              </View>
                              <Text style={styles.gatewayBtnText}>Pay via eSewa</Text>
                            </View>
                          )}
                        </Pressable>

                        <Pressable
                          style={({ pressed }) => [
                            styles.gatewayBtn,
                            styles.khaltiBtn,
                            payingWith === "khalti" && { opacity: 0.6 },
                            pressed && !payingWith && { transform: [{ scale: 0.98 }] },
                          ]}
                          onPress={() => handlePay("khalti")}
                          disabled={!!payingWith}
                        >
                          {payingWith === "khalti" ? (
                            <ActivityIndicator color="#ffffff" size="small" />
                          ) : (
                            <View style={styles.gatewayContent}>
                              <View style={styles.khaltiLogoBadge}>
                                <Image
                                  source={require("../../assets/images/khalti-logo.png")}
                                  style={styles.gatewayKhaltiLogo}
                                  resizeMode="contain"
                                />
                              </View>
                              <Text style={styles.gatewayBtnText}>Pay via Khalti</Text>
                            </View>
                          )}
                        </Pressable>
                      </View>
                    )}
                  </Pressable>
                );
              })}
            </View>
          )}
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
  heroSubtitle: { fontSize: 13.5, color: "rgba(255, 255, 255, 0.95)", lineHeight: 19, marginBottom: 14 },
  expiryBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(0, 0, 0, 0.22)",
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 12,
    alignSelf: "flex-start",
  },
  expiryText: { color: "#ffffff", fontSize: 12, fontWeight: "700" },
  cycleTrack: {
    marginTop: 12,
    height: 6,
    borderRadius: 3,
    backgroundColor: "rgba(255, 255, 255, 0.25)",
    overflow: "hidden",
  },
  cycleFill: {
    height: "100%",
    backgroundColor: "#ffffff",
    borderRadius: 3,
  },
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
  extendSection: { marginHorizontal: 16, marginBottom: 16 },
  sectionHeading: { fontSize: 16, fontWeight: "800", marginBottom: 2 },
  sectionSubheading: { fontSize: 12.5, marginBottom: 12 },
  paymentButtonRow: { gap: 10 },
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
  freePlanCard: {
    marginHorizontal: 16,
    marginBottom: 20,
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
  },
  freeCardTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12,
    marginBottom: 12,
  },
  freeBadgeRow: { flexDirection: "row", marginBottom: 6 },
  currentPlanPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  currentPlanPillText: { fontSize: 10, fontWeight: "800", letterSpacing: 0.5 },
  freePriceText: { fontSize: 20, fontWeight: "900" },
  freeBenefitsList: { gap: 8, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(150, 150, 150, 0.2)" },
  freeBenefitRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  freeBenefitText: { fontSize: 13, fontWeight: "500" },
  planCard: {
    marginHorizontal: 16,
    marginBottom: 18,
    borderRadius: 22,
    borderWidth: 2,
    padding: 18,
    position: "relative",
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 10,
    elevation: 3,
  },
  planHeaderTag: {
    position: "absolute",
    top: -12,
    alignSelf: "center",
    backgroundColor: "#d97706",
    paddingVertical: 4,
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  planTagText: { color: "#ffffff", fontSize: 10, fontWeight: "900", letterSpacing: 0.6 },
  planTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 6,
    marginBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(150, 150, 150, 0.2)",
    paddingBottom: 14,
    gap: 8,
  },
  planHeaderLeft: { flex: 1, paddingRight: 6 },
  planTitle: { fontSize: 17, fontWeight: "800", letterSpacing: -0.2 },
  planSubtitle: { fontSize: 12, marginTop: 2 },
  priceContainer: { alignItems: "flex-end", flexShrink: 0 },
  priceAmountRow: { flexDirection: "row", alignItems: "baseline" },
  priceCurrency: { fontSize: 13, fontWeight: "800", marginRight: 2 },
  priceAmount: { fontSize: 26, fontWeight: "900", lineHeight: 30 },
  priceDuration: { fontSize: 11, fontWeight: "600", marginTop: 1 },
  inheritanceLabel: { fontSize: 12, fontWeight: "800", textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 12 },
  benefitsList: { gap: 14, marginBottom: 18 },
  benefitRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  benefitIconWrap: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  benefitTextWrap: { flex: 1, gap: 1 },
  benefitName: { fontSize: 13.5, fontWeight: "700" },
  benefitDesc: { fontSize: 11.5, lineHeight: 15 },
  gatewaySection: {
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(150, 150, 150, 0.2)",
    paddingTop: 16,
  },
  gatewayHeading: { fontSize: 13, fontWeight: "700", marginBottom: 4 },
  gatewayBtn: {
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.08,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 2,
  },
  esewaBtn: { backgroundColor: "#60bb46" },
  khaltiBtn: { backgroundColor: "#5c2d91" },
  gatewayContent: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12 },
  esewaLogoBadge: {
    backgroundColor: "rgba(0, 0, 0, 0.22)",
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    height: 30,
    minWidth: 70,
    alignItems: "center",
    justifyContent: "center",
  },
  khaltiLogoBadge: {
    backgroundColor: "#ffffff",
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    height: 30,
    minWidth: 54,
    alignItems: "center",
    justifyContent: "center",
  },
  gatewayEsewaLogo: { width: 66, height: 18 },
  gatewayKhaltiLogo: { width: 48, height: 19 },
  gatewayBtnText: { color: "#ffffff", fontSize: 15, fontWeight: "800", letterSpacing: 0.2 },
});
