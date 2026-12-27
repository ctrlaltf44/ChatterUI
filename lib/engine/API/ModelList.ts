import { CLAUDE_VERSION } from '@lib/constants/GlobalValues'
import { Logger } from '@lib/state/Logger'
import { getNestedValue } from '@lib/utils/Parsing'

import { APIConfiguration } from './APIBuilder.types'
import { APIManagerValue, canSendAPICredentials, isAllowedAPIEndpoint } from './APIManagerState'

// Shared model-list retrieval used by the connection editor and the quick model selector.
export const fetchModelList = async (
    template: APIConfiguration,
    connectionValues: APIManagerValue
): Promise<any[] | undefined> => {
    if (!template.features.useModel) return
    if (!isAllowedAPIEndpoint(connectionValues.modelEndpoint)) {
        Logger.errorToast('Model URL must be a valid http(s) URL')
        return
    }
    if (connectionValues.key && !canSendAPICredentials(connectionValues.modelEndpoint)) {
        Logger.errorToast('Credentials cannot be sent over HTTP')
        return
    }
    const auth: Record<string, string> = {}
    if (template.features.useKey) {
        auth[template.request.authHeader] = template.request.authPrefix + connectionValues.key
        if (template.name === 'Claude') {
            auth['anthropic-version'] = CLAUDE_VERSION
        }
    }
    let result: Response
    let data: any
    try {
        result = await fetch(connectionValues.modelEndpoint, { headers: { ...auth } })
        data = await result.json()
    } catch {
        Logger.errorToast('Could not retrieve models')
        return
    }
    if (result.status !== 200) {
        Logger.error(`Could not retrieve models: ${data?.error?.message}`)
        return
    }
    const models = getNestedValue(data, template.model.modelListParser)
    if (!Array.isArray(models)) {
        Logger.errorToast('Could not parse model list')
        return
    }
    return models
}
