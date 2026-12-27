import { Image } from 'expo-image'
import { useEffect } from 'react'
import { AppState, Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useShallow } from 'zustand/react/shallow'

import { useMediaViewerStore } from '@lib/state/components/MediaViewer'
import { Theme } from '@lib/theme/ThemeManager'

const MediaViewer = () => {
    const insets = useSafeAreaInsets()
    const { color, fontSize } = Theme.useTheme()
    const { uri, label, hide } = useMediaViewerStore(
        useShallow((state) => ({
            uri: state.uri,
            label: state.label,
            hide: state.hide,
        }))
    )

    useEffect(() => {
        const subscription = AppState.addEventListener('change', (state) => {
            if (state !== 'active') hide()
        })
        return () => subscription.remove()
    }, [hide])

    return (
        <Modal
            transparent
            statusBarTranslucent
            navigationBarTranslucent
            animationType="fade"
            visible={!!uri}
            onRequestClose={hide}>
            <Pressable
                accessibilityHint="Closes the full-screen image"
                accessibilityLabel={label ? `View ${label}. Tap to close` : 'Image. Tap to close'}
                accessibilityRole="button"
                onPress={hide}
                style={styles.backdrop}>
                <View
                    pointerEvents="none"
                    style={[
                        styles.imageContainer,
                        {
                            paddingTop: insets.top + 16,
                            paddingBottom: insets.bottom + 16,
                        },
                    ]}>
                    {uri && (
                        <Image
                            accessible
                            accessibilityLabel={label ?? 'Full-screen image'}
                            source={{ uri: uri }}
                            style={styles.image}
                            contentFit="contain"
                        />
                    )}
                    <Text
                        style={[
                            styles.closeHint,
                            { color: color.text._100, fontSize: fontSize.s },
                        ]}>
                        Tap anywhere to close
                    </Text>
                </View>
            </Pressable>
        </Modal>
    )
}

export default MediaViewer

const styles = StyleSheet.create({
    backdrop: {
        flex: 1,
        backgroundColor: '#000000f5',
    },
    imageContainer: {
        flex: 1,
        paddingHorizontal: 12,
    },
    image: {
        flex: 1,
        width: '100%',
    },
    closeHint: {
        textAlign: 'center',
        paddingTop: 12,
    },
})
