import React, { useState } from 'react'
import { View } from 'react-native'
import Markdown from 'react-native-markdown-display'

import ThemedButton from '@components/buttons/ThemedButton'
import { useTextFilter } from '@lib/hooks/TextFilter'
import { MarkdownStyle } from '@lib/markdown/Markdown'
import { Chats } from '@lib/state/Chat'
import { stripHiddenComments } from '@lib/utils/HiddenComments'

type ChatTextProps = {
    nowGenerating: boolean
    index: number
}

const ChatText: React.FC<ChatTextProps> = ({ index }) => {
    const { markdown, rules, style } = MarkdownStyle.useCustomFormatting()
    const [showHidden, setShowHidden] = useState(false)
    const { swipeText } = Chats.useSwipeData(index)

    const displayedText = stripHiddenComments(swipeText?.trim() ?? '')
    const filteredText = useTextFilter(displayedText)
    const renderedText = showHidden ? displayedText : filteredText.result

    return (
        <View style={{ minHeight: 10 }}>
            <Markdown mergeStyle={false} markdownit={markdown} rules={rules} style={style}>
                {renderedText}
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
                            paddingBottom: 0,
                            paddingHorizontal: 0,
                            borderWidth: 0,
                        }}
                    />
                </View>
            )}
        </View>
    )
}

export default React.memo(ChatText)
