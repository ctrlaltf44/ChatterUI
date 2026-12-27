import { and, asc, eq, isNull, or } from 'drizzle-orm'

import { db as database, readDb } from '@db'
import { authorNotes, AuthorNoteType } from 'db/schema'

export type AuthorNote = AuthorNoteType
export type AuthorNoteScope = 'global' | 'character' | 'chat'
export type AuthorNoteParams = Partial<Omit<AuthorNote, 'id'>>

export const getNoteScope = (note: Pick<AuthorNote, 'chat_id' | 'character_id'>) =>
    note.chat_id != null ? 'chat' : note.character_id != null ? 'character' : 'global'

// Higher priority first; chat notes beat character notes beat global notes on ties.
const scopeRank: Record<AuthorNoteScope, number> = { chat: 0, character: 1, global: 2 }
export const sortNotes = (notes: AuthorNote[]) =>
    [...notes].sort(
        (a, b) =>
            b.priority - a.priority ||
            scopeRank[getNoteScope(a)] - scopeRank[getNoteScope(b)] ||
            a.id - b.id
    )

export namespace AuthorNotes {
    export type Note = AuthorNote

    export namespace db {
        export namespace query {
            /** All notes visible from a chat: its own, its character's, and global ones. */
            export const forChat = async (characterId?: number, chatId?: number) => {
                const scopes = [and(isNull(authorNotes.chat_id), isNull(authorNotes.character_id))]
                if (characterId)
                    scopes.push(
                        and(isNull(authorNotes.chat_id), eq(authorNotes.character_id, characterId))
                    )
                if (chatId) scopes.push(eq(authorNotes.chat_id, chatId))
                const notes = await readDb.query.authorNotes.findMany({
                    where: or(...scopes),
                    orderBy: [asc(authorNotes.id)],
                })
                return sortNotes(notes)
            }

            export const activeForChat = async (characterId?: number, chatId?: number) => {
                const notes = await forChat(characterId, chatId)
                return notes.filter((note) => note.active && note.content.trim())
            }
        }

        export namespace mutate {
            export const create = async (params: AuthorNoteParams = {}) => {
                const [{ id }] = await database
                    .insert(authorNotes)
                    .values(params)
                    .returning({ id: authorNotes.id })
                return id
            }

            export const update = async (id: number, params: AuthorNoteParams) => {
                await database.update(authorNotes).set(params).where(eq(authorNotes.id, id))
            }

            export const remove = async (id: number) => {
                await database.delete(authorNotes).where(eq(authorNotes.id, id))
            }
        }
    }
}
