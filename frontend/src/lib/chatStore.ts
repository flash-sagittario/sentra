import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChatGroup, ChatMessage, ChatSummary } from '../types/chat'
import {
  DuplicateGroupNameError,
  fetchChat,
  fetchLists,
  fetchMessages,
  insertChat,
  insertGroup,
  insertMessage,
  isUuid,
  newId,
  removeChat,
  removeChats,
  removeGroup,
  renameGroupRow,
  UNCATEGORIZED_ID,
  updateChatRow,
  type ChatPatch,
  type Lists,
} from './chatApi'

// Chat state for the signed-in person, saved in Supabase (tables in backend/sql/chat_history.sql).
// The screen reads the same lists and functions as before; only where the data lives changed:
//   - the group list and a title list of the person's chats load once, when the page opens;
//   - the messages of a chat load when that chat is opened (openChat);
//   - every change shows on screen first and is saved after; if saving fails the lists are
//     read again from the database, so the screen never keeps a change that was not saved.
// A new chat is a "draft" until its first answer arrived: only then are the chat and the message
// saved. A new group is a draft until the person confirms its name.
// The state lives in the Chat page, so it disappears when the person signs out.

export { newId, UNCATEGORIZED_ID }

export type LoadState = 'loading' | 'ready' | 'missing' | 'error'
type ListStatus = 'loading' | 'ready' | 'error'

const UNCATEGORIZED: ChatGroup = { id: UNCATEGORIZED_ID, name: 'Uncategorized' }

// The chat was deleted on screen while its first answer was being saved.
class ChatGoneError extends Error {}

function groupMessage(err: unknown, fallback: string) {
  return err instanceof DuplicateGroupNameError ? 'A group with that name already exists.' : fallback
}

