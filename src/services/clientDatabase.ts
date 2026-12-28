const DATABASE_NAME = 'dayfolio-db'
const DATABASE_VERSION = 1
const STORE_NAME = 'app-state'
const STATE_KEY = 'current'
const OWNER_KEY = 'dayfolio-data-owner'

export type LegacyStateSources = {
  indexedDb: unknown | null
  localStorage: unknown | null
}

export type LegacyStateArchive = {
  archivedAt: string
  sources: LegacyStateSources
}

export type UserRecoveryStateSources = LegacyStateSources & {
  readErrors: string[]
}

function serialized(value: unknown): string {
  return JSON.stringify(value) ?? 'undefined'
}

function sameValue(first: unknown, second: unknown): boolean {
  return serialized(first) === serialized(second)
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'))
      return
    }

    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Could not open Dayfolio storage.'))
  })
}

function readIndexedDb(key: string): Promise<unknown | null> {
  return openDatabase().then(database => new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readonly')
    const request = transaction.objectStore(STORE_NAME).get(key)
    request.onsuccess = () => resolve(request.result ?? null)
    request.onerror = () => reject(request.error ?? new Error('Could not read Dayfolio IndexedDB data.'))
    transaction.oncomplete = () => database.close()
    transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? new Error('Could not read Dayfolio IndexedDB data.'))
    }
  }))
}

function writeIndexedDb(key: string, value: unknown): Promise<void> {
  return openDatabase().then(database => new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    transaction.objectStore(STORE_NAME).put(value, key)
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? new Error('Could not save Dayfolio IndexedDB data.'))
    }
    transaction.onabort = () => {
      database.close()
      reject(transaction.error ?? new Error('Dayfolio IndexedDB save was aborted.'))
    }
  }))
}

function deleteIndexedDbIfUnchanged(key: string, expected: unknown | null): Promise<void> {
  return openDatabase().then(database => new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    const store = transaction.objectStore(STORE_NAME)
    const request = store.get(key)
    let changed = false
    request.onsuccess = () => {
      const current = request.result ?? null
      const alreadyCleared = current === null && expected !== null
      if (!sameValue(current, expected) && !alreadyCleared) {
        changed = true
        transaction.abort()
      } else if (current !== null) {
        store.delete(key)
      }
    }
    request.onerror = () => transaction.abort()
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onabort = () => {
      database.close()
      reject(changed
        ? new Error('Legacy IndexedDB data changed after it was archived; it was retained.')
        : transaction.error ?? new Error('Could not safely remove legacy Dayfolio IndexedDB data.'))
    }
    transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? new Error('Could not safely remove legacy Dayfolio IndexedDB data.'))
    }
  }))
}

export async function readLegacyAppStateSources(): Promise<LegacyStateSources> {
  let localStorageState: unknown | null
  try {
    const raw = localStorage.getItem('dayfolio-data')
    localStorageState = raw === null ? null : JSON.parse(raw) as unknown
  } catch (error) {
    throw new Error(`Could not read the existing Dayfolio localStorage data: ${error instanceof Error ? error.message : 'storage is unavailable.'}`)
  }

  let indexedDbState: unknown | null
  try {
    indexedDbState = await readIndexedDb(STATE_KEY)
  } catch (error) {
    throw new Error(`Could not read the existing Dayfolio IndexedDB data: ${error instanceof Error ? error.message : 'storage is unavailable.'}`)
  }

  return { indexedDb: indexedDbState, localStorage: localStorageState }
}

export async function readUserRecoverySources(userId: string): Promise<UserRecoveryStateSources> {
  let localStorageState: unknown | null = null
  let indexedDbState: unknown | null = null
  const readErrors: string[] = []
  try {
    const raw = localStorage.getItem(`dayfolio-data:${userId}`)
    localStorageState = raw === null ? null : JSON.parse(raw) as unknown
  } catch (error) {
    readErrors.push(`localStorage: ${error instanceof Error ? error.message : 'storage is unavailable.'}`)
  }

  try {
    indexedDbState = await readIndexedDb(`user:${userId}:current`)
  } catch (error) {
    readErrors.push(`IndexedDB: ${error instanceof Error ? error.message : 'storage is unavailable.'}`)
  }

  if (readErrors.length === 2) {
    throw new Error(`Could not read this account's local recovery copies (${readErrors.join('; ')}).`)
  }
  return { indexedDb: indexedDbState, localStorage: localStorageState, readErrors }
}

export async function getLegacyStateOwner(): Promise<string | null> {
  const indexedDbOwner = await readIndexedDb('legacy-owner')
  if (typeof indexedDbOwner === 'string') return indexedDbOwner
  try {
    return localStorage.getItem(OWNER_KEY)
  } catch (error) {
    throw new Error(`Could not check the owner of existing Dayfolio data: ${error instanceof Error ? error.message : 'storage is unavailable.'}`)
  }
}

export async function claimLegacyState(userId: string): Promise<void> {
  const database = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    const store = transaction.objectStore(STORE_NAME)
    const ownerRequest = store.get('legacy-owner')
    let ownerConflict = false
    ownerRequest.onsuccess = () => {
      const owner = ownerRequest.result
      if (typeof owner === 'string' && owner !== userId) {
        ownerConflict = true
        transaction.abort()
      } else if (owner === undefined) {
        store.add(userId, 'legacy-owner')
      }
    }
    ownerRequest.onerror = () => transaction.abort()
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onabort = () => {
      database.close()
      reject(ownerConflict
        ? new Error('The existing local Dayfolio data has already been claimed by another account.')
        : transaction.error ?? new Error('Could not claim the existing local Dayfolio data.'))
    }
    transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? new Error('Could not claim the existing local Dayfolio data.'))
    }
  })

  try {
    localStorage.setItem(OWNER_KEY, userId)
  } catch (error) {
    throw new Error(`Could not safely assign the existing Dayfolio data to this account: ${error instanceof Error ? error.message : 'storage is unavailable.'}`)
  }
}

