import { migrate } from 'drizzle-orm/expo-sqlite/migrator'
import { SplashScreen } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native'

import HeaderTitle from '@components/views/HeaderTitle'
import { db } from '@db'
import { Theme } from '@lib/theme/ThemeManager'
import { loadChatOnInit, startupApp, useTextIntentFocus } from '@lib/utils/Startup'
import CharacterList from '@screens/CharacterListScreen'

import migrations from '../db/migrations/migrations'

type StartupStatus = 'starting' | 'ready' | 'failed'

let initialization: Promise<void> | undefined
const initializeApp = () => {
    initialization ??= migrate(db, migrations)
        .then(() => startupApp())
        .catch((error) => {
            // A failed run may be safely retried; successful initialization remains shared.
            initialization = undefined
            throw error
        })
    return initialization
}

const errorMessage = (error: unknown) =>
    error instanceof Error ? error.message : 'An unknown startup error occurred.'

const Home = () => {
    const styles = useStyles()
    const [status, setStatus] = useState<StartupStatus>('starting')
    const [startupError, setStartupError] = useState<string>()
    const [attempt, setAttempt] = useState(0)

    // Process-text intents may load a chat, so ignore them until the schema and
    // persisted store migrations are both ready.
    useTextIntentFocus(status === 'ready')

    useEffect(() => {
        let cancelled = false

        const initialize = async () => {
            setStatus('starting')
            setStartupError(undefined)
            try {
                await initializeApp()
                if (!cancelled) setStatus('ready')
            } catch (error) {
                if (!cancelled) {
                    setStartupError(errorMessage(error))
                    setStatus('failed')
                }
            } finally {
                await SplashScreen.hideAsync().catch(() => undefined)
            }
        }

        void initialize()
        return () => {
            cancelled = true
        }
    }, [attempt])

    useEffect(() => {
        if (status !== 'ready') return
        void loadChatOnInit().catch((error) => {
            setStartupError(errorMessage(error))
            setStatus('failed')
        })
    }, [status])

    const retryStartup = useCallback(() => setAttempt((value) => value + 1), [])

    if (status === 'failed')
        return (
            <View style={styles.centeredContainer} accessibilityLiveRegion="polite">
                <HeaderTitle />
                <Text accessibilityRole="header" style={styles.title}>
                    App Startup Failed
                </Text>
                <Text selectable style={styles.errorLog}>
                    {startupError}
                </Text>
                <Text style={styles.subtitle}>
                    Your data has not been deleted. You can try the migration and startup routine
                    again. Save a screenshot of this message if the problem continues.
                </Text>
                <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel="Try app startup again"
                    onPress={retryStartup}
                    style={styles.button}>
                    <Text style={styles.buttonText}>Try Again</Text>
                </TouchableOpacity>
            </View>
        )

    if (status === 'ready') return <CharacterList />
    return (
        <View style={styles.centeredContainer} accessibilityLiveRegion="polite">
            <HeaderTitle />
            <Text style={styles.subtitle}>Preparing your data…</Text>
        </View>
    )
}

export default Home

const useStyles = () => {
    const { color, spacing, fontSize, borderWidth } = Theme.useTheme()
    return StyleSheet.create({
        centeredContainer: {
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
        },

        title: {
            color: color.text._300,
            fontSize: fontSize.xl2,
        },

        subtitle: {
            color: color.text._400,
            marginHorizontal: 24,
            textAlign: 'center',
        },

        errorLog: {
            color: color.text._400,
            fontSize: fontSize.s,
            paddingHorizontal: spacing.xl,
            paddingVertical: spacing.l,
            borderRadius: 12,
            margin: spacing.xl2,
            backgroundColor: 'black',
        },

        buttonText: {
            color: color.text._100,
        },

        button: {
            marginTop: spacing.xl,
            paddingVertical: spacing.l,
            paddingHorizontal: spacing.xl2,
            columnGap: spacing.m,
            borderRadius: spacing.xl2,
            borderWidth: borderWidth.m,
            borderColor: color.primary._500,
        },
    })
}
