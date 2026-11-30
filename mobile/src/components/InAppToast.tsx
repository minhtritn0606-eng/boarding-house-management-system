import React from 'react'
import { View, Text, StyleSheet, Platform } from 'react-native'

export interface InAppToastProps {
  message: string | null
}

export default function InAppToast({ message }: InAppToastProps) {
  if (!message) return null

  return (
    <View style={styles.inAppToast} pointerEvents="none">
      <Text style={styles.inAppToastText}>{message}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  inAppToast: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 56 : 38,
    left: 20,
    right: 20,
    backgroundColor: '#0f172a',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 8,
    zIndex: 9999,
  },
  inAppToastText: {
    color: '#f8fafc',
    fontSize: 12.5,
    fontWeight: '700',
    textAlign: 'center',
  },
})
