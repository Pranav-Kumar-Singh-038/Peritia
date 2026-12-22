import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../components/AppIcon';
import { Card, Pill, Screen, SectionHeader, TopBar } from '../components/ui';
import {
  formatNutritionValue,
  NUTRITION_FIELD_LABELS,
  NUTRITION_FIELD_UNITS,
  RECENT_NUTRITION_DAYS,
  RECENT_NUTRITION_FIELDS,
  recentNutrition,
} from '../logic/nutritionReceipts';
import { useApp } from '../state/AppState';
import { colors, fonts } from '../theme';
import { formatDate, todayKey } from '../utils/date';

function NutrientValue({ receiptKey, value }: { receiptKey: string; value: number | undefined }) {
  const unit = NUTRITION_FIELD_UNITS[receiptKey] ?? '';
  return (
    <View style={styles.nutrient}>
      <View style={styles.nutrientCopy}>
        <Text style={styles.nutrientLabel}>{NUTRITION_FIELD_LABELS[receiptKey] ?? receiptKey}</Text>
        <Text style={styles.nutrientUnit}>{unit || 'value'}</Text>
      </View>
      <Text style={[styles.nutrientValue, value == null && styles.nutrientMissing]}>
        {formatNutritionValue(value)}
        {value == null ? '' : unit ? ` ${unit}` : ''}
      </Text>
    </View>
  );
}

export function RecentNutritionScreen({ onBack }: { onBack: () => void }) {
  const { state } = useApp();
  if (!state) return null;

  const asOf = todayKey();
  const receipts = recentNutrition(state.nutritionReceipts ?? [], {
    days: RECENT_NUTRITION_DAYS,
    asOf,
  });
  const totalReceipts = (state.nutritionReceipts ?? []).filter(
    (receipt) => !receipt.deleted && receipt.operation !== 'delete',
  ).length;

  return (
    <Screen bottomPadding={40}>
      <TopBar
        title="Recent nutrition"
        subtitle={`${RECENT_NUTRITION_DAYS}-day local history`}
        onBack={onBack}
        right={<Pill label={String(receipts.length)} color={colors.teal} />}
      />

      <Card style={styles.introCard} accent={colors.teal}>
        <View style={styles.introRow}>
          <View style={styles.introIcon}>
            <AppIcon name="apple" size={18} color={colors.teal} />
          </View>
          <View style={styles.introCopy}>
            <Text style={styles.introTitle}>Recorded nutrition, not inferred health</Text>
            <Text style={styles.introBody}>
              `nutrition.daily` receipts are shown as reported. Missing values are “—”; recorded
              zeros stay zero. Nothing here changes Vitality, scoring, rank gates, or medical
              interpretation.
            </Text>
          </View>
        </View>
      </Card>

      <SectionHeader
        title="Recent days"
        note={`${receipts.length} shown`}
        action={totalReceipts ? `${totalReceipts} stored` : undefined}
      />

      {receipts.length === 0 ? (
        <Card style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No recent nutrition receipts</Text>
          <Text style={styles.emptyBody}>
            Merge `nutrition.daily` receipts for local dates within the last {RECENT_NUTRITION_DAYS}{' '}
            days. Older or deleted records remain in history but are not shown here.
          </Text>
        </Card>
      ) : (
        <View style={styles.list}>
          {receipts.map((receipt) => {
            const payloadKeys = Object.keys(receipt.payload);
            const knownKeys = [...RECENT_NUTRITION_FIELDS];
            const otherKeys = payloadKeys.filter(
              (key) => !(RECENT_NUTRITION_FIELDS as readonly string[]).includes(key),
            );
            return (
              <Card key={receipt.dedupeKey} style={styles.receiptCard}>
                <View style={styles.receiptHead}>
                  <View style={styles.receiptTitleCopy}>
                    <Text style={styles.receiptDate}>{formatDate(receipt.localDate, 'short')}</Text>
                    <Text style={styles.receiptMeta}>
                      {receipt.localDate} · {receipt.sourceApp}
                    </Text>
                  </View>
                  <Pill label="nutrition.daily" color={colors.teal} />
                </View>

                <View style={styles.nutrientGrid}>
                  {knownKeys.map((key) => (
                    <NutrientValue key={key} receiptKey={key} value={receipt.payload[key]} />
                  ))}
                </View>

                {payloadKeys.length === 0 ? (
                  <Text style={styles.noValues}>No numeric nutrition fields in this receipt.</Text>
                ) : null}

                {otherKeys.length ? (
                  <View style={styles.otherValues}>
                    <Text style={styles.otherTitle}>Additional recorded fields</Text>
                    {otherKeys.sort().map((key) => (
                      <NutrientValue key={key} receiptKey={key} value={receipt.payload[key]} />
                    ))}
                  </View>
                ) : null}

                <View style={styles.receiptFooter}>
                  <Text style={styles.footerText}>
                    Recorded {formatDate(receipt.recordedAt, 'short')}
                    {receipt.sourceRecordIds?.length
                      ? ` · ${receipt.sourceRecordIds.length} source records`
                      : ''}
                  </Text>
                  <Text style={styles.dedupeText} numberOfLines={1}>
                    {receipt.dedupeKey}
                  </Text>
                </View>
              </Card>
            );
          })}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  introCard: { padding: 14, marginBottom: 14 },
  introRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  introIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.tealSoft,
    borderWidth: 1,
    borderColor: colors.tealBorder,
  },
  introCopy: { flex: 1 },
  introTitle: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.text,
    letterSpacing: -0.2,
  },
  introBody: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
    color: colors.muted,
    marginTop: 4,
  },
  emptyCard: { padding: 18, alignItems: 'center' },
  emptyTitle: { fontFamily: fonts.semibold, fontSize: 12, color: colors.text },
  emptyBody: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
    color: colors.faint,
    textAlign: 'center',
    marginTop: 5,
    maxWidth: 300,
  },
  list: { gap: 10 },
  receiptCard: { padding: 13 },
  receiptHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 9,
  },
  receiptTitleCopy: { flex: 1 },
  receiptDate: { fontFamily: fonts.semibold, fontSize: 14, color: colors.text },
  receiptMeta: { fontFamily: fonts.regular, fontSize: 8, color: colors.faint, marginTop: 3 },
  nutrientGrid: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  nutrient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  nutrientCopy: { flex: 1 },
  nutrientLabel: { fontFamily: fonts.medium, fontSize: 9.5, color: colors.text },
  nutrientUnit: { fontFamily: fonts.regular, fontSize: 7.5, color: colors.faint, marginTop: 2 },
  nutrientValue: { fontFamily: fonts.semibold, fontSize: 10, color: colors.gold2 },
  nutrientMissing: { color: colors.faint },
  noValues: { fontFamily: fonts.regular, fontSize: 9, color: colors.faint, paddingVertical: 12 },
  otherValues: { marginTop: 8 },
  otherTitle: {
    fontFamily: fonts.semibold,
    fontSize: 8,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: colors.faint,
    marginTop: 8,
  },
  receiptFooter: { marginTop: 9, gap: 3 },
  footerText: { fontFamily: fonts.regular, fontSize: 7.5, color: colors.faint },
  dedupeText: { fontFamily: fonts.regular, fontSize: 7, color: colors.faint, opacity: 0.7 },
});
