import Toast from 'react-native-simple-toast'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { Storage } from '@lib/enums/Storage'

import { AppSettings } from '../constants/GlobalValues'
import { createMMKVStorage, mmkv } from '../storage/MMKV'

const toastTime = Toast.SHORT
const maxloglength = 2000
const maxMessageLength = 4000

// Logs are persisted and exportable, so sanitize both obvious credentials and
// credential-like URL parameters before they reach any sink.
export const redactLogMessage = (input: unknown) => {
    let value = typeof input === 'string' ? input : String(input)
    // Strip every URL query, not only a credential-name allowlist: provider URLs
    // commonly use opaque or vendor-specific query parameter names.
    value = value
        .replace(/\b([a-z][a-z0-9+.-]*:\/\/[^\s?#"'<>]+)\?[^\s#"'<>]*/gi, '$1?[REDACTED]')
        .replace(/\b(mailto:[^\s?"'<>]+)\?[^\s#"'<>]*/gi, '$1?[REDACTED]')
    value = value
        .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 [REDACTED]')
        .replace(/\bdata:[^;,\s]+;base64,[A-Za-z0-9+/=]+/gi, '[BASE64 DATA REDACTED]')
        .replace(/\b[A-Za-z0-9+/]{512,}={0,2}\b/g, '[LARGE ENCODED DATA REDACTED]')
        .replace(
            /(["']?(?:api[-_]?key|access[-_]?token|auth(?:orization)?|password|secret)["']?\s*[:=]\s*["']?)([^\s,"'&}]+)/gi,
            '$1[REDACTED]'
        )
        .replace(/([?&](?:key|api_key|token|access_token|secret)=)[^&#\s]*/gi, '$1[REDACTED]')
        .replace(/\b(sk-[A-Za-z0-9_-]{8})[A-Za-z0-9_-]+/g, '$1…[REDACTED]')
    return value.length > maxMessageLength ? `${value.slice(0, maxMessageLength)}…` : value
}

export enum LogLevel {
    INFO,
    WARN,
    ERROR,
    DEBUG,
}

type LogEntry = {
    timestamp: string
    message: string
    level: LogLevel
}

type LogStateProps = {
    logs: LogEntry[]
    addLog: (entry: LogEntry) => void
    flushLogs: () => void
}

export namespace Logger {
    export const useLoggerStore = create<LogStateProps>()(
        persist(
            (set, get) => ({
                logs: [],
                addLog: (entry) => {
                    const newlogs = [
                        ...get().logs,
                        { ...entry, message: redactLogMessage(entry.message) },
                    ]
                    if (newlogs.length > maxloglength) newlogs.shift()
                    set({ logs: newlogs })
                },
                flushLogs: () => {
                    set({ logs: [] })
                },
            }),
            {
                name: Storage.Logs,
                storage: createMMKVStorage(),
                version: 2,
                partialize: (state) => ({
                    logs: state.logs,
                }),
                migrate: (persistedState: any) => ({
                    ...persistedState,
                    logs: Array.isArray(persistedState?.logs)
                        ? persistedState.logs.map((entry: LogEntry) => ({
                              ...entry,
                              message: redactLogMessage(entry?.message),
                          }))
                        : [],
                }),
            }
        )
    )

    export const LevelName: Record<LogLevel, string> = {
        [LogLevel.INFO]: '[INFO]',
        [LogLevel.WARN]: '[WARN]',
        [LogLevel.ERROR]: '[ERROR]',
        [LogLevel.DEBUG]: '[DEBUG]',
    }

    const insertLogs = (data: LogEntry) => {
        useLoggerStore.getState().addLog(data)
    }

    const createLog = (data: string, level: LogLevel): LogEntry => {
        const timestamp = `[${new Date().toTimeString().substring(0, 8)}]`
        return { timestamp: timestamp, message: redactLogMessage(data), level: level }
    }

    const printLog = (log: LogEntry) => {
        console.log(`${LevelName[log.level]}${log.timestamp}: ${log.message}`)
    }

    export const info = (data: string) => {
        const logItem = createLog(data, LogLevel.INFO)
        printLog(logItem)
        // Print Context can route full prompts through existing info call sites.
        // Keep that debugging output ephemeral rather than writing chat content to
        // the persistent/exportable log store.
        if (!mmkv.getBoolean(AppSettings.PrintContext)) insertLogs(logItem)
    }

    export const infoToast = (data: string) => {
        info(data)
        Toast.show(data, toastTime)
    }

    export const warn = (data: string) => {
        const logItem = createLog(data, LogLevel.WARN)
        printLog(logItem)
        insertLogs(logItem)
    }

    export const warnToast = (data: string) => {
        warn(data)
        Toast.show(data, toastTime, { textColor: 'yellow' })
    }

    export const error = (data: string) => {
        const logItem = createLog(data, LogLevel.ERROR)
        printLog(logItem)
        insertLogs(logItem)
    }

    export const errorToast = (data: string) => {
        error(data)
        Toast.show(data, toastTime, { textColor: 'red' })
    }

    export const debug = (data: string) => {
        if (!__DEV__ && !mmkv.getBoolean(AppSettings.DevMode)) return
        const logItem = createLog(data, LogLevel.DEBUG)
        printLog(logItem)
        insertLogs(logItem)
    }

    export const debugToast = (data: string) => {
        error(data)
        Toast.show(data, toastTime, {
            textColor: 'blue',
        })
    }

    export const errorFn = (e: unknown) => {
        if (e instanceof Error) {
            const firstLine = e.stack
                ?.split('\n')?.[1]
                ?.trim()
                ?.replace(/\s*\(.*\)/, '')
            if (firstLine) {
                error('Error occured:' + firstLine)
            }
        }
    }
    export const stackTrace = (e: unknown) => {
        if (e instanceof Error && e.stack) {
            error(e.stack)
        }
    }
}
