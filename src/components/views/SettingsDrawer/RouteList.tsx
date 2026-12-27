import { AntDesign } from '@expo/vector-icons'
import { Href, usePathname, useRouter } from 'expo-router'
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import Animated, { Easing, SlideInLeft } from 'react-native-reanimated'

import Drawer from '@components/views/Drawer'
import { Theme } from '@lib/theme/ThemeManager'

type ButtonData = {
    name: string
    path?: Href
    icon?: keyof typeof AntDesign.glyphMap
    onPress?: () => void
}

type DrawerButtonProps = {
    item: ButtonData
    index: number
}

const DrawerButton = ({ item, index }: DrawerButtonProps) => {
    const styles = useStyles()
    const router = useRouter()
    const { color } = Theme.useTheme()
    const setShow = Drawer.useDrawerStore((state) => state.setShow)

    const closeSettingsDrawer = () => {
        setShow(Drawer.ID.SETTINGS, false)
    }

    return (
        <Animated.View
            entering={SlideInLeft.duration(500 + index * 30)
                .withInitialValues({ originX: index * -150 + -400 })
                .easing(Easing.out(Easing.exp))}>
            <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={item.name}
                style={styles.largeButton}
                onPress={() => {
                    if (item.onPress) {
                        closeSettingsDrawer()
                        item.onPress()
                        return
                    }
                    if (item.path) {
                        closeSettingsDrawer()
                        router.push(item.path)
                    }
                }}>
                <AntDesign size={24} name={item.icon ?? 'question'} color={color.text._400} />
                <Text style={styles.largeButtonText}>{item.name}</Text>
            </TouchableOpacity>
        </Animated.View>
    )
}

type RouteSection = { title?: string; items: ButtonData[] }

const RouteList = () => {
    const styles = useStyles()
    const router = useRouter()
    const pathname = usePathname()
    const sections = getSections({
        inChat: pathname === '/chat',
        goToMainMenu: () => setTimeout(() => router.back(), 300),
    })
    let index = 0
    return (
        <ScrollView showsVerticalScrollIndicator={false}>
            {sections.map((section) => (
                <View key={section.title ?? 'top'} style={styles.section}>
                    {section.title && <Text style={styles.sectionTitle}>{section.title}</Text>}
                    {section.items.map((item) => (
                        <DrawerButton
                            key={item.path?.toString() ?? item.name}
                            item={item}
                            index={index++}
                        />
                    ))}
                </View>
            ))}
        </ScrollView>
    )
}

export default RouteList

const useStyles = () => {
    const { color, spacing, fontSize } = Theme.useTheme()
    return StyleSheet.create({
        largeButtonText: {
            fontSize: fontSize.xl,
            paddingVertical: spacing.l,
            paddingLeft: spacing.xl,
            color: color.text._100,
        },

        section: {
            paddingTop: spacing.l,
        },

        sectionTitle: {
            fontSize: fontSize.s,
            color: color.text._500,
            paddingLeft: spacing.xl2,
            paddingBottom: spacing.s,
            textTransform: 'uppercase',
            letterSpacing: 1,
        },

        largeButton: {
            paddingLeft: spacing.xl,
            minHeight: 48,
            flexDirection: 'row',
            alignItems: 'center',
        },
    })
}

const getSections = ({
    inChat,
    goToMainMenu,
}: {
    inChat: boolean
    goToMainMenu: () => void
}): RouteSection[] => [
    ...(inChat
        ? [{ items: [{ name: 'Main Menu', icon: 'backward' as const, onPress: goToMainMenu }] }]
        : []),
    {
        title: 'Generation',
        items: [
            { name: 'API', path: '/connections', icon: 'link' },
            { name: 'Sampler', path: '/sampler', icon: 'control' },
            { name: 'Formatting', path: '/formatting', icon: 'profile' },
            { name: 'Lorebooks', path: '/lorebooks', icon: 'book' },
        ],
    },
    {
        title: 'App',
        items: [
            { name: 'Settings', path: '/settings', icon: 'setting' },
            { name: 'Logs', path: '/logs', icon: 'code' },
            { name: 'About', path: '/about', icon: 'info-circle' },
        ],
    },
]