export function readLegacyStateArchives(userId: string): LegacyStateArchive[] {
  try {
    const raw = localStorage.getItem(`dayfolio-data-archive:${userId}`)
    if (raw === null) return []
    const parsed: unknown = JSON.parse(raw)
    if (parsed !== null && typeof parsed === 'object' && 'snapshots' in parsed) {
      const snapshots = (parsed as { snapshots?: unknown }).snapshots
      if (!Array.isArray(snapshots)) throw new Error('The saved legacy archive has an invalid format.')
      return snapshots.filter((snapshot): snapshot is LegacyStateArchive =>
        snapshot !== null
        && typeof snapshot === 'object'
        && typeof (snapshot as LegacyStateArchive).archivedAt === 'string'
        && (snapshot as LegacyStateArchive).sources !== null
        && typeof (snapshot as LegacyStateArchive).sources === 'object')
    }
    if (
      parsed !== null
      && typeof parsed === 'object'
      && typeof (parsed as LegacyStateArchive).archivedAt === 'string'
      && (parsed as LegacyStateArchive).sources !== null
      && typeof (parsed as LegacyStateArchive).sources === 'object'
    ) {
      return [parsed as LegacyStateArchive]
    }
    throw new Error('The saved legacy archive has an invalid format.')
  } catch (error) {
    throw new Error(`Could not read the preserved legacy data archive: ${error instanceof Error ? error.message : 'storage is unavailable.'}`)
  }
}

export function archiveLegacyState(userId: string, sources: LegacyStateSources): void {
  try {
    const archives = readLegacyStateArchives(userId)
    if (archives.some(archive => sameValue(archive.sources, sources))) return
    const nextArchive: LegacyStateArchive = { archivedAt: new Date().toISOString(), sources }
    localStorage.setItem(
      `dayfolio-data-archive:${userId}`,
      JSON.stringify({ version: 1, snapshots: [...archives, nextArchive] }),
    )
  } catch (error) {
    throw new Error(`Could not preserve a local recovery copy before migration: ${error instanceof Error ? error.message : 'storage is unavailable.'}`)
  }
}

export function archiveUserRecoverySources(userId: string, sources: LegacyStateSources): void {
  try {
    const archiveKey = `dayfolio-recovery-archive:${userId}`
    const raw = localStorage.getItem(archiveKey)
    const existing: LegacyStateArchive[] = raw === null ? [] : JSON.parse(raw) as LegacyStateArchive[]
    if (existing.some(archive => sameValue(archive.sources, sources))) return
    existing.push({ archivedAt: new Date().toISOString(), sources })
    localStorage.setItem(archiveKey, JSON.stringify(existing))
  } catch (error) {
    throw new Error(`Could not preserve both account recovery copies: ${error instanceof Error ? error.message : 'storage is unavailable.'}`)
  }
}

export async function clearLegacyAppStateSources(expected: LegacyStateSources): Promise<void> {
  let localStorageState: unknown | null
  try {
    const raw = localStorage.getItem('dayfolio-data')
    localStorageState = raw === null ? null : JSON.parse(raw) as unknown
  } catch (error) {
    throw new Error(`Legacy localStorage data could not be verified and was retained: ${error instanceof Error ? error.message : 'storage is unavailable.'}`)
  }

  const localStorageAlreadyCleared = localStorageState === null && expected.localStorage !== null
  if (!sameValue(localStorageState, expected.localStorage) && !localStorageAlreadyCleared) {
    throw new Error('Legacy localStorage data changed after it was archived; it was retained.')
  }
  await deleteIndexedDbIfUnchanged(STATE_KEY, expected.indexedDb)

  try {
    const raw = localStorage.getItem('dayfolio-data')
    const current = raw === null ? null : JSON.parse(raw) as unknown
    const alreadyCleared = current === null && expected.localStorage !== null
    if (!sameValue(current, expected.localStorage) && !alreadyCleared) {
      throw new Error('Legacy localStorage data changed after it was archived; it was retained.')
    }
    if (raw !== null) localStorage.removeItem('dayfolio-data')
  } catch (error) {
    throw new Error(`Legacy localStorage data could not be safely removed and was retained: ${error instanceof Error ? error.message : 'storage is unavailable.'}`)
  }
}

export async function saveUserAppState<T>(userId: string, state: T): Promise<void> {
  const snapshot = { formatVersion: 1, savedAt: new Date().toISOString(), state }
  const serializedSnapshot = JSON.stringify(snapshot)
  let localStorageFailed = false
  let localStorageError: unknown = null
  try {
    localStorage.setItem(`dayfolio-data:${userId}`, serializedSnapshot)
  } catch (error) {
    localStorageFailed = true
    localStorageError = error
  }
  let indexedDbFailed = false
  let indexedDbError: unknown = null
  try {
    await writeIndexedDb(`user:${userId}:current`, snapshot)
  } catch (error) {
    indexedDbFailed = true
    indexedDbError = error
  }
  if (localStorageFailed || indexedDbFailed) {
    const details = [
      localStorageError && `localStorage: ${localStorageError instanceof Error ? localStorageError.message : 'unavailable'}`,
      indexedDbError && `IndexedDB: ${indexedDbError instanceof Error ? indexedDbError.message : 'unavailable'}`,
    ].filter(Boolean).join('; ')
    throw new Error(`The account's local recovery copy is incomplete (${details}).`)
  }
}
