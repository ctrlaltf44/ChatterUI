const DOWNLOAD_BASENAME_LIMIT = 120
const DOWNLOAD_EXTENSION_PATTERN = /(\.[a-z0-9]{1,12})$/i
const INVALID_FILENAME_CHARACTERS = /[\u0000-\u001f\u007f<>:"/\\|?*]/g

export const sanitizeDownloadFilename = (filename: string) => {
    const trimmed = filename.trim()
    const extension = trimmed.match(DOWNLOAD_EXTENSION_PATTERN)?.[1] ?? ''
    const rawBasename = extension ? trimmed.slice(0, -extension.length) : trimmed
    const sanitizedBasename = rawBasename
        .replace(INVALID_FILENAME_CHARACTERS, '_')
        .replace(/\s+/g, ' ')
        .replace(/[. ]+$/g, '')
        .trim()
        .slice(0, DOWNLOAD_BASENAME_LIMIT)
        .replace(/[. ]+$/g, '')

    return `${sanitizedBasename || 'download'}${extension}`
}
