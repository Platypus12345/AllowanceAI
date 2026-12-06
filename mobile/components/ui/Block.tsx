// The neo-brutalist card: a bordered panel sitting on a hard ink offset.
//
// WHY THE SHADOW IS A VIEW AND NOT A SHADOW
//
// The web does this with `box-shadow: 4px 4px 0 #0d0d0d` — an offset with no blur.
// React Native cannot express that. On iOS `shadowRadius: 0` is close, but on Android
// the only shadow is `elevation`, which is always a blur and always grey, and there is
// no property that turns it into a hard black rectangle. Setting both gives two
// different shadows on two platforms, which is worse than having none.
//
// So the offset is an actual ink-filled View behind the card, inset to leave exactly
// `Brutal.shadowOffset` showing on the bottom and right. It renders identically
// everywhere because it is not a shadow at all — it is a rectangle.

import React from 'react';
import { View, StyleSheet, type ViewStyle, type StyleProp } from 'react-native';
import { Colors, Brutal } from '@/constants/theme';

type Props = {
  children: React.ReactNode;
  /** Card fill. Defaults to paper-raised — the surface a card sits on. */
  background?: string;
  /** Border colour. Ink unless a status is being signalled. */
  borderColor?: string;
  /** Set false for a flat bordered panel with no offset (nested blocks, list rows). */
  shadow?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Inner padding. Pass 0 when the child draws its own edge-to-edge content. */
  padding?: number;
};

export default function Block({
  children,
  background = Colors.surfaceContainer,
  borderColor = Colors.outline,
  shadow = true,
  style,
  padding = 16,
}: Props) {
  const body = (
    <View
      style={[
        styles.card,
        { backgroundColor: background, borderColor, padding },
        // Without the offset the card is the whole footprint, so the caller's own
        // margins apply directly to it.
        !shadow && style,
      ]}
    >
      {children}
    </View>
  );

  if (!shadow) return body;

  return (
    <View style={[styles.wrap, style]}>
      {/* The offset. Inset from the top-left so it peeks out bottom-right only. */}
      <View
        style={[
          styles.offset,
          {
            backgroundColor: Colors.outline,
            top: Brutal.shadowOffset,
            left: Brutal.shadowOffset,
          },
        ]}
      />
      {/* The card is pulled back up by the same amount, so the block's overall height
          is the card's height plus the offset and nothing overlaps the next one. */}
      <View style={{ marginBottom: Brutal.shadowOffset, marginRight: Brutal.shadowOffset }}>
        {body}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'relative' },
  offset: { position: 'absolute', right: 0, bottom: 0 },
  card: {
    borderWidth: Brutal.borderWidth,
    borderRadius: Brutal.radius,
  },
});
