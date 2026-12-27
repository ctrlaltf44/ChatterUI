import { usePreventRemove } from '@react-navigation/core'
import { Stack } from 'expo-router'
import { useState } from 'react'
import { SafeAreaView } from 'react-native-safe-area-context'

import UserCardEditor from './UserCardEditor'
import UserList from './UserList'

const UserManagerScreen = () => {
    const [editing, setEditing] = useState(false)

    usePreventRemove(editing, () => {
        setEditing(false)
    })

    return (
        <SafeAreaView
            edges={['bottom']}
            style={{
                flex: 1,
            }}>
            <Stack.Screen
                options={{
                    title: editing ? 'Edit User' : 'User Profiles',
                    animation: 'simple_push',
                }}
            />
            {editing ? <UserCardEditor /> : <UserList onSelectUser={() => setEditing(true)} />}
        </SafeAreaView>
    )
}

export default UserManagerScreen
