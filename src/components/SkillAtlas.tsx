import React, { useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Text as SvgText } from 'react-native-svg';
import { AppIcon } from './AppIcon';
import { ProgressRing } from './ProgressRing';
import { deriveCharacter } from '../logic/attributes';
import { getRankGate, workingSkillIds } from '../logic/progression';
import { colors, fonts } from '../theme';
import type { AppState, SkillId, SkillState } from '../types';

const CATEGORY_ORDER = ['Music', 'Creative', 'Knowledge', 'Physical', 'Life'] as const;
type Category = (typeof CATEGORY_ORDER)[number];

const CATEGORY_ANGLES: Record<Category, number> = {
  Music: -90,
  Creative: -18,
  Knowledge: 54,
  Physical: 126,
  Life: 198,
};

const CATEGORY_COLORS: Record<Category, string> = {
  Music: colors.gold,
  Creative: colors.violet,
  Knowledge: colors.blue,
  Physical: colors.green,
  Life: colors.teal,
};

const NODE_SIZE = 54;

export interface AtlasSkillNode {
  skill: SkillState;
  working: boolean;
  ready: boolean;
  progress: number;
  x: number;
  y: number;
  hubX: number;
  hubY: number;
  category: Category;
  color: string;
}

export interface AtlasHub {
  category: Category;
  color: string;
  x: number;
  y: number;
  working: number;
  total: number;
}

export interface AtlasLayout {
  size: number;
  center: number;
  nodes: AtlasSkillNode[];
  hubs: AtlasHub[];
}

function point(angle: number, radius: number, center: number) {
  const radians = (angle * Math.PI) / 180;
  return {
    x: center + Math.cos(radians) * radius,
    y: center + Math.sin(radians) * radius,
  };
}

function progressFor(skill: SkillState): number {
  if (skill.type === 'continuous') {
    return Math.max(0, Math.min(1, skill.level / 100));
  }
  return Math.max(0, Math.min(1, skill.xp / 100));
}

export function buildAtlasLayout(
  state: AppState,
  workingIds: Set<SkillId>,
  size: number,
): AtlasLayout {
  const center = size / 2;
  const hubRadius = size * 0.2;
  const skillRadius = size * 0.382;
  const nodes: AtlasSkillNode[] = [];
  const hubs: AtlasHub[] = [];

  CATEGORY_ORDER.forEach((category) => {
    const categorySkills = state.skills.filter((skill) => skill.category === category);
    if (!categorySkills.length) return;
    const baseAngle = CATEGORY_ANGLES[category];
    const hub = point(baseAngle, hubRadius, center);
    const color = CATEGORY_COLORS[category];
    hubs.push({
      category,
      color,
      x: hub.x,
      y: hub.y,
      working: categorySkills.filter((skill) => workingIds.has(skill.id)).length,
      total: categorySkills.length,
    });

    categorySkills.forEach((skill, index) => {
      const offset =
        categorySkills.length === 1
          ? 0
          : (index - (categorySkills.length - 1) / 2) * (categorySkills.length === 2 ? 26 : 20);
      const position = point(baseAngle + offset, skillRadius, center);
      nodes.push({
        skill,
        working: workingIds.has(skill.id),
        ready: Boolean(getRankGate(skill, state.metDemoKeys)?.allMet),
        progress: progressFor(skill),
        x: position.x,
        y: position.y,
        hubX: hub.x,
        hubY: hub.y,
        category,
        color,
      });
    });
  });

  return { size, center, nodes, hubs };
}

