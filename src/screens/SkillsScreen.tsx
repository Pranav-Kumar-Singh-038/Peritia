import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../components/AppIcon';
import { BrandMark } from '../components/Brand';
import { SkillAtlas } from '../components/SkillAtlas';
import {
  Card,
  EmptyState,
  GoldButton,
  IconBubble,
  OutlineButton,
  Pill,
  ProgressBar,
  RankChip,
  Screen,
  SectionHeader,
  SegmentedControl,
  StatTile,
} from '../components/ui';
import { deriveCharacter } from '../logic/attributes';
import { financeMetricsFromCheckin, getFinanceGate } from '../logic/finance';
import {
  getRankGate,
  levelCeilingForRank,
  rankIndexForLevel,
  rankLabelForLevel,
  workingSkillIds,
} from '../logic/progression';
import { useApp } from '../state/AppState';
import { colors, fonts } from '../theme';
import type { SkillId, SkillState } from '../types';

type Scope = 'all' | 'working';

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

export function SkillsScreen({
  onOpenSkill,
  onOpenFinance,
  onAssess,
}: {
  onOpenSkill: (id: SkillId) => void;
  onOpenFinance: () => void;
  onAssess: (id: SkillId) => void;
}) {
  const { state } = useApp();
  const [scope, setScope] = useState<Scope>('all');
  const [selectedId, setSelectedId] = useState<SkillId | null>(null);
  if (!state) return null;

  const character = deriveCharacter(state);
  const workingIds = workingSkillIds(state);
  const working = state.skills.filter((skill) => workingIds.has(skill.id));
  const visible = scope === 'all' ? state.skills : working;
  const selected =
    visible.find((skill) => skill.id === selectedId) ?? visible[0] ?? state.skills[0];

  const rankReady = state.skills.filter((skill) => {
    if (skill.type === 'continuous') return false;
    return Boolean(getRankGate(skill, state.metDemoKeys)?.allMet);
  }).length;

  const tracked = workingIds.has(selected.id);
  const financeCheckin =
    selected.id === 'finance'
      ? [...state.financeCheckins].sort((a, b) => b.month.localeCompare(a.month))[0] ?? null
      : null;
  const gate =
    selected.type === 'continuous'
      ? getFinanceGate(selected, financeCheckin)
      : getRankGate(selected, state.metDemoKeys);
  const gateReady = Boolean(gate?.allMet);
  const atCeiling = tracked && selected.level >= levelCeilingForRank(rankIndexForLevel(selected.level));
  const rankProgress =
    selected.type === 'continuous'
      ? selected.level / 100
      : atCeiling
        ? 1
        : Math.min(1, selected.xp / 100);
  const scores: Record<string, number> | null = financeCheckin
    ? financeMetricsFromCheckin(financeCheckin)
    : selected.scores;

  const openSelected = () => {
    if (selected.id === 'finance') onOpenFinance();
    else onOpenSkill(selected.id);
  };

  return (
    <Screen>
      <View style={styles.header}>
        <View style={styles.wordmark}>
          <BrandMark size={16} />
          <Text style={styles.word}>PERITIA</Text>
        </View>
        <Pill
          label={`${working.length} / 9 IN FOCUS`}
          color={colors.gold}
          background={colors.goldSoft}
          border={colors.goldBorder}
        />
      </View>

      <Text style={styles.title}>Skill Atlas</Text>
      <Text style={styles.subtitle}>
        A constellation of nine disciplines. Tap a node to inspect its rank and next gate.
      </Text>

      <Card style={styles.summaryCard}>
        <View style={styles.summaryTop}>
          <StatTile label="Character level" value={String(character.level)} color={colors.gold2} />
          <View style={styles.summaryDivider} />
          <StatTile label="Skills in focus" value={`${working.length}/9`} />
          <View style={styles.summaryDivider} />
          <StatTile
            label="Rank trials ready"
            value={String(rankReady)}
            color={rankReady ? colors.teal : colors.text}
          />
        </View>
        <View style={styles.summaryFoot}>
          <Text style={styles.summaryFootText}>{character.totalXp.toLocaleString()} total XP</Text>
          <Text style={styles.summaryFootText}>{working.length} of 9 disciplines mapped</Text>
        </View>
      </Card>

      <SegmentedControl
        value={scope}
        onChange={setScope}
        options={[
          { key: 'all', label: 'All 9', count: state.skills.length },
          { key: 'working', label: 'In focus', count: working.length },
        ]}
        style={{ marginTop: 16 }}
      />

      {scope === 'working' && !working.length ? (
        <Card style={{ marginTop: 12 }}>
          <EmptyState
            icon="compass"
            title="No skills in focus yet"
            body="Assess a skill, log practice, or add a quest to bring a discipline onto the board."
            action="Show all skills"
            onAction={() => setScope('all')}
          />
        </Card>
      ) : (
        <>
          <Card style={styles.atlasCard}>
            <SkillAtlas
              state={state}
              selectedId={selected.id}
              onSelect={setSelectedId}
              showInactive={scope === 'all'}
            />
          </Card>

          <View style={styles.legendRow}>
            <Legend color={colors.gold} label="In focus" />
            <Legend color={colors.teal} label="Rank trial ready" />
            <Legend color={colors.faint} label="Not started" />
          </View>

          <Card style={styles.detailCard} accent={selected.accent}>
            <View style={styles.detailHead}>
              <IconBubble
                icon={selected.icon}
                size={42}
                iconSize={20}
                color={selected.accent}
              />
              <View style={styles.detailInfo}>
                <View style={styles.detailNameRow}>
                  <Text style={styles.detailName}>{selected.name}</Text>
                  {selected.id === 'finance' ? (
                    <Pill
                      label="CONTINUOUS"
                      color={colors.teal}
                      background={colors.tealSoft}
                      border={colors.tealBorder}
                    />
                  ) : null}
                </View>
                <Text style={styles.detailMeta}>
                  {selected.category} · {selected.metrics.length} metrics
                </Text>
              </View>
              <View style={styles.detailLevelBlock}>
                <Text style={styles.detailLevel}>{tracked ? selected.level : '—'}</Text>
                <Text style={styles.detailLevelLabel}>{tracked ? 'LEVEL' : 'UNSET'}</Text>
              </View>
            </View>

            <Text style={styles.detailDesc}>{selected.description}</Text>

            <View style={styles.detailRankRow}>
              {tracked ? (
                <RankChip
                  label={rankLabelForLevel(selected.level, selected.id)}
                  color={selected.accent}
                />
              ) : (
                <Pill label="Needs assessment" color={colors.faint} />
              )}
              {gateReady ? (
                <View style={styles.readyTag}>
                  <AppIcon name="sparkles" size={9} color={colors.teal} />
                  <Text style={styles.readyText}>Rank trial ready</Text>
                </View>
              ) : gate ? (
                <Text style={styles.gateText}>
                  Next: {gate.targetRankName} · level {gate.targetLevel}
                </Text>
              ) : null}
            </View>

            {tracked ? (
              <>
                <ProgressBar
                  progress={rankProgress}
                  color={selected.accent}
                  height={3}
                  style={{ marginTop: 11 }}
                />
                <View style={styles.metricRow}>
                  {selected.keyMetrics.slice(0, 3).map((key) => {
                    const metric = selected.metrics.find((item) => item.key === key);
                    if (!metric) return null;
                    const score = scores?.[key] ?? 0;
                    return (
                      <View key={key} style={styles.metric}>
                        <View style={styles.metricTop}>
                          <Text style={styles.metricLabel}>{metric.short}</Text>
                          <Text style={styles.metricValue}>{Math.round(score)}</Text>
                        </View>
                        <ProgressBar
                          progress={score / 100}
                          color={selected.accent}
                          height={2}
                        />
                      </View>
                    );
                  })}
                  <View style={styles.metric}>
                    <View style={styles.metricTop}>
                      <Text style={styles.metricLabel}>
                        {selected.type === 'continuous' ? 'SCORE' : 'XP'}
                      </Text>
                      <Text style={styles.metricValue}>
                        {selected.type === 'continuous'
                          ? financeCheckin?.score ?? 0
                          : `${selected.xp}/100`}
                      </Text>
                    </View>
                    <ProgressBar
                      progress={
                        selected.type === 'continuous'
                          ? (financeCheckin?.score ?? 0) / 100
                          : selected.xp / 100
                      }
                      color={selected.accent}
                      height={2}
                    />
                  </View>
                </View>
              </>
            ) : (
              <Text style={styles.detailHint}>
                {selected.type === 'continuous'
                  ? 'Complete a monthly check-in to calculate your Finance level.'
                  : 'Score the metrics once to establish your true starting rank.'}
              </Text>
            )}

            <View style={styles.detailActions}>
              <OutlineButton label="Open detail" icon="arrow-right" onPress={openSelected} compact />
              {!tracked ? (
                <GoldButton
                  label={selected.type === 'continuous' ? 'Check in' : 'Assess'}
                  icon={selected.type === 'continuous' ? 'wallet' : 'scan'}
                  onPress={() =>
                    selected.type === 'continuous' ? onOpenFinance() : onAssess(selected.id)
                  }
                  compact
                />
              ) : null}
            </View>
          </Card>
        </>
      )}

      <SectionHeader
        title="Roster"
        note={`${visible.length} ${visible.length === 1 ? 'skill' : 'skills'}`}
      />
      <View style={styles.list}>
        {visible.map((skill: SkillState) => {
          const isTracked = workingIds.has(skill.id);
          const isReady =
            skill.type !== 'continuous' &&
            Boolean(getRankGate(skill, state.metDemoKeys)?.allMet);
          return (
            <Pressable
              key={skill.id}
              onPress={() => (skill.id === 'finance' ? onOpenFinance() : onOpenSkill(skill.id))}
              style={({ pressed }) => [
                styles.skillRow,
                { borderColor: `${skill.accent}18` },
                pressed && styles.pressed,
              ]}
            >
              <IconBubble icon={skill.icon} size={34} iconSize={16} color={skill.accent} />
              <View style={styles.skillInfo}>
                <Text style={styles.skillName}>{skill.name}</Text>
                <Text style={styles.skillMeta}>
                  {skill.category} ·{' '}
                  {isTracked ? rankLabelForLevel(skill.level, skill.id) : 'Not started'}
                  {isReady ? ' · trial ready' : ''}
                </Text>
              </View>
              <Text style={[styles.skillLevel, { color: isTracked ? colors.text : colors.faint }]}>
                {isTracked ? skill.level : '—'}
              </Text>
              <AppIcon name="chevronRight" size={13} color={colors.faint} />
            </Pressable>
          );
        })}
      </View>

      <View style={styles.footerNote}>
        <AppIcon name="info" size={12} color={colors.faint} />
        <Text style={styles.footerText}>
          Practice XP moves you within a rank. Crossing a rank gate always requires a metric
          assessment. Skills enter focus once you assess them, log practice, or give them a quest.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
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
  title: {
    fontFamily: fonts.displayBold,
    fontSize: 34,
    letterSpacing: -1.1,
    color: colors.text,
    marginTop: 14,
  },
  subtitle: {
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 17,
    color: colors.muted,
    marginTop: 4,
    maxWidth: 320,
  },
  summaryCard: {
    marginTop: 16,
    padding: 14,
  },
  summaryTop: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  summaryDivider: {
    width: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.08)',
    marginHorizontal: 8,
  },
  summaryFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.06)',
  },
  summaryFootText: {
    fontFamily: fonts.regular,
    fontSize: 8,
    color: colors.faint,
  },
  atlasCard: {
    marginTop: 12,
    padding: 0,
    overflow: 'hidden',
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    marginTop: 9,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  legendText: {
    fontFamily: fonts.regular,
    fontSize: 7.5,
    color: colors.faint,
  },
  detailCard: {
    marginTop: 14,
    padding: 14,
  },
  detailHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  detailInfo: {
    flex: 1,
    minWidth: 0,
  },
  detailNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexWrap: 'wrap',
  },
  detailName: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    letterSpacing: -0.3,
    color: colors.text,
  },
  detailMeta: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    color: colors.faint,
    marginTop: 2,
  },
  detailLevelBlock: {
    alignItems: 'flex-end',
  },
  detailLevel: {
    fontFamily: fonts.displayBold,
    fontSize: 30,
    lineHeight: 31,
    color: colors.text,
    letterSpacing: -0.8,
  },
  detailLevelLabel: {
    fontFamily: fonts.medium,
    fontSize: 6.5,
    letterSpacing: 1,
    color: colors.faint,
  },
  detailDesc: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14.5,
    color: colors.muted,
    marginTop: 10,
  },
  detailRankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
  },
  readyTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 'auto',
  },
  readyText: {
    fontFamily: fonts.semibold,
    fontSize: 7.5,
    color: colors.teal,
    letterSpacing: 0.3,
  },
  gateText: {
    fontFamily: fonts.regular,
    fontSize: 7.5,
    color: colors.faint,
    marginLeft: 'auto',
  },
  metricRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 10,
  },
  metric: {
    flex: 1,
  },
  metricTop: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  metricLabel: {
    fontFamily: fonts.semibold,
    fontSize: 6.5,
    letterSpacing: 0.8,
    color: colors.faint,
  },
  metricValue: {
    fontFamily: fonts.medium,
    fontSize: 8,
    color: colors.muted,
  },
  detailHint: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
    color: colors.muted,
    marginTop: 11,
  },
  detailActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginTop: 13,
  },
  list: {
    gap: 8,
  },
  skillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: 14,
    borderWidth: 1,
    backgroundColor: 'rgba(18,25,36,0.86)',
  },
  skillInfo: {
    flex: 1,
    minWidth: 0,
  },
  skillName: {
    fontFamily: fonts.medium,
    fontSize: 12,
    color: colors.text,
  },
  skillMeta: {
    fontFamily: fonts.regular,
    fontSize: 8,
    color: colors.faint,
    marginTop: 2,
  },
  skillLevel: {
    fontFamily: fonts.displayBold,
    fontSize: 20,
    lineHeight: 22,
    letterSpacing: -0.5,
  },
  pressed: {
    opacity: 0.65,
  },
  footerNote: {
    flexDirection: 'row',
    gap: 7,
    alignItems: 'flex-start',
    marginTop: 16,
    paddingHorizontal: 2,
  },
  footerText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 8.5,
    lineHeight: 13,
    color: colors.faint,
  },
});
