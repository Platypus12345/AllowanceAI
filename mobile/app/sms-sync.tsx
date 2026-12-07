import React, { useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Switch, Platform, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { Colors, Fonts } from '@/constants/theme';
import { useSMS } from '@/src/context/SMSContext';
import { parseSMS } from '@/src/services/smsParser';
import type { ParsedBankSms } from '@/src/types/sms';

// Four fabricated messages used to prove the parser reads each bank's format
// correctly. NOT transactions, and never written anywhere — see handleTestParse.
//
// These used to feed the real confirm sheet, whose "Add to Expenses" called
// budgetClient.postExpense. Tapping it inserted a ₹250 SWIGGY spend that never
// happened into the user's actual account, and "Update Allowance" RAISED their
// allowance by the sample amount. A fixture must not be able to move someone's money.
const testSMSMessages = [
  {
    label: 'HDFC Debit',
    sender: 'VM-HDFCBK',
    body: 'Dear Customer, Rs.250.00 debited from a/c XX1234 to SWIGGY on 22-May. UPI:123456789. Avl Bal:Rs.7,750.00',
  },
  {
    label: 'GPay Credit',
    sender: 'VM-GPAY',
    body: '₹5000 credited to your account XX5678 by SALARY ACCT on 01-May-25. Avl Bal: ₹12,750',
  },
  {
    label: 'PhonePe Refund',
    sender: 'VM-PHONEPE',
    body: 'Refund of Rs.199 for Zomato order has been reversed to your a/c XX1234. UPI Ref: 987654',
  },
  {
    label: 'SBI Debit',
    sender: 'VM-SBIINB',
    body: 'Your A/c XX9012 is debited by Rs.140/- on 22-05-25 for UPI/UBER/Auto to Station',
  },
];

export default function SMSSyncScreen() {
  const router = useRouter();
  const { autoSmsEnabled, setAutoSmsEnabled, runScan } = useSMS();
  const [testing, setTesting] = useState(false);
  // Keyed by label so each row shows its own result where it was tapped, rather than
  // a modal that looks exactly like a real incoming transaction.
  const [testResults, setTestResults] = useState<Record<string, ParsedBankSms | 'failed'>>({});

  // Read-only. Runs the parser and displays what it extracted; nothing is saved,
  // nothing is sent, and there is no path from here to a write.
  const handleTestParse = useCallback((test: (typeof testSMSMessages)[0]) => {
    const result = parseSMS(test.body, test.sender, `test-${test.label}`, Date.now());
    setTestResults((prev) => ({ ...prev, [test.label]: result ?? 'failed' }));
  }, []);

  // Reads the actual inbox. This was `setTimeout(2000)` followed by "Last 5
  // transaction SMS successfully parsed and categorized" — a fixed string printed
  // whether or not anything had been read, and the number 5 was simply made up.
  const handleSyncNow = async () => {
    setTesting(true);
    try {
      const outcome = await runScan();
      if (outcome.status === 'unsupported') {
        Alert.alert('Android only', 'Reading SMS is not available on this platform.');
      } else if (outcome.status === 'disabled') {
        Alert.alert('Tracking is off', 'Turn on SMS tracking above, then sync.');
      } else if (outcome.status === 'no-permission') {
        Alert.alert(
          'Permission needed',
          'AllowanceAI needs SMS access to read bank messages. Grant it above or in Android settings.'
        );
      } else if (outcome.found === 0) {
        Alert.alert('Nothing new', 'No new bank messages since the last check.');
      } else {
        Alert.alert(
          'Found ' + outcome.found + (outcome.found === 1 ? ' message' : ' messages'),
          'Review ' + (outcome.found === 1 ? 'it' : 'them') + ' to add to your spending.'
        );
      }
    } catch (e) {
      console.error(e);
      Alert.alert('Sync failed', 'Could not read your messages. Try again.');
    } finally {
      setTesting(false);
    }
  };

  const channels = [
    { icon: 'account-balance', name: 'Bank SMS', desc: 'SBI, HDFC, ICICI, Axis', active: true },
    { icon: 'contactless', name: 'GPay Alerts', desc: 'Transaction receipts', active: true },
    { icon: 'payments', name: 'PhonePe', desc: 'UPI payment confirmations', active: false },
  ];

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <MaterialIcons name="chevron-left" color={Colors.onSurface} size={32} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>SMS Tracking Sync</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
           <View style={styles.heroCircle}>
              <View style={styles.blob} />
              <View style={styles.heroBlur}>
                 <MaterialIcons name="message" size={72} color={Colors.primaryContainer} />
                 <View style={styles.settingsBadge}>
                    <View style={styles.badgeBlur}>
                       <MaterialIcons name="settings" size={20} color={Colors.secondary} />
                    </View>
                 </View>
              </View>
           </View>
           <Text style={styles.heroTitle}>SMS Tracking Sync</Text>
           <Text style={styles.heroSub}>
             Automate your hostel budget by letting AI read your transaction alerts in real-time.
           </Text>
        </View>

        <View style={styles.toggleCard}>
           <View style={styles.toggleBlur}>
              <View style={{ flex: 1 }}>
                <Text style={styles.toggleTitle}>Enable SMS Tracking</Text>
                {/* Not "REAL-TIME SYNC", which this is not and cannot be without a native
                    SMS_RECEIVED broadcast receiver. Open, it scans every 45s; closed,
                    Android's background fetch has a 5 minute floor and Doze routinely
                    stretches that past 15. Promising real-time is what made a working
                    scan look broken: the user paid, waited for a notification that was
                    never coming that fast, and concluded nothing worked. */}
                <Text style={styles.toggleLabel}>CHECKS EVERY FEW MINUTES</Text>
              </View>
              <Switch
                value={autoSmsEnabled}
                onValueChange={setAutoSmsEnabled}
                trackColor={{ false: 'rgba(13,13,13,0.10)', true: Colors.primaryContainer }}
                thumbColor="white"
              />
           </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>ACTIVE CHANNELS</Text>
          <View style={styles.channelList}>
            {channels.map((channel, idx) => (
              <TouchableOpacity key={idx} style={styles.channelRow} activeOpacity={0.7}>
                <View style={styles.channelBlur}>
                  <View style={styles.channelIcon}>
                    <MaterialIcons name={channel.icon as any} size={24} color={Colors.secondary} />
                  </View>
                  <View style={{ flex: 1, marginLeft: 16 }}>
                    <Text style={styles.channelName}>{channel.name}</Text>
                    <Text style={styles.channelDesc}>{channel.desc}</Text>
                  </View>
                  <MaterialIcons 
                    name={channel.active ? "check-circle" : "radio-button-unchecked"} 
                    size={24} 
                    color={channel.active ? Colors.primaryContainer : '#475569'} 
                  />
                </View>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <TouchableOpacity 
          style={styles.testButton} 
          onPress={() => void handleSyncNow()}
          disabled={testing}
        >
          <MaterialIcons name="sync" size={24} color={Colors.onPrimaryContainer} style={testing && styles.spinning} />
          <Text style={styles.testButtonText}>{testing ? 'Syncing…' : 'Sync now'}</Text>
        </TouchableOpacity>

        {Platform.OS === 'android' && (
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>TEST SMS PARSER</Text>
            <Text style={styles.sectionHint}>
              Sample messages, not your transactions. Tapping one shows what the parser
              reads out of it. Nothing is saved to your account.
            </Text>
            {testSMSMessages.map((test) => {
              const result = testResults[test.label];
              return (
                <View key={test.label} style={styles.testParseRow}>
                  <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={() => handleTestParse(test)}
                    style={styles.testParseHeader}
                    accessibilityRole="button"
                    accessibilityLabel={`Test the parser on a ${test.label} message`}
                  >
                    <Text style={styles.channelName}>{test.label}</Text>
                    <Text style={styles.testParseArrow}>
                      {result ? 'Run again' : 'Test →'}
                    </Text>
                  </TouchableOpacity>

                  <Text style={styles.sampleBody} numberOfLines={2}>
                    {test.body}
                  </Text>

                  {result === 'failed' ? (
                    <Text style={styles.parseFailed}>
                      Not recognised as a bank message.
                    </Text>
                  ) : result ? (
                    <View style={styles.parseResult}>
                      <Text style={styles.parseResultLabel}>PARSED</Text>
                      <Text style={styles.parseResultLine}>
                        {result.type === 'refund' || result.type === 'credit' ? '+' : '−'}₹
                        {Math.abs(result.amount).toLocaleString('en-IN')} · {result.merchant}
                      </Text>
                      <Text style={styles.parseResultMeta}>
                        {result.type}
                        {result.bankName ? ` · ${result.bankName}` : ''}
                        {result.last4 ? ` · ••${result.last4}` : ''}
                      </Text>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}

        <View style={styles.privacyCard}>
           <View style={styles.privacyBlur}>
              <View style={styles.privacyHeader}>
                <MaterialIcons name="security" size={20} color={Colors.secondary} />
                <Text style={styles.privacyTitle}>Privacy Guarantee</Text>
              </View>
              <Text style={styles.privacyText}>
                We only read transaction amounts and merchants. Your personal chats and OTPs are safe and never leave your device.
              </Text>
           </View>
        </View>
      </ScrollView>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 24,
    fontFamily: Fonts.plusExtraBold,
    color: Colors.onSurface,
  },
  scrollContent: {
    paddingBottom: 40,
  },
  hero: {
    alignItems: 'center',
    paddingVertical: 32,
    paddingHorizontal: 40,
  },
  heroCircle: {
    width: 192,
    height: 192,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 24,
  },
  blob: {
    position: 'absolute',
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: Colors.primaryContainer,
    opacity: 0.1,
  },
  heroBlur: {
    width: 160,
    height: 160,
    borderRadius: 80,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: 'rgba(128,131,255,0.2)',
    overflow: 'hidden',
  },
  settingsBadge: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    width: 44,
    height: 44,
    borderRadius: 0,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'rgba(68,226,205,0.2)',
  },
  badgeBlur: {
    flex: 1,
    backgroundColor: `${Colors.secondary}20`,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitle: {
    fontSize: 24,
    fontFamily: Fonts.plusExtraBold,
    color: Colors.onSurface,
    textAlign: 'center',
    marginBottom: 8,
  },
  heroSub: {
    fontSize: 14,
    fontFamily: Fonts.plus,
    color: '#94a3b8',
    textAlign: 'center',
    lineHeight: 22,
  },
  toggleCard: {
    marginHorizontal: 20,
    borderRadius: 0,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'rgba(13,13,13,0.10)',
    marginBottom: 32,
  },
  toggleBlur: {
    padding: 20,
    flexDirection: 'row',
    alignItems: 'center',
  },
  toggleTitle: {
    fontSize: 16,
    fontFamily: Fonts.plusBold,
    color: Colors.onSurface,
  },
  toggleLabel: {
    fontSize: 10,
    fontFamily: Fonts.plusBold,
    color: '#3d3d3d',
    letterSpacing: 1,
    marginTop: 4,
  },
  section: {
    paddingHorizontal: 20,
    marginBottom: 32,
  },
  sectionLabel: {
    fontSize: 10,
    fontFamily: Fonts.plusBold,
    color: '#3d3d3d',
    letterSpacing: 1,
    marginBottom: 16,
    marginLeft: 4,
  },
  channelList: {
    gap: 12,
  },
  channelRow: {
    borderRadius: 0,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'rgba(13,13,13,0.06)',
  },
  channelBlur: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 20,
  },
  channelIcon: {
    width: 48,
    height: 48,
    borderRadius: 0,
    backgroundColor: 'rgba(13,13,13,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  channelName: {
    fontSize: 15,
    fontFamily: Fonts.plusBold,
    color: Colors.onSurface,
  },
  sectionHint: {
    fontSize: 12,
    fontFamily: Fonts.plus,
    color: Colors.onSurfaceVariant,
    lineHeight: 17,
    marginBottom: 12,
  },
  testParseHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sampleBody: {
    fontSize: 11,
    fontFamily: Fonts.plus,
    color: Colors.onSurfaceVariant,
    marginTop: 6,
    lineHeight: 15,
  },
  parseFailed: {
    fontSize: 12,
    fontFamily: Fonts.plusBold,
    color: Colors.error,
    marginTop: 10,
  },
  parseResult: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 2,
    borderTopColor: Colors.outline,
  },
  parseResultLabel: {
    fontSize: 10,
    fontFamily: Fonts.plusBold,
    color: Colors.onSurfaceVariant,
    letterSpacing: 1,
    marginBottom: 4,
  },
  parseResultLine: {
    fontSize: 16,
    fontFamily: Fonts.spaceBold,
    color: Colors.onSurface,
  },
  parseResultMeta: {
    fontSize: 11,
    fontFamily: Fonts.plus,
    color: Colors.onSurfaceVariant,
    marginTop: 2,
    textTransform: 'capitalize',
  },
  channelDesc: {
    fontSize: 12,
    fontFamily: Fonts.plus,
    color: '#3d3d3d',
    marginTop: 2,
  },
  testButton: {
    flexDirection: 'row',
    marginHorizontal: 20,
    height: 64,
    borderRadius: 0,
    backgroundColor: Colors.primaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    shadowColor: Colors.primaryContainer,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 8,
    marginBottom: 32,
  },
  testButtonText: {
    fontSize: 16,
    fontFamily: Fonts.plusBold,
    color: Colors.onSurface,
  },
  spinning: {
    // Rotation would be handled by Reanimated, simplified here
  },
  testParseRow: {
    borderRadius: 0,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'rgba(13,13,13,0.06)',
    marginBottom: 8,
  },
  testParseBlur: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
  },
  testParseArrow: {
    fontSize: 12,
    fontFamily: Fonts.plusBold,
    color: Colors.secondary,
  },
  privacyCard: {
    marginHorizontal: 20,
    borderRadius: 0,
    overflow: 'hidden',
    borderLeftWidth: 4,
    borderLeftColor: Colors.secondary,
  },
  privacyBlur: {
    padding: 20,
    backgroundColor: `${Colors.secondary}05`,
  },
  privacyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  privacyTitle: {
    fontSize: 14,
    fontFamily: Fonts.plusBold,
    color: Colors.onSurface,
  },
  privacyText: {
    fontSize: 12,
    fontFamily: Fonts.plus,
    color: '#94a3b8',
    lineHeight: 18,
  },
});