export function useChatStore() {
  // The refs always hold the newest lists, so code that runs after an await never reads stale
  // values. Each state copy below is what the screen draws.
  const chatsRef = useRef<ChatSummary[]>([])
  const groupsRef = useRef<ChatGroup[]>([])
  const messagesRef = useRef<Record<string, ChatMessage[]>>({})
  const [chats, setChatsState] = useState<ChatSummary[]>([])
  const [realGroups, setGroupsState] = useState<ChatGroup[]>([])
  const [messages, setMessagesState] = useState<Record<string, ChatMessage[]>>({})
  const [status, setStatus] = useState<ListStatus>('loading')
  const [chatLoad, setChatLoad] = useState<Record<string, LoadState>>({})
  const [notice, setNotice] = useState<string | null>(null)
  // Goes up on every notice, so the same message shown twice in a row still counts as a new one.
  const [noticeKey, setNoticeKey] = useState(0)

  const draftChats = useRef(new Set<string>()) // on screen only, not saved yet
  const draftGroups = useRef(new Set<string>())
  const keptChats = useRef(new Set<string>()) // opened by link, so not in the title list; the list reload must keep them
  const chatSaves = useRef(new Map<string, Promise<void>>()) // first save of a draft chat, while it runs
  const groupSaves = useRef(new Map<string, Promise<void>>()) // save of a new group, while it runs

  const editChats = useCallback((update: (prev: ChatSummary[]) => ChatSummary[]) => {
    chatsRef.current = update(chatsRef.current)
    setChatsState(chatsRef.current)
  }, [])

  const editGroups = useCallback((update: (prev: ChatGroup[]) => ChatGroup[]) => {
    groupsRef.current = update(groupsRef.current)
    setGroupsState(groupsRef.current)
  }, [])

  const editMessages = useCallback((update: (prev: Record<string, ChatMessage[]>) => Record<string, ChatMessage[]>) => {
    messagesRef.current = update(messagesRef.current)
    setMessagesState(messagesRef.current)
  }, [])

  const fail = useCallback((message: string, error?: unknown) => {
    console.error(message, error)
    setNotice(message)
    setNoticeKey((k) => k + 1)
  }, [])

  const clearNotice = useCallback(() => setNotice(null), [])

  // ---- loading the lists ----------------------------------------------------------------------

  // The database answer wins, except for things that exist only on this screen.
  const applyLists = useCallback(
    ({ groups, chats: fetched }: Lists) => {
      editGroups((prev) => [
        ...groups,
        ...prev.filter((g) => draftGroups.current.has(g.id) || groupSaves.current.has(g.id)),
      ])
      const ids = new Set(fetched.map((c) => c.id))
      editChats((prev) => [
        ...fetched,
        ...prev.filter((c) => !ids.has(c.id) && (draftChats.current.has(c.id) || keptChats.current.has(c.id))),
      ])
      setStatus('ready')
    },
    [editChats, editGroups],
  )

  // Silent re-read, used after a save failed so the screen shows what is really stored.
  const reload = useCallback(() => {
    fetchLists()
      .then(applyLists)
      .catch((err: unknown) => fail('Could not refresh your chats.', err))
  }, [applyLists, fail])

  const retryLoad = useCallback(() => {
    setStatus('loading')
    fetchLists()
      .then(applyLists)
      .catch((err: unknown) => {
        setStatus('error')
        fail('Could not load your chats.', err)
      })
  }, [applyLists, fail])

  useEffect(() => {
    let alive = true
    fetchLists()
      .then((lists) => {
        if (alive) applyLists(lists)
      })
      .catch((err: unknown) => {
        if (!alive) return
        setStatus('error')
        fail('Could not load your chats.', err)
      })
    return () => {
      alive = false
    }
  }, [applyLists, fail])

  // ---- opening a chat ---------------------------------------------------------------------------

  // Loads the messages of a chat (and the chat itself when a link opened an older chat that is
  // not in the title list). A chat that does not exist, or belongs to someone else, ends as "missing".
  const openChat = useCallback(
    async (id: string) => {
      if (messagesRef.current[id] !== undefined) return
      if (!isUuid(id)) {
        setChatLoad((s) => ({ ...s, [id]: 'missing' }))
        return
      }
      setChatLoad((s) => (s[id] === 'loading' ? s : { ...s, [id]: 'loading' }))
      try {
        if (!chatsRef.current.some((c) => c.id === id)) {
          const row = await fetchChat(id)
          if (!row) {
            setChatLoad((s) => ({ ...s, [id]: 'missing' }))
            return
          }
          keptChats.current.add(id)
          editChats((cs) => (cs.some((c) => c.id === id) ? cs : [...cs, row]))
        }
        const rows = await fetchMessages(id)
        editMessages((ms) => (ms[id] === undefined ? { ...ms, [id]: rows } : ms))
      } catch (err) {
        console.error('Could not load the chat.', err)
        setChatLoad((s) => ({ ...s, [id]: 'error' }))
      }
    },
    [editChats, editMessages],
  )

  const loadStateOf = (id: string): LoadState => (messages[id] !== undefined ? 'ready' : (chatLoad[id] ?? 'loading'))

  // ---- saving a chat -----------------------------------------------------------------------------

  // Saves the chat row of a draft chat (once, even if called twice at the same time).
  const ensureChatSaved = useCallback(
    (chatId: string): Promise<void> => {
      if (!draftChats.current.has(chatId)) return Promise.resolve()
      const running = chatSaves.current.get(chatId)
      if (running) return running
      const run = (async () => {
        const chat = chatsRef.current.find((c) => c.id === chatId)
        if (!chat) throw new ChatGoneError()
        const pendingGroup = groupSaves.current.get(chat.groupId)
        if (pendingGroup) await pendingGroup
        await insertChat({ id: chat.id, title: chat.title, groupId: chat.groupId, pinned: chat.pinned })
        draftChats.current.delete(chatId)
        // The person may have deleted or changed the chat while the request ran.
        const now = chatsRef.current.find((c) => c.id === chatId)
        if (!now) {
          await removeChat(chatId)
          throw new ChatGoneError()
        }
        if (now.title !== chat.title || now.pinned !== chat.pinned || now.groupId !== chat.groupId) {
          await updateChatRow(chatId, { title: now.title, pinned: now.pinned, groupId: now.groupId })
        }
      })().finally(() => {
        chatSaves.current.delete(chatId)
      })
      chatSaves.current.set(chatId, run)
      return run
    },
    [],
  )

  // Saves a change to a chat that is already stored. A draft chat has nothing stored yet: its
  // current title, pin and group are saved together with its first answer.
  const persistChat = useCallback(
    (id: string, patch: ChatPatch) => {
      if (draftChats.current.has(id)) return
      void (async () => {
        try {
          const pendingChat = chatSaves.current.get(id)
          if (pendingChat) await pendingChat
          const pendingGroup = patch.groupId ? groupSaves.current.get(patch.groupId) : undefined
          if (pendingGroup) await pendingGroup
          await updateChatRow(id, patch)
        } catch (err) {
          if (!(err instanceof DuplicateGroupNameError)) fail('Could not save the change.', err)
          reload()
        }
      })()
    },
    [fail, reload],
  )

  const togglePin = useCallback(
    (id: string) => {
      const chat = chatsRef.current.find((c) => c.id === id)
      if (!chat) return
      const pinned = !chat.pinned
      editChats((cs) => cs.map((c) => (c.id === id ? { ...c, pinned } : c)))
      persistChat(id, { pinned })
    },
    [editChats, persistChat],
  )

  const renameChat = useCallback(
    (id: string, title: string) => {
      editChats((cs) => cs.map((c) => (c.id === id ? { ...c, title } : c)))
      persistChat(id, { title })
    },
    [editChats, persistChat],
  )

  // A moved chat counts as recent, so it appears at the top of its new group instead of
  // dropping out of the sidebar's "newest chats" window.
  const moveChat = useCallback(
    (id: string, groupId: string) => {
      if (draftGroups.current.has(groupId)) return // its name is not confirmed yet, so it is not saved
      const rank = Date.now()
      editChats((cs) => cs.map((c) => (c.id === id ? { ...c, groupId, rank } : c)))
      persistChat(id, { groupId, touch: true })
    },
    [editChats, persistChat],
  )

  const deleteChat = useCallback(
    (id: string) => {
      const wasDraft = draftChats.current.has(id)
      draftChats.current.delete(id)
      keptChats.current.delete(id)
      editChats((cs) => cs.filter((c) => c.id !== id))
      editMessages((ms) => {
        const next = { ...ms }
        delete next[id]
        return next
      })
      setChatLoad((s) => {
        const next = { ...s }
        delete next[id]
        return next
      })
      if (wasDraft) return
      removeChat(id).catch((err: unknown) => {
        fail('Could not delete the chat.', err)
        reload()
      })
    },
    [editChats, editMessages, fail, reload],
  )

  // Deletes several chats at once (the All chats page, select mode). They leave the screen at once and
  // are deleted in the database together; if that fails the lists are read again, so the chats come back.
  const deleteChats = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return
      const gone = new Set(ids)
      const saved = ids.filter((id) => !draftChats.current.has(id))
      for (const id of ids) {
        draftChats.current.delete(id)
        keptChats.current.delete(id)
      }
      editChats((cs) => cs.filter((c) => !gone.has(c.id)))
      editMessages((ms) => {
        const next = { ...ms }
        for (const id of ids) delete next[id]
        return next
      })
      setChatLoad((s) => {
        const next = { ...s }
        for (const id of ids) delete next[id]
        return next
      })
      if (saved.length === 0) return
      removeChats(saved).catch((err: unknown) => {
        fail('Could not delete the chats.', err)
        reload()
      })
    },
    [editChats, editMessages, fail, reload],
  )

  // A new chat starts in Uncategorized. It lives on this screen only until its first answer is saved.
  const createChat = useCallback(
    (title: string) => {
      const id = newId()
      draftChats.current.add(id)
      editChats((cs) => [...cs, { id, title, groupId: UNCATEGORIZED_ID, pinned: false, rank: Date.now() }])
      editMessages((ms) => ({ ...ms, [id]: [] }))
      return id
    },
    [editChats, editMessages],
  )

  // Removes a draft chat that never got a saved answer (for example its first question failed).
  // Returns true when it was removed. A draft that is waiting for an answer, or whose answer could
  // not be saved yet, stays.
  const dropUnsaved = useCallback(
    (id: string): boolean => {
      if (!draftChats.current.has(id) || chatSaves.current.has(id)) return false
      const list = messagesRef.current[id] ?? []
      if (list.some((m) => m.answer === null || m.saveFailed)) return false
      draftChats.current.delete(id)
      editChats((cs) => cs.filter((c) => c.id !== id))
      editMessages((ms) => {
        const next = { ...ms }
        delete next[id]
        return next
      })
      return true
    },
    [editChats, editMessages],
  )

  const isDraft = useCallback((id: string) => draftChats.current.has(id), [])

  // ---- messages --------------------------------------------------------------------------------------

  // A new message makes its chat the most recent one.
  const addMessage = useCallback(
    (chatId: string, message: ChatMessage) => {
      editMessages((ms) => ({ ...ms, [chatId]: [...(ms[chatId] ?? []), message] }))
      const rank = Date.now()
      editChats((cs) => cs.map((c) => (c.id === chatId ? { ...c, rank } : c)))
    },
    [editChats, editMessages],
  )

  // Does nothing if the chat was deleted while the answer was loading.
  const updateMessage = useCallback(
    (chatId: string, messageId: string, patch: Partial<ChatMessage>) => {
      editMessages((ms) =>
        ms[chatId] ? { ...ms, [chatId]: ms[chatId].map((m) => (m.id === messageId ? { ...m, ...patch } : m)) } : ms,
      )
    },
    [editMessages],
  )

  // Saves an answered message (and its chat, when the chat is still a draft). Answers that failed
  // are never saved. Returns true when the message is stored. When saving fails the message is
  // marked saveFailed, and calling this again retries it.
  const saveMessage = useCallback(
    async (chatId: string, messageId: string): Promise<boolean> => {
      const message = messagesRef.current[chatId]?.find((m) => m.id === messageId)
      if (!message || message.answer === null || message.failed) return false
      try {
        await ensureChatSaved(chatId)
        await insertMessage(chatId, message)
        if (message.saveFailed) updateMessage(chatId, messageId, { saveFailed: false })
        return true
      } catch (err) {
        if (err instanceof ChatGoneError) return false
        updateMessage(chatId, messageId, { saveFailed: true })
        fail('Could not save this answer.', err)
        return false
      }
    },
    [ensureChatSaved, fail, updateMessage],
  )

  // ---- groups ---------------------------------------------------------------------------------------

  // A group with a name already chosen (the chat menu's "New group" box). It is saved at once.
  const addGroup = useCallback(
    (name: string) => {
      const id = newId()
      editGroups((gs) => [...gs, { id, name }])
      const save = (async () => {
        try {
          await insertGroup(id, name)
        } catch (err) {
          editGroups((gs) => gs.filter((g) => g.id !== id))
          fail(groupMessage(err, 'Could not create the group.'), err)
          throw err
        } finally {
          groupSaves.current.delete(id)
        }
      })()
      groupSaves.current.set(id, save)
      void save.catch(() => {}) // the failure is already shown; chats waiting for this group see it too
      return id
    },
    [editGroups, fail],
  )

  // The sidebar's "New group": it appears named "New group" with its name box open, and is saved
  // only when the person confirms a name (renameGroup). Cancelling the box removes it (deleteGroup).
  const addDraftGroup = useCallback(() => {
    const id = newId()
    draftGroups.current.add(id)
    editGroups((gs) => [...gs, { id, name: 'New group' }])
    return id
  }, [editGroups])

  const renameGroup = useCallback(
    (id: string, name: string) => {
      const draft = draftGroups.current.has(id)
      const before = groupsRef.current.find((g) => g.id === id)?.name
      editGroups((gs) => gs.map((g) => (g.id === id ? { ...g, name } : g)))
      void (async () => {
        try {
          if (draft) {
            await insertGroup(id, name)
            draftGroups.current.delete(id)
          } else {
            const pending = groupSaves.current.get(id)
            if (pending) await pending
            await renameGroupRow(id, name)
          }
        } catch (err) {
          fail(groupMessage(err, 'Could not rename the group.'), err)
          if (draft && before !== undefined) {
            editGroups((gs) => gs.map((g) => (g.id === id ? { ...g, name: before } : g)))
          } else {
            reload()
          }
        }
      })()
    },
    [editGroups, fail, reload],
  )

  // Chats in a deleted group move to Uncategorized (the database sets their group_id to null).
  const deleteGroup = useCallback(
    (id: string) => {
      const draft = draftGroups.current.has(id)
      draftGroups.current.delete(id)
      editGroups((gs) => gs.filter((g) => g.id !== id))
      editChats((cs) => cs.map((c) => (c.groupId === id ? { ...c, groupId: UNCATEGORIZED_ID } : c)))
      if (draft) return
      removeGroup(id).catch((err: unknown) => {
        fail('Could not delete the group.', err)
        reload()
      })
    },
    [editChats, editGroups, fail, reload],
  )

  // "Uncategorized" is not a stored group: it is every chat whose group_id is null.
  const groups = useMemo(() => [...realGroups, UNCATEGORIZED], [realGroups])

  return {
    chats,
    groups,
    messages,
    status,
    notice,
    noticeKey,
    clearNotice,
    retryLoad,
    loadStateOf,
    openChat,
    isDraft,
    dropUnsaved,
    togglePin,
    renameChat,
    moveChat,
    deleteChat,
    deleteChats,
    createChat,
    addMessage,
    updateMessage,
    saveMessage,
    addGroup,
    addDraftGroup,
    renameGroup,
    deleteGroup,
  }
}

export type ChatStore = ReturnType<typeof useChatStore>
