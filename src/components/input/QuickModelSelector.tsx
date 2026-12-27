import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { useShallow } from 'zustand/react/shallow'

import DropdownSheet from '@components/input/DropdownSheet'
import { APIManager } from '@lib/engine/API/APIManagerState'
import { fetchModelList } from '@lib/engine/API/ModelList'
import { getNestedValue } from '@lib/utils/Parsing'

// Compact model switcher for the currently active connection. Lets task screens
// (like AI character editing) change models without leaving for the connections menu.
const QuickModelSelector = () => {
    const { activeIndex, values, editValue, getTemplates } = APIManager.useConnectionsStore(
        useShallow((state) => ({
            activeIndex: state.activeIndex,
            values: state.values,
            editValue: state.editValue,
            getTemplates: state.getTemplates,
        }))
    )
    const [modelList, setModelList] = useState<any[]>([])

    const activeValue = activeIndex >= 0 ? values[activeIndex] : undefined
    const template = getTemplates().find((item) => item.name === activeValue?.configName)
    const supported = !!activeValue && !!template?.features.useModel

    const loadModels = useCallback(async () => {
        if (!activeValue || !template?.features.useModel) return
        const models = await fetchModelList(template, activeValue)
        if (models) setModelList(models)
    }, [activeValue, template])

    // Refetch only when the active connection changes, not on every value edit.
    const fetchKey = `${activeIndex}:${activeValue?.configName ?? ''}`
    const lastFetchKeyRef = useRef<string | undefined>(undefined)
    useEffect(() => {
        if (lastFetchKeyRef.current === fetchKey) return
        lastFetchKeyRef.current = fetchKey
        setModelList([])
        void loadModels()
    }, [fetchKey, loadModels])

    if (!supported || !template || template.features.multipleModels) return null

    return (
        <View>
            <DropdownSheet
                selected={activeValue.model}
                data={modelList}
                labelExtractor={(value) => getNestedValue(value, template.model.nameParser)}
                onChangeValue={(item) => {
                    editValue({ ...activeValue, model: item }, activeIndex)
                }}
                search={modelList.length > 10}
                placeholder={modelList.length === 0 ? 'No models loaded' : 'Select Model...'}
                modalTitle={`Model  ·  ${activeValue.friendlyName}`}
            />
        </View>
    )
}

export default QuickModelSelector
