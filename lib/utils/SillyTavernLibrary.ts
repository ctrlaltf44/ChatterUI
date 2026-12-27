export type SillyTavernSettingsMetadata = {
    tagsByFilename: Map<string, string[]>
}

export type SillyTavernChatMessage = {
    name: string
    isUser: boolean
    isSystem: boolean
    text: string
    swipes: string[]
    swipeId: number
    sendDate: Date
    genStarted: Date
    genFinished: Date
    metadataJson: string
    swipeMetadataJson: string[]
}

export type SillyTavernChat = {
    createDate: Date
    lastModified: number
    metadataJson: string
    messages: SillyTavernChatMessage[]
}

const safeJson = (value: unknown) => {
    try {
        return JSON.stringify(value ?? {})
    } catch {
        return '{}'
    }
}

const parseDate = (value: unknown, fallback: Date) => {
    if (typeof value !== 'string' && typeof value !== 'number') return fallback
    const timestamp = new Date(value).getTime()
    return Number.isFinite(timestamp) ? new Date(timestamp) : fallback
}

export const parseSillyTavernSettings = (text: string): SillyTavernSettingsMetadata => {
    const settings = JSON.parse(text)
    const tagNames = new Map<string, string>()
    if (Array.isArray(settings?.tags)) {
        for (const tag of settings.tags) {
            if (typeof tag?.id === 'string' && typeof tag?.name === 'string' && tag.name.trim()) {
                tagNames.set(tag.id, tag.name.trim())
            }
        }
    }

    const tagsByFilename = new Map<string, string[]>()
    if (settings?.tag_map && typeof settings.tag_map === 'object') {
        for (const [filename, tagIds] of Object.entries(settings.tag_map)) {
            if (!Array.isArray(tagIds)) continue
            const names = [
                ...new Set(
                    tagIds
                        .map((id) => (typeof id === 'string' ? tagNames.get(id) : undefined))
                        .filter((name): name is string => !!name)
                ),
            ]
            if (names.length > 0) tagsByFilename.set(filename, names)
        }
    }

    return { tagsByFilename }
}

export const parseSillyTavernChat = (text: string, fallbackDate: Date): SillyTavernChat => {
    const records = text
        .split(/\r?\n/)
        .filter((line) => line.trim())
        .map((line) => JSON.parse(line))
    const header = records[0]?.chat_metadata ? records.shift() : undefined
    const createDate = parseDate(header?.create_date, fallbackDate)
    const messages: SillyTavernChatMessage[] = []
    let lastModified = createDate.getTime()

    for (const record of records) {
        if (!record || typeof record !== 'object') continue
        const sendDate = parseDate(record.send_date, createDate)
        const swipeTexts = Array.isArray(record.swipes)
            ? record.swipes.filter((swipe: unknown): swipe is string => typeof swipe === 'string')
            : []
        const textValue = typeof record.mes === 'string' ? record.mes : ''
        const swipes: string[] = swipeTexts.length > 0 ? swipeTexts : [textValue]
        const requestedSwipeId = Number.isSafeInteger(record.swipe_id) ? record.swipe_id : 0
        const swipeId = Math.max(0, Math.min(requestedSwipeId, swipes.length - 1))
        const swipeInfo = Array.isArray(record.swipe_info) ? record.swipe_info : []
        const genStarted = parseDate(record.gen_started, sendDate)
        const genFinished = parseDate(record.gen_finished, genStarted)
        lastModified = Math.max(lastModified, sendDate.getTime(), genFinished.getTime())

        const { mes: _mes, swipes: _swipes, swipe_info: _swipeInfo, ...metadata } = record
        messages.push({
            name: typeof record.name === 'string' ? record.name : '',
            isUser: !!record.is_user,
            isSystem: !!record.is_system,
            text: textValue,
            swipes: swipes,
            swipeId: swipeId,
            sendDate: sendDate,
            genStarted: genStarted,
            genFinished: genFinished,
            metadataJson: safeJson(metadata),
            swipeMetadataJson: swipes.map((_: string, index: number) =>
                safeJson(swipeInfo[index] ?? (index === swipeId ? record.extra : {}))
            ),
        })
    }

    return {
        createDate: createDate,
        lastModified: lastModified,
        metadataJson: safeJson(header?.chat_metadata),
        messages: messages,
    }
}
