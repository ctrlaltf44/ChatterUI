import React, { useCallback, useState } from 'react'
import { Text, View } from 'react-native'

import { canSendAPICredentials, isAllowedAPIEndpoint } from '@lib/engine/API/APIManagerState'
import { Theme } from '@lib/theme/ThemeManager'

import ThemedButton from './ThemedButton'

const enum ResponseStatus {
    DEFAULT,
    OK,
    ERROR,
}

type HeartbeatButtonProps = {
    api: string
    apiFormat?: (url: string) => string
    callback?: () => void | Promise<void>
    messageNeutral?: string
    messageError?: string
    messageOK?: string
    headers?: any
}

const HeartbeatButton: React.FC<HeartbeatButtonProps> = ({
    api,
    apiFormat = (url: string) => {
        try {
            const newurl = new URL('v1/models', api)
            return newurl.toString()
        } catch {
            return ''
        }
    },
    messageNeutral = 'Not Connected',
    messageError = 'Failed To Connect',
    messageOK = 'Connected',
    headers = {},
    callback = () => {},
}) => {
    const { color } = Theme.useTheme()
    const [status, setStatus] = useState<ResponseStatus>(ResponseStatus.DEFAULT)

    const StatusMessage = () => {
        switch (status) {
            case ResponseStatus.DEFAULT:
                return messageNeutral
            case ResponseStatus.ERROR:
                return messageError
            case ResponseStatus.OK:
                return messageOK
        }
    }

    const handleCheck = useCallback(async () => {
        const endpoint = apiFormat(api)
        const requestHeaders = headers ?? {}
        // Callers use this prop for authentication headers; treat every non-empty
        // value as sensitive rather than relying on vendor-specific header names.
        const hasCredentials = Object.values(requestHeaders).some(Boolean)
        if (
            !isAllowedAPIEndpoint(endpoint) ||
            (hasCredentials && !canSendAPICredentials(endpoint))
        ) {
            setStatus(ResponseStatus.ERROR)
            return
        }

        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), 1000)
        try {
            const response = await fetch(endpoint, {
                method: 'GET',
                signal: controller.signal,
                headers: requestHeaders,
            })
            if (response.status === 200) {
                await callback()
                setStatus(ResponseStatus.OK)
            } else {
                setStatus(ResponseStatus.ERROR)
            }
        } catch {
            setStatus(ResponseStatus.ERROR)
        } finally {
            clearTimeout(timeout)
        }
    }, [api, apiFormat, callback, headers])

    const getButtonColor = () => {
        switch (status) {
            case ResponseStatus.DEFAULT:
                return color.neutral._200
            case ResponseStatus.ERROR:
                return color.error._400
            case ResponseStatus.OK:
                return color.primary._500
        }
    }

    const buttonColor = getButtonColor()

    return (
        <View style={{ flexDirection: 'row', marginTop: 8 }}>
            <ThemedButton label="Test" onPress={handleCheck} variant="secondary" />
            <View
                style={{
                    marginLeft: 4,
                    backgroundColor: buttonColor,
                    borderColor:
                        status === ResponseStatus.DEFAULT ? color.neutral._100 : buttonColor,
                    padding: 8,
                    minWidth: 160,
                    alignItems: 'center',
                    paddingHorizontal: 16,
                    borderWidth: 1,
                    borderRadius: 8,
                }}>
                <Text
                    style={{
                        color: color.text._100,
                    }}>
                    {StatusMessage()}
                </Text>
            </View>
        </View>
    )
}

export default HeartbeatButton
