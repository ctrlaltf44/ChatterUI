import { Dimensions, Pressable, View } from 'react-native'

import ScaledImage from '@components/views/ScaledImage'
import { Chats } from '@lib/state/Chat'
import { useMediaViewerStore } from '@lib/state/components/MediaViewer'

type ChatAttachmentsProps = {
    index: number
}

const ChatAttachments: React.FC<ChatAttachmentsProps> = ({ index }) => {
    const message = Chats.useEntryData(index)
    const showMedia = useMediaViewerStore((state) => state.show)

    if (message.attachments.length < 1) return
    const images = message.attachments.filter((item) => item.type === 'image')
    // const audio = message.attachments.filter((item) => item.type === 'audio')
    // const documents = message.attachments.filter((item) => item.type === 'document')
    return (
        <View style={{ rowGap: 8 }}>
            {images.length > 0 && (
                <View
                    style={{
                        paddingVertical: 4,
                        rowGap: 8,
                        columnGap: 8,
                        flexDirection: 'row',
                        flexWrap: 'wrap',
                    }}>
                    {images.map((item) => (
                        <Pressable
                            key={item.uri}
                            accessibilityHint="Opens the image full screen"
                            accessibilityLabel={`View ${item.name}`}
                            accessibilityRole="imagebutton"
                            onPress={(event) => {
                                event.stopPropagation()
                                showMedia(item.uri, item.name)
                            }}>
                            <ScaledImage
                                cachePolicy="none"
                                uri={item.uri}
                                style={{
                                    height: Dimensions.get('window').height / 8,
                                    borderRadius: 8,
                                }}
                            />
                        </Pressable>
                    ))}
                </View>
            )}
        </View>
    )
}

export default ChatAttachments
