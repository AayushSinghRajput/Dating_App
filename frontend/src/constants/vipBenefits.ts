import { Ionicons } from "@expo/vector-icons";

export interface VipBenefit {
  id: string;
  title: string;
  desc: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
}

export const VIP_BENEFITS: VipBenefit[] = [
  {
    id: "likes",
    title: "Unlimited Likes",
    desc: "Like as many profiles as you want with zero daily limits",
    icon: "infinite",
    color: "#e63946",
  },
  {
    id: "super_likes",
    title: "5 Free Super Likes Daily",
    desc: "Stand out with a glowing badge and notification on their feed",
    icon: "flash",
    color: "#0284c7",
  },
  {
    id: "boost",
    title: "1 Daily Profile Boost",
    desc: "Be the top profile in your area for 30 mins (up to 10x views)",
    icon: "rocket",
    color: "#8b5cf6",
  },
  {
    id: "rewind",
    title: "Unlimited Rewinds",
    desc: "Accidentally swiped left? Take it back anytime with one tap",
    icon: "arrow-undo",
    color: "#f59e0b",
  },
  {
    id: "ads",
    title: "Zero Ads & Interruptions",
    desc: "Pure, uninterrupted dating focused purely on chemistry",
    icon: "shield-checkmark",
    color: "#10b981",
  },
];
