import { AntDesign } from '@expo/vector-icons'
import { SplashScreen, Stack } from 'expo-router'
import { setOptions } from 'expo-splash-screen'
import { useEffect, useState } from 'react'
import { AppState, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { KeyboardProvider } from 'react-native-keyboard-controller'

import { AlertProvider } from '@components/views/Alert'
import HeaderTitle from '@components/views/HeaderTitle'
import MediaViewer from '@components/views/MediaViewer'
import { PortalHost } from '@components/views/Portal'
import { APIManager } from '@lib/engine/API/APIManagerState'
import useLocalAuth from '@lib/hooks/LocalAuth'
import { useAppStateNotificationObserver } from '@lib/notifications/Notifications'
import { Theme } from '@lib/theme/ThemeManager'
import { useDevBridge } from '@lib/utils/DevBridge'
import { sweepStaleCache } from '@lib/utils/File'

SplashScreen.preventAutoHideAsync()
setOptions({
    fade: true,
    duration: 350,
})

const Layout = () => {
    const { color, spacing, borderWidth, fontSize } = Theme.useTheme()
    const { authorized, ready, retry } = useLocalAuth()
    const [appState, setAppState] = useState(AppState.currentState)
    useAppStateNotificationObserver()
    useDevBridge()

    useEffect(() => {
        const hydrateCredentials = () =>
            void APIManager.useConnectionsStore.getState().hydrateCredentials()
        hydrateCredentials()
        const hydrationSubscription =
            APIManager.useConnectionsStore.persist.onFinishHydration(hydrateCredentials)
        return hydrationSubscription
    }, [])

    useEffect(() => {
        sweepStaleCache()
    }, [])

    useEffect(() => {
        const subscription = AppState.addEventListener('change', setAppState)
        return () => subscription.remove()
    }, [])

    useEffect(() => {
        // If auth blocks the index route, its startup routine cannot dismiss the
        // splash screen; reveal the root-level lock screen after auth initializes.
        if (ready && !authorized) void SplashScreen.hideAsync().catch(() => undefined)
    }, [authorized, ready])

    // Authentication belongs above the router so direct links cannot mount a
    // protected screen. The opaque inactive-state cover also prevents React
    // content appearing in ordinary app-switcher snapshots where FLAG_SECURE is
    // unavailable through the current Expo dependencies.
    const protectedContent = authorized ? (
        <Stack
            screenOptions={{
                headerBackButtonDisplayMode: 'minimal',
                headerStyle: { backgroundColor: color.neutral._100 },
                headerTitleStyle: { color: color.text._100 },
                headerTintColor: color.text._100,
                contentStyle: { backgroundColor: color.neutral._100 },
                headerShadowVisible: false,
                headerTitleAlign: 'center',
                statusBarStyle: 'auto',
            }}>
            <Stack.Screen name="index" options={{ animation: 'fade' }} />
        </Stack>
    ) : (
        <View style={styles.centeredContainer}>
            <HeaderTitle />
            {ready && (
                <>
                    <AntDesign name="lock" size={120} color={color.text._500} />
                    <Text
                        style={[styles.title, { color: color.text._300, fontSize: fontSize.xl2 }]}>
                        Authentication Required
                    </Text>
                    <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel="Try authentication again"
                        onPress={retry}
                        style={{
                            paddingVertical: spacing.l,
                            paddingHorizontal: spacing.xl2,
                            borderRadius: spacing.xl2,
                            borderWidth: borderWidth.m,
                            borderColor: color.primary._500,
                        }}>
                        <Text style={{ color: color.text._100 }}>Try Again</Text>
                    </TouchableOpacity>
                </>
            )}
        </View>
    )

    return (
        <GestureHandlerRootView style={{ flex: 1, backgroundColor: color.neutral._100 }}>
            <KeyboardProvider>
                <AlertProvider />
                {protectedContent}
                <MediaViewer />
                <PortalHost />
                {appState !== 'active' && (
                    <View
                        accessibilityElementsHidden
                        importantForAccessibility="no-hide-descendants"
                        style={[StyleSheet.absoluteFill, { backgroundColor: color.neutral._100 }]}
                    />
                )}
            </KeyboardProvider>
        </GestureHandlerRootView>
    )
}

const styles = StyleSheet.create({
    centeredContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        rowGap: 48,
    },
    title: {
        textAlign: 'center',
    },
})

export default Layout
