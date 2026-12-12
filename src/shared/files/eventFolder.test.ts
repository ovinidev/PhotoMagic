import { describe, expect, it } from 'vitest'
import { EVENT_NAME_MAX_LENGTH, eventNameFromFolder, isEventFolderEntries } from './index'

describe('isEventFolderEntries', () => {
  it('accepts a folder containing at least one montage file', () => {
    expect(isEventFolderEntries(['21-45-08.jpg'])).toBe(true)
    expect(isEventFolderEntries(['Originais', 'Fotos', '21-45-08-2.jpg'])).toBe(true)
  })

  it('rejects empty folders and folders with unrelated files', () => {
    expect(isEventFolderEntries([])).toBe(false)
    expect(isEventFolderEntries(['photo.jpg', 'notes.txt', 'Originais'])).toBe(false)
  })
})

describe('eventNameFromFolder', () => {
  it('extracts the folder basename on Windows and POSIX paths', () => {
    expect(eventNameFromFolder('C:\\Users\\Vini\\Desktop\\Aniversario AJ')).toBe('Aniversario AJ')
    expect(eventNameFromFolder('/home/user/Desktop/Festa/')).toBe('Festa')
  })

  it('returns null for empty paths and caps long names to EVENT_NAME_MAX_LENGTH', () => {
    expect(eventNameFromFolder('')).toBeNull()
    expect(eventNameFromFolder('   ')).toBeNull()
    const longName = 'A'.repeat(EVENT_NAME_MAX_LENGTH + 20)
    expect(eventNameFromFolder(`C:\\Desktop\\${longName}`)).toHaveLength(EVENT_NAME_MAX_LENGTH)
  })
})
