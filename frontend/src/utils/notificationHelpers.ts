import { Ionicons } from "@expo/vector-icons";
import { AppNotification } from "@/services/notificationService";

export interface NotificationDetails {
  user: string;
  actionText: string;
  icon: keyof typeof Ionicons.glyphMap;
  badgeBg: string;
  actionButtonLabel: string;
  actionButtonType: "primary" | "secondary" | "outline";
}

export function getNotificationDetails(item: AppNotification): NotificationDetails {
  const user = item.fromUser?.username || "Someone";
  switch (item.type) {
    case "match":
      return {
        user,
        actionText: "matched with you! Send a message to break the ice.",
        icon: "sparkles",
        badgeBg: "#10b981", // vibrant emerald
        actionButtonLabel: "Message",
        actionButtonType: "primary",
      };
    case "like":
      return {
        user,
        actionText: "liked your profile. Tap to see who's interested in you.",
        icon: "heart",
        badgeBg: "#e63946", // brand crimson
        actionButtonLabel: "View",
        actionButtonType: "outline",
      };
    case "missed_call":
      return {
        user,
        actionText: `called you (Missed ${item.callType === "video" ? "video" : "audio"} call).`,
        icon: item.callType === "video" ? "videocam" : "call",
        badgeBg: "#ff4b6e",
        actionButtonLabel: "Call back",
        actionButtonType: "secondary",
      };
    case "favorite":
      return {
        user,
        actionText: "added you to their favorites list.",
        icon: "star",
        badgeBg: "#f59e0b", // warm amber
        actionButtonLabel: "View",
        actionButtonType: "outline",
      };
    default:
      return {
        user,
        actionText: "sent you a notification.",
        icon: "notifications",
        badgeBg: "#6b7280",
        actionButtonLabel: "View",
        actionButtonType: "outline",
      };
  }
}
