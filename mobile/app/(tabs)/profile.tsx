// Profile. The identity and the money figures come from v2; a few rows still do not.
//
// `fetchGamificationStats` and `fetchUserProfile`/`putUserUpi` are v1 Mongoose routes
// with no v2 equivalent yet, so they are loaded with allSettled rather than Promise.all.
// Before this, one dead v1 route rejected the whole batch and the screen rendered as a
// permanent spinner — a user with no gamification row could not reach their own
// allowance or SMS settings. Level and UPI now degrade to defaults and everything v2
// backs still shows.
//
// Two controls here did nothing at all and now do what they look like they do: Log Out
// had no onPress, and Monthly Allowance had a chevron pointing at no destination.

import { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Platform, ActivityIndicator, StyleSheet, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useSMS } from '@/src/context/SMSContext';
import { formatINR } from '@/src/lib/formatINR';
import { fetchGamificationStats, fetchUserProfile, putUserUpi } from '@/src/api/budgetClient';
import Constants from 'expo-constants';
import * as v2 from '@/src/api/v2Client';
import { useAuth } from '@/src/context/AuthContext';
import { isValidUPI } from '@/src/utils/validation';
import { useToast } from '@/src/context/ToastContext';
import { Colors, Fonts } from '@/constants/theme';
import TopAppBar, { useTopBarHeight } from '@/components/TopAppBar';
import ShareMonth from '@/components/ShareMonth';

// The real shipped version, read from app.json -- not a hand-typed string that drifts.
const APP_VERSION = Constants.expoConfig?.version ?? '1.0.0';