export function SkillAtlas({
  state,
  selectedId,
  onSelect,
  showInactive = true,
}: {
  state: AppState;
  selectedId: SkillId | null;
  onSelect: (id: SkillId) => void;
  showInactive?: boolean;
}) {
  const [size, setSize] = useState(340);
  const [zoom, setZoom] = useState(1);
  const pan = useRef(new Animated.ValueXY()).current;
  const offset = useRef({ x: 0, y: 0 });

  const workingIds = useMemo(() => workingSkillIds(state), [state]);
  const layout = useMemo(() => buildAtlasLayout(state, workingIds, size), [state, workingIds, size]);
  const character = useMemo(() => deriveCharacter(state), [state]);

  const nodes = showInactive ? layout.nodes : layout.nodes.filter((node) => node.working);
  const hubs = showInactive ? layout.hubs : layout.hubs.filter((hub) => hub.working > 0);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gesture) =>
        Math.abs(gesture.dx) > 6 || Math.abs(gesture.dy) > 6,
      onPanResponderGrant: () => {
        pan.setOffset(offset.current);
        pan.setValue({ x: 0, y: 0 });
      },
      onPanResponderMove: Animated.event([null, { dx: pan.x, dy: pan.y }], {
        useNativeDriver: false,
      }),
      onPanResponderRelease: (_, gesture) => {
        offset.current = {
          x: offset.current.x + gesture.dx,
          y: offset.current.y + gesture.dy,
        };
        pan.flattenOffset();
      },
      onPanResponderTerminate: (_, gesture) => {
        offset.current = {
          x: offset.current.x + gesture.dx,
          y: offset.current.y + gesture.dy,
        };
        pan.flattenOffset();
      },
    }),
  ).current;

  const resetView = () => {
    offset.current = { x: 0, y: 0 };
    pan.setOffset({ x: 0, y: 0 });
    pan.setValue({ x: 0, y: 0 });
    setZoom(1);
  };

  const zoomBy = (amount: number) => {
    setZoom((value) => Math.max(1, Math.min(1.8, Number((value + amount).toFixed(2)))));
  };

  return (
    <View
      style={styles.wrap}
      onLayout={(event) => {
        const width = Math.round(event.nativeEvent.layout.width);
        if (width > 0 && width !== size) setSize(width);
      }}
    >
      <View style={[styles.viewport, { height: size }]} {...panResponder.panHandlers}>
        <Animated.View
          style={{
            width: size,
            height: size,
            transform: [
              { translateX: pan.x },
              { translateY: pan.y },
              { scale: zoom },
            ],
          }}
        >
          <Svg width={size} height={size}>
            {[0.12, 0.24, 0.36].map((ratio) => (
              <Circle
                key={ratio}
                cx={layout.center}
                cy={layout.center}
                r={size * ratio}
                fill="none"
                stroke="rgba(255,255,255,0.035)"
                strokeWidth={1}
              />
            ))}
            <Line
              x1={layout.center}
              y1={8}
              x2={layout.center}
              y2={size - 8}
              stroke="rgba(255,255,255,0.025)"
              strokeWidth={1}
            />
            <Line
              x1={8}
              y1={layout.center}
              x2={size - 8}
              y2={layout.center}
              stroke="rgba(255,255,255,0.025)"
              strokeWidth={1}
            />

            {hubs.map((hub) => (
              <React.Fragment key={`edge-${hub.category}`}>
                <Line
                  x1={layout.center}
                  y1={layout.center}
                  x2={hub.x}
                  y2={hub.y}
                  stroke={hub.color}
                  strokeOpacity={hub.working ? 0.4 : 0.14}
                  strokeWidth={1.2}
                />
                <Circle
                  cx={hub.x}
                  cy={hub.y}
                  r={15}
                  fill={`${hub.color}16`}
                  stroke={`${hub.color}66`}
                  strokeWidth={1}
                />
                <SvgText
                  x={hub.x}
                  y={hub.y + 3}
                  fill={hub.color}
                  fontSize={7}
                  fontWeight="700"
                  textAnchor="middle"
                >
                  {hub.category.slice(0, 3).toUpperCase()}
                </SvgText>
              </React.Fragment>
            ))}

            {nodes.map((node) => (
              <Line
                key={`node-edge-${node.skill.id}`}
                x1={node.hubX}
                y1={node.hubY}
                x2={node.x}
                y2={node.y}
                stroke={node.working ? node.color : 'rgba(255,255,255,0.12)'}
                strokeOpacity={node.working ? 0.5 : 0.5}
                strokeWidth={node.working ? 1.4 : 1}
                strokeDasharray={node.working ? undefined : '3 4'}
              />
            ))}
          </Svg>

          <View
            style={[
              styles.centerNode,
              {
                left: layout.center - 33,
                top: layout.center - 33,
                borderColor: colors.goldBorder,
              },
            ]}
          >
            <Text style={styles.centerLevel}>{character.level}</Text>
            <Text style={styles.centerLabel}>LEVEL</Text>
          </View>

          {nodes.map((node) => {
            const selected = node.skill.id === selectedId;
            return (
              <Pressable
                key={node.skill.id}
                onPress={() => onSelect(node.skill.id)}
                style={[
                  styles.node,
                  { left: node.x - NODE_SIZE / 2, top: node.y - NODE_SIZE / 2 },
                  !node.working && styles.nodeInactive,
                ]}
                accessibilityRole="button"
                accessibilityLabel={`${node.skill.name}, level ${node.skill.level}`}
              >
                <View
                  style={[
                    styles.nodeGlow,
                    {
                      backgroundColor: node.color,
                      opacity: selected ? 0.2 : node.working ? 0.09 : 0.03,
                    },
                  ]}
                />
                <ProgressRing
                  progress={node.working ? node.progress : 0}
                  size={NODE_SIZE}
                  strokeWidth={2.5}
                  color={node.ready ? colors.teal : node.color}
                >
                  <View
                    style={[
                      styles.nodeCore,
                      {
                        borderColor: selected ? `${node.color}cc` : `${node.color}33`,
                        backgroundColor: selected ? `${node.color}1f` : 'rgba(8,11,16,0.9)',
                      },
                    ]}
                  >
                    <AppIcon
                      name={node.skill.icon}
                      size={18}
                      color={node.working ? node.color : colors.faint}
                      strokeWidth={1.8}
                    />
                  </View>
                </ProgressRing>
                <View style={[styles.levelBadge, { borderColor: `${node.color}55` }]}>
                  <Text style={styles.levelText}>{node.working ? node.skill.level : '–'}</Text>
                </View>
                {node.ready ? (
                  <View style={styles.readyDot}>
                    <AppIcon name="sparkles" size={8} color={colors.teal} />
                  </View>
                ) : null}
                <Text
                  style={[styles.nodeLabel, !node.working && styles.nodeLabelInactive]}
                  numberOfLines={1}
                >
                  {node.skill.name}
                </Text>
              </Pressable>
            );
          })}
        </Animated.View>
      </View>

      <Pressable
        onPress={resetView}
        style={({ pressed }) => [styles.centerButton, pressed && styles.pressed]}
        accessibilityLabel="Center the atlas"
      >
        <AppIcon name="crosshair" size={11} color={colors.gold} />
        <Text style={styles.centerButtonText}>Center</Text>
      </Pressable>

      <View style={styles.zoomControls}>
        <Pressable
          onPress={() => zoomBy(0.15)}
          style={({ pressed }) => [styles.zoomButton, pressed && styles.pressed]}
          accessibilityLabel="Zoom in"
        >
          <AppIcon name="plus" size={12} color={colors.text} />
        </Pressable>
        <Text style={styles.zoomLabel}>{Math.round(zoom * 100)}%</Text>
        <Pressable
          onPress={() => zoomBy(-0.15)}
          style={({ pressed }) => [styles.zoomButton, pressed && styles.pressed]}
          accessibilityLabel="Zoom out"
        >
          <AppIcon name="minus" size={12} color={colors.text} />
        </Pressable>
      </View>

      <Text style={styles.hint}>Drag to pan · tap a node to inspect</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'relative',
  },
  viewport: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerNode: {
    position: 'absolute',
    width: 66,
    height: 66,
    borderRadius: 33,
    borderWidth: 1,
    backgroundColor: 'rgba(233,184,114,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerLevel: {
    fontFamily: fonts.displayBold,
    fontSize: 24,
    lineHeight: 24,
    letterSpacing: -0.8,
    color: colors.gold2,
  },
  centerLabel: {
    fontFamily: fonts.medium,
    fontSize: 6,
    letterSpacing: 1.2,
    color: colors.faint,
    marginTop: 2,
  },
  node: {
    position: 'absolute',
    width: NODE_SIZE,
    height: NODE_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nodeInactive: {
    opacity: 0.55,
  },
  nodeGlow: {
    position: 'absolute',
    width: 66,
    height: 66,
    borderRadius: 33,
  },
  nodeCore: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  levelBadge: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  levelText: {
    fontFamily: fonts.semibold,
    fontSize: 8,
    color: colors.text,
  },
  readyDot: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.tealBorder,
    backgroundColor: colors.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nodeLabel: {
    position: 'absolute',
    top: NODE_SIZE + 3,
    left: -14,
    width: 82,
    textAlign: 'center',
    fontFamily: fonts.medium,
    fontSize: 8,
    color: colors.text,
  },
  nodeLabelInactive: {
    color: colors.faint,
  },
  centerButton: {
    position: 'absolute',
    top: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    backgroundColor: 'rgba(8,11,16,0.82)',
  },
  centerButtonText: {
    fontFamily: fonts.semibold,
    fontSize: 7.5,
    color: colors.gold,
  },
  zoomControls: {
    position: 'absolute',
    right: 8,
    bottom: 26,
    alignItems: 'center',
    gap: 4,
  },
  zoomButton: {
    width: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(8,11,16,0.82)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomLabel: {
    fontFamily: fonts.medium,
    fontSize: 6.5,
    color: colors.faint,
  },
  hint: {
    position: 'absolute',
    left: 10,
    bottom: 8,
    fontFamily: fonts.regular,
    fontSize: 7,
    color: colors.faint,
  },
  pressed: {
    opacity: 0.6,
  },
});
