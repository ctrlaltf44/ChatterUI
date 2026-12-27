/** Inserts items `depth` positions from the end. Notes keep priority order within a depth. */
export const insertAtDepth = <T>(items: T[], inserts: { depth: number; item: T }[]) => {
    const output = [...items]
    // Deepest first, so each depth is measured against the original items.
    const depths = [...new Set(inserts.map((insert) => Math.max(0, insert.depth)))].sort(
        (a, b) => b - a
    )
    for (const depth of depths) {
        const group = inserts.filter((insert) => Math.max(0, insert.depth) === depth)
        output.splice(Math.max(0, output.length - depth), 0, ...group.map((g) => g.item))
    }
    return output
}
