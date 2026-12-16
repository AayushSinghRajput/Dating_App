import { useEffect, useState } from "react";
import { View, Text, Image, StyleSheet, Pressable } from "react-native";
import { useRouter } from "expo-router";
import { useNotifications } from "@/contexts/NotificationContext";
import { getProfile } from "@/services/profileService";
import { usePremiumActions } from "@/src/hooks/usePremiumActions";
import { showActionSheet } from "@/src/components/GlobalActionSheet";
import ScreenHeader, { ScreenHeaderAction } from "@/src/components/ui/ScreenHeader";
import Avatar from "@/src/components/ui/Avatar";
import { spacing } from "@/src/theme/spacing";
import { typography } from "@/src/theme/typography";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";

const logo = require("../../assets/images/logo.png");

interface HomeHeaderProps {
  onRewindSuccess?: () => void;
}

export default function HomeHeader({ onRewindSuccess }: HomeHeaderProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { unreadCount } = useNotifications();
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const { status, handleRewind, handleBoost, goPerks, loadStatus } = usePremiumActions({
    onRewindSuccess,
  });

  useEffect(() => {
    getProfile()
      .then((profile) => setAvatarUrl(profile.profileImage || null))
      .catch(() => {});
  }, []);

  const openQuickActions = () => {
    loadStatus();

    const isBoostActive = Boolean(
      status?.boostActive &&
        status?.boostedUntil &&
        new Date(status.boostedUntil).getTime() > Date.now()
    );
    const remainingMinutes = isBoostActive && status?.boostedUntil
      ? Math.max(1, Math.ceil((new Date(status.boostedUntil).getTime() - Date.now()) / 60000))
      : 0;

    const bonusCount = status?.bonusSuperLikes ?? 0;
    const quotaSummary = status
      ? `${status.superLikesRemaining ?? 5} Super Likes left${bonusCount > 0 ? ` (${bonusCount} bonus)` : ""}`
      : undefined;

    showActionSheet({
      title: t("homeHeader.quickActions", "Quick Actions"),
      message: quotaSummary,
      options: [
        isBoostActive
          ? {
              label: `⚡ Boost Active (${remainingMinutes}m left)`,
              onPress: goPerks,
            }
          : {
              label: t("homeHeader.boostProfile", "⚡ Boost My Profile (30 min)"),
              onPress: handleBoost,
            },
        {
          label: t("homeHeader.rewindSwipe", "↩️ Rewind Last Swipe"),
          onPress: handleRewind,
        },
        {
          label: t("homeHeader.viewPerks", "✨ View Perks & Super Likes"),
          onPress: goPerks,
        },
      ],
    });
  };

  const actions: ScreenHeaderAction[] = [
    {
      icon: status?.boostActive ? "flash" : "flash-outline",
      active: status?.boostActive,
      onPress: openQuickActions,
      accessibilityLabel: "Quick actions: boost, rewind, and perks",
    },
    {
      icon: "notifications-outline",
      badge: unreadCount,
      onPress: () => router.push("/screen/Notification"),
      accessibilityLabel: "Notifications",
    },
  ];

  return (
    <ScreenHeader
      left={
        <View style={styles.brand}>
          <Image source={logo} style={styles.logo} resizeMode="cover" />
          <Text style={[styles.wordmark, { color: colors.text }]}>Soulmate</Text>
        </View>
      }
      actions={actions}
      right={
        <Pressable
          onPress={() => router.push("/screen/MyProfile")}
          accessibilityRole="button"
          accessibilityLabel="Your profile"
          hitSlop={8}
        >
          <Avatar uri={avatarUrl} size="sm" accessibilityLabel="Your profile" />
        </Pressable>
      }
    />
  );
}

const styles = StyleSheet.create({
  brand: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  logo: {
    width: 32,
    height: 32,
    borderRadius: 10,
  },
  wordmark: {
    ...typography.h2,
  },
});
