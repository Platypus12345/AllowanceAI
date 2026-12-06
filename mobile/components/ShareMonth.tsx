// "Show someone where the money went" — a read-only link to one month's report.
//
// The case this exists for: a student showing a parent what the allowance went on,
// without handing over the account. The link needs no login to view, which is the whole
// point and also the reason it is scoped as tightly as it is — one named month, an
// expiry, and revocable at any time.
//
// The token is shown ONCE, when the link is created. The server keeps only a SHA-256 of
// it, so there is no way to display it again later; a link the user did not send is
// replaced, not recovered. The UI has to say that rather than imply the link can be
// reopened from the list.

import { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Share,
  Alert,
  StyleSheet,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { MaterialIcons } from '@expo/vector-icons';
import * as v2 from '@/src/api/v2Client';
import { Colors, Fonts } from '@/constants/theme';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/**
 * "December 2026" from "2026-12".
 *
 * Built from a literal table rather than `toLocaleDateString`, on purpose. Hermes ships
 * a cut-down Intl and its support for the options form is not something to rely on in a
 * release APK — the failure modes are a silently wrong format ("12/1/2026") or a throw
 * inside render, and neither shows up in a dev-client test on a machine with full Intl.
 * There is also no date to get wrong here: the month is already a plain YYYY-MM string,
 * so parsing it into a Date only to format it back would add a timezone bug for nothing.
 */
function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return month;
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

export default function ShareMonth() {
  const month = v2.currentMonth();

  const [links, setLinks] = useState<v2.V2ShareLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  // The freshly minted URL, held in memory only for as long as this screen is open.
  const [freshUrl, setFreshUrl] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLinks(await v2.listShareLinks());
      setFailed(false);
    } catch (e) {
      console.error(e);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    setCreating(true);
    try {
      const link = await v2.createShareLink({ month, detail: 'summary' });
      const url = v2.shareUrlFor(link.token);
      setFreshUrl(url);
      void load();
      // Straight into the system share sheet — WhatsApp, messages, mail. This is the
      // step the feature exists for, so it should not need a second tap to reach.
      try {
        await Share.share({
          message: `Here's where my money went in ${monthLabel(month)}: ${url}`,
          url,
        });
      } catch {
        // The user dismissing the sheet is not an error, and the link is already made
        // and shown below either way.
      }
    } catch (e: unknown) {
      console.error(e);
      const ax = e as { response?: { data?: { error?: string } } };
      Alert.alert('Could not create link', ax.response?.data?.error || 'Try again in a moment.');
    } finally {
      setCreating(false);
    }
  };

  const shareAgain = async () => {
    if (!freshUrl) return;
    try {
      await Share.share({
        message: `Here's where my money went in ${monthLabel(month)}: ${freshUrl}`,
        url: freshUrl,
      });
    } catch {
      // Dismissing the sheet is not an error.
    }
  };

  const revoke = (link: v2.V2ShareLink) => {
    Alert.alert(
      'Turn off this link?',
      `Anyone holding the ${monthLabel(link.month)} link will stop being able to open it.`,
      [
        { text: 'Keep it on', style: 'cancel' },
        {
          text: 'Turn off',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await v2.revokeShareLink(link.id);
                setFreshUrl(null);
                void load();
              } catch (e) {
                console.error(e);
                Alert.alert('Could not turn it off', 'The link is still active. Try again.');
              }
            })();
          },
        },
      ]
    );
  };

  if (failed) return null;

  const active = links.filter((l) => !l.revokedAt && new Date(l.expiresAt) > new Date());

  return (
    <View style={{ marginTop: 24 }}>
      <Text style={styles.title}>Share a month</Text>
      <Text style={styles.note}>
        A read-only link to one month&apos;s summary. No login needed to open it, and you
        can turn it off whenever you like.
      </Text>

      <View style={styles.container}>
        <BlurView intensity={20} tint="dark" style={styles.blur}>
          {loading ? (
            <ActivityIndicator color={Colors.primary} style={{ marginVertical: 12 }} />
          ) : (
            <>
              <TouchableOpacity
                disabled={creating}
                onPress={create}
                style={[styles.primaryButton, creating && { opacity: 0.6 }]}
                accessibilityRole="button"
                accessibilityLabel={`Share ${monthLabel(month)}`}
              >
                {creating ? (
                  <ActivityIndicator color="white" />
                ) : (
                  <>
                    <MaterialIcons name="ios-share" size={16} color="white" />
                    <Text style={styles.primaryButtonText}>Share {monthLabel(month)}</Text>
                  </>
                )}
              </TouchableOpacity>

              {freshUrl ? (
                <View style={styles.freshBox}>
                  <Text style={styles.freshLabel}>Your link</Text>
                  <Text style={styles.freshUrl} numberOfLines={2} selectable>
                    {freshUrl}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                    <TouchableOpacity onPress={shareAgain} style={styles.ghostButton}>
                      <MaterialIcons name="ios-share" size={14} color={Colors.onSurface} />
                      <Text style={styles.ghostButtonText}>Send again</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.warnText}>
                    Keep this now — it is shown only once. The server stores only a hash of
                    it, so it cannot be looked up again.
                  </Text>
                </View>
              ) : null}

              {active.length > 0 ? (
                <View style={{ marginTop: 16 }}>
                  <Text style={styles.listLabel}>Active links</Text>
                  {active.map((link) => (
                    <View key={link.id} style={styles.linkRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.linkMonth}>{monthLabel(link.month)}</Text>
                        <Text style={styles.linkMeta}>
                          {link.viewCount === 0
                            ? 'Not opened yet'
                            : `Opened ${link.viewCount} ${link.viewCount === 1 ? 'time' : 'times'}`}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => revoke(link)}
                        style={styles.revokeButton}
                        accessibilityRole="button"
                        accessibilityLabel={`Turn off the ${monthLabel(link.month)} link`}
                      >
                        <Text style={styles.revokeText}>Turn off</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              ) : null}
            </>
          )}
        </BlurView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 18, fontFamily: Fonts.plusExtraBold, color: Colors.onSurface },
  note: {
    fontSize: 12,
    fontFamily: Fonts.plus,
    color: Colors.onSurfaceVariant,
    marginTop: 4,
    marginBottom: 14,
    lineHeight: 17,
  },
  container: {
    borderRadius: 28,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.05)',
  },
  blur: { padding: 16 },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.primary,
    borderRadius: 16,
    paddingVertical: 14,
  },
  primaryButtonText: { color: 'white', fontFamily: Fonts.plusBold, fontSize: 14 },
  freshBox: {
    marginTop: 16,
    padding: 14,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  freshLabel: {
    fontSize: 10,
    fontFamily: Fonts.plusBold,
    color: Colors.onSurfaceVariant,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 6,
  },
  freshUrl: { fontSize: 12, fontFamily: Fonts.space, color: Colors.primary },
  ghostButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  ghostButtonText: { color: Colors.onSurface, fontFamily: Fonts.plusBold, fontSize: 12 },
  warnText: {
    fontSize: 11,
    fontFamily: Fonts.plus,
    color: Colors.tertiary,
    marginTop: 10,
    lineHeight: 16,
  },
  listLabel: {
    fontSize: 10,
    fontFamily: Fonts.plusBold,
    color: Colors.onSurfaceVariant,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 8,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.05)',
  },
  linkMonth: { fontSize: 14, fontFamily: Fonts.plusBold, color: Colors.onSurface },
  linkMeta: { fontSize: 11, fontFamily: Fonts.plus, color: Colors.onSurfaceVariant, marginTop: 2 },
  revokeButton: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.06)' },
  revokeText: { fontSize: 12, fontFamily: Fonts.plusBold, color: Colors.error },
});
