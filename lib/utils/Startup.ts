import { getCpuFeatures, getThreads } from '@vali98/react-native-cpu-info'
import { setTextIntentEnabled, useTextIntentOnForeground } from '@vali98/react-native-process-text'
import { DeviceType, getDeviceTypeAsync } from 'expo-device'
import { Paths } from 'expo-file-system'
import * as KeepAwake from 'expo-keep-awake'
import { router } from 'expo-router'
import { setBackgroundColorAsync as setUIBackgroundColor } from 'expo-system-ui'

import { setupNotifications } from '@lib/notifications/Notifications'
import { useChatInputTextStore } from '@lib/state/components/ChatInput'
import { Instructs } from '@lib/state/Instructs'
import { SamplersManager } from '@lib/state/SamplerState'

import { AppDirectory, deleteFile, listFiles, makeDirectory, readStringAsync } from './File'
// import { patchAndroidText } from './PatchText'
import { lockScreenOrientation } from './Screen'
import { AppSettings, AppSettingsDefault, Global } from '../constants/GlobalValues'
import { Characters } from '../state/Characters'
import { Chats } from '../state/Chat'
import { Logger } from '../state/Logger'
import { mmkv } from '../storage/MMKV'
import { Theme } from '../theme/ThemeManager'

const loadNewestChat = async () => {
    Logger.info('Loading latest chat')
    const newestChat = await Chats.db.query.chatNewest()
    if (!newestChat) return
    await Characters.useCharacterStore.getState().setCard(newestChat.character_id)
    await Chats.useChatState.getState().load(newestChat.id)
}

export const loadChatOnInit = async () => {
    if (!mmkv.getBoolean(AppSettings.ChatOnStartup)) return
    await loadNewestChat()
    router.push('/chat')
}

export const useTextIntentFocus = (databaseReady = true) => {
    return useTextIntentOnForeground(
        async (text) => {
            if (!text || !databaseReady) return
            useChatInputTextStore.getState().setText(text)
            if (router.canDismiss()) router.dismissAll()
            await loadNewestChat()
            router.push('/chat')
        },
        [databaseReady]
    )
}

const setAppDefaultSettings = async () => {
    await Promise.all(
        Object.keys(AppSettingsDefault).map(async (item) => {
            const data = mmkv.getBoolean(item)
            if (data !== undefined) return
            if (item === AppSettings.UnlockOrientation) {
                const result = await getDeviceTypeAsync()
                mmkv.set(item, result === DeviceType.TABLET)
            } else mmkv.set(item, AppSettingsDefault[item as AppSettings])
        })
    )
}

const createDefaultCard = async () => {
    if (!mmkv.getBoolean(AppSettings.CreateDefaultCard)) return
    const characterCount = await Characters.db.query.cardCount('character')
    if (characterCount === 0) await Characters.createDefaultCard()
    mmkv.set(AppSettings.CreateDefaultCard, false)
}

const setCPUFeatures = async () => {
    const result = await getCpuFeatures()
    mmkv.set(Global.CpuFeatures, JSON.stringify(result))
}

export const generateDefaultDirectories = async () => {
    // Removed: 'instruct', 'persona', 'presets', 'lorebooks'
    Object.values(AppDirectory).map((dir) => {
        makeDirectory(dir)
    })
}

const migratePresets_0_8_3_to_0_8_4 = async () => {
    const presetPath = `${Paths.document.uri}presets`
    const files = listFiles(presetPath)

    if (files.length === 0) return
    await Promise.all(
        files.map(async (item) => {
            try {
                const data = await readStringAsync(`${presetPath}/${item}`)
                SamplersManager.useSamplerStore.getState().addSamplerConfig({
                    data: JSON.parse(data),
                    name: item.replace('.json', ''),
                })
            } catch (e) {
                Logger.error(`Failed to migrate preset ${item}: ${e}`)
            }
        })
    )
    await deleteFile(presetPath)
}

const migrateTextIntent_0_8_8_to_0_8_9 = () => {
    if (!mmkv.getBoolean(Global.InstallTextIntentDisable)) {
        mmkv.set(Global.InstallTextIntentDisable, true)
        setTextIntentEnabled(false)
    }
}

const createDefaultUserData = async () => {
    const id = await Characters.db.mutate.createCard('User', 'user')
    await Characters.useUserStore.getState().setCard(id)
}

const setDefaultUser = async () => {
    const firstUserId = await Characters.db.query.firstCardId('user')
    if (firstUserId === undefined) {
        Logger.warn('No Users exist, creating default Users')
        await createDefaultUserData()
    } else if (!Characters.useUserStore.getState().card) {
        await Characters.useUserStore.getState().setCard(firstUserId)
    }
}

const setKeepAwake = async () => {
    const keepAwake = mmkv.getBoolean(AppSettings.KeepAwake)
    if (keepAwake) await KeepAwake.activateKeepAwakeAsync()
    else KeepAwake.deactivateKeepAwake()
}

const setDefaultInstruct = async () => {
    const list = await Instructs.db.query.instructList()
    if (!list) {
        throw new Error('Instruct database is invalid. Please report this issue.')
    }
    if (list.length === 0) {
        Logger.warn('No Instructs exist, creating default Instruct')
        const id = await Instructs.generateInitialDefaults()
        await Instructs.useInstruct.getState().load(id)
    }
}

const setCPUThreads = () => {
    const threads = mmkv.getNumber(Global.CPUThreads)
    if (threads) return
    let newThreads = 8
    try {
        newThreads = getThreads()
    } catch (e) {
        Logger.error('Failed to set CPU Threads: ' + e)
    }
    Logger.info('Setting CPU Threads to ' + newThreads)
    mmkv.set(Global.CPUThreads, newThreads)
}

export const startupApp = async () => {
    console.log('[APP STARTED]: T1APT')
    // DEV: Needed for Reset
    //Chats.useChatState.getState().reset()
    //Characters.useCharacterCard.getState().unloadCard()

    // Sets default preferences
    await setAppDefaultSettings()
    await generateDefaultDirectories()

    // Instruct persistence migrations can query columns added by SQL migrations.
    // Hydration is deliberately deferred until app/index.tsx reports migration success.
    await Instructs.useInstruct.persist.rehydrate()

    await setDefaultUser()
    await setDefaultInstruct()

    // setup notifications
    setupNotifications()

    // Initialize the default card
    await createDefaultCard()

    // get fp16, i8mm and dotprod data
    await setCPUFeatures()

    // set cpu thread count
    setCPUThreads()

    // patch Android text for bold Accessibility, still an issue here:
    // https://github.com/Vali-98/ChatterUI/issues/511
    // patchAndroidText()

    // set keep awake settings
    await setKeepAwake()

    // Fix any missing samplers
    SamplersManager.useSamplerStore.getState().fixConfigs()

    // migrations for old versions
    await migratePresets_0_8_3_to_0_8_4()
    migrateTextIntent_0_8_8_to_0_8_9()
    await lockScreenOrientation()

    const backgroundColor = Theme.useColorState.getState().color.neutral._100
    await setUIBackgroundColor(backgroundColor)

    Logger.info('Resetting state values for startup.')
}
