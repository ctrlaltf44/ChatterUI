import { sanitizeDownloadFilename } from '../DownloadFilename'

describe('sanitizeDownloadFilename', () => {
    test('replaces path separators and invalid filename characters', () => {
        expect(sanitizeDownloadFilename('Alice/Bob: AU?.png')).toBe('Alice_Bob_ AU_.png')
    })

    test('provides a basename when the input only contains an extension', () => {
        expect(sanitizeDownloadFilename('..json')).toBe('download.json')
    })

    test('preserves unicode and the requested extension', () => {
        expect(sanitizeDownloadFilename('  ミク card.webp  ')).toBe('ミク card.webp')
    })
})
