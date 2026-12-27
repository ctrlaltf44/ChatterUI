const htmlHiddenCommentRegex = /<!--[\s\S]*?-->|<!-[\s\S]*?-!>/g
const bracketHiddenCommentRegex = /\[\(#[\s\S]*?(?:\)\]|$)/g
const markdownHiddenCommentRegex = /\[\]\(\#(?:(['"])[\s\S]*?\1\)|[^)]*\)|[\s\S]*$)/g

export const stripHiddenComments = (text: string) => {
    return text
        .replace(htmlHiddenCommentRegex, '')
        .replace(bracketHiddenCommentRegex, '')
        .replace(markdownHiddenCommentRegex, '')
}
