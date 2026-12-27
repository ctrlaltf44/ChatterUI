import { AntDesign } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import Alert from '@components/views/Alert'
import ContextMenu from '@components/views/ContextMenu'
import HeaderButton from '@components/views/HeaderButton'
import HeaderTitle from '@components/views/HeaderTitle'
import { Logger } from '@lib/state/Logger'
import { Theme } from '@lib/theme/ThemeManager'
import { FileUtils, saveStringToDownload } from '@lib/utils/File'
import {
    createGenerationSettingsBundle,
    getGenerationSettingsFilename,
    importGenerationSettingsBundle,
    parseGenerationSettingsBundle,
} from '@lib/utils/GenerationSettingsBundle'

type HubRoute = {
    title: string
    detail: string
    path: string
    icon: keyof typeof AntDesign.glyphMap
}

const FormattingHub = () => {
    const router = useRouter()
    const styles = useStyles()

    const handleExport = async () => {
        try {
            const bundle = createGenerationSettingsBundle()
            const filename = getGenerationSettingsFilename(bundle.promptPreset.name)
            await saveStringToDownload(JSON.stringify(bundle, null, 2), filename, 'utf8')
            Logger.infoToast(`Saved "${filename}" to Downloads`)
        } catch (error) {
            Logger.errorToast(`Failed to export generation settings: ${error}`)
        }
    }

    const handleImport = async () => {
        const result = await FileUtils.pickJSON({ type: 'application/json' })
        if (!result.success) return

        try {
            const bundle = parseGenerationSettingsBundle(result.data)
            Alert.alert({
                title: 'Import Generation Settings',
                description: `Add and activate "${bundle.promptPreset.name}" with sampler "${bundle.samplerPreset.name}", then apply its regex and runtime settings? API connections, keys, theme, and general app settings will not change.`,
                buttons: [
                    { label: 'Cancel' },
                    {
                        label: 'Import',
                        onPress: async () => {
                            try {
                                const imported = await importGenerationSettingsBundle(bundle)
                                Logger.infoToast(
                                    `Activated "${imported.promptPresetName}" and "${imported.samplerPresetName}"`
                                )
                            } catch (error) {
                                Logger.errorToast(`Failed to import generation settings: ${error}`)
                            }
                        },
                    },
                ],
            })
        } catch (error) {
            Logger.errorToast(`Invalid generation settings file: ${error}`)
        }
    }

    const headerRight = () => (
        <ContextMenu
            triggerAccessibilityLabel="Import or export generation settings"
            triggerIcon="save"
            triggerIconSize={24}
            placement="bottom"
            buttons={[
                {
                    label: 'Export Generation Settings',
                    icon: 'export',
                    onPress: (close) => {
                        close()
                        handleExport()
                    },
                },
                {
                    label: 'Import Generation Settings',
                    icon: 'import',
                    onPress: (close) => {
                        close()
                        handleImport()
                    },
                },
            ]}
        />
    )

    const routes: HubRoute[] = [
        {
            title: 'Prompt Presets',
            detail: 'Edit prompt order, ST prompt blocks, imports, exports, and legacy templates.',
            path: '/formatting/prompts',
            icon: 'profile',
        },
        {
            title: 'Regex Scripts',
            detail: 'Manage display, prompt, user-input, and assistant-output transformations.',
            path: '/formatting/regex',
            icon: 'filter',
        },
        {
            title: 'Runtime Options',
            detail: 'Stops, thinking tag handling, context flags, names, timestamps, and media.',
            path: '/formatting/runtime',
            icon: 'setting',
        },
        {
            title: 'Text Autoformatter',
            detail: 'Choose the automatic greeting/message speech and action format.',
            path: '/formatting/autoformatter',
            icon: 'edit',
        },
    ]

    return (
        <SafeAreaView style={styles.screen} edges={['bottom']}>
            <HeaderTitle title="Formatting" />
            <HeaderButton headerRight={headerRight} />
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
                <View style={styles.routes}>
                    {routes.map((item) => (
                        <TouchableOpacity
                            key={item.path}
                            accessibilityRole="button"
                            accessibilityLabel={item.title}
                            accessibilityHint={item.detail}
                            style={styles.routeRow}
                            onPress={() => router.push(item.path as never)}>
                            <View style={styles.routeIcon}>
                                <AntDesign name={item.icon} size={22} style={styles.icon} />
                            </View>
                            <View style={styles.routeText}>
                                <Text style={styles.routeTitle}>{item.title}</Text>
                                <Text style={styles.routeDetail}>{item.detail}</Text>
                            </View>
                            <AntDesign name="right" size={16} style={styles.chevron} />
                        </TouchableOpacity>
                    ))}
                </View>
            </ScrollView>
        </SafeAreaView>
    )
}

export default FormattingHub

const useStyles = () => {
    const { color, spacing, fontSize, borderRadius, borderWidth } = Theme.useTheme()

    return StyleSheet.create({
        screen: {
            flex: 1,
            backgroundColor: color.neutral._100,
        },
        content: {
            paddingHorizontal: spacing.xl,
            paddingTop: spacing.xl,
            paddingBottom: spacing.xl3,
        },
        routes: {
            borderTopWidth: borderWidth.m,
            borderTopColor: color.neutral._300,
        },
        routeRow: {
            minHeight: 82,
            flexDirection: 'row',
            alignItems: 'center',
            columnGap: spacing.m,
            paddingVertical: spacing.m,
            borderBottomWidth: borderWidth.m,
            borderBottomColor: color.neutral._300,
        },
        routeIcon: {
            width: 42,
            height: 42,
            borderRadius: borderRadius.s,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: color.neutral._200,
        },
        icon: {
            color: color.primary._500,
        },
        routeText: {
            flex: 1,
            rowGap: 4,
        },
        routeTitle: {
            color: color.text._100,
            fontWeight: '700',
            fontSize: fontSize.m,
        },
        routeDetail: {
            color: color.text._500,
            lineHeight: 18,
        },
        chevron: {
            color: color.text._500,
        },
    })
}
