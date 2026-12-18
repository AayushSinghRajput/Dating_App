import { useState, useEffect } from "react";
import {
  Modal,
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import Toast from "react-native-toast-message";
import { likeProfile, superLikeProfile } from "@/services/matchService";
import { useTheme } from "@/contexts/ThemeContext";
import { spacing } from "@/src/theme/spacing";
import { radius } from "@/src/theme/radius";
import { typography } from "@/src/theme/typography";
import { getImageSource } from "@/src/utils/imageSource";

const MAX_INTRO_LENGTH = 300;

export interface IntroPromptContext {
  question: string;
  answer: string;
}

interface IntroModalProps {
  visible: boolean;
  targetProfileId: string;
  targetName: string;
  targetAvatar?: string;
  prompt?: IntroPromptContext | null;
  onClose: () => void;
  onSuccess?: (result: { matched: boolean; isSuperLike: boolean }) => void;
}

export default function IntroModal({
  visible,
  targetProfileId,
  targetName,
  targetAvatar,
  prompt,
  onClose,
  onSuccess,
}: IntroModalProps) {
  const { colors } = useTheme();
  const [text, setText] = useState("");
  const [submitting, setSubmitting] = useState<"like" | "super_like" | null>(null);

  useEffect(() => {
    if (visible) {
      setText("");
      setSubmitting(null);
    }
  }, [visible, targetProfileId, prompt?.question]);

  const trimmed = text.trim();
  const canSend = trimmed.length > 0 && submitting === null;

  const handleSend = async (mode: "like" | "super_like") => {
    if (!canSend) return;
    setSubmitting(mode);
    try {
      const payload = {
        introMessage: trimmed,
        ...(prompt ? { prompt } : {}),
      };
      const res =
        mode === "super_like"
          ? await superLikeProfile(targetProfileId, payload)
          : await likeProfile(targetProfileId, payload);

      onClose();
      if (!res?.match) {
        Toast.show({
          type: "success",
          text1: mode === "super_like" ? "Super Like & Intro Sent ⭐" : "Intro Sent 💬",
          text2: `You'll unlock chat once you and ${targetName || "they"} match.`,
          position: "top",
          visibilityTime: 3000,
        });
      }
      onSuccess?.({ matched: Boolean(res?.match), isSuperLike: mode === "super_like" });
    } catch (err: any) {
      Toast.show({
        type: "error",
        text1: "Couldn't send intro",
        text2: err?.message || "Please try again.",
        position: "top",
        visibilityTime: 3000,
      });
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
          accessibilityViewIsModal
        >
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.recipientRow}>
              <Image
                source={getImageSource(targetAvatar)}
                style={styles.avatar}
                contentFit="cover"
                cachePolicy="disk"
              />
              <View style={styles.recipientText}>
                <Text style={[typography.h3, { color: colors.text, fontSize: 16, lineHeight: 22 }]} numberOfLines={2}>
                  Intro to {targetName || "them"}
                </Text>
                <Text style={[typography.caption, { color: colors.textSecondary }]}>
                  One opener with your Like — chat unlocks on match
                </Text>
              </View>
            </View>
            <Pressable
              onPress={onClose}
              style={styles.closeBtn}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close intro modal"
            >
              <Ionicons name="close" size={22} color={colors.textSecondary} />
            </Pressable>
          </View>

          {/* Optional quoted prompt */}
          {prompt && (
            <View
              style={[
                styles.promptQuote,
                { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftPressed },
              ]}
            >
              <Text style={[typography.caption, { color: colors.accent, fontWeight: "700" }]}>
                {prompt.question}
              </Text>
              <Text style={[typography.bodySmall, { color: colors.text, marginTop: 2 }]} numberOfLines={3}>
                “{prompt.answer}”
              </Text>
            </View>
          )}

          {/* Input */}
          <View
            style={[
              styles.inputWrapper,
              { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
            ]}
          >
            <TextInput
              style={[styles.input, { color: colors.text }]}
              placeholder={
                prompt
                  ? "Reply to their prompt..."
                  : `Say something thoughtful to ${targetName || "them"}...`
              }
              placeholderTextColor={colors.textTertiary}
              value={text}
              onChangeText={(val) => setText(val.slice(0, MAX_INTRO_LENGTH))}
              multiline
              maxLength={MAX_INTRO_LENGTH}
              autoFocus
            />
            <Text style={[typography.caption, styles.counter, { color: colors.textTertiary }]}>
              {text.length}/{MAX_INTRO_LENGTH}
            </Text>
          </View>

          {/* Actions */}
          <View style={styles.actions}>
            <Pressable
              style={[
                styles.superLikeBtn,
                {
                  borderColor: colors.info,
                  backgroundColor: colors.surfaceAlt,
                  opacity: canSend ? 1 : 0.5,
                },
              ]}
              onPress={() => handleSend("super_like")}
              disabled={!canSend}
              accessibilityRole="button"
              accessibilityLabel="Send intro with Super Like"
            >
              {submitting === "super_like" ? (
                <ActivityIndicator size="small" color={colors.info} />
              ) : (
                <>
                  <Ionicons name="star" size={16} color={colors.info} />
                  <Text style={[typography.button, { color: colors.info }]}>Super Like</Text>
                </>
              )}
            </Pressable>

            <Pressable
              style={[
                styles.likeBtn,
                {
                  backgroundColor: colors.accent,
                  opacity: canSend ? 1 : 0.5,
                },
              ]}
              onPress={() => handleSend("like")}
              disabled={!canSend}
              accessibilityRole="button"
              accessibilityLabel="Send intro with Like"
            >
              {submitting === "like" ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Ionicons name="heart" size={16} color="#fff" />
                  <Text style={[typography.button, { color: "#fff" }]}>Send Intro</Text>
                </>
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    padding: spacing.lg,
  },
  sheet: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.lg,
    gap: spacing.md,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  recipientRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    flex: 1,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: radius.full,
  },
  recipientText: {
    flex: 1,
    gap: 2,
  },
  closeBtn: {
    padding: 4,
  },
  promptQuote: {
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  inputWrapper: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.md,
    minHeight: 110,
  },
  input: {
    ...typography.body,
    minHeight: 72,
    textAlignVertical: "top",
  },
  counter: {
    alignSelf: "flex-end",
    marginTop: spacing.xs,
  },
  actions: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  superLikeBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  likeBtn: {
    flex: 1.4,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
});
