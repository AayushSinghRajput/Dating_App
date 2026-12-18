import { useLocalSearchParams, useRouter } from "expo-router";
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  Keyboard,
} from "react-native";
import { Image as ExpoImage } from "expo-image";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import EmojiPicker from "@/src/components/chat/EmojiPicker";
import Toast from "react-native-toast-message";
import * as ImagePicker from "expo-image-picker";
import {
  Message,
  getCachedMessagesByChatId,
  getMessagesByChatId,
  sendMessageApi,
  sendVoiceMessageApi,
  sendMediaMessageApi,
  deleteMessageApi,
  markChatRead,
} from "@/services/chatService";
import { getCurrentUserId } from "@/services/apiClient";
import { unmatchUser } from "@/services/matchService";
import { blockUserApi } from "@/services/profileService";
import { reportUserApi } from "@/services/reportService";
import { showReportReasonPicker } from "@/src/utils/reportFlow";
import { showActionSheet } from "@/src/components/GlobalActionSheet";
import { shareMyLocation } from "@/src/utils/safety";
import { setActiveChatId } from "@/src/utils/activeChat";
import { socket, connectSocket, joinRoom, emitTyping, emitStopTyping } from "../../../utils/socket";
import { useCall } from "@/contexts/CallContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useChatNotifications } from "@/contexts/ChatNotificationContext";
import { buildListData, formatClockTime } from "../../../src/components/chat/chatListHelpers";
import MessageBubble from "../../../src/components/chat/MessageBubble";
import CallLogRow from "../../../src/components/chat/CallLogRow";
import DateSeparator from "../../../src/components/chat/DateSeparator";
import { useVoiceRecorder } from "../../../src/hooks/useVoiceRecorder";

