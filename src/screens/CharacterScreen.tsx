import { LinearGradient } from 'expo-linear-gradient';
import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../components/AppIcon';
import { BrandMark } from '../components/Brand';
import { RadarChart } from '../components/RadarChart';
import {
  Card,
  GoldButton,
  Pill,
  ProgressBar,
  RankChip,
  Screen,
} from '../components/ui';
import { ATTRIBUTE_INFO, deriveCharacter } from '../logic/attributes';
import { workingSkills } from '../logic/progression';
import { useApp } from '../state/AppState';
import { colors, fonts } from '../theme';

export function CharacterScreen({
  onOpenSkills,
  onOpenJournal,
}: {
  onOpenSkills: () => void;
  onOpenJournal: () => void;
}) {
  const { state } = useApp();
  const [infoOpen, setInfoOpen] = useState(false);
  if (!state) return null;
  const character = deriveCharacter(state);
  const inFocus = workingSkills(state);
  const xpIntoLevel = character.totalXp % 500;
  const heroProgress = xpIntoLevel / 500;

  return (
    <Screen>
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <View style={styles.wordmark}>
            <BrandMark size={16} />
            <Text style={styles.word}>PERITIA</Text>
          </View>
          {state.profile.demo ? (
            <Pill
              label="DEMO"
              color={colors.gold}
              background={colors.goldSoft}
              border={colors.goldBorder}
            />
          ) : null}
        </View>
        <Pressable
          onPress={onOpenJournal}
          style={({ pressed }) => [styles.streakPill, pressed && styles.pressed]}
        >
          <AppIcon name="flame" size={12} color={colors.gold2} />
          <Text style={styles.streakText}>
            <Text style={styles.streakStrong}>{state.streak.current}</Text> day streak
          </Text>
        </Pressable>
      </View>

      <LinearGradient
        colors={['rgba(233,184,114,0.16)', 'rgba(18,25,36,0.96) 46%', 'rgba(15,21,31,0.98)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.hero}
      >
        <Text style={styles.heroStar}>✦</Text>
        <View style={styles.heroTop}>
          <View style={styles.emblem}>
            <AppIcon name="sparkles" size={25} color={colors.gold} strokeWidth={1.4} />
          </View>
          <View style={styles.identity}>
            <Text style={styles.heroName} numberOfLines={1}>
              {state.profile.name}
            </Text>
            <Text style={styles.heroTitle}>{character.title}</Text>
          </View>
          <View style={styles.levelBlock}>
            <Text style={styles.levelNumber}>{character.level}</Text>
            <Text style={styles.levelLabel}>LEVEL</Text>
          </View>
        </View>

        <View style={styles.rankRow}>
          <RankChip label={character.rankLabel} />
          <Text style={styles.rankNote}>Rank {character.rank + 1} of 10</Text>
          <Text style={styles.xpLabel}>{xpIntoLevel} / 500 XP</Text>
        </View>
        <ProgressBar progress={heroProgress} gradient height={4} style={{ marginTop: 9 }} />
        <View style={styles.heroFooter}>
          <Text style={styles.heroHint}>
            {inFocus.length === 0
              ? 'Assess a skill to set a true baseline.'
              : `${inFocus.length} ${inFocus.length === 1 ? 'skill' : 'skills'} in focus · ${character.totalXp.toLocaleString()} total XP`}
          </Text>
          <Text style={styles.heroFooterMark}>PROFICIENCY FIRST</Text>
        </View>
      </LinearGradient>

      <View style={styles.sectionRow}>
        <View style={styles.sectionTitleRow}>
          <Text style={styles.sectionTitle}>ATTRIBUTES</Text>
          <Text style={styles.sectionNote}>Derived from skills</Text>
        </View>
        <Pressable
          onPress={() => setInfoOpen(true)}
          hitSlop={10}
          style={({ pressed }) => [styles.infoButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="How attributes grow"
        >
          <AppIcon name="info" size={13} color={colors.gold} />
        </Pressable>
      </View>

      <Card style={styles.attributesCard}>
        <View style={styles.radarWrap}>
          <RadarChart attributes={character.attributes} size={146} />
        </View>
        <View style={styles.attributeList}>
          {character.attributes.map((attribute) => (
            <View key={attribute.key} style={styles.attribute}>
              <View style={styles.attributeTop}>
                <Text style={styles.attributeLabel}>{attribute.short}</Text>
                <Text style={styles.attributeValue}>{attribute.value}</Text>
              </View>
              <ProgressBar
                progress={attribute.value / 100}
                height={2}
                gradient
                style={{ marginTop: 4 }}
              />
            </View>
          ))}
        </View>
      </Card>

      {inFocus.length === 0 ? (
        <View style={styles.emptyRow}>
          <View style={styles.emptyCopy}>
            <Text style={styles.emptyTitle}>Nothing is growing yet.</Text>
            <Text style={styles.emptyBody}>
              Assess a skill to turn real practice into attributes.
            </Text>
          </View>
          <GoldButton label="Choose skill" icon="arrow-right" onPress={onOpenSkills} compact />
        </View>
      ) : (
        <Text style={styles.footnote}>
          Attributes are summaries. They rise as the skills behind them rise — they cannot be
          trained directly.
        </Text>
      )}

      <Modal
        visible={infoOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setInfoOpen(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setInfoOpen(false)}>
          <Pressable style={styles.modalCard} onPress={() => undefined}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>How attributes grow</Text>
                <Text style={styles.modalSubtitle}>Derived 0–100 · inactive skills count as 0</Text>
              </View>
              <Pressable
                onPress={() => setInfoOpen(false)}
                hitSlop={10}
                style={({ pressed }) => [styles.modalClose, pressed && styles.pressed]}
                accessibilityLabel="Close"
              >
                <AppIcon name="x" size={14} color={colors.muted} />
              </Pressable>
            </View>
            <View style={styles.modalList}>
              {ATTRIBUTE_INFO.map((info) => {
                const current =
                  character.attributes.find((attribute) => attribute.key === info.key)?.value ?? 0;
                return (
                  <View key={info.key} style={styles.modalRow}>
                    <View style={styles.modalRowTop}>
                      <Text style={styles.modalName}>{info.label}</Text>
                      <Text style={styles.modalValue}>{current}</Text>
                    </View>
                    <Text style={styles.modalSource}>{info.source}</Text>
                  </View>
                );
              })}
            </View>
            <Text style={styles.modalFootnote}>
              Skill levels feed attributes. Discipline and Vitality also use quest completions,
              streaks, and daily check-ins.
            </Text>
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    marginBottom: 10,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  wordmark: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  word: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    letterSpacing: 2.4,
    color: colors.gold2,
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    backgroundColor: colors.goldSoft,
  },
  streakText: {
    fontFamily: fonts.regular,
    fontSize: 9,
    color: colors.gold2,
  },
  streakStrong: {
    fontFamily: fonts.bold,
  },
  pressed: {
    opacity: 0.68,
  },
  hero: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    padding: 16,
    overflow: 'hidden',
    shadowColor: colors.black,
    shadowOpacity: 0.25,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
  },
  heroStar: {
    position: 'absolute',
    right: 12,
    bottom: -30,
    fontSize: 110,
    color: 'rgba(233,184,114,0.035)',
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  emblem: {
    width: 58,
    height: 58,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    backgroundColor: 'rgba(233,184,114,0.05)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  identity: {
    flex: 1,
    minWidth: 0,
  },
  heroName: {
    fontFamily: fonts.semibold,
    fontSize: 22,
    letterSpacing: -0.7,
    color: colors.text,
  },
  heroTitle: {
    fontFamily: fonts.semibold,
    fontSize: 8.5,
    letterSpacing: 1.55,
    textTransform: 'uppercase',
    color: colors.gold,
    marginTop: 3,
  },
  levelBlock: {
    alignItems: 'flex-end',
  },
  levelNumber: {
    fontFamily: fonts.displayBold,
    fontSize: 42,
    lineHeight: 39,
    color: colors.gold2,
    letterSpacing: -1.6,
  },
  levelLabel: {
    fontFamily: fonts.medium,
    fontSize: 7,
    letterSpacing: 1.5,
    color: colors.faint,
    marginTop: 4,
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 15,
  },
  rankNote: {
    fontFamily: fonts.regular,
    fontSize: 9,
    color: colors.faint,
  },
  xpLabel: {
    marginLeft: 'auto',
    fontFamily: fonts.regular,
    fontSize: 9,
    color: colors.muted,
  },
  heroFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 9,
  },
  heroHint: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    color: colors.faint,
    flex: 1,
  },
  heroFooterMark: {
    fontFamily: fonts.medium,
    fontSize: 6.5,
    letterSpacing: 1.1,
    color: 'rgba(233,184,114,0.5)',
  },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 20,
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 9,
  },
  sectionTitle: {
    fontFamily: fonts.semibold,
    fontSize: 10,
    letterSpacing: 1.55,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  sectionNote: {
    fontFamily: fonts.regular,
    fontSize: 9,
    color: colors.faint,
  },
  infoButton: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    backgroundColor: colors.goldSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attributesCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingLeft: 4,
    paddingRight: 12,
  },
  radarWrap: {
    width: 148,
    height: 148,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attributeList: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 12,
    rowGap: 8,
    paddingLeft: 2,
  },
  attribute: {
    width: '45%',
    minWidth: 0,
  },
  attributeTop: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  attributeLabel: {
    fontFamily: fonts.semibold,
    fontSize: 7.5,
    letterSpacing: 1,
    color: colors.faint,
  },
  attributeValue: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    color: colors.text,
  },
  emptyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 14,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    backgroundColor: colors.goldSoft,
  },
  emptyCopy: {
    flex: 1,
    minWidth: 0,
  },
  emptyTitle: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.text,
  },
  emptyBody: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    lineHeight: 13,
    color: colors.muted,
    marginTop: 2,
  },
  footnote: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    lineHeight: 13,
    color: colors.faint,
    marginTop: 14,
    paddingHorizontal: 2,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 22,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    backgroundColor: colors.surface,
    padding: 16,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  modalTitle: {
    fontFamily: fonts.displayBold,
    fontSize: 22,
    letterSpacing: -0.5,
    color: colors.text,
  },
  modalSubtitle: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    color: colors.faint,
    marginTop: 3,
  },
  modalClose: {
    width: 28,
    height: 28,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.03)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalList: {
    marginTop: 14,
    gap: 10,
  },
  modalRow: {
    paddingBottom: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  modalRowTop: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  modalName: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.text,
  },
  modalValue: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.gold2,
  },
  modalSource: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    lineHeight: 13,
    color: colors.muted,
    marginTop: 2,
  },
  modalFootnote: {
    fontFamily: fonts.regular,
    fontSize: 8,
    lineHeight: 12,
    color: colors.faint,
    marginTop: 12,
  },
});
