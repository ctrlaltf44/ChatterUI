import { setStringAsync } from 'expo-clipboard'
import { Image } from 'expo-image'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
    Alert,
    Linking,
    Platform,
    Pressable,
    StyleSheet,
    Text,
    useWindowDimensions,
    View,
} from 'react-native'
import { MarkdownIt } from 'react-native-markdown-display'
import MathJax from 'react-native-mathjax-svg'

import ThemedButton from '@components/buttons/ThemedButton'
import Accordion from '@components/views/Accordion'
import { ChatStyle } from '@lib/state/ChatStyle'
import { useMediaViewerStore } from '@lib/state/components/MediaViewer'
import { Instructs } from '@lib/state/Instructs'
import { Logger } from '@lib/state/Logger'
import { Theme } from '@lib/theme/ThemeManager'
import { normalizeChatterUIThinkingFormats } from '@lib/utils/SillyTavernPreset'

import htmlPlugin from './MarkdownHtmlPlugin'
import latexPlugin from './MarkdownLatexPlugin'
import doubleQuotePlugin from './MarkdownQuotePlugin'
import thinkPlugin from './MarkdownThinkPlugin'
import { buildThinkTags } from './ThinkTags'

// React Native's URL class appends '/' to paths without ?/# (breaking image links) and
// misreads '@' in paths as credentials, so validate the raw string instead.
const safeExternalURL = (value: unknown) => {
    if (typeof value !== 'string') return undefined
    const url = value.trim()
    if (!url || url.length > 2048 || /[\u0000-\u001f\u007f\s]/.test(url)) return undefined
    if (/^mailto:[^\s]+$/i.test(url)) return url
    const match = url.match(/^https?:\/\/([^/?#]+)/i)
    if (!match) return undefined
    const authority = match[1]
    if (authority.includes('@') || authority.startsWith(':')) return undefined
    return url
}

const safeImageSource = (value: unknown) => {
    if (typeof value !== 'string') return undefined
    if (
        value.length <= 12 * 1024 * 1024 &&
        /^data:image\/(?:png|gif|jpe?g|webp);base64,/i.test(value)
    )
        return value
    const url = safeExternalURL(value)
    return url?.startsWith('https://') || url?.startsWith('http://') ? url : undefined
}

// Some image hosts reject requests without a browser-like User-Agent or Accept header.
const imageHeaders = {
    'User-Agent':
        'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
}

const MarkdownImage = ({ node, styles }: { node: any; styles: any }) => {
    const { width: windowWidth } = useWindowDimensions()
    const showMedia = useMediaViewerStore((state) => state.show)
    const [dimensions, setDimensions] = useState({ width: 0, height: 0 })
    const [failed, setFailed] = useState(false)
    const src = safeImageSource(node.attributes?.src)
    const alt = node.attributes?.alt

    useEffect(() => {
        setFailed(false)
        setDimensions({ width: 0, height: 0 })
    }, [src])

    if (!src || failed) {
        return (
            <Text key={node.key} style={styles.text} accessibilityLabel={alt}>
                {alt ? `[Image: ${alt}]` : '[Image unavailable]'}
            </Text>
        )
    }

    const maxWidth = Math.max(120, windowWidth - 100)
    const imageWidth = dimensions.width ? Math.min(maxWidth, dimensions.width) : maxWidth
    const aspectRatio =
        dimensions.width > 0 && dimensions.height > 0
            ? dimensions.width / dimensions.height
            : 16 / 9

    return (
        <Pressable
            key={node.key}
            accessibilityHint="Opens the image full screen"
            accessibilityLabel={alt ? `View ${alt}` : 'View image'}
            accessibilityRole="imagebutton"
            onPress={(event) => {
                event.stopPropagation()
                showMedia(src, alt)
            }}
            style={{ width: imageWidth, aspectRatio: aspectRatio }}>
            <Image
                source={{ uri: src, headers: src.startsWith('data:') ? undefined : imageHeaders }}
                style={[styles.image, { width: '100%', height: '100%' }]}
                contentFit="contain"
                onLoad={(event) =>
                    setDimensions({
                        width: event.source.width,
                        height: event.source.height,
                    })
                }
                onError={() => setFailed(true)}
            />
        </Pressable>
    )
}

const confirmExternalURL = (href: string) => {
    let destination = href
    try {
        const url = new URL(href)
        destination = url.protocol === 'mailto:' ? href : `${url.protocol}//${url.host}`
    } catch {}
    Alert.alert(
        'Open external link?',
        `This link leaves ChatterUI and may share information with:\n\n${destination}`,
        [
            { text: 'Cancel', style: 'cancel' },
            {
                text: 'Open Link',
                onPress: () =>
                    void Linking.openURL(href).catch(() =>
                        Logger.errorToast('Could not open link')
                    ),
            },
        ]
    )
}

export namespace MarkdownStyle {
    export const Rules = MarkdownIt({ typographer: true })
        .use(htmlPlugin)
        .use(thinkPlugin)
        .use(doubleQuotePlugin)
        .use(latexPlugin)

    export const RenderRules = {
        image: (node: any, children: any, parent: any, styles: any) => (
            <MarkdownImage key={node.key} node={node} styles={styles} />
        ),
        link: (node: any, children: any, parent: any, styles: any) => {
            const href = safeExternalURL(node.attributes?.href)
            return (
                <Text
                    key={node.key}
                    style={href ? styles.link : styles.text}
                    onPress={href ? () => confirmExternalURL(href) : undefined}>
                    {children}
                </Text>
            )
        },
        blocklink: (node: any, children: any, parent: any, styles: any) => {
            const href = safeExternalURL(node.attributes?.href)
            return (
                <View key={node.key} style={styles.blocklink}>
                    <Text
                        style={href ? styles.link : styles.text}
                        onPress={href ? () => confirmExternalURL(href) : undefined}>
                        {children}
                    </Text>
                </View>
            )
        },
        fence: (node: any, children: any, parent: any, styles: any, inheritedStyles = {}) => {
            let { content, sourceInfo } = node
            if (
                typeof node.content === 'string' &&
                node.content.charAt(node.content.length - 1) === '\n'
            ) {
                content = node.content.substring(0, node.content.length - 1)
            }
            return (
                <View key={node.key}>
                    <View style={styles.fenceHeader}>
                        <Text style={{ color: styles.fenceHeader.color }}>
                            {sourceInfo || 'Code'}
                        </Text>
                        {content && (
                            <ThemedButton
                                iconName="copy"
                                variant="tertiary"
                                iconStyle={{ color: styles.fenceHeader.color }}
                                onPress={() => {
                                    setStringAsync(content)
                                        .then(() => {
                                            Logger.infoToast('Copied Code')
                                        })
                                        .catch(() => {
                                            Logger.errorToast('Failed to copy to clipboard')
                                        })
                                }}
                            />
                        )}
                    </View>
                    <Text style={[inheritedStyles, styles.fence]}>{content}</Text>
                </View>
            )
        },
        double_quote: (node: any, children: any, parent: any, styles: any) => {
            return (
                <Text key={node.key} style={styles.double_quote}>
                    “{children}”
                </Text>
            )
        },
        think: (node: any, children: any, parent: any, styles: any) => {
            return (
                <Accordion
                    key={node.key}
                    persistKey={`think:${node.map?.[0] ?? node.key}`}
                    label={node.sourceInfo ? 'Thought Process' : 'Thinking...'}
                    style={{
                        flex: 1,
                        marginBottom: 8,
                        elevation: 8,
                    }}>
                    {children}
                </Accordion>
            )
        },
        latex_block: (node: any, children: any, parent: any, styles: any) => {
            const { content } = node
            return (
                <MathJax
                    key={node.key}
                    style={styles.latex_block}
                    color={styles.latex_block.color ?? 'white'}>
                    {content}
                </MathJax>
            )
        },
        latex_inline: (node: any, children: any, parent: any, styles: any) => {
            const { content } = node
            return (
                <MathJax
                    key={node.key}
                    style={styles.latex_inline}
                    color={styles.latex_inline.color ?? 'white'}>
                    {content}
                </MathJax>
            )
        },
    }

    export const useCustomFormatting = () => {
        const mdStyle = useMarkdownStyle()
        const thinkingSettingsJSON = Instructs.useInstruct(
            (state) => state.data?.sillytavern_settings_json
        )
        const thinkingFormats = useMemo(() => {
            if (!thinkingSettingsJSON) return []
            try {
                return normalizeChatterUIThinkingFormats(JSON.parse(thinkingSettingsJSON))
            } catch {
                return []
            }
        }, [thinkingSettingsJSON])

        const { markdown, rules, style } = useMemo(
            () => ({
                markdown: MarkdownIt({ typographer: true })
                    .use(htmlPlugin)
                    .use(thinkPlugin, { tags: buildThinkTags(thinkingFormats) })
                    .use(doubleQuotePlugin)
                    .use(latexPlugin),
                rules: RenderRules,
                style: mdStyle,
            }),
            [mdStyle, thinkingFormats]
        )
        return { markdown, rules, style }
    }

    export const useMarkdownStyle = () => {
        const { color, spacing, borderRadius } = Theme.useTheme()
        const { fontSize, textWeight } = ChatStyle.useChatStyle()

        const getModifiedFontSize = useCallback(
            (size: number) =>
                Math.max(ChatStyle.MIN_FONT_SIZE, ChatStyle.sizeModifierMap[fontSize] + size),
            [fontSize]
        )

        const getModifiedFontWeight = useCallback(
            (weight: number) => {
                const newWeight = Math.max(
                    200,
                    Math.min(900, weight + (ChatStyle.weightModifierMap?.[textWeight] ?? 0))
                )
                return `${newWeight}` as any
            },
            [textWeight]
        )

        return useMemo(
            () =>
                StyleSheet.create({
                    double_quote: { color: color.quote },
                    // The main container
                    body: {},

                    // Headings
                    heading1: {
                        flexDirection: 'row',
                        fontSize: getModifiedFontSize(32),
                        color: color.text._100,
                        fontWeight: getModifiedFontWeight(500),
                    },
                    heading2: {
                        flexDirection: 'row',
                        fontSize: getModifiedFontSize(24),
                        color: color.text._100,
                        fontWeight: getModifiedFontWeight(500),
                    },
                    heading3: {
                        flexDirection: 'row',
                        fontSize: getModifiedFontSize(18),
                        color: color.text._100,
                        fontWeight: getModifiedFontWeight(500),
                    },
                    heading4: {
                        flexDirection: 'row',
                        fontSize: getModifiedFontSize(16),
                        color: color.text._100,
                        fontWeight: getModifiedFontWeight(500),
                    },
                    heading5: {
                        flexDirection: 'row',
                        fontSize: getModifiedFontSize(13),
                        color: color.text._100,
                        fontWeight: getModifiedFontWeight(500),
                    },
                    heading6: {
                        flexDirection: 'row',
                        fontSize: getModifiedFontSize(11),
                        color: color.text._100,
                        fontWeight: getModifiedFontWeight(500),
                    },

                    // Horizontal Rule
                    hr: {
                        backgroundColor: color.primary._500,
                        height: 1,
                        marginTop: spacing.m,
                    },

                    // Emphasis
                    strong: {
                        fontWeight: getModifiedFontWeight(700),
                        color: color.text._100,
                    },
                    em: {
                        fontStyle: 'italic',
                        color: color.text._400,
                    },
                    s: {
                        textDecorationLine: 'line-through',
                        color: color.text._400,
                    },

                    // Blockquotes
                    blockquote: {
                        backgroundColor: color.neutral._200,
                        borderColor: color.primary._500,
                        borderLeftWidth: 4,
                        marginLeft: spacing.sm,
                        paddingHorizontal: spacing.sm,
                        color: color.text._400,
                    },

                    // Lists
                    bullet_list: {
                        marginVertical: spacing.sm,
                    },
                    ordered_list: {
                        marginVertical: spacing.sm,
                    },
                    list_item: {
                        flexDirection: 'row',
                        justifyContent: 'flex-start',
                        color: color.text._100,
                    },
                    // @pseudo class, does not have a unique render rule
                    bullet_list_icon: {
                        color: color.text._400,
                        marginLeft: spacing.m,
                        marginRight: spacing.m,
                    },
                    // @pseudo class, does not have a unique render rule
                    bullet_list_content: {
                        flex: 1,
                    },
                    // @pseudo class, does not have a unique render rule
                    ordered_list_icon: {
                        color: color.text._400,
                        marginLeft: spacing.m,
                        marginRight: spacing.m,
                    },
                    // @pseudo class, does not have a unique render rule
                    ordered_list_content: {
                        flex: 1,
                    },

                    // Code
                    code_inline: {
                        backgroundColor: color.neutral._200,
                        paddingHorizontal: spacing.m,
                        flex: 1,
                        borderRadius: 4,
                        ...Platform.select({
                            ios: {
                                fontFamily: 'Courier',
                            },
                            android: {
                                fontFamily: 'monospace',
                            },
                        }),
                    },
                    code_block: {
                        color: color.text._400,
                        borderWidth: 1,
                        borderColor: color.neutral._100,
                        backgroundColor: color.neutral._200,
                        padding: 4,
                        borderRadius: 8,
                        ...Platform.select({
                            ios: {
                                fontFamily: 'Courier',
                            },
                            android: {
                                fontFamily: 'monospace',
                            },
                        }),
                    },
                    fence: {
                        color: color.text._300,
                        backgroundColor: color.neutral._100,
                        borderColor: color.neutral._200,
                        borderWidth: 2,
                        paddingLeft: spacing.l,
                        paddingRight: spacing.l,
                        paddingVertical: spacing.m,
                        marginBottom: spacing.m,
                        borderBottomLeftRadius: borderRadius.m,
                        borderBottomRightRadius: borderRadius.m,
                        ...Platform.select({
                            ios: {
                                fontFamily: 'Courier',
                            },
                            android: {
                                fontFamily: 'monospace',
                            },
                        }),
                    },

                    fenceHeader: {
                        color: color.text._300,
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        paddingVertical: 4,
                        paddingHorizontal: 12,
                        backgroundColor: color.neutral._200,
                        borderTopLeftRadius: borderRadius.m,
                        borderTopRightRadius: borderRadius.m,
                        marginTop: spacing.sm,
                    },

                    // Tables
                    table: {
                        borderWidth: 2,
                        borderColor: color.neutral._300,
                        borderRadius: borderRadius.m,
                        marginBottom: spacing.m,
                        overflow: 'hidden',
                    },
                    thead: {
                        backgroundColor: color.neutral._300,
                    },
                    tbody: {
                        backgroundColor: color.neutral._200,
                    },
                    th: {
                        flex: 1,
                        padding: 8,
                    },
                    tr: {
                        borderBottomWidth: 1,
                        borderColor: color.neutral._300,
                        flexDirection: 'row',
                        fontSize: getModifiedFontSize(14),
                    },
                    td: {
                        flex: 1,
                        padding: 8,
                    },

                    // Links
                    link: {
                        textDecorationLine: 'underline',
                    },
                    blocklink: {
                        flex: 1,
                        borderColor: '#000000',
                        borderBottomWidth: 1,
                    },

                    // Images
                    image: {
                        minWidth: 30,
                        minHeight: 30,
                    },

                    // Text Output
                    text: {},

                    textgroup: {
                        fontWeight: getModifiedFontWeight(400),
                        color: color.text._100,
                    },
                    latex_inline: {
                        color: color.text._300,
                    },
                    latex_block: {
                        color: color.text._300,
                        marginTop: spacing.l,
                        marginBottom: spacing.sm,
                    },
                    paragraph: {
                        flexWrap: 'wrap',
                        flexDirection: 'row',
                        alignItems: 'flex-start',
                        justifyContent: 'flex-start',
                        width: '100%',
                        color: color.text._100,
                        marginVertical: spacing.sm,
                        fontSize: getModifiedFontSize(14),
                    },

                    hardbreak: {
                        width: '100%',
                        height: 1,
                        color: color.text._100,
                    },
                    softbreak: {},

                    // Believe these are never used but retained for completeness
                    pre: {},
                    inline: {},
                    span: {},
                }),
            [color, spacing, borderRadius, getModifiedFontSize, getModifiedFontWeight]
        )
    }
}
