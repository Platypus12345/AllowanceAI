// The assistant, backed by v2 /api/assistant/ask (RAG over the user's own transactions).
//
// Two behaviours are carried over from the web panel deliberately, because without them
// the screen makes claims it cannot support:
//
//  * It asks /api/assistant/status first. When no assistant is configured the screen
//    says so instead of offering an input box that can only ever fail. The v1 header
//    said "Online" unconditionally — a status indicator that is a decoration.
//
//  * Answers show their citations, and an ungrounded answer is labelled above the text
//    rather than hidden. An assistant that quotes a figure from nowhere, in an app
//    about money, is the one case the user most needs to be told about.

import { useCallback, useEffect, useState, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { MaterialIcons } from '@expo/vector-icons';
import * as v2 from '@/src/api/v2Client';
import type { AssistantCitation } from '@/src/api/v2Client';
import { Colors, Fonts } from '@/constants/theme';
import TopAppBar, { useTopBarHeight } from '@/components/TopAppBar';

type Msg = {
  id: string;
  role: 'user' | 'ai';
  text: string;
  citations?: AssistantCitation[];
  ungrounded?: (string | number)[];
  failed?: boolean;
};

const QUICK_PROMPTS = [
  'Can I eat out today?',
  'How much can I spend?',
  'Am I on budget?',
  'Savings tips',
];

export default function AIScreen() {
  const tabBarHeight = useBottomTabBarHeight();
  // Measured, not guessed: the bar is its content plus the status-bar inset.
  const topBar = useTopBarHeight();
  const scrollViewRef = useRef<ScrollView>(null);
  const [messages, setMessages] = useState<Msg[]>([
    {
      id: '0',
      role: 'ai',
      text: 'Ask anything about your spending. Answers come from your own transactions, and totals are read from the database rather than estimated.',
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  // null while the status check is in flight — distinct from a result, so the screen
  // does not flash "unavailable" before it knows.
  const [status, setStatus] = useState<v2.AssistantStatus | null>(null);

  const checkStatus = useCallback(async () => {
    setStatus(null);
    setStatus(await v2.assistantStatus());
  }, []);

  useEffect(() => {
    let alive = true;
    void v2.assistantStatus().then((s) => {
      if (alive) setStatus(s);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Only a definite "the server has no assistant" disables the box. An unreachable
  // server must NOT, because the free tier sleeps and the question the user sends is
  // what surfaces the actual error -- see assistantStatus().
  const blocked = status?.state === 'unconfigured';

  const send = useCallback(
    async (text: string) => {
      const q = text.trim();
      if (!q || sending) return;

      const userMsg: Msg = { id: String(Date.now()), role: 'user', text: q };
      setMessages((m) => [...m, userMsg]);
      setInput('');
      setSending(true);

      try {
        const res = await v2.assistantAsk(q);
        setMessages((m) => [
          ...m,
          {
            id: String(Date.now() + 1),
            role: 'ai',
            text: res.answer,
            citations: res.citations,
            ungrounded: res.ungrounded_numbers,
          },
        ]);
      } catch (e: unknown) {
        // The server's own reason, when it gave one. "Having trouble connecting to the
        // brain" was shown for a missing API key, a cold service and a malformed
        // question alike, and only one of those is worth waiting out.
        const ax = e as { response?: { data?: { error?: string } } };
        setMessages((m) => [
          ...m,
          {
            id: String(Date.now() + 2),
            role: 'ai',
            failed: true,
            text:
              ax.response?.data?.error ||
              'Could not reach the assistant. The AI service may still be waking up.',
          },
        ]);
      } finally {
        setSending(false);
        setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 100);
      }
    },
    [sending]
  );

  return (
    <SafeAreaView edges={['left', 'right']} style={{ flex: 1 }}>
      <TopAppBar />
      <View style={{ flex: 1, paddingTop: topBar }}>
        {/* Chat Header */}
        <View style={styles.chatHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={styles.aiAvatar}>
              <MaterialIcons name="smart-toy" size={20} color={Colors.primary} />
              <View
                style={[
                  styles.onlineStatus,
                  status?.state !== 'configured' && { backgroundColor: Colors.outline },
                ]}
              />
            </View>
            <View>
              <Text style={styles.headerTitle}>AI Assistant</Text>
              {/* The subtitle is the retry affordance when the server could not be
                  reached, because that is the state the text itself offers to fix. */}
              <Text
                onPress={status?.state === 'unreachable' ? () => void checkStatus() : undefined}
                suppressHighlighting={status?.state !== 'unreachable'}
                style={[
                  styles.headerSubtitle,
                  status != null && status.state !== 'configured' && { color: Colors.error },
                ]}
              >
                {status === null
                  ? 'Checking…'
                  : status.state === 'configured'
                    ? 'Online'
                    : status.state === 'unconfigured'
                      ? 'Not configured on the server'
                      : status.reason}
              </Text>
            </View>
          </View>
        </View>

        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={0}
        >
          <ScrollView
            ref={scrollViewRef}
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: 20 }}
            showsVerticalScrollIndicator={false}
            onContentSizeChange={() => scrollViewRef.current?.scrollToEnd({ animated: true })}
          >
            {messages.map((msg) => (
              <View
                key={msg.id}
                style={[
                  styles.messageRow,
                  msg.role === 'user' ? { justifyContent: 'flex-end' } : { justifyContent: 'flex-start' }
                ]}
              >
                {msg.role === 'ai' && (
                  <View style={[styles.msgAvatar, { backgroundColor: `${Colors.secondary}20` }]}>
                    <MaterialIcons name="smart-toy" size={16} color={Colors.secondary} />
                  </View>
                )}
                <View
                  style={[
                    styles.messageBubble,
                    msg.role === 'user'
                      ? { backgroundColor: `${Colors.primary}20`, borderBottomRightRadius: 0 }
                      : { backgroundColor: `${Colors.secondary}15`, borderBottomLeftRadius: 0 }
                  ]}
                >
                  {/* Above the answer, never instead of it. A figure the model
                      produced that was in neither the facts nor the retrieved rows is
                      the single case the user most needs flagged — and hiding the
                      answer would remove their chance to judge it. */}
                  {msg.ungrounded?.length ? (
                    <View style={styles.ungroundedNotice}>
                      <MaterialIcons name="warning" size={14} color={Colors.error} />
                      <Text style={styles.ungroundedText}>
                        Mentions {msg.ungrounded.join(', ')}, which did not come from your
                        transactions. Check it before relying on it.
                      </Text>
                    </View>
                  ) : null}

                  <Text style={[
                    styles.messageText,
                    { color: msg.failed ? Colors.error : Colors.onSurface }
                  ]}>
                    {msg.text}
                  </Text>

                  {msg.citations?.length ? (
                    <View style={styles.citations}>
                      <Text style={styles.citationsLabel}>Based on these transactions</Text>
                      {msg.citations.map((c, i) => (
                        <Text key={`${c.source_id || 'row'}-${i}`} style={styles.citationItem}>
                          • {c.text}
                        </Text>
                      ))}
                    </View>
                  ) : null}
                </View>
                {msg.role === 'user' && (
                  <View style={[styles.msgAvatar, { backgroundColor: `${Colors.primary}20` }]}>
                    <MaterialIcons name="person" size={16} color={Colors.primary} />
                  </View>
                )}
              </View>
            ))}
            {sending && (
              <View style={styles.typingIndicator}>
                <ActivityIndicator color={Colors.secondary} size="small" />
                <Text style={styles.typingText}>Thinking...</Text>
              </View>
            )}
          </ScrollView>

          {/* Bottom Section */}
          <View style={{ paddingHorizontal: 20, paddingBottom: tabBarHeight + 100 }}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginBottom: 16 }}>
              {QUICK_PROMPTS.map((prompt) => (
                <TouchableOpacity
                  key={prompt}
                  onPress={() => send(prompt)}
                  style={styles.quickPrompt}
                >
                  <Text style={styles.quickPromptText}>{prompt}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <View style={styles.inputContainer}>
              <View style={styles.inputBlur}>
                <TextInput
                  value={input}
                  onChangeText={setInput}
                  placeholder="Ask about your finances..."
                  placeholderTextColor={Colors.onSurfaceVariant}
                  style={styles.textInput}
                  editable={!sending && !blocked}
                  onSubmitEditing={() => send(input)}
                />
                <TouchableOpacity
                  disabled={sending || !input.trim() || blocked}
                  onPress={() => send(input)}
                  style={[
                    styles.sendButton,
                    {
                      opacity:
                        sending || !input.trim() || blocked ? 0.5 : 1,
                    },
                  ]}
                >
                  <MaterialIcons name="send" size={20} color={Colors.onPrimary} />
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  chatHeader: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(13,13,13,0.06)',
  },
  aiAvatar: {
    width: 40,
    height: 40,
    borderRadius: 0,
    backgroundColor: 'rgba(128, 131, 255, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  onlineStatus: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 12,
    height: 12,
    borderRadius: 0,
    backgroundColor: Colors.secondary,
    borderWidth: 2,
    borderColor: Colors.background,
  },
  headerTitle: {
    fontSize: 16,
    fontFamily: Fonts.plusExtraBold,
    color: Colors.onSurface,
  },
  headerSubtitle: {
    fontSize: 10,
    fontFamily: Fonts.plusBold,
    color: Colors.secondary,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  messageRow: {
    flexDirection: 'row',
    marginBottom: 20,
    alignItems: 'flex-end',
    gap: 8,
  },
  msgAvatar: {
    width: 32,
    height: 32,
    borderRadius: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  messageBubble: {
    maxWidth: '75%',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 0,
    borderWidth: 2,
    borderColor: 'rgba(13,13,13,0.06)',
  },
  ungroundedNotice: {
    flexDirection: 'row',
    gap: 6,
    alignItems: 'flex-start',
    marginBottom: 8,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(13,13,13,0.10)',
  },
  ungroundedText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 15,
    fontFamily: Fonts.plusBold,
    color: Colors.error,
  },
  citations: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(13,13,13,0.10)',
  },
  citationsLabel: {
    fontSize: 10,
    fontFamily: Fonts.plusBold,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    color: Colors.onSurfaceVariant,
    marginBottom: 4,
  },
  citationItem: {
    fontSize: 11,
    lineHeight: 16,
    fontFamily: Fonts.plus,
    color: Colors.onSurfaceVariant,
  },
  messageText: {
    fontSize: 15,
    fontFamily: Fonts.plus,
    lineHeight: 22,
  },
  typingIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 20,
  },
  typingText: {
    color: Colors.onSurfaceVariant,
    fontSize: 13,
    fontFamily: Fonts.plus,
  },
  quickPrompt: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 0,
    backgroundColor: 'rgba(68, 226, 205, 0.1)',
    borderWidth: 2,
    borderColor: 'rgba(68, 226, 205, 0.2)',
  },
  quickPromptText: {
    color: Colors.secondary,
    fontFamily: Fonts.plusBold,
    fontSize: 13,
  },
  inputContainer: {
    borderRadius: 0,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'rgba(13,13,13,0.10)',
  },
  inputBlur: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  textInput: {
    flex: 1,
    height: 48,
    paddingHorizontal: 12,
    color: Colors.onSurface,
    fontFamily: Fonts.plus,
    fontSize: 15,
  },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: 0,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
