import { useState } from 'react'
import { View } from 'react-native'
import Markdown from 'react-native-markdown-display'

import ThemedButton from '@components/buttons/ThemedButton'
import AnimatedEllipsis from '@components/text/AnimatedEllipsis'
import { useTextFilter } from '@lib/hooks/TextFilter'
import { MarkdownStyle } from '@lib/markdown/Markdown'
import { Chats, useInference } from '@lib/state/Chat'
import { stripHiddenComments } from '@lib/utils/HiddenComments'

type ChatTextProps = {
    nowGenerating: boolean
    index: number
}

const ChatTextLast: React.FC<ChatTextProps> = ({ nowGenerating, index }) => {
    const { markdown, rules, style } = MarkdownStyle.useCustomFormatting()
    const { swipeText, swipeId } = Chats.useSwipeData(index)
    const { buffer } = Chats.useBuffer()
    const [showHidden, setShowHidden] = useState(false)
    const currentSwipeId = useInference((state) => state.currentSwipeId)

    const displayedText = stripHiddenComments(swipeText?.trim() ?? '')
    const filteredText = useTextFilter(displayedText)
    const renderedText = showHidden ? displayedText : filteredText.result
    const renderedBuffer = stripHiddenComments(buffer.data.trim())
    const isStreamingThisMessage = nowGenerating && swipeId === currentSwipeId

    return (
        <View style={{ minHeight: 10 }}>
            {isStreamingThisMessage && buffer.data === '' && <AnimatedEllipsis />}
            <Markdown mergeStyle={false} markdownit={markdown} rules={rules} style={style}>
                {isStreamingThisMessage ? renderedBuffer : renderedText}
            </Markdown>
            {filteredText.found && (
                <View style={{ flexDirection: 'row' }}>
                    <ThemedButton
                        onPress={() => setShowHidden(!showHidden)}
                        variant="secondary"
                        label={showHidden ? 'Hide Filtered' : 'Show Filtered'}
                        labelStyle={{ flex: 0, fontSize: 12 }}
                        buttonStyle={{
                            paddingVertical: 0,
                            paddingHorizontal: 0,
                            borderWidth: 0,
                        }}
                    />
                </View>
            )}
        </View>
    )
}

export default ChatTextLast