export default function ProfileScreen() {
  const router = useRouter();
  const tabBarHeight = useBottomTabBarHeight();
  // Measured, not guessed: the bar is its content plus the status-bar inset.
  const topBar = useTopBarHeight();
  const { autoSmsEnabled, setAutoSmsEnabled } = useSMS();
  const { signOut } = useAuth();
  const [user, setUser] = useState<any>(null);
  const [allowance, setAllowance] = useState<number | null>(null);
  const [level, setLevel] = useState(1);
  const [levelTitle, setLevelTitle] = useState('Broke Freshman');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [upiId, setUpiId] = useState('');
  const [upiName, setUpiName] = useState('');
  const [editingUpi, setEditingUpi] = useState(false);
  const [editingAllowance, setEditingAllowance] = useState(false);
  const [allowanceDraft, setAllowanceDraft] = useState('');
  const [savingAllowance, setSavingAllowance] = useState(false);
  const toast = useToast();

  const load = useCallback(async () => {
    try {
      setLoadError(null);
      // v2 first, and on its own: this is the part that must work.
      const me = await v2.me();
      setAllowance(me.monthlyAllowance ?? me.allowance ?? null);

      // v1 extras, each allowed to fail without taking the screen down with it.
      const [gamiRes, profRes] = await Promise.allSettled([
        fetchGamificationStats(),
        fetchUserProfile(),
      ]);
      const gami = gamiRes.status === 'fulfilled' ? gamiRes.value : null;
      const prof: any = profRes.status === 'fulfilled' ? profRes.value : null;

      setUser({
        ...me,
        name: prof?.name ?? me.email?.split('@')[0] ?? 'User',
        badges: gami?.badges || [],
        upiId: prof?.upiId,
        upiName: prof?.upiName,
      });
      setUpiId(prof?.upiId || '');
      setUpiName(prof?.upiName || prof?.name || '');
      setLevel(gami?.level ?? 1);
      setLevelTitle(gami?.levelTitle ?? 'Broke Freshman');
    } catch (e: unknown) {
      console.error(e);
      setLoadError('Could not load your profile.');
    } finally {
      setLoading(false);
    }
  }, []);

  const saveAllowance = async () => {
    const n = parseFloat(allowanceDraft.replace(/,/g, ''));
    if (isNaN(n) || n <= 0) {
      toast({ message: 'Enter an amount greater than 0', type: 'warning' });
      return;
    }
    setSavingAllowance(true);
    try {
      await v2.setAllowance(n);
      setAllowance(n);
      setEditingAllowance(false);
      toast({ message: 'Allowance updated', type: 'success' });
    } catch (e: unknown) {
      const ax = e as { response?: { data?: { error?: string } } };
      toast({ message: ax.response?.data?.error || 'Could not save allowance', type: 'error' });
    } finally {
      setSavingAllowance(false);
    }
  };

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !user) {
    return (
      <View style={{ flex: 1, backgroundColor: Colors.background, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator color={Colors.primary} size="large" />
      </View>
    );
  }

  return (
    <SafeAreaView edges={['left', 'right']} style={{ flex: 1 }}>
      <TopAppBar />
      <ScrollView
        style={{ flex: 1, paddingTop: topBar }}
        contentContainerStyle={{ paddingBottom: tabBarHeight + 100 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Profile Hero */}
        <View style={styles.profileHero}>
           <View style={styles.avatarContainer}>
              <Text style={styles.avatarText}>{user?.name?.charAt(0).toUpperCase() || 'A'}</Text>
              <View style={styles.tierPill}>
                <Text style={styles.tierText}>LVL {level}</Text>
              </View>
           </View>
           <Text style={styles.userName}>{user?.name || 'User'}</Text>
           {loadError ? (
             <Text style={{ color: Colors.error, fontFamily: Fonts.plus, fontSize: 12, marginTop: 4 }}>
               {loadError}
             </Text>
           ) : null}
           <Text style={styles.userEmail}>{user?.email || 'user@example.com'}</Text>
           <Text style={[styles.userEmail, { marginTop: 8, color: Colors.secondary }]}>{levelTitle}</Text>
        </View>

        {/* Account Section */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Account Settings</Text>
          <View style={styles.card}>
            <View style={styles.cardBlur}>
              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => {
                  setAllowanceDraft(allowance != null ? String(allowance) : '');
                  setEditingAllowance((v) => !v);
                }}
              >
                <View style={[styles.menuIcon, { backgroundColor: `${Colors.primary}20` }]}>
                  <MaterialIcons name="account-balance-wallet" color={Colors.primary} size={20} />
                </View>
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={styles.menuTitle}>Monthly Allowance</Text>
                  <Text style={styles.menuValue}>
                    {allowance != null ? `₹${formatINR(allowance)}` : 'Not set — tap to set one'}
                  </Text>
                </View>
                <MaterialIcons
                  name={editingAllowance ? 'expand-less' : 'edit'}
                  color={Colors.onSurfaceVariant}
                  size={20}
                />
              </TouchableOpacity>
              {editingAllowance && (
                <View style={{ padding: 12 }}>
                  <TextInput
                    style={{ color: Colors.onSurface, fontFamily: Fonts.plus, backgroundColor: 'rgba(13,13,13,0.06)', borderRadius: 0, padding: 12, marginBottom: 8 }}
                    placeholder="12000"
                    placeholderTextColor={Colors.onSurfaceVariant}
                    value={allowanceDraft}
                    onChangeText={setAllowanceDraft}
                    keyboardType="decimal-pad"
                    autoFocus
                  />
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity
                      disabled={savingAllowance}
                      style={{ flex: 1, backgroundColor: Colors.primary, padding: 12, borderRadius: 0, alignItems: 'center', opacity: savingAllowance ? 0.6 : 1 }}
                      onPress={() => void saveAllowance()}
                    >
                      {savingAllowance ? (
                        <ActivityIndicator color={Colors.onPrimary} size="small" />
                      ) : (
                        <Text style={{ color: Colors.onPrimary, fontFamily: Fonts.plusBold }}>Save</Text>
                      )}
                    </TouchableOpacity>
                    <TouchableOpacity style={{ padding: 12 }} onPress={() => setEditingAllowance(false)}>
                      <Text style={{ color: Colors.onSurfaceVariant, fontFamily: Fonts.plusBold }}>Cancel</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Payment Details</Text>
          <View style={styles.card}>
            <View style={styles.cardBlur}>
              <TouchableOpacity style={styles.menuItem} onPress={() => setEditingUpi(true)}>
                <View style={[styles.menuIcon, { backgroundColor: `${Colors.secondary}20` }]}>
                  <MaterialIcons name="contactless" color={Colors.secondary} size={20} />
                </View>
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={styles.menuTitle}>Your UPI ID</Text>
                  <Text style={styles.menuSub}>{user?.upiId || 'Tap to add UPI ID'}</Text>
                </View>
                <MaterialIcons name={user?.upiId ? 'edit' : 'add'} color={Colors.onSurfaceVariant} size={20} />
              </TouchableOpacity>
              {editingUpi && (
                <View style={{ padding: 12 }}>
                  <TextInput
                    style={{ color: Colors.onSurface, fontFamily: Fonts.plus, backgroundColor: 'rgba(13,13,13,0.06)', borderRadius: 0, padding: 12, marginBottom: 8 }}
                    placeholder="yourname@okicici"
                    placeholderTextColor={Colors.onSurfaceVariant}
                    value={upiId}
                    onChangeText={setUpiId}
                    autoCapitalize="none"
                  />
                  <TextInput
                    style={{ color: Colors.onSurface, fontFamily: Fonts.plus, backgroundColor: 'rgba(13,13,13,0.06)', borderRadius: 0, padding: 12, marginBottom: 8 }}
                    placeholder="Display name"
                    placeholderTextColor={Colors.onSurfaceVariant}
                    value={upiName}
                    onChangeText={setUpiName}
                  />
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity
                      style={{ flex: 1, backgroundColor: Colors.primary, padding: 12, borderRadius: 0, alignItems: 'center' }}
                      onPress={async () => {
                        if (!isValidUPI(upiId)) {
                          toast({ message: 'Invalid UPI format', type: 'warning' });
                          return;
                        }
                        try {
                          await putUserUpi({ upiId, upiName });
                          toast({ message: 'UPI ID saved!', type: 'success' });
                          setEditingUpi(false);
                          load();
                        } catch {
                          toast({ message: 'Failed to save', type: 'error' });
                        }
                      }}
                    >
                      <Text style={{ color: Colors.onPrimary, fontFamily: Fonts.plusBold }}>Save</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={{ padding: 12 }} onPress={() => setEditingUpi(false)}>
                      <Text style={{ color: Colors.onSurfaceVariant, fontFamily: Fonts.plusBold }}>Cancel</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          </View>
        </View>

        {/* App Settings Section */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>App Settings</Text>
          <View style={styles.card}>
            <View style={styles.cardBlur}>
              {Platform.OS === 'android' && (
                <TouchableOpacity style={styles.menuItem} onPress={() => router.push('/sms-sync')}>
                  <View style={[styles.menuIcon, { backgroundColor: `${Colors.primaryContainer}20` }]}>
                    <MaterialIcons name="sms" color={Colors.primaryContainer} size={20} />
                  </View>
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={styles.menuTitle}>SMS Tracking Sync</Text>
                    <Text style={styles.menuSub}>{autoSmsEnabled ? 'Enabled' : 'Disabled'}</Text>
                  </View>
                  <MaterialIcons name="chevron-right" color={Colors.onSurfaceVariant} size={20} />
                </TouchableOpacity>
              )}

              <TouchableOpacity style={styles.menuItem} onPress={() => router.push('/help')}>
                <View style={[styles.menuIcon, { backgroundColor: `${Colors.primary}20` }]}>
                  <MaterialIcons name="help-outline" color={Colors.primary} size={20} />
                </View>
                <Text style={styles.menuTitle}>Help & Support</Text>
                <MaterialIcons name="chevron-right" color={Colors.onSurfaceVariant} size={20} />
              </TouchableOpacity>
            </View>
          </View>
        </View>

        <ShareMonth />

        {/* Logout */}

        <TouchableOpacity
          style={styles.logoutButton}
          onPress={() => {
            // AuthGate sends an unauthenticated app to /login, so clearing the session
            // is the whole action — no navigation call to keep in step with it.
            void signOut();
          }}
        >
          <MaterialIcons name="logout" color={Colors.error} size={20} />
          <Text style={styles.logoutText}>Log Out</Text>
        </TouchableOpacity>

        <Text style={styles.versionText}>{`AllowanceAI • v${APP_VERSION}`}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  profileHero: {
    alignItems: 'center',
    paddingVertical: 32,
  },
  avatarContainer: {
    width: 100,
    height: 100,
    borderRadius: 0,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
    position: 'relative',
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 10,
  },
  avatarText: {
    fontSize: 40,
    fontFamily: Fonts.plusExtraBold,
    color: Colors.onSurface,
  },
  tierPill: {
    position: 'absolute',
    bottom: -8,
    backgroundColor: Colors.secondary,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 0,
    borderWidth: 3,
    borderColor: Colors.background,
  },
  tierText: {
    color: Colors.onSurface,
    fontSize: 10,
    fontFamily: Fonts.plusBold,
    letterSpacing: 1,
  },
  userName: {
    fontSize: 24,
    fontFamily: Fonts.plusExtraBold,
    color: Colors.onSurface,
  },
  userEmail: {
    fontSize: 14,
    fontFamily: Fonts.plus,
    color: Colors.onSurfaceVariant,
    marginTop: 4,
  },
  section: {
    paddingHorizontal: 20,
    marginBottom: 24,
  },
  sectionLabel: {
    fontSize: 10,
    fontFamily: Fonts.plusBold,
    color: Colors.onSurfaceVariant,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 12,
    marginLeft: 4,
  },
  card: {
    borderRadius: 0,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'rgba(13,13,13,0.06)',
  },
  cardBlur: {
    padding: 8,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
  },
  menuIcon: {
    width: 44,
    height: 44,
    borderRadius: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuTitle: {
    flex: 1,
    marginLeft: 12,
    fontSize: 15,
    fontFamily: Fonts.plusBold,
    color: Colors.onSurface,
  },
  menuValue: {
    fontSize: 15,
    fontFamily: Fonts.spaceBold,
    color: Colors.primary,
    marginRight: 4,
  },
  menuSub: {
    fontSize: 11,
    fontFamily: Fonts.plus,
    color: Colors.onSurfaceVariant,
    marginTop: 2,
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    marginHorizontal: 20,
    marginTop: 12,
    paddingVertical: 18,
    borderRadius: 0,
    backgroundColor: 'rgba(255, 128, 128, 0.05)',
    borderWidth: 2,
    borderColor: 'rgba(255, 128, 128, 0.1)',
  },
  logoutText: {
    color: Colors.error,
    fontSize: 16,
    fontFamily: Fonts.plusBold,
  },
  versionText: {
    textAlign: 'center',
    marginTop: 32,
    fontSize: 12,
    fontFamily: Fonts.plus,
    color: Colors.onSurfaceVariant,
    opacity: 0.5,
  },
});
