import { useEffect } from 'react'
import { useMMKVBoolean } from 'react-native-mmkv'

import { AppSettings } from '@lib/constants/GlobalValues'
import { regenerateResponse } from '@lib/engine/Inference'
import { Chats, useInference } from '@lib/state/Chat'
import { Instructs } from '@lib/state/Instructs'
import { Logger } from '@lib/state/Logger'
import { SamplersManager } from '@lib/state/SamplerState'
import {
    applyGenerationSettingsBundleInPlace,
    createGenerationSettingsBundle,
    importGenerationSettingsBundle,
} from '@lib/utils/GenerationSettingsBundle'

// Reached from the phone through `adb reverse tcp:8766 tcp:8766`.
const BRIDGE_URL = 'http://127.0.0.1:8766'

type BridgeCommand = { id: string; type: string; args?: Record<string, unknown> }

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const lastResponse = () => {
    const messages = Chats.useChatState.getState().data?.messages ?? []
    const index = messages.length - 1
    const message = messages[index]
    if (!message) throw new Error('No chat loaded')
    const swipeIndex = Math.min(Math.max(message.swipe_id ?? 0, 0), message.swipes.length - 1)
    return {
        messageIndex: index,
        isUser: message.is_user,
        swipeIndex: swipeIndex,
        swipesLength: message.swipes.length,
        swipeId: message.swipes[swipeIndex]?.id,
        text: message.swipes[swipeIndex]?.swipe ?? '',
    }
}

const waitForGeneration = async (timeoutMs: number) => {
    const start = Date.now()
    // Generation start is async; give it a moment to flip on.
    while (!useInference.getState().nowGenerating && Date.now() - start < 5000) await sleep(100)
    while (useInference.getState().nowGenerating) {
        if (Date.now() - start > timeoutMs) throw new Error('Generation timed out')
        await sleep(250)
    }
    // Let the final buffer flush into the chat entry.
    await sleep(500)
}

const status = () => {
    const sampler = SamplersManager.useSamplerStore.getState()
    let last = null
    try {
        last = lastResponse()
    } catch {}
    return {
        nowGenerating: useInference.getState().nowGenerating,
        chatId: Chats.useChatState.getState().data?.id ?? null,
        promptPreset: Instructs.useInstruct.getState().data?.name ?? null,
        samplerPreset: sampler.configList[sampler.currentConfigIndex]?.name ?? null,
        last: last,
    }
}

const runCommand = async ({ type, args = {} }: BridgeCommand): Promise<unknown> => {
    switch (type) {
        case 'status':
            return status()
        case 'response':
            return lastResponse()
        case 'regen': {
            if (useInference.getState().nowGenerating) throw new Error('Already generating')
            const last = lastResponse()
            if (last.messageIndex === 0) throw new Error('Cannot regenerate the greeting')
            if (last.swipeId === undefined) throw new Error('No swipe to regenerate')
            // keepCache=false clears the regen cache so the refresh starts from empty.
            await regenerateResponse(last.swipeId, args.keepCache === true)
            await waitForGeneration(Number(args.timeoutMs ?? 600000))
            return lastResponse()
        }
        case 'get-preset':
            return createGenerationSettingsBundle()
        case 'set-preset': {
            if (useInference.getState().nowGenerating) throw new Error('Already generating')
            if (args.asNew === true) return await importGenerationSettingsBundle(args.bundle)
            return await applyGenerationSettingsBundleInPlace(args.bundle)
        }
        default:
            throw new Error(`Unknown command: ${type}`)
    }
}

const pollLoop = async (isActive: () => boolean) => {
    while (isActive()) {
        try {
            const response = await fetch(`${BRIDGE_URL}/next`)
            if (response.status === 204) continue
            if (!response.ok) throw new Error(`Bridge returned ${response.status}`)
            const command = (await response.json()) as BridgeCommand
            let result: { ok: boolean; value?: unknown; error?: string }
            try {
                result = { ok: true, value: await runCommand(command) }
            } catch (error) {
                result = { ok: false, error: String(error) }
            }
            await fetch(`${BRIDGE_URL}/result/${command.id}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(result),
            })
            Logger.info(`Dev bridge ran ${command.type}: ${result.ok ? 'ok' : result.error}`)
        } catch {
            // Bridge not running; back off quietly.
            await sleep(5000)
        }
    }
}

/** Polls the PC test bridge while Dev Mode (or a dev build) is enabled. */
export const useDevBridge = () => {
    const [devMode] = useMMKVBoolean(AppSettings.DevMode)
    const enabled = __DEV__ || !!devMode
    useEffect(() => {
        if (!enabled) return
        let active = true
        void pollLoop(() => active)
        return () => {
            active = false
        }
    }, [enabled])
}