export default function ChatDetail() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const { chatId, name, avatar, otherUserId, prefill } = params as {
    chatId: string;
    name: string;
    avatar: string;
    otherUserId: string;
    prefill?: string;
  };
  const { startCall } = useCall();
  const { colors } = useTheme();
  const { refresh: refreshUnreadChats } = useChatNotifications();

  const initialCachedMessages = useMemo(
    () => getCachedMessagesByChatId(chatId),
    [chatId]
  );
  const [messages, setMessages] = useState<Message[]>(() =>
    initialCachedMessages ? initialCachedMessages.slice().reverse() : []
  );
  const [input, setInput] = useState(prefill || "");
  const [loading, setLoading] = useState(!initialCachedMessages);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [isOtherTyping, setIsOtherTyping] = useState(false);
  const [isOtherOnline, setIsOtherOnline] = useState(false);
  const currentUserIdRef = useRef<string | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const targetUserId =
    otherUserId ||
    messages.find((m) => !m.fromMe && m.sender?._id)?.sender?._id ||
    "";
  const targetName =
    name ||
    messages.find((m) => !m.fromMe && m.senderName)?.senderName ||
    "User";
  const targetAvatar =
    avatar ||
    messages.find((m) => !m.fromMe && m.senderAvatar)?.senderAvatar ||
    "";

  // Calls unlock only after both matched users have exchanged at least one
  // real message (enforced on the server too via canUsersCall).
  const canCall = useMemo(() => {
    const realMessages = messages.filter(
      (m) => !m.deleted && (!m.type || m.type !== "call"),
    );
    const hasMine = realMessages.some((m) => m.fromMe);
    const hasTheirs = realMessages.some((m) => !m.fromMe);
    return hasMine && hasTheirs;
  }, [messages]);

  const handleStartCall = (type: "audio" | "video") => {
    if (!canCall) {
      Toast.show({
        type: "info",
        text1: "Calls unlock after a reply",
        text2: "Exchange at least one message each to unlock audio & video calls.",
      });
      return;
    }
    startCall(targetUserId, chatId, type, targetName, targetAvatar);
  };

  // While this screen is open, the global chat-notification listener skips
  // toasting for messages that belong to this exact conversation.
  useEffect(() => {
    setActiveChatId(chatId);
    return () => setActiveChatId(null);
  }, [chatId]);

  // Fetch messages (backend returns oldest-first; reverse to newest-first for the inverted list)
  useEffect(() => {
    const fetchMessages = async () => {
      try {
        const [messagesData, userId] = await Promise.all([
          getMessagesByChatId(chatId, true),
          getCurrentUserId(),
        ]);
        currentUserIdRef.current = userId;
        setMessages(messagesData.slice().reverse());
      } catch (error) {
        console.error("Failed to fetch messages:", error);
      } finally {
        setLoading(false);
      }

      markChatRead(chatId)
        .then(refreshUnreadChats)
        .catch((err) => console.error("Failed to mark chat read:", err));
    };
    fetchMessages();
  }, [chatId, refreshUnreadChats]);

  const navigateBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/(tabs)/chat");
    }
  }, [router]);

  // Socket setup
  useEffect(() => {
    connectSocket();
    joinRoom(chatId);

    const handleNewMessage = (raw: any) => {
      const normalized: Message = {
        id: raw.id || raw._id,
        text: raw.text,
        fromMe: raw.sender?._id === currentUserIdRef.current,
        createdAt: raw.createdAt,
        timestamp: new Date(raw.createdAt).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
        senderName: raw.sender?.username,
        senderAvatar: raw.sender?.profileImage || "",
        chat: raw.chat,
        type: raw.type || "text",
        call: raw.call,
        audio: raw.audio,
        media: raw.media,
      };
      setMessages((prev) => {
        const allMessages = [normalized, ...prev];
        return allMessages.filter(
          (msg, index, self) =>
            index === self.findIndex((m) => m.id === msg.id),
        );
      });
    };

    socket.on("newMessage", handleNewMessage);

    socket.on("messagesRead", ({ chatId: readChatId, userId }) => {
      setMessages((prev) =>
        prev.map((msg) =>
          msg.chat === readChatId && msg.sender?._id !== userId
            ? { ...msg, read: true }
            : msg,
        ),
      );
    });

    const handleUnmatched = ({ byUserId }: { byUserId: string }) => {
      if (byUserId !== otherUserId) return;
      Toast.show({ type: "info", text1: `${name || "This user"} unmatched with you` });
      navigateBack();
    };
    socket.on("unmatched", handleUnmatched);

    const handleOnlineUsers = (ids: string[]) => {
      const set = new Set((ids || []).map((id) => String(id)));
      if (otherUserId && set.has(String(otherUserId))) {
        setIsOtherOnline(true);
      }
    };

    const handleUserOnline = ({ userId }: { userId: string }) => {
      if (otherUserId && String(userId) === String(otherUserId)) {
        setIsOtherOnline(true);
      }
    };

    const handleUserOffline = ({ userId }: { userId: string }) => {
      if (otherUserId && String(userId) === String(otherUserId)) {
        setIsOtherOnline(false);
      }
    };

    socket.on("onlineUsers", handleOnlineUsers);
    socket.on("userOnline", handleUserOnline);
    socket.on("userOffline", handleUserOffline);

    if (socket.connected) {
      socket.emit("getOnlineUsers");
    }

    const handleUserTyping = ({ chatId: tChatId, userId }: { chatId: string; userId: string }) => {
      if (tChatId === chatId && userId === otherUserId) setIsOtherTyping(true);
    };
    const handleUserStoppedTyping = ({ chatId: tChatId, userId }: { chatId: string; userId: string }) => {
      if (tChatId === chatId && userId === otherUserId) setIsOtherTyping(false);
    };
    socket.on("userTyping", handleUserTyping);
    socket.on("userStoppedTyping", handleUserStoppedTyping);

    const handleMessageDeleted = ({
      messageId,
      mode,
    }: {
      messageId: string;
      mode: "me" | "everyone";
    }) => {
      if (mode === "everyone") {
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === messageId
              ? { ...msg, deleted: true, text: "", media: undefined, audio: undefined }
              : msg,
          ),
        );
      } else {
        setMessages((prev) => prev.filter((msg) => msg.id !== messageId));
      }
    };
    socket.on("messageDeleted", handleMessageDeleted);

    return () => {
      socket.off("newMessage", handleNewMessage);
      socket.off("messagesRead");
      socket.off("unmatched", handleUnmatched);
      socket.off("onlineUsers", handleOnlineUsers);
      socket.off("userOnline", handleUserOnline);
      socket.off("userOffline", handleUserOffline);
      socket.off("userTyping", handleUserTyping);
      socket.off("userStoppedTyping", handleUserStoppedTyping);
      socket.off("messageDeleted", handleMessageDeleted);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      emitStopTyping(chatId);
    };
  }, [chatId, name, otherUserId, router, navigateBack]);

  const handleBack = () => navigateBack();

  const handleUnmatch = () => {
    Alert.alert(
      "Unmatch",
      `Unmatch with ${name || "this user"}? This deletes your conversation and can't be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Unmatch",
          style: "destructive",
          onPress: async () => {
            try {
              await unmatchUser(otherUserId);
              navigateBack();
            } catch (error: any) {
              Toast.show({
                type: "error",
                text1: "Failed to unmatch",
                text2: error.message,
              });
            }
          },
        },
      ],
    );
  };

  const handleBlock = () => {
    Alert.alert(
      "Block User",
      `Block ${name || "this user"}? They won't be able to see your profile, message you, or call you. Your conversation will be deleted.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Block",
          style: "destructive",
          onPress: async () => {
            try {
              await blockUserApi(otherUserId);
              navigateBack();
            } catch (error: any) {
              Toast.show({
                type: "error",
                text1: "Failed to block user",
                text2: error.message,
              });
            }
          },
        },
      ],
    );
  };

  const handleReport = () => {
    showReportReasonPicker(name || "this user", async (reason) => {
      try {
        await reportUserApi(otherUserId, reason);
        Toast.show({ type: "success", text1: "Report submitted" });
        navigateBack();
      } catch (error: any) {
        Toast.show({ type: "error", text1: "Failed to submit report", text2: error.message });
      }
    });
  };

  const handleShareLocation = async () => {
    try {
      await shareMyLocation();
    } catch (error: any) {
      Toast.show({ type: "error", text1: "Couldn't share location", text2: error.message });
    }
  };

  const handleChatOptions = () => {
    showActionSheet({
      title: name || "Chat options",
      options: [
        { label: "Share My Location", onPress: handleShareLocation },
        { label: "Report", destructive: true, onPress: handleReport },
        { label: "Block", destructive: true, onPress: handleBlock },
        { label: "Unmatch", destructive: true, onPress: handleUnmatch },
      ],
    });
  };

  const runDeleteMessage = async (message: Message, mode: "me" | "everyone") => {
    const previous = messages;
    if (mode === "everyone") {
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === message.id
            ? { ...msg, deleted: true, text: "", media: undefined, audio: undefined }
            : msg,
        ),
      );
    } else {
      setMessages((prev) => prev.filter((msg) => msg.id !== message.id));
    }

    try {
      await deleteMessageApi(message.id, mode);
    } catch (error: any) {
      setMessages(previous);
      Toast.show({ type: "error", text1: "Failed to delete message", text2: error.message });
    }
  };

  const handleLongPressMessage = (message: Message) => {
    const options = message.fromMe
      ? [
          { label: "Delete for me", destructive: true, onPress: () => runDeleteMessage(message, "me") },
          {
            label: "Delete for everyone",
            destructive: true,
            onPress: () => runDeleteMessage(message, "everyone"),
          },
        ]
      : [
          { label: "Delete for me", destructive: true, onPress: () => runDeleteMessage(message, "me") },
        ];

    showActionSheet({ title: "Message options", options });
  };

  const handleInputChange = (text: string) => {
    setInput(text);

    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);

    if (text.trim()) {
      emitTyping(chatId);
      typingTimeoutRef.current = setTimeout(() => {
        emitStopTyping(chatId);
      }, 2000);
    } else {
      emitStopTyping(chatId);
    }
  };

  const toggleEmojiPicker = () => {
    if (showEmojiPicker) {
      setShowEmojiPicker(false);
    } else {
      Keyboard.dismiss();
      setShowEmojiPicker(true);
    }
  };

  const handleEmojiBackspace = () => {
    setInput((prev) => {
      if (!prev) return "";
      const chars = Array.from(prev);
      chars.pop();
      return chars.join("");
    });
  };

  // Confirms an optimistically-sent message with its real server id, and
  // also removes any entry already present under that real id — the socket
  // broadcast for this same message can arrive before this REST/upload
  // response does (routine for voice messages, since the upload itself
  // takes longer than the socket round-trip), so without this both copies
  // would survive and collide on the same React key.
  const confirmMessage = (tempId: string, confirmed: Message) => {
    setMessages((prev) => {
      const withoutStaleEntries = prev.filter(
        (msg) => msg.id !== tempId && msg.id !== confirmed.id,
      );
      return [confirmed, ...withoutStaleEntries];
    });
  };

  const sendMessage = async () => {
    if (!input.trim()) return;

    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    emitStopTyping(chatId);

    const tempId = `temp-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const newMessage: Message = {
      id: tempId,
      text: input,
      fromMe: true,
      createdAt: new Date().toISOString(),
      timestamp: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
      senderName: "You",
      senderAvatar: "", // temporary empty
      failed: false,
    };

    // Optimistically add message
    setMessages((prev) => [newMessage, ...prev]);
    setInput("");

    try {
      const savedMessage = await sendMessageApi(chatId, newMessage.text);
      if (!savedMessage) throw new Error("No response from server");

      // Replace temp message with saved message (the server also broadcasts this
      // over the socket to the other participant; our own copy is deduped by id)
      confirmMessage(tempId, {
        id: savedMessage._id,
        text: savedMessage.text,
        fromMe: true,
        createdAt: savedMessage.createdAt,
        timestamp: new Date(savedMessage.createdAt).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
        senderName: savedMessage.sender.username,
        senderAvatar: savedMessage.sender.profileImage || "",
        failed: false,
      });
    } catch (error) {
      console.error("Failed to send message:", error);
      setMessages((prev) =>
        prev.map((msg) => (msg.id === tempId ? { ...msg, failed: true } : msg)),
      );
    }
  };

  const retrySendMessage = async (failedMessage: Message) => {
    setMessages((prev) =>
      prev.map((msg) =>
        msg.id === failedMessage.id
          ? { ...msg, failed: false, retrying: true }
          : msg,
      ),
    );

    try {
      const isVoice = failedMessage.type === "audio" && failedMessage.audio;
      const savedMessage = isVoice
        ? await sendVoiceMessageApi(
            chatId,
            failedMessage.audio!.url,
            failedMessage.audio!.duration,
          )
        : await sendMessageApi(chatId, failedMessage.text);
      if (!savedMessage) throw new Error("No response from server");

      confirmMessage(failedMessage.id, {
        id: savedMessage._id,
        text: savedMessage.text || "",
        fromMe: true,
        type: isVoice ? "audio" : "text",
        audio: isVoice ? savedMessage.audio : undefined,
        createdAt: savedMessage.createdAt,
        timestamp: new Date(savedMessage.createdAt).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
        senderName: savedMessage.sender.username,
        senderAvatar: savedMessage.sender.profileImage || "",
        failed: false,
      });
    } catch (error) {
      console.error("Retry failed:", error);
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === failedMessage.id
            ? { ...msg, failed: true, retrying: false }
            : msg,
        ),
      );
    }
  };

  const handleRecordingComplete = async (uri: string, durationSec: number) => {
    const tempId = `temp-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const optimistic: Message = {
      id: tempId,
      text: "",
      fromMe: true,
      type: "audio",
      audio: { url: uri, duration: durationSec },
      createdAt: new Date().toISOString(),
      timestamp: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
      senderName: "You",
      failed: false,
    };
    setMessages((prev) => [optimistic, ...prev]);

    try {
      const saved = await sendVoiceMessageApi(chatId, uri, durationSec);
      confirmMessage(tempId, {
        id: saved._id,
        text: "",
        fromMe: true,
        type: "audio",
        audio: saved.audio,
        createdAt: saved.createdAt,
        timestamp: new Date(saved.createdAt).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
        senderName: saved.sender?.username,
        senderAvatar: saved.sender?.profileImage || "",
        failed: false,
      });
    } catch (err) {
      console.error("Failed to send voice message:", err);
      setMessages((prev) =>
        prev.map((msg) => (msg.id === tempId ? { ...msg, failed: true } : msg)),
      );
    }
  };

  const handleMediaSelected = async (
    uri: string,
    mediaType: "image" | "video",
    mimeType: string,
  ) => {
    const tempId = `temp-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const optimistic: Message = {
      id: tempId,
      text: "",
      fromMe: true,
      type: mediaType,
      media: { url: uri },
      createdAt: new Date().toISOString(),
      timestamp: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
      senderName: "You",
      failed: false,
    };
    setMessages((prev) => [optimistic, ...prev]);

    try {
      const saved = await sendMediaMessageApi(chatId, uri, mimeType);
      confirmMessage(tempId, {
        id: saved._id,
        text: "",
        fromMe: true,
        type: saved.type,
        media: saved.media,
        createdAt: saved.createdAt,
        timestamp: new Date(saved.createdAt).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
        senderName: saved.sender?.username,
        senderAvatar: saved.sender?.profileImage || "",
        failed: false,
      });
    } catch (err) {
      console.error("Failed to send media message:", err);
      setMessages((prev) =>
        prev.map((msg) => (msg.id === tempId ? { ...msg, failed: true } : msg)),
      );
    }
  };

  const handlePickMedia = async () => {
    const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permissionResult.granted) {
      Alert.alert("Permission Denied", "You need to allow photo & video access.");
      return;
    }
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images", "videos"],
        quality: 0.8,
      });
      if (result.canceled || !result.assets?.[0]) return;

      const asset = result.assets[0];
      const mediaType: "image" | "video" = asset.type === "video" ? "video" : "image";
      const mimeType = asset.mimeType || (mediaType === "video" ? "video/mp4" : "image/jpeg");
      handleMediaSelected(asset.uri, mediaType, mimeType);
    } catch {
      Toast.show({
        type: "error",
        text1: "Couldn't open photo picker",
        text2: "Your device or emulator doesn't have a photo picker app installed.",
      });
    }
  };

  const { isRecording, isCancelling, durationMillis, micResponderHandlers } =
    useVoiceRecorder(handleRecordingComplete);

  const listData = useMemo(() => buildListData(messages), [messages]);

  const renderItem = ({ item }: { item: ReturnType<typeof buildListData>[number] }) => {
    if (item.type === "separator") {
      return <DateSeparator label={item.label} />;
    }
    if (item.message.type === "call") {
      return <CallLogRow message={item.message} />;
    }
    return (
      <MessageBubble
        message={item.message}
        isFirstInGroup={item.isFirstInGroup}
        isLastInGroup={item.isLastInGroup}
        onRetry={retrySendMessage}
        onLongPress={handleLongPressMessage}
      />
    );
  };

  if (loading)
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Text style={{ color: colors.text }}>Loading...</Text>
      </View>
    );

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <KeyboardAvoidingView
        style={styles.keyboardAvoid}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 0}
      >
        {/* Header */}
        <View style={styles.header}>
          <Pressable style={styles.backButton} onPress={handleBack}>
            <Ionicons name="chevron-back" size={24} color={colors.text} />
          </Pressable>
          <View style={styles.profileSection}>
            <View style={styles.headerAvatarWrapper}>
              <ExpoImage
                source={{ uri: avatar }}
                style={styles.profileImage}
                cachePolicy="disk"
              />
              {isOtherOnline && (
                <View style={[styles.headerOnlineDot, { borderColor: colors.surface }]} />
              )}
            </View>
            <View style={{ flexShrink: 1, minWidth: 0 }}>
              <Text
                style={[styles.profileName, { color: colors.text }]}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {name}
              </Text>
              {isOtherTyping ? (
                <Text style={[styles.typingIndicator, { color: colors.accent }]}>
                  typing...
                </Text>
              ) : isOtherOnline ? (
                <Text style={[styles.onlineStatusText, { color: "#22c55e" }]}>
                  Online
                </Text>
              ) : null}
            </View>
          </View>
          <View style={styles.headerIcons}>
            <Pressable
              style={[styles.iconButton, !canCall && { opacity: 0.4 }]}
              onPress={() => handleStartCall("audio")}
              accessibilityRole="button"
              accessibilityLabel="Start audio call"
              accessibilityState={{ disabled: !canCall }}
            >
              <Ionicons name="call-outline" size={22} color={colors.accent} />
            </Pressable>
            <Pressable
              style={[styles.iconButton, !canCall && { opacity: 0.4 }]}
              onPress={() => handleStartCall("video")}
              accessibilityRole="button"
              accessibilityLabel="Start video call"
              accessibilityState={{ disabled: !canCall }}
            >
              <Ionicons
                name="videocam-outline"
                size={22}
                color={colors.accent}
              />
            </Pressable>
            <Pressable style={styles.iconButton} onPress={handleChatOptions}>
              <Ionicons
                name="ellipsis-vertical"
                size={20}
                color={colors.text}
              />
            </Pressable>
          </View>
        </View>

        {/* Messages */}
        <FlatList
          data={listData}
          keyExtractor={(item) => item.key}
          renderItem={renderItem}
          contentContainerStyle={styles.messagesContainer}
          inverted
          showsVerticalScrollIndicator={false}
        />

        {/* Input bar — WhatsApp style: rounded pill (emoji + text + attach)
            with a separate circular mic/send button floating outside it. */}
        <View style={styles.inputRow}>
          {isRecording ? (
            <View style={[styles.pill, { backgroundColor: colors.surfaceAlt }]}>
              <View style={styles.recordingBar}>
                <View style={styles.recordingDot} />
                <Text style={[styles.recordingDuration, { color: colors.text }]}>
                  {formatClockTime(durationMillis / 1000)}
                </Text>
                <Text
                  style={[
                    styles.recordingHint,
                    { color: isCancelling ? "#e05252" : colors.textTertiary },
                  ]}
                >
                  {isCancelling ? "Release to cancel" : "‹ Slide to cancel"}
                </Text>
              </View>
            </View>
          ) : (
            <View style={[styles.pill, { backgroundColor: colors.surfaceAlt }]}>
              <Pressable onPress={toggleEmojiPicker} style={styles.pillIconButton} hitSlop={6}>
                <Ionicons
                  name={showEmojiPicker ? "keypad-outline" : "happy-outline"}
                  size={24}
                  color={showEmojiPicker ? colors.accent : colors.textSecondary}
                />
              </Pressable>
              <TextInput
                style={[styles.pillInput, { color: colors.text }]}
                placeholder="Message"
                placeholderTextColor={colors.textTertiary}
                value={input}
                onChangeText={handleInputChange}
                onFocus={() => setShowEmojiPicker(false)}
                multiline
              />
              <Pressable onPress={handlePickMedia} style={styles.pillIconButton} hitSlop={6}>
                <Ionicons name="image-outline" size={22} color={colors.textSecondary} />
              </Pressable>
            </View>
          )}

          {input.trim() ? (
            <Pressable
              style={[styles.circleButton, { backgroundColor: colors.accent }]}
              onPress={sendMessage}
            >
              <Ionicons name="send" size={19} color="#fff" />
            </Pressable>
          ) : (
            <View
              {...micResponderHandlers}
              style={[
                styles.circleButton,
                {
                  backgroundColor: isCancelling
                    ? "#e05252"
                    : isRecording
                      ? colors.accent
                      : colors.textTertiary,
                },
              ]}
            >
              <Ionicons name="mic" size={20} color="#fff" />
            </View>
          )}
        </View>

        {showEmojiPicker && (
          <EmojiPicker
            onEmojiSelected={(emoji) => setInput((prev) => prev + emoji)}
            onBackspace={handleEmojiBackspace}
          />
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  keyboardAvoid: { flex: 1 },
  center: { flex: 1, justifyContent: "center", alignItems: "center" },
  header: { flexDirection: "row", alignItems: "center", padding: 10 },
  backButton: { padding: 4 },
  profileSection: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
    gap: 10,
  },
  headerAvatarWrapper: {
    position: "relative",
    flexShrink: 0,
  },
  profileImage: { width: 40, height: 40, borderRadius: 20, flexShrink: 0 },
  headerOnlineDot: {
    position: "absolute",
    bottom: -1,
    right: -1,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: "#22c55e",
    borderWidth: 2,
    zIndex: 2,
    elevation: 2,
  },
  profileName: { fontSize: 18, fontWeight: "600", flexShrink: 1 },
  typingIndicator: { fontSize: 12, fontWeight: "500", marginTop: 1 },
  onlineStatusText: { fontSize: 12, fontWeight: "600", marginTop: 1 },
  headerIcons: { flexDirection: "row", gap: 12, flexShrink: 0 },
  iconButton: { padding: 4 },
  messagesContainer: { paddingHorizontal: 12, paddingBottom: 10 },
  inputRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  pill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 24,
    paddingHorizontal: 6,
    minHeight: 44,
  },
  pillIconButton: { padding: 6 },
  pillInput: {
    flex: 1,
    fontSize: 16,
    paddingHorizontal: 6,
    paddingVertical: 8,
    maxHeight: 100,
  },
  recordingBar: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
  },
  recordingDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#e05252",
  },
  recordingDuration: {
    fontSize: 15,
    fontVariant: ["tabular-nums"],
    fontWeight: "600",
  },
  recordingHint: {
    flex: 1,
    textAlign: "right",
    fontSize: 13,
  },
  circleButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
});
